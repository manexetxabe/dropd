/* ==========================================================
   PROGRESIOAK: graduen pilulekin progresioak osatu eta entzun
   ========================================================== */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const md = (x, m) => ((x % m) + m) % m;
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- Notak eta idazkera ---------- */
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const pc = (l, a) => md(LETTER[l.toUpperCase()] + (a === '#' ? 1 : a === 'b' ? -1 : 0), 12);
  /* n nota t tonuan nola idatzi: F, Bb, Eb, Ab eta Db maiorretan bemolekin, bestela diesekin */
  const spell = (n, t) => ([1, 3, 5, 8, 10].includes(t) ? FLAT : SHARP)[md(n, 12)];
  const keyName = t => spell(t, t) + ' maiorra';

  /* ---------- Afinazioak ---------- */
  /* soka hutsen MIDI notak, larritik zorrotzera; inv: X/3. inbertsioa badago */
  const TUNINGS = {
    dadds: { open: [38, 45, 50, 51], inv: true },
    dropd: { open: [38, 45, 50, 55, 59, 64], inv: true },
    std: { open: [40, 45, 50, 55, 59, 64], inv: false },
  };
  let T = TUNINGS.dadds;
  function setTuning(id) {
    T = TUNINGS[id] || TUNINGS.dadds;
    App.tuning = { id, open: T.open, names: T.open.map(m => SHARP[m % 12] + (Math.floor(m / 12) - 1)) };
    App.emit('tuning', App.tuning);
  }

  /* ---------- Akordeen formak (trasteak, larritik zorrotzera; null = ez da jotzen) ---------- */
  /* standard: akorde irekiak, bestela barre-forma baxuena (E edo A forma) */
  const STD_OPEN = {
    '0': [null, 3, 2, 0, 1, 0], '2': [null, null, 0, 2, 3, 2], '4': [0, 2, 2, 1, 0, 0], '7': [3, 2, 0, 0, 0, 3], '9': [null, 0, 2, 2, 2, 0],
    '9m': [null, 0, 2, 2, 1, 0], '2m': [null, null, 0, 2, 3, 1], '4m': [0, 2, 2, 0, 0, 0],
  };
  function stdShape(r, q) {
    const e = md(r - 4, 12), a = md(r - 9, 12);        // tonikaren trastea 6. eta 5. sokan
    if (q === '5') return e <= a ? [e, e + 2, e + 2, null, null, null] : [null, a, a + 2, a + 2, null, null];
    if (STD_OPEN[r + q]) return STD_OPEN[r + q];
    if (e <= a) return q === 'm' ? [e, e + 2, e + 2, e, e, e] : [e, e + 2, e + 2, e + 1, e, e];
    return q === 'm' ? [null, a, a + 2, a + 2, a + 1, a] : [null, a, a + 2, a + 2, a + 2, a];
  }
  const pad = a => a.concat(Array(T.open.length - a.length).fill(null));
  function baseShape(r, q) {
    const n = md(r - 2, 12);                            // tonikaren trastea 6. sokan (D)
    if (T === TUNINGS.dropd)                            // D A D: 3.a 4. sokan trastea aurreratuz
      return pad([n, n, q === '5' ? n : q === 'm' ? n + 3 : n + 4]);
    return [n, n, n, q === '5' ? null : q === 'm' ? n + 2 : n + 3]; // D A D D#: 3.a D# sokan
  }
  function invShape(r) {                                // 1. inbertsioa: 3.a baxuan (n−1 · n · n+2)
    let n = md(r - 9, 12);
    if (n < 2) n += 12;
    return pad([n - 1, n, n + 2]);
  }
  const KIND = { '': 'Maiorra', m: 'Minorra', '5': 'Power chord' };

  /* "C", "Am", "E5", "C/E" → { name, root, q, inv, fr, kind } edo { name, err } */
  function parse(tok) {
    const m = tok.match(/^([A-Ga-g])([#b]?)(m|5)?(?:\/([A-Ga-g])([#b]?))?$/);
    if (!m) return { name: tok, err: 'Ez dut akorde hau ezagutzen' };
    const r = pc(m[1], m[2]), q = m[3] || '';
    if (T === TUNINGS.std)                              // standard-en inbertsiorik ez: akorde arrunta
      return { name: tok.split('/')[0], root: r, q, inv: false, fr: stdShape(r, q), kind: KIND[q] };
    const bass = m[4] ? md(pc(m[4], m[5]) - r, 12) : 0;
    if (bass === 0) return { name: tok, root: r, q, inv: false, fr: baseShape(r, q), kind: KIND[q] + (q === '5' ? '' : ', oinarrizko forma') };
    if (bass === 4 && q === '') return { name: tok, root: r, q, inv: true, fr: invShape(r), kind: '1. inbertsioa, maiorra' };
    return { name: tok, err: 'Oinarrizko forma edo X/3. maiorra bakarrik (C/E bezala)' };
  }

  /* ---------- Diagrama (SVG) ---------- */
  function svg(c) {
    const S = c.fr.length, open = T.open;
    const f = c.fr.filter(x => x !== null), mx = Math.max(...f), mn = Math.min(...f.filter(x => x > 0), mx);
    const st = mx <= 5 ? 1 : mn, k = Math.max(5, mx - st + 1);
    const sx = S > 4 ? 24 : 32, R = S > 4 ? 11 : 12, fh = 28, x0 = 36, y0 = 30, w = x0 + sx * (S - 1) + 30, h = y0 + fh * k + 30;
    let s = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(c.name)}: trasteak ${c.fr.map(x => x === null ? 'x' : x).join(' ')}">`;
    for (let i = 0; i < S; i++) {
      const x = x0 + i * sx;
      s += `<line x1="${x}" y1="${y0}" x2="${x}" y2="${y0 + fh * k}" stroke="currentColor" stroke-width="1.4"/>`;
      s += `<text x="${x}" y="${y0 + fh * k + 20}" font-size="12" fill="var(--mute)" text-anchor="middle">${SHARP[open[i] % 12]}</text>`;
    }
    for (let j = 0; j <= k; j++) {
      const y = y0 + j * fh;
      s += `<line x1="${x0}" y1="${y}" x2="${x0 + sx * (S - 1)}" y2="${y}" stroke="currentColor" stroke-width="${j === 0 && st === 1 ? 5 : 1.4}"/>`;
    }
    if (st > 1) s += `<text x="${x0 - 15}" y="${y0 + fh / 2 + 5}" font-size="13" font-weight="700" fill="currentColor" text-anchor="end">${st}</text>`;
    c.fr.forEach((v, i) => {
      const x = x0 + i * sx;
      if (v === null) { s += `<text x="${x}" y="${y0 - 10}" font-size="14" fill="var(--mute)" text-anchor="middle">×</text>`; return; }
      const n = md(open[i] + v, 12), iv = md(n - c.root, 12), y = y0 + (v - st + 0.5) * fh;
      const role = iv === 0 || iv === 7 || iv === 3 || iv === 4;   // tonika, 5.a edo 3.a
      const fill = iv === 0 ? 'var(--ink)' : iv === 7 ? 'var(--mute)' : role ? 'var(--acc)' : 'var(--bg)';
      s += `<circle cx="${x}" cy="${y}" r="${R}" fill="${fill}" stroke="${role ? fill : 'var(--ink)'}" stroke-width="1.4"/>`;
      s += `<text x="${x}" y="${y + 4}" font-size="11" font-weight="700" fill="${role ? 'var(--bg)' : 'var(--ink)'}" text-anchor="middle">${SHARP[n]}</text>`;
    });
    return s + '</svg>';
  }

  /* ---------- Tonua eta graduak (maiorrak bakarrik) ---------- */
  const DIATONIC = { 0: 'M', 2: 'm', 4: 'm', 5: 'M', 7: 'M', 9: 'm' };
  const ROMAN = ['I', 'bII', 'II', 'bIII', 'III', 'IV', '#IV', 'V', 'bVI', 'VI', 'bVII', 'VII'];
  const DEGS = [[0, 'I', ''], [2, 'ii', 'm'], [4, 'iii', 'm'], [5, 'IV', ''], [7, 'V', ''], [9, 'vi', 'm']]; // 7.a oraingoz ez
  const qual = c => c.q === 'm' ? 'm' : c.q === '5' ? '5' : 'M';
  function fits(c, t) {
    const d = DIATONIC[md(c.root - t, 12)];
    return !!d && (qual(c) === '5' || d === qual(c));
  }
  function score(ok, t) {
    let s = ok.filter(c => fits(c, t)).length;
    const first = ok[0], last = ok[ok.length - 1], isTonic = c => md(c.root - t, 12) === 0 && qual(c) !== 'm';
    if (isTonic(first)) s += 0.6;
    if (isTonic(last)) s += 0.5;
    for (let i = 1; i < ok.length; i++) if (md(ok[i - 1].root - t, 12) === 7 && md(ok[i].root - t, 12) === 0) s += 0.3; // V → I
    return s;
  }
  function degree(c, t) {
    const r = ROMAN[md(c.root - t, 12)], k = qual(c);
    return (k === 'm' ? r.toLowerCase() : r) + (k === '5' ? '5' : '') + (c.inv ? '⁶' : '');
  }
  function keyOf(ok) {
    if ($('ksel').value !== 'auto') return { t: +$('ksel').value, alt: null };
    const all = [];
    for (let t = 0; t < 12; t++) all.push({ t, s: score(ok, t) });
    all.sort((a, b) => b.s - a.s);
    const alt = all.find((x, i) => i > 0 && x.s === all[0].s);
    return { t: all[0].t, alt: alt ? alt.t : null };
  }

  /* ---------- Egoera ---------- */
  /* progresioa zatitan: pilula bakoitza zati bat { c: [akordeak], h: kolorea } */
  let segs = [], sel = null, chords = [], curKey = 0;

  function render() {
    chords = segs.flatMap(s => s.c.map((name, j) => Object.assign(parse(name), { h: s.h, seg: s, j })));
    const ok = chords.filter(c => !c.err), manual = $('ksel').value !== 'auto';
    if (ok.length) {
      const K = keyOf(ok);
      curKey = K.t;
      ok.forEach(c => { c.deg = degree(c, K.t); c.out = !fits(c, K.t); });
      $('kname').textContent = keyName(K.t);
      $('kalt').textContent = K.alt != null ? 'Honetan ere bat dator: ' + keyName(K.alt) : manual ? 'Eskuz aukeratua' : 'Automatikoki detektatua';
      $('kdeg').textContent = ok.map(c => c.deg).join(' – ');
    } else {
      if (manual) curKey = +$('ksel').value;
      $('kname').textContent = '—';
      $('kalt').textContent = '';
      $('kdeg').textContent = '—';
    }
    drawPills();
    drawCards();
  }

  /* ---------- Akorde-txartelak: hautatutako (edo jotzen ari den) pilularen 4 akordeak ---------- */
  function cardHTML(c, i) {
    if (c.err) return `<div class="card paper err"><h2>${esc(c.name)}</h2><div class="k">${c.err}</div></div>`;
    const flip = c.q === '' && T.inv;
    const attrs = [`id="c${i}"`];
    if (c.h != null) attrs.push(`style="--h:${c.h}"`);
    if (flip) attrs.push(`data-f="${i}" tabindex="0" title="Klik: forma aldatu (${c.inv ? 'oinarrizko forma' : '3.a baxuan, lehen 3 sokak'})"`);
    return `<div class="card paper${c.h != null ? ' hc' : ''}${flip ? ' flip' : ''}" ${attrs.join(' ')}>
      <div class="deg${c.out ? ' out' : ''}" title="${c.out ? 'Tonuz kanpo' : 'Tonuko gradua'}">${c.deg}</div>
      <h2>${esc(c.name)}</h2>
      <div class="k">${c.kind}</div>
      ${svg(c)}
      <div class="fr">${c.fr.map(x => x === null ? '×' : x).join(' ')}</div>
      <button type="button" class="key sm" data-i="${i}">Entzun</button>
    </div>`;
  }
  function drawCards() {
    if (!segs.includes(sel)) sel = segs[0] || null;
    document.querySelectorAll('.seg').forEach(g => g.classList.toggle('cur', segs[+g.dataset.s] === sel));
    $('cards').innerHTML = chords.map((c, i) => c.seg === sel ? cardHTML(c, i) : '').join('')
      || '<p class="empty">Arrastatu pilula bat goiko zintara.</p>';
  }

  /* akorde maiorrak: klik eginez oinarrizko forma ↔ 1. inbertsioa (X/3.a) */
  function flip(i) {
    const c = chords[i];
    if (!c || c.q !== '' || !T.inv) return;
    const root = c.name.split('/')[0];
    c.seg.c[c.j] = c.inv ? root : root + '/' + spell(c.root + 4, curKey);
    drawSegs();
    render();
    const el = $('c' + i);
    if (el) el.focus();
  }

  /* ---------- Pilulak: 6 graduetatik 4, ordena guztiak (6·5·4·3 = 360) ---------- */
  const PERMS = [];
  (function gen(a) {
    if (a.length === 4) { PERMS.push(a); return; }
    for (let i = 0; i < 6; i++) if (!a.includes(i)) gen([...a, i]);
  })([]);
  let filt = -1, pillsKey = '', query = '';

  /* bilatzailea: hitz bakoitza pilularen posizio bati dagokio, hasieratik.
     Hitza gradua (I, ii, vi…; maiuskula/minuskula berdin) edo akordea izan daiteke:
     "a" edo "A" → A-n oinarritutako edozein (A edo Am), "Am" → minorra bakarrik. */
  const ROMANS = DEGS.map(d => d[1].toLowerCase());
  function tokenTest(tok) {
    const t = tok.toLowerCase();
    if (ROMANS.includes(t)) return i => DEGS[i][1].toLowerCase() === t;
    const m = tok.match(/^([A-Ga-g])([#b]?)(m?)$/);
    if (!m) return () => false;
    const root = pc(m[1], m[2]), minor = !!m[3];
    return i => md(curKey + DEGS[i][0], 12) === root && (!minor || DEGS[i][2] === 'm');
  }
  function queryTest() {
    const toks = query.split(/[\s,;–-]+/).filter(Boolean);
    if (!toks.length) return () => true;
    if (toks.length > 4) return () => false;
    const tests = toks.map(tokenTest);
    return p => tests.every((f, k) => f(p[k]));
  }

  function drawPills() {
    const key = curKey + '_' + filt + '_' + query;
    if (key === pillsKey) return;
    pillsKey = key;
    const match = queryTest();
    const list = PERMS.filter(p => (filt < 0 || p[0] === filt) && match(p));
    $('pills').innerHTML = list.map(p => {
      const names = p.map(i => spell(curKey + DEGS[i][0], curKey) + DEGS[i][2]), h = PERMS.indexOf(p);
      return `<span class="pill" draggable="true" role="button" tabindex="0" data-c="${names.join(' ')}" data-h="${h}" style="--h:${h}">`
        + p.map((i, j) => `<b>${DEGS[i][1]}</b> ${names[j]}`).join(' <i>–</i> ') + '</span>';
    }).join('');
    $('pcount').textContent = list.length + ' pilula';
    if (!list.length) $('pills').innerHTML = '<span class="empty">Ez dago horrela hasten den pilularik.</span>';
    $('pills').scrollTop = 0;
    pillsEnd();
  }
  /* behealdera iristean itzala kendu */
  const pillsEnd = () => { const p = $('pills'); p.classList.toggle('end', p.scrollTop + p.clientHeight >= p.scrollHeight - 4); };
  $('pills').addEventListener('scroll', pillsEnd, { passive: true });

  /* ---------- Progresioaren zinta ---------- */
  function drawSegs() {
    $('segs').innerHTML = segs.map((s, i) =>
      `<span class="seg" draggable="true" data-s="${i}"${s.h != null ? ` style="--h:${s.h}"` : ''}>${s.c.map(esc).join(' ')}`
      + `<button type="button" class="x" data-x="${i}" aria-label="Kendu ${esc(s.c.join(' '))}">×</button></span>`
    ).join('') || '<span class="ph">Arrastatu pilulak hona</span>';
  }
  function setSegs() { drawSegs(); render(); }
  function add(names, h, at = segs.length) {
    sel = { c: names.split(/\s+/).filter(Boolean), h };
    segs.splice(at, 0, sel);
    setSegs();
  }
  /* progresioa transposatu: nota bakoitza n semitono mugitu, tonu berriaren idazkerarekin */
  const transpose = (str, n, t) => str.replace(/([A-Ga-g])([#b]?)/g, (_, l, a) => spell(pc(l, a) + n, t));

  /* ---------- Erreprodukzioa ---------- */
  let timers = [], nextAt = 0, playing = false;
  const rhythm = () => (document.querySelector('input[name=rhythm]:checked') || {}).value || 'eighths';
  const panOf = i => -0.3 + 0.6 * i / Math.max(1, T.open.length - 1);

  function strum(c, t, dur, mute, vel, up) {
    const piano = Synth.tone === 'piano';
    let st = c.fr.map((v, i) => [v, i]).filter(([v]) => v !== null);
    if (up && !piano) st = st.reverse().slice(0, Math.max(2, st.length - 1)); // gorako kolpea: soka gutxiago
    const sp = piano ? 0.003 : up ? 0.012 : 0.018;                            // soka arteko tartea
    st.forEach(([v, i], k) => {
      const d = k * sp + Math.random() * 0.004;
      Synth.note(T.open[i] + v, t + d, dur - d, vel * (1 - k * 0.04) * (0.9 + Math.random() * 0.2), mute, panOf(i));
    });
  }
  function schedChord(c, t, len, beat) {
    const r = rhythm(), e = beat / 2, n = Math.round(len / e);
    if (r === 'strum') strum(c, t, len, false, 0.55, false);
    else if (r === 'eighths') for (let k = 0; k < n; k++) strum(c, t + k * e, e, false, k % 2 ? 0.36 : (k % 4 ? 0.48 : 0.56), k % 2 === 1);
    else if (r === 'chug') for (let k = 0; k < n; k++) strum(c, t + k * e, k % 4 === 0 ? e : e * 0.45, k % 4 !== 0, k % 4 === 0 ? 0.55 : 0.45, false);
    else {
      const s = c.fr.map((v, i) => v === null ? null : [T.open[i] + v, i]).filter(Boolean);
      const seq = [...s, ...s.slice(1, -1).reverse()];
      for (let k = 0; k < n; k++) { const [m, i] = seq[k % seq.length]; Synth.note(m, t + k * e, e * 2.5, 0.5, false, panOf(i)); }
    }
  }
  function warm() {
    const midis = new Set();
    chords.forEach(c => { if (!c.err) c.fr.forEach((v, i) => { if (v !== null) midis.add(T.open[i] + v); }); });
    Synth.warm([...midis]);
  }
  function highlight(i) {
    const c = chords[i];
    if (c && c.seg !== sel) { sel = c.seg; drawCards(); }
    document.querySelectorAll('.card.on').forEach(x => x.classList.remove('on'));
    const el = $('c' + i);
    if (el) el.classList.add('on');
  }
  /* progresioa programatu 'from' akordetik aurrera; amaitu aurretik hurrengo bira (Errepikatu).
     plan: programatutako akordeak eta haien hasiera-unea, aldaketa batean nondik jarraitu jakiteko */
  let plan = [];
  function pass(from = 0) {
    const ok = chords.map((c, i) => [c, i]).filter(([c]) => !c.err);
    if (!ok.length) { stop(); return; }
    const bpm = Math.min(240, Math.max(40, +$('bpm').value || 90)), beat = 60 / bpm, len = beat * (+$('beats').value);
    let t = Math.max(nextAt, Synth.now + 0.08);
    plan = [];
    ok.slice(from).forEach(([c, i], k) => {
      schedChord(c, t, len, beat);
      plan.push({ k: from + k, t });
      timers.push(setTimeout(() => highlight(i), (t - Synth.now) * 1000));
      t += len;
    });
    nextAt = t;
    timers.push(setTimeout(() => {
      if (!playing) return;
      if ($('loop').checked) { render(); warm(); pass(); }
      else stop();
    }, (t - Synth.now - 0.3) * 1000));
  }
  /* jotzen ari den bitartean soinua, afinazioa edo erritmoa aldatzean: programatutako
     notak moztu (bestela zaharrak eta berriak pilatzen dira) eta uneko akordetik jarraitu */
  function reschedule() {
    if (!playing) return;
    const now = Synth.now, cur = plan.filter(p => p.t <= now + 0.02).pop() || plan[0];
    timers.forEach(clearTimeout);
    timers = [];
    Synth.newSession();
    nextAt = 0;
    render();
    const okLen = chords.filter(c => !c.err).length;
    pass(cur && cur.k < okLen ? cur.k : 0);
  }

  function setPlaying(on) {
    playing = on;
    $('play').classList.toggle('down', on);
    App.lamp('prog', on);
  }
  function stop() {
    setPlaying(false);
    timers.forEach(clearTimeout);
    timers = [];
    highlight(-1);
    if (Synth.ready) Synth.newSession();
    nextAt = 0;
  }
  async function play() {
    stop();
    render();
    await Synth.resume();
    $('playLbl').textContent = 'Prestatzen…';
    await new Promise(r => setTimeout(r, 20));
    warm();
    $('playLbl').textContent = 'Jo';
    setPlaying(true);
    nextAt = Synth.now + 0.1;
    pass();
  }

  /* ---------- Kontrolak ---------- */
  $('ksel').insertAdjacentHTML('beforeend',
    SHARP.map((_, t) => `<option value="${t}" data-short="${spell(t, t)}">${keyName(t)}</option>`).join(''));
  $('filt').innerHTML = ['Denak', ...DEGS.map(d => d[1])]
    .map((r, i) => `<button type="button" class="mini" data-f="${i - 1}" aria-pressed="${i === 0}">${r}</button>`).join('');

  $('f').addEventListener('submit', e => { e.preventDefault(); play(); });
  $('stop').addEventListener('click', stop);
  $('vol').addEventListener('input', () => Synth.setVolume($('vol').value / 100));
  $('tone').addEventListener('change', () => { Synth.setTone($('tone').value); warm(); reschedule(); });
  $('tun').addEventListener('change', () => { setTuning($('tun').value); render(); warm(); reschedule(); });
  document.querySelectorAll('input[name=rhythm]').forEach(r => r.addEventListener('change', reschedule));
  $('ksel').addEventListener('change', () => {
    const v = $('ksel').value;
    if (v !== 'auto') {
      const n = md(+v - curKey, 12);
      if (n) segs.forEach(s => { s.c = s.c.map(x => transpose(x, n, +v)); });
    }
    setSegs();
  });

  /* txartelak: klik = forma aldatu, "Entzun" = akordea jo */
  $('cards').addEventListener('click', async e => {
    const b = e.target.closest('button[data-i]');
    if (b) {
      stop();
      await Synth.resume();
      const i = +b.dataset.i;
      strum(chords[i], Synth.now + 0.05, 2.2, false, 0.55, false);
      highlight(i);
      timers.push(setTimeout(() => highlight(-1), 2200));
      return;
    }
    const f = e.target.closest('.card[data-f]');
    if (f) flip(+f.dataset.f);
  });
  $('cards').addEventListener('keydown', e => {
    const f = e.target.closest('.card[data-f]');
    if (f && e.target === f && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(+f.dataset.f); }
  });

  /* pilulak: hasierako graduaren iragazkia; sakatu/Enter = gehitu; arrastatu zintara */
  $('filt').addEventListener('click', e => {
    const b = e.target.closest('button[data-f]');
    if (!b) return;
    filt = +b.dataset.f;
    $('filt').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    drawPills();
  });
  $('psearch').addEventListener('input', () => { query = $('psearch').value.trim(); drawPills(); });
  $('psearch').addEventListener('keydown', e => {
    if (e.key === 'Escape') { $('psearch').value = ''; query = ''; drawPills(); }
    if (e.key === 'Enter') e.preventDefault();   // ez bidali formularioa
  });
  $('pills').addEventListener('click', e => { const p = e.target.closest('.pill'); if (p) add(p.dataset.c, +p.dataset.h); });
  $('pills').addEventListener('keydown', e => {
    const p = e.target.closest('.pill');
    if (p && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); add(p.dataset.c, +p.dataset.h); }
  });
  $('pills').addEventListener('dragstart', e => {
    const p = e.target.closest('.pill');
    if (!p) return;
    e.dataTransfer.setData('text/plain', p.dataset.c);
    e.dataTransfer.setData('text/x-hue', p.dataset.h);
    e.dataTransfer.effectAllowed = 'copy';
    p.classList.add('drag');
  });
  $('pills').addEventListener('dragend', e => {
    const p = e.target.closest('.pill');
    if (p) p.classList.remove('drag');
    $('prog').classList.remove('over');
  });

  /* zintako zatiak: arrastatuz ordena aldatu, klik = hautatu, × = kendu */
  $('segs').addEventListener('dragstart', e => {
    const g = e.target.closest('.seg');
    if (!g) return;
    e.dataTransfer.setData('text/x-seg', g.dataset.s);
    e.dataTransfer.effectAllowed = 'move';
    g.classList.add('drag');
  });
  $('segs').addEventListener('dragend', e => {
    const g = e.target.closest('.seg');
    if (g) g.classList.remove('drag');
    $('prog').classList.remove('over');
  });
  $('segs').addEventListener('click', e => {
    const x = e.target.closest('.x');
    if (x) { segs.splice(+x.dataset.x, 1); setSegs(); return; }
    const g = e.target.closest('.seg');
    if (g) { sel = segs[+g.dataset.s]; drawCards(); }
  });
  $('prog').addEventListener('dragover', e => { e.preventDefault(); $('prog').classList.add('over'); });
  $('prog').addEventListener('dragleave', e => { if (!$('prog').contains(e.relatedTarget)) $('prog').classList.remove('over'); });
  $('prog').addEventListener('drop', e => {
    e.preventDefault();
    $('prog').classList.remove('over');
    const g = e.target.closest('.seg');
    let at = segs.length;
    if (g) { const r = g.getBoundingClientRect(); at = +g.dataset.s + (e.clientX > r.left + r.width / 2 ? 1 : 0); }
    const from = e.dataTransfer.getData('text/x-seg');
    if (from !== '') {
      const f = +from, [it] = segs.splice(f, 1);
      if (f < at) at--;
      segs.splice(at, 0, it);
      setSegs();
      return;
    }
    const c = e.dataTransfer.getData('text/plain'), h = e.dataTransfer.getData('text/x-hue');
    if (c) add(c, h === '' ? null : +h, at);
  });
  $('undo').addEventListener('click', () => { segs.pop(); setSegs(); });
  $('clear').addEventListener('click', () => { segs = []; setSegs(); });

  /* beste fitxa batera joatean, gelditu */
  App.on('tab', id => { if (id !== 'p-prog' && playing) stop(); });

  /* beste atalek akordeen diagramak marraz ditzaten, uneko afinazioarekin */
  App.diagram = name => { const c = parse(name); return c.err ? '' : svg(c); };
  /* Akordeak fitxak abestian aurkitutako pilulak erakutsi eta hona gehitu ditzan */
  App.progressions = { perms: PERMS, degs: DEGS, add: (names, h) => add(names, h) };

  /* ---------- Hasiera: I V vi IV pilula ---------- */
  setTuning($('tun').value);
  Synth.setVolume($('vol').value / 100);
  Synth.setTone($('tone').value);
  segs = [sel = { c: ['C', 'G', 'Am', 'F'], h: PERMS.findIndex(p => p.join() === '0,4,5,3') }];
  drawSegs();
  render();
})();
