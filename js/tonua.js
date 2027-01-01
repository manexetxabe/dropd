/* ==========================================================
   TONUA: audio baten tonua aldatu abiadura aldatu gabe
   Abesti osoa Web Worker batean prozesatzen da (phase vocoder
   phase-locking-arekin + birlaginketa). Dena memorian, ezer ez da igotzen.
   Erabilera (akordeak.js):
     const p = PitchShifter(audioElementua, { onProgress, onDone });
     p.load(fitxategia, audioBufferra);  p.set(semitonoak);
   ========================================================== */
window.PitchShifter = (function () {
  'use strict';

  /* worker-aren kodea: funtzio hau testu bihurtu eta Blob batetik abiarazten da
     (horrela file:// bidez irekita ere badabil) */
  function pitchWorker() {
    const N = 4096, H = N / 2, HS = N / 4, TWO_PI = 2 * Math.PI;
    const win = new Float64Array(N);
    for (let n = 0; n < N; n++) win[n] = 0.5 - 0.5 * Math.cos(TWO_PI * n / N);
    const rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < 12; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    const cs = new Float64Array(H), sn = new Float64Array(H);
    for (let k = 0; k < H; k++) { cs[k] = Math.cos(TWO_PI * k / N); sn[k] = Math.sin(TWO_PI * k / N); }

    function fft(re, im) {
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
    }

    /* 1) denboran r faktorez luzatu (phase vocoder), 2) birlagindu jatorrizko iraupenera itzultzeko */
    function pitchShift(x, r, onProgress) {
      const len = x.length;
      const pad = new Float32Array(len + 2 * N); pad.set(x, H);
      const Ha = HS / r;
      const nFrames = Math.floor((len + N) / Ha) + 1;
      const out = new Float32Array(nFrames * HS + 2 * N);
      const re = new Float64Array(N), im = new Float64Array(N);
      const mag = new Float64Array(H + 1), ph = new Float64Array(H + 1);
      const prevPh = new Float64Array(H + 1), syn = new Float64Array(H + 1);
      const peaks = new Int32Array(H + 1);
      let prevPos = 0;

      for (let t = 0; t < nFrames; t++) {
        const pos = Math.round(t * Ha);
        if (pos + N > pad.length) break;
        for (let n = 0; n < N; n++) { re[n] = pad[pos + n] * win[n]; im[n] = 0; }
        fft(re, im);
        for (let k = 0; k <= H; k++) { mag[k] = Math.hypot(re[k], im[k]); ph[k] = Math.atan2(im[k], re[k]); }

        if (t === 0) syn.set(ph);
        else {
          const hop = pos - prevPos;
          let np = 0;
          for (let k = 2; k < H - 1; k++)
            if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > mag[k - 2] && mag[k] >= mag[k + 2]) peaks[np++] = k;
          if (np === 0) peaks[np++] = 0;
          /* gailurren fasea hedatu */
          for (let i = 0; i < np; i++) {
            const p = peaks[i], omega = TWO_PI * p / N;
            let d = ph[p] - prevPh[p] - omega * hop;
            d -= TWO_PI * Math.round(d / TWO_PI);
            syn[p] += (omega + d / hop) * HS;
          }
          /* gainerako bin-ek gertuen duten gailurrari jarraitzen diote (phase locking) */
          let pi = 0;
          for (let k = 0; k <= H; k++) {
            while (pi < np - 1 && k > (peaks[pi] + peaks[pi + 1]) / 2) pi++;
            const p = peaks[pi];
            if (k !== p) syn[k] = syn[p] + ph[k] - ph[p];
          }
        }
        prevPh.set(ph); prevPos = pos;

        for (let k = 0; k <= H; k++) { re[k] = mag[k] * Math.cos(syn[k]); im[k] = -mag[k] * Math.sin(syn[k]); }
        for (let k = 1; k < H; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
        fft(re, im); // IFFT konjugatuaren bidez
        const o = t * HS, g = 1 / (N * 1.5);
        for (let n = 0; n < N; n++) out[o + n] += re[n] * win[n] * g;

        if (t % 500 === 0) onProgress(t / nFrames);
      }

      /* birlaginketa (interpolazio kubikoa) */
      const y = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const s = H + i * r, j = Math.floor(s), f = s - j;
        const p0 = out[j - 1] || 0, p1 = out[j], p2 = out[j + 1], p3 = out[j + 2];
        y[i] = p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
      }
      return y;
    }

    onmessage = e => {
      const { channels, r } = e.data;
      const result = channels.map((ch, c) =>
        pitchShift(ch, r, p => postMessage({ progress: (c + p) / channels.length })));
      postMessage({ channels: result }, result.map(a => a.buffer));
    };
  }
  let worker = null;
  const getWorker = () => worker || (worker = new Worker(URL.createObjectURL(
    new Blob(['(' + pitchWorker.toString() + ')()'], { type: 'text/javascript' }))));

  /* 16 biteko WAV bat sortu kanaletatik */
  function toWav(channels, sampleRate) {
    const nCh = channels.length, len = channels[0].length;
    const buf = new ArrayBuffer(44 + len * nCh * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + len * nCh * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nCh, true);
    v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * nCh * 2, true);
    v.setUint16(32, nCh * 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, len * nCh * 2, true);
    let o = 44;
    for (let i = 0; i < len; i++)
      for (let c = 0; c < nCh; c++) {
        const s = Math.max(-1, Math.min(1, channels[c][i]));
        v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2;
      }
    return new Blob([buf], { type: 'audio/wav' });
  }

  /* audio-elementu bati lotutako tonu-aldatzailea */
  return function PitchShifter(audio, { onProgress = () => {}, onDone = () => {} } = {}) {
    let original = null, semitones = 0, busy = false, job = 0;
    let cache = new Map(); // semitonoak -> audioaren URLa (dena memorian)

    /* iturria aldatu uneko posizioa eta erreprodukzio-egoera mantenduz */
    function setSource(url) {
      const t = audio.currentTime, wasPlaying = !audio.paused;
      audio.src = url;
      audio.addEventListener('loadedmetadata', () => {
        audio.currentTime = t;
        if (wasPlaying) audio.play();
      }, { once: true });
    }

    return {
      get semitones() { return semitones; },
      get busy() { return busy; },
      get ready() { return !!original; },

      /* fitxategi berria: jatorrizkoa 0 semitonotan */
      load(url, buffer) {
        job++;
        if (busy && worker) { worker.terminate(); worker = null; } // aurreko fitxategiaren lana bertan behera
        cache.forEach((u, k) => { if (k !== 0) URL.revokeObjectURL(u); });
        cache = new Map([[0, url]]);
        original = buffer;
        semitones = 0;
        busy = false;
      },

      /* tonua aldatu; false itzultzen du ezin bada (kargatu gabe edo lanean) */
      set(v) {
        v = Math.max(-12, Math.min(12, v));
        if (busy || !original) return false;
        if (v === semitones) return true;
        semitones = v;
        if (cache.has(v)) { setSource(cache.get(v)); onDone(v); return true; }

        busy = true;
        const my = job, buf = original;
        onProgress(0);
        const channels = [];
        for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c).slice());
        const w = getWorker();
        w.onmessage = e => {
          if (my !== job) return; // bitartean beste fitxategi bat kargatu da
          if (e.data.progress !== undefined) { onProgress(e.data.progress); return; }
          const url = URL.createObjectURL(toWav(e.data.channels, buf.sampleRate));
          cache.set(v, url);
          if (cache.size > 6) { // memoria gehiegi ez pilatzeko
            const oldKey = [...cache.keys()].find(k => k !== 0 && k !== v);
            URL.revokeObjectURL(cache.get(oldKey));
            cache.delete(oldKey);
          }
          busy = false;
          if (semitones === v) setSource(url);
          onDone(v);
        };
        w.postMessage({ channels, r: Math.pow(2, v / 12) }, channels.map(a => a.buffer));
        return true;
      },
    };
  };
})();
