/* ==========================================================
   SOINUA: nabigatzailean sortutako instrumentuak (Web Audio)
   - akustikoa: soka modelatze fisikoz + erresonantzia-kaxa + gela
   - distortsioa: soka bera anplifikadore saturatu batetik
   - pianoa: partzial ez-harmonikoak, garbia
   Erabilera: Synth.ensure(), Synth.note(midi, t, iraupena, abiadura, mute, pan)
   ========================================================== */
window.Synth = (function () {
  'use strict';
  let ctx = null, inp, master, sess = null, srcs = [];
  let tone = 'ac', volume = 0.8;
  const cache = {};

  function ensure() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = volume * 1.1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    master.connect(comp);
    comp.connect(ctx.destination);
    inp = ctx.createGain();
    route();
    newSession();
    return ctx;
  }
  async function resume() { ensure(); try { await ctx.resume(); } catch (e) { /* ezer ez */ } }

  /* gela txiki baten erantzuna (zarata iragazia, desagertzen doana) */
  function impulse(sec, decay) {
    const sr = ctx.sampleRate, len = Math.floor(sr * sec), b = ctx.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) { lp += 0.35 * ((Math.random() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - i / len, decay); }
    }
    return b;
  }
  const biquad = (type, f, q = 0.7, g = 0) => {
    const b = ctx.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = g;
    return b;
  };
  const chain = (...nodes) => { for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]); return nodes[nodes.length - 1]; };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };

  /* instrumentu bakoitzaren katea: inp -> ... -> master */
  function route() {
    if (!ctx) return;
    inp.disconnect();
    if (tone === 'dist') {
      const ws = ctx.createWaveShaper(), cv = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) cv[i] = Math.tanh((i / 511.5 - 1) * 3);
      ws.curve = cv; ws.oversample = '4x';
      chain(inp, gain(6), ws, biquad('highpass', 70), biquad('lowpass', 3800), gain(0.3), master);
    } else if (tone === 'piano') {
      /* ia lehorra: ekualizazio arina eta gela txiki bat */
      const eq = chain(inp, biquad('highpass', 40), biquad('lowshelf', 200, 0.7, -3));
      const cv = ctx.createConvolver(); cv.buffer = impulse(1.8, 3);
      chain(eq, gain(0.9), master);
      chain(eq, cv, gain(0.16), master);
    } else {
      /* erresonantzia-kaxa: gitarra akustiko baten gorputzaren gailurrak + gela txikia */
      const body = chain(inp, biquad('highpass', 70), biquad('peaking', 100, 2.5, 5), biquad('peaking', 210, 1.8, 3),
        biquad('peaking', 440, 1.5, 1.5), biquad('peaking', 2600, 1, 2), biquad('lowpass', 7500));
      const cv = ctx.createConvolver(); cv.buffer = impulse(1.6, 3);
      chain(body, gain(0.9), master);
      chain(body, cv, gain(0.2), master);
    }
  }

  /* soka: uhin-gida galera-iragazkiarekin, afinazio zatikatua eta pua-posizioa */
  function string(f, sr, len, bright, T60, pos) {
    const P = sr / f, S = 0.5, N = Math.floor(P - S - 0.1), fr = P - S - N, C = (1 - fr) / (1 + fr), g = Math.pow(10, -3 / (f * T60));
    const ex = new Float32Array(N), dl = new Float32Array(N);
    let lp = 0;
    for (let i = 0; i < N; i++) { lp += bright * ((Math.random() * 2 - 1) - lp); ex[i] = lp; }
    const k = Math.max(1, Math.round(pos * N));
    let m = 0;
    for (let i = 0; i < N; i++) { dl[i] = ex[i] - (i >= k ? ex[i - k] : 0); m += dl[i]; }
    m /= N;
    for (let i = 0; i < N; i++) dl[i] -= m;
    const out = new Float32Array(len);
    let idx = 0, prev = 0, ax = 0, ay = 0;
    for (let n = 0; n < len; n++) {
      const y = dl[idx];
      out[n] = y;
      const l = (1 - S) * y + S * prev; prev = y;
      const ap = C * l + ax - C * ay; ax = l; ay = ap;
      dl[idx] = ap * g;
      if (++idx === N) idx = 0;
    }
    return out;
  }

  /* pianoa: partzial ez-harmonikoak, bi soka apur bat desafinatuta eta bi faseko desagerpena */
  function piano(midi, v) {
    const sr = ctx.sampleRate, f = 440 * 2 ** ((midi - 69) / 12), len = Math.floor(sr * (midi < 50 ? 5 : 4));
    const o = new Float32Array(len), B = 0.00035, T = midi < 45 ? 4.2 : midi < 55 ? 3.4 : 2.8;
    const K = Math.min(16, Math.floor(sr * 0.45 / f));
    for (let k = 1; k <= K; k++) {
      const fk = f * k * Math.sqrt(1 + B * k * k), a = Math.abs(Math.sin(Math.PI * k * 0.12)) / Math.pow(k, v ? 0.85 : 1.25);
      if (a < 0.002) continue;
      const tau = T / (1 + 0.22 * (k - 1)), d1 = Math.exp(-1 / (sr * tau * 0.22)), d2 = Math.exp(-1 / (sr * tau));
      for (const det of [0.9994, 1.0006]) {
        const w = 2 * Math.PI * fk * det / sr, c = Math.cos(w), sn = Math.sin(w);
        let x = 1, y = 0, e1 = 0.65 * a, e2 = 0.35 * a;
        for (let n = 0; n < len; n++) {
          const nx = x * c - y * sn; y = x * sn + y * c; x = nx;
          o[n] += y * (e1 + e2); e1 *= d1; e2 *= d2;
          if (e1 + e2 < 1e-5) break;
        }
      }
    }
    /* mailukaren kolpe laburra */
    let lp = 0;
    const hn = Math.floor(sr * 0.012);
    for (let n = 0; n < hn; n++) { lp += 0.5 * ((Math.random() * 2 - 1) - lp); o[n] += lp * (v ? 0.12 : 0.06) * (1 - n / hn); }
    return o;
  }

  /* nota baten laginak (cachean): v = indartsua/leuna, vr = aldaera */
  function sample(midi, v, vr) {
    const isPiano = tone === 'piano';
    const key = (isPiano ? 'p' : 'g') + midi + '_' + v + '_' + (isPiano ? 0 : vr);
    if (cache[key]) return cache[key];
    const sr = ctx.sampleRate;
    let data;
    if (isPiano) data = piano(midi, v);
    else {
      const f = 440 * 2 ** ((midi - 69) / 12), len = Math.floor(sr * (midi < 45 ? 4.5 : 3.5));
      const T60 = midi < 45 ? 4.5 : midi < 52 ? 3.8 : 3.2, br = v ? 0.5 : 0.28;
      const a = string(f * 1.0003, sr, len, br, T60, 0.12 + vr * 0.02), b = string(f * 0.9997, sr, len, br * 0.8, T60 * 0.75, 0.15);
      data = new Float32Array(len);
      for (let i = 0; i < len; i++) data[i] = 0.65 * a[i] + 0.35 * b[i];
    }
    const buf = ctx.createBuffer(1, data.length, sr), o = buf.getChannelData(0);
    let pk = 0;
    for (let i = 0; i < data.length; i++) pk = Math.max(pk, Math.abs(data[i]));
    const att = Math.floor(sr * 0.002);
    for (let i = 0; i < data.length; i++) o[i] = data[i] / (pk || 1) * (i < att ? i / att : 1);
    return cache[key] = buf;
  }

  /* jo aurretik laginak prestatu, etenik egon ez dadin */
  function warm(midis) {
    if (!ctx) return;
    midis.forEach(m => { for (const v of [0, 1]) for (const vr of [0, 1]) sample(m, v, vr); });
  }

  function note(midi, t, dur, vel, mute, pan) {
    const s = ctx.createBufferSource();
    s.buffer = sample(midi, vel > 0.45 ? 1 : 0, Math.random() < 0.5 ? 0 : 1);
    if (tone !== 'piano') s.detune.value = (Math.random() - 0.5) * 4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.35, t);
    if (mute) g.gain.setTargetAtTime(0, t + 0.01, 0.07);
    g.gain.setTargetAtTime(0, t + Math.max(0.02, dur), mute ? 0.02 : 0.08);
    let last = s;
    if (mute) { const lp = biquad('lowpass', 700); s.connect(lp); last = lp; }
    last.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(sess); }
    else g.connect(sess);
    s.start(t);
    s.stop(t + Math.max(0.02, dur) + 0.6);
    srcs.push(s);
    s.onended = () => { const i = srcs.indexOf(s); if (i >= 0) srcs.splice(i, 1); };
  }

  /* erreprodukzio bakoitza bere kanaletik doa: berri bat irekitzean aurrekoa isildu eta programatutako guztia mozten da */
  function newSession() {
    if (!ctx) return;
    if (sess) {
      const old = sess, now = ctx.currentTime;
      old.gain.setTargetAtTime(0, now, 0.015);
      srcs.forEach(x => { try { x.stop(now + 0.12); } catch (e) { /* ezer ez */ } });
      srcs = [];
      setTimeout(() => { try { old.disconnect(); } catch (e) { /* ezer ez */ } }, 400);
    }
    sess = ctx.createGain();
    sess.connect(inp);
  }

  return {
    ensure, resume, warm, note, newSession,
    setTone(t) { tone = t; route(); },
    setVolume(v) { volume = v; if (master) master.gain.setTargetAtTime(v * 1.1, ctx.currentTime, 0.02); },
    get tone() { return tone; },
    get ready() { return !!ctx; },
    get now() { return ctx ? ctx.currentTime : 0; },
  };
})();
