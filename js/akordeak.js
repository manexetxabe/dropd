/* ==========================================================
   AKORDEAK: MP3 bateko akordeak detektatu
   1) abestia mono eta 11025 Hz-era, 2) ~0,75 s-ko zati bakoitzean
   espektroaren gailurrak 12 notetan batu (kromagrama), afinazio orokorra
   zuzenduz, 3) 24 akorde maiorren eta minorren txantiloiekin alderatu,
   4) Viterbik sekuentzia probableena aukeratzen du, aldaketak zigortuz.
   Diagramak progresioetan aukeratutako afinazioarekin marrazten dira.
   Tonua biragailuak abestia transposatzen du (tonua.js) eta akordeak harekin;
   capo-ak jotzeko formak aldatzen ditu.
   ========================================================== */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);

  const CHORD_ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const CH_SR = 11025, CH_N = 8192, CH_HOP = 1024;
  const NO_CHORD = 24;

  function makeFFT(N) {
    const bits = Math.log2(N), rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    const cs = new Float64Array(N / 2), sn = new Float64Array(N / 2);
    for (let k = 0; k < N / 2; k++) { cs[k] = Math.cos(2 * Math.PI * k / N); sn[k] = Math.sin(2 * Math.PI * k / N); }
    return (re, im) => {
      for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1, step = N / size;
        for (let i = 0; i < N; i += size)
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cs[k] + im[b] * sn[k], ti = im[b] * cs[k] - re[b] * sn[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
      }
    };
  }

  /* benetako akordea (abestian entzuten dena) */
  const chordName = s => s === NO_CHORD ? '–' : CHORD_ROOTS[s % 12] + (s < 12 ? '' : 'm');
  /* tonua (semitonoak) eta capo-a: entzuten dena = jatorrizkoa + tonua;
     jotzeko forma = entzuten dena − capo-aren trasteak */
  let capo = 0, semi = 0;
  const nameAt = (s, shift) => s === NO_CHORD ? '–' : CHORD_ROOTS[((s % 12) + shift + 24) % 12] + (s < 12 ? '' : 'm');
  const soundName = s => nameAt(s, semi);
  const shapeName = s => nameAt(s, semi - capo);
  const realNote = s => capo && s !== NO_CHORD ? 'Soinua: ' + soundName(s) : '';

  /* x: audio monoa CH_SR Hz-etan. Itzultzen du [{ chord, start, end }] segundotan. */
  async function detectChords(x, onProgress = () => {}) {
    const N = CH_N, HOP = CH_HOP, SR = CH_SR, H = N / 2;
    const fft = makeFFT(N);
    const win = new Float64Array(N);
    for (let n = 0; n < N; n++) win[n] = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / N);
    const pad = new Float32Array(x.length + N); pad.set(x, H); // t trama t*HOP-en zentratuta
    const T = Math.floor(x.length / HOP) + 1;
    const re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(H + 1);
    const kMin = Math.ceil(40 * N / SR), kMax = Math.floor(2000 * N / SR);
    const frames = [];
    let maxRms = 0;

    /* --- trama bakoitzaren espektroko gailurrak --- */
    for (let t = 0; t < T; t++) {
      const pos = t * HOP;
      let e = 0;
      for (let n = 0; n < N; n++) { const v = pad[pos + n]; e += v * v; re[n] = v * win[n]; im[n] = 0; }
      const rms = Math.sqrt(e / N);
      maxRms = Math.max(maxRms, rms);
      fft(re, im);
      let mx = 0;
      for (let k = kMin - 1; k <= kMax + 1; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > mx) mx = mag[k]; }
      const peaks = [];
      if (mx > 0)
        for (let k = kMin; k <= kMax; k++) {
          if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > 0.01 * mx)) continue;
          const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(mag[k]), c = Math.log(mag[k + 1] + 1e-12);
          const den = a - 2 * b + c, d = den ? 0.5 * (a - c) / den : 0; // interpolazio parabolikoa
          const f = (k + d) * SR / N;
          peaks.push(69 + 12 * Math.log2(f / 440), Math.log(1 + 100 * mag[k] / mx));
        }
      frames.push({ rms, peaks });
      if (t % 150 === 0) { onProgress(0.9 * t / T); await new Promise(r => setTimeout(r)); }
    }

    /* --- afinazio orokorra (abestia 440 Hz zehatzetan ez badago) --- */
    let sx = 0, sy = 0;
    for (const { peaks } of frames)
      for (let i = 0; i < peaks.length; i += 2) {
        const ang = 2 * Math.PI * (peaks[i] - Math.round(peaks[i]));
        sx += peaks[i + 1] * Math.cos(ang); sy += peaks[i + 1] * Math.sin(ang);
      }
    const tuning = Math.atan2(sy, sx) / (2 * Math.PI); // semitonotan

    /* --- kromagrama (nota guztiak) eta baxuen kromagrama --- */
    const S = 25, score = new Float64Array(T * S);
    const chroma = new Float64Array(12), bass = new Float64Array(12);
    const TRIADS = [];
    for (let s = 0; s < 24; s++) { const r = s % 12; TRIADS.push([r, (r + (s < 12 ? 4 : 3)) % 12, (r + 7) % 12]); }
    for (let t = 0; t < T; t++) {
      chroma.fill(0); bass.fill(0);
      const { rms, peaks } = frames[t];
      if (rms > 0.03 * maxRms)
        for (let i = 0; i < peaks.length; i += 2) {
          const m = peaks[i] - tuning, r = Math.round(m);
          const w = peaks[i + 1] * Math.cos(Math.PI * (m - r)); // pisu gutxiago desafinatuta badago
          const pc = ((r % 12) + 12) % 12;
          chroma[pc] += w;
          if (m < 55) bass[pc] += w * Math.min(1, (55 - m) / 12); // nota larriak (pisu gehiago zenbat eta larriagoak)
        }
      let norm = 0, bmax = 0;
      for (let i = 0; i < 12; i++) { norm += chroma[i] * chroma[i]; bmax = Math.max(bmax, bass[i]); }
      norm = Math.sqrt(norm);
      const o = t * S;
      if (!norm) { score[o + NO_CHORD] = 1; continue; }
      for (let s = 0; s < 24; s++) {
        const [a, b, c] = TRIADS[s];
        let sc = (chroma[a] + chroma[b] + chroma[c]) / (norm * Math.sqrt(3));
        if (bmax) sc += 0.15 * bass[a] / bmax; // baxuko nota tonika izan ohi da
        score[o + s] = sc;
      }
      score[o + NO_CHORD] = 0.6;
    }

    /* --- Viterbi: puntuazioen batura ken aldaketa bakoitzeko zigorra --- */
    const SWITCH = 0.8;
    const back = new Uint8Array(T * S);
    let prev = score.slice(0, S), cur = new Float64Array(S);
    for (let t = 1; t < T; t++) {
      let bi = 0;
      for (let s = 1; s < S; s++) if (prev[s] > prev[bi]) bi = s;
      const sw = prev[bi] - SWITCH;
      for (let s = 0; s < S; s++) {
        const stay = prev[s] >= sw;
        cur[s] = (stay ? prev[s] : sw) + score[t * S + s];
        back[t * S + s] = stay ? s : bi;
      }
      [prev, cur] = [cur, prev];
    }
    const path = new Uint8Array(T);
    let s = 0;
    for (let i = 1; i < S; i++) if (prev[i] > prev[s]) s = i;
    for (let t = T - 1; t >= 0; t--) { path[t] = s; s = back[t * S + s]; }

    const dur = x.length / SR, segs = [];
    for (let t = 0; t < T; t++)
      if (!t || path[t] !== path[t - 1]) {
        const start = t ? (t - 0.5) * HOP / SR : 0;
        if (segs.length) segs[segs.length - 1].end = start;
        segs.push({ chord: path[t], start, end: dur });
      }
    onProgress(1);
    return segs;
  }

  /* ---------- Interfazea ---------- */
  const chordAudio = $('chordAudio'), chordStatus = $('chordStatus'), timeline = $('chordTimeline');
  let chordSegs = [], chordIdx = -1, chordUrl = null, chordJob = 0;
  const fmtTime = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const diagram = s => s === NO_CHORD || !App.diagram ? '' : App.diagram(shapeName(s));

  $('chordFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const job = ++chordJob; // bitartean beste fitxategi bat aukeratzen bada, aurreko analisia baztertu
    if (chordUrl) URL.revokeObjectURL(chordUrl);
    chordUrl = URL.createObjectURL(file);
    chordAudio.src = chordUrl;
    shifter.load(chordUrl, null);
    semi = 0;
    semiEl.disabled = false;
    setSemiKnob(0);
    chordSegs = []; chordIdx = -1;
    $('chordResult').hidden = true;
    $('cfname').textContent = file.name;
    chordStatus.textContent = 'Kargatzen…';
    try {
      const ctx = new AudioContext();
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      ctx.close();
      if (job !== chordJob) return;
      shifter.load(chordUrl, buf);           // tonua aldatzeko prest
      const off = new OfflineAudioContext(1, Math.ceil(buf.duration * CH_SR), CH_SR); // mono, 11025 Hz
      const src = off.createBufferSource();
      src.buffer = buf; src.connect(off.destination); src.start();
      const mono = (await off.startRendering()).getChannelData(0);
      if (job !== chordJob) return;
      const segs = await detectChords(mono, p => {
        if (job === chordJob) chordStatus.textContent = 'Aztertzen… ' + Math.round(p * 100) + '%';
      });
      if (job !== chordJob) return;
      chordSegs = segs;
      renderChords();
      chordStatus.textContent = 'Prest';
    } catch (err) {
      if (job === chordJob) chordStatus.textContent = 'Ezin izan da aztertu: ' + err.message;
    }
  });

  /* abestiko akordeak, jotzen duten denbora osoaren arabera ordenatuta */
  function renderSet() {
    const total = new Map();
    for (const g of chordSegs) if (g.chord !== NO_CHORD) total.set(g.chord, (total.get(g.chord) || 0) + g.end - g.start);
    $('chordSet').innerHTML = [...total].sort((a, b) => b[1] - a[1])
      .map(([s]) => `<div class="diag paper"><b>${shapeName(s)}</b>${capo ? `<small>${realNote(s)}</small>` : ''}${diagram(s)}</div>`).join('');
    renderPills();
  }
  function renderChords() {
    renderSet();
    timeline.innerHTML = '';
    chordSegs.forEach(g => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mini';
      g.el = b;
      labelSeg(g);
      b.addEventListener('click', () => { chordAudio.currentTime = g.start + 0.01; if (chordAudio.paused) chordAudio.play(); });
      g.el = b;
      timeline.appendChild(b);
    });
    $('chordResult').hidden = false;
    chordIdx = -1;
    updateCurrentChord();
  }

  function updateCurrentChord() {
    if (!chordSegs.length) return;
    const t = chordAudio.currentTime;
    let i = chordSegs.findIndex(g => t < g.end);
    if (i < 0) i = chordSegs.length - 1;
    if (i === chordIdx) return;
    if (chordSegs[chordIdx]) chordSegs[chordIdx].el.classList.remove('cur');
    chordIdx = i;
    const g = chordSegs[i], next = chordSegs.slice(i + 1).find(n => n.chord !== NO_CHORD);
    g.el.classList.add('cur');
    $('chordNow').textContent = shapeName(g.chord);
    $('chordNowReal').textContent = realNote(g.chord);
    $('diagNow').innerHTML = diagram(g.chord);
    $('chordNext').textContent = next ? shapeName(next.chord) : '–';
    $('chordNextReal').textContent = next ? realNote(next.chord) : '';
    /* sekuentzia korritu uneko akordea ikusgai egon dadin */
    const top = g.el.offsetTop, h = timeline.clientHeight;
    if (top < timeline.scrollTop || top + g.el.offsetHeight > timeline.scrollTop + h) timeline.scrollTop = top - h / 3;
  }

  (function chordLoop() {
    if (!chordAudio.paused) updateCurrentChord();
    requestAnimationFrame(chordLoop);
  })();
  chordAudio.addEventListener('seeked', updateCurrentChord);
  chordAudio.addEventListener('play', () => App.lamp('chords', true));
  chordAudio.addEventListener('pause', () => App.lamp('chords', false));

  /* ---------- Progresio-pilulak abestian ----------
     1) sekuentzia garbitu (hutsuneak, < 0,35 s-ko zatiak eta errepikapen jarraituak kendu)
     2) tonu maiorra: akorde diatonikoek (kalitatea barne) iraupen gehien zein tonutan duten
     3) ezkerretik eskuinera: 4 akorde jarraian tonuan eta desberdinak → pilula bat (eta 4 aurrera) */
  let songPills = [];
  function findPills() {
    const P = App.progressions;
    if (!P) return { key: 0, found: [] };
    const degOf = (s, t) => s === NO_CHORD ? -1
      : P.degs.findIndex(([iv, , q]) => (t + iv) % 12 === s % 12 && (q === 'm') === (s >= 12));
    let key = 0, best = -1;
    for (let t = 0; t < 12; t++) {
      let sc = 0;
      for (const g of chordSegs) {
        const d = degOf(g.chord, t);
        if (d >= 0) sc += (g.end - g.start) * (d === 0 ? 1.3 : 1); // tonikak pixka bat gehiago
      }
      if (sc > best) { best = sc; key = t; }
    }
    const seq = [];
    for (const g of chordSegs) {
      if (g.chord === NO_CHORD || g.end - g.start < 0.35) continue;
      if (seq.length && seq[seq.length - 1].chord === g.chord) continue;
      seq.push(g);
    }
    const found = new Map();
    for (let i = 0; i + 4 <= seq.length;) {
      const win = seq.slice(i, i + 4), d = win.map(g => degOf(g.chord, key));
      if (d.every(x => x >= 0) && new Set(d).size === 4) {
        const h = P.perms.findIndex(p => p.join() === d.join());
        if (!found.has(h)) found.set(h, { h, d, chords: win.map(g => g.chord), times: [] });
        found.get(h).times.push(win[0].start);
        i += 4;
      } else i++;
    }
    return { key, found: [...found.values()] };   // abestian agertzen diren ordenan
  }
  function renderPills() {
    const P = App.progressions, { key, found } = findPills();
    songPills = found;
    $('songKey').textContent = found.length ? '· tonua: ' + CHORD_ROOTS[(key + semi + 24) % 12] + ' maiorra' : '';
    $('songPills').innerHTML = found.map((f, k) =>
      `<span class="song-pill"><span class="pill" role="button" tabindex="0" data-k="${k}" style="--h:${f.h}" title="${f.times.length} aldiz · lehena ${fmtTime(f.times[0])}">`
      + f.d.map((di, j) => `<b>${P.degs[di][1]}</b> ${shapeName(f.chords[j])}`).join(' <i>–</i> ')
      + `<em class="cnt">×${f.times.length}</em></span>`
      + `<button type="button" class="mini add" data-add="${k}" title="Progresioak fitxara gehitu" aria-label="Progresioak fitxara gehitu">+</button></span>`
    ).join('') || '<span class="empty">Ez da pilularik aurkitu: tonuko 4 akorde desberdin jarraian behar dira.</span>';
  }
  let pillHop = { k: -1, n: 0 };
  function jumpPill(k) {
    const f = songPills[k];
    if (!f) return;
    pillHop = { k, n: pillHop.k === k ? (pillHop.n + 1) % f.times.length : 0 };
    chordAudio.currentTime = f.times[pillHop.n] + 0.01;
    if (chordAudio.paused) chordAudio.play();
    $('songPills').querySelectorAll('.pill').forEach(p => p.classList.toggle('cur', +p.dataset.k === k));
  }
  $('songPills').addEventListener('click', e => {
    const a = e.target.closest('[data-add]');
    if (a) {
      const f = songPills[+a.dataset.add];
      App.progressions.add(f.chords.map(shapeName).join(' '), f.h);
      chordStatus.textContent = 'Progresioetara gehituta: ' + f.chords.map(shapeName).join(' ');
      return;
    }
    const p = e.target.closest('.pill');
    if (p) jumpPill(+p.dataset.k);
  });
  $('songPills').addEventListener('keydown', e => {
    const p = e.target.closest('.pill');
    if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); jumpPill(+p.dataset.k); }
  });

  /* sekuentziako botoia: capo-arekiko forma, denbora eta (capo-arekin) benetako akordea */
  function labelSeg(g) {
    g.el.innerHTML = `${shapeName(g.chord)}${capo && g.chord !== NO_CHORD ? `<i>(${soundName(g.chord)})</i>` : ''}<small>${fmtTime(g.start)}</small>`;
  }
  /* izenak eta diagramak berriro marraztu (capo-a edo tonua aldatzean) */
  function relabel() {
    if (!chordSegs.length) return;
    renderSet();
    chordSegs.forEach(labelSeg);
    chordIdx = -1;
    updateCurrentChord();
  }
  $('capo').addEventListener('change', () => { capo = +$('capo').value; relabel(); });

  /* tonua: audioa prozesatu eta akordeak semitono berdinak mugitu */
  const semiEl = $('semi');
  function setSemiKnob(v) { semiEl.value = v; Knob.sync('semi'); }
  const shifter = PitchShifter(chordAudio, {
    onProgress: p => { chordStatus.textContent = 'Tonua aldatzen… ' + Math.round(p * 100) + '%'; },
    onDone: () => { semiEl.disabled = false; Knob.sync('semi'); chordStatus.textContent = 'Prest'; },
  });
  semiEl.addEventListener('change', () => {
    const v = +semiEl.value;
    if (!shifter.ready) {
      chordStatus.textContent = chordSegs.length || chordJob ? 'Itxaron, abestia aztertzen ari da' : 'Kargatu MP3 bat lehenik';
      setSemiKnob(shifter.semitones);
      return;
    }
    if (!shifter.set(v)) { setSemiKnob(shifter.semitones); return; }
    semi = shifter.semitones;
    relabel();
    if (shifter.busy) { semiEl.disabled = true; Knob.sync('semi'); }
  });

  /* afinazioa aldatzean diagramak berriro marraztu */
  App.on('tuning', () => { if (chordSegs.length) { renderSet(); chordIdx = -1; updateCurrentChord(); } });
  App.on('tab', id => { if (id !== 'p-chords') chordAudio.pause(); });
})();
