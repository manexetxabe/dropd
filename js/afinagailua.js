/* ==========================================================
   AFINAGAILUA: mikrofonoa → autokorrelazioa → nota eta cent-ak
   VU neurgailu analogiko batean erakusten da.
   ========================================================== */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  /* oinarrizko maiztasuna autokorrelazioz (-1 = isiltasuna edo zalantzazkoa) */
  function autoCorrelate(buf, sr) {
    let rms = 0;
    for (const v of buf) rms += v * v;
    if (Math.sqrt(rms / buf.length) < 0.01) return -1;

    /* ertzak moztu seinaleak atalase bat zeharkatu arte */
    let r1 = 0, r2 = buf.length - 1;
    for (let i = 0; i < buf.length / 2; i++) if (Math.abs(buf[i]) < 0.2) { r1 = i; break; }
    for (let i = 1; i < buf.length / 2; i++) if (Math.abs(buf[buf.length - i]) < 0.2) { r2 = buf.length - i; break; }
    buf = buf.slice(r1, r2);
    const n = buf.length;

    const c = new Float32Array(n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) c[i] += buf[j] * buf[j + i];

    let d = 0;
    while (d < n - 1 && c[d] > c[d + 1]) d++;
    let maxVal = -1, maxPos = -1;
    for (let i = d; i < n; i++) if (c[i] > maxVal) { maxVal = c[i]; maxPos = i; }
    if (maxPos <= 0) return -1;

    /* interpolazio parabolikoa zehaztasun handiagorako */
    const x1 = c[maxPos - 1], x2 = c[maxPos], x3 = c[maxPos + 1] ?? x2;
    const a = (x1 + x3 - 2 * x2) / 2, b = (x3 - x1) / 2;
    const T0 = a ? maxPos - b / (2 * a) : maxPos;
    return sr / T0;
  }

  /* ---------- VU neurgailua ---------- */
  const CX = 150, CY = 168, R = 122, MAXA = 48;          // ±50 cent → ±48°
  const ang = c => c / 50 * MAXA;
  const pt = (deg, r) => { const a = deg * Math.PI / 180; return [(CX + r * Math.sin(a)).toFixed(1), (CY - r * Math.cos(a)).toFixed(1)]; };
  const arc = (a0, a1, r) => { const [x0, y0] = pt(a0, r), [x1, y1] = pt(a1, r); return `M${x0} ${y0}A${r} ${r} 0 0 1 ${x1} ${y1}`; };
  function buildVU() {
    let s = `<path class="vu-track" d="${arc(-MAXA, MAXA, R - 6)}"/>`
      + `<path class="vu-hot" d="${arc(-MAXA, ang(-30), R - 6)}"/><path class="vu-hot" d="${arc(ang(30), MAXA, R - 6)}"/>`
      + `<path class="vu-ok" d="${arc(ang(-5), ang(5), R - 6)}"/>`;
    for (let c = -50; c <= 50; c += 5) {
      const big = c % 25 === 0, [x0, y0] = pt(ang(c), R - (big ? 22 : 14)), [x1, y1] = pt(ang(c), R - 2);
      s += `<line class="vu-tick" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"${big ? ' stroke-width="2.4"' : ''}/>`;
      if (big) { const [x, y] = pt(ang(c), R + 12); s += `<text class="vu-num" x="${x}" y="${y}">${c > 0 ? '+' + c : c}</text>`; }
    }
    const [fx, fy] = pt(-34, R - 44), [sx, sy] = pt(34, R - 44);
    s += `<text class="vu-sym" x="${fx}" y="${fy}">♭</text><text class="vu-sym" x="${sx}" y="${sy}">♯</text>`;
    s += `<text class="vu-cap" x="${CX}" y="${CY - 50}">CENT</text>`;
    s += `<line id="needle" class="vu-needle" x1="${CX}" y1="${CY}" x2="${CX}" y2="${CY - R + 4}"/>`;
    s += `<circle class="vu-pivot" cx="${CX}" cy="${CY}" r="11"/>`;
    $('vu').innerHTML = s;
  }
  const setNeedle = c => { $('needle').style.transform = `rotate(${c == null ? -MAXA - 5 : ang(Math.max(-52, Math.min(52, c)))}deg)`; };

  /* afinazioaren sokak (progresioetan aukeratutakoa) */
  function drawStrings() {
    const t = App.tuning;
    if (!t) return;
    $('strings').innerHTML = t.names.map((n, i) => `<span data-m="${t.open[i]}">${n}</span>`).join('');
  }
  App.on('tuning', drawStrings);

  /* ---------- Mikrofonoa ---------- */
  const micBtn = $('micBtn');
  let tuner = null; // { stream, ctx, raf }

  function reset() {
    $('note').textContent = '–';
    $('note').classList.remove('intune');
    $('freq').textContent = '— Hz';
    $('cents').textContent = '± 0';
    setNeedle(null);
    $('strings').querySelectorAll('span').forEach(s => s.className = '');
  }
  function stopTuner() {
    if (!tuner) return;
    cancelAnimationFrame(tuner.raf);
    tuner.stream.getTracks().forEach(t => t.stop()); // mikrofonoa benetan itzali
    tuner.ctx.close();
    tuner = null;
    micBtn.setAttribute('aria-pressed', 'false');
    $('micLbl').textContent = 'Piztu mikrofonoa';
    App.lamp('mic', false);
    reset();
    status('Itzalita');
  }

  /* egoera-mezua pantailan (err = gorriz) */
  function status(msg, err) {
    $('tstatus').textContent = msg;
    $('tstatus').classList.toggle('err', !!err);
  }
  /* mikrofonoaren akatsak azalpen ulergarri bihurtu */
  function micError(err) {
    if (!window.isSecureContext || !navigator.mediaDevices)
      return 'Helbide honetan nabigatzaileak ez du mikrofonoa uzten. Ireki fitxategia zuzenean (file://), localhost-etik edo https bidez.';
    switch (err && err.name) {
      case 'NotAllowedError': case 'SecurityError':
        return 'Mikrofonoaren baimena ukatu da. Eman baimena helbide-barrako ikonoan eta saiatu berriro. (VS Code-ren aurrebistak ez du mikrofonoa uzten: ireki Chrome edo Firefox-en.)';
      case 'NotFoundError': case 'OverconstrainedError':
        return 'Ez da mikrofonorik aurkitu. Konektatu bat eta saiatu berriro.';
      case 'NotReadableError': case 'AbortError':
        return 'Mikrofonoa beste programa batek erabiltzen du edo sistemak blokeatu du.';
      default:
        return 'Ezin izan da mikrofonoa erabili: ' + (err && err.message || err);
    }
  }

  micBtn.addEventListener('click', async () => {
    if (tuner) return stopTuner();
    micBtn.disabled = true;
    status('Baimena eskatzen…');
    let stream;
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('mediaDevices');
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (err) {
      status(micError(err), true);
      micBtn.disabled = false;
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    tuner = { stream, ctx, raf: 0 };
    micBtn.disabled = false;
    micBtn.setAttribute('aria-pressed', 'true');
    $('micLbl').textContent = 'Itzali mikrofonoa';
    App.lamp('mic', true);
    setNeedle(0);
    status('Entzuten… jo soka bat');
    if (ctx.state === 'suspended') ctx.resume();

    let smooth = null, lastHeard = 0;
    (function loop() {
      if (!tuner) return;
      analyser.getFloatTimeDomainData(buf);
      const f = autoCorrelate(buf, ctx.sampleRate);
      if (f > 60 && f < 1200) {
        if (!lastHeard) status('Nota detektatuta');
        lastHeard = performance.now();
        smooth = smooth && Math.abs(f - smooth) / smooth < 0.05 ? smooth * 0.8 + f * 0.2 : f;
        const midi = 69 + 12 * Math.log2(smooth / 440);
        const nearest = Math.round(midi);
        const cents = Math.round((midi - nearest) * 100);
        const ok = Math.abs(cents) <= 5;
        $('note').textContent = NOTES[nearest % 12] + (Math.floor(nearest / 12) - 1);
        $('note').classList.toggle('intune', ok);
        $('freq').textContent = smooth.toFixed(1) + ' Hz';
        $('cents').textContent = (cents > 0 ? '+' : cents < 0 ? '' : '± ') + cents;
        setNeedle(cents);
        $('strings').querySelectorAll('span').forEach(s => {
          const hit = +s.dataset.m === nearest;
          s.className = hit ? (ok ? 'hit ok' : 'hit') : '';
        });
      }
      else if (lastHeard && performance.now() - lastHeard > 1500) { lastHeard = 0; status('Entzuten… jo soka bat'); }
      tuner.raf = requestAnimationFrame(loop);
    })();
  });

  /* beste fitxa batera joatean mikrofonoa itzali */
  App.on('tab', id => { if (id !== 'p-tuner') stopTuner(); });

  buildVU();
  drawStrings();
  reset();
})();
