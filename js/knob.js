/* ==========================================================
   POTENTZIOMETROAK
   <div class="knob" data-for="ID" data-label="Izena"> batek ID horretako
   <select> edo <input type="number"> ezkutua kontrolatzen du.
   - arrastatu gora/behera, gurpila, geziak, Home/End, PageUp/PageDown
   - urratsetako biragailuetan (select, edo data-click dutenetan) klik batek
     hurrengo posiziora eramaten du (azkenetik lehenera itzultzen da)
   Aldatzean elementuari 'input' eta 'change' gertaerak bidaltzen zaizkio,
   beraz gainerako kodeak select/input arrunt bat balitz bezala irakurtzen du.
   ========================================================== */
window.Knob = (function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const A0 = -135, A1 = 135;          // biraketa-tartea (graduak)
  const knobs = new Map();

  const el = (tag, cls, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  };
  const polar = (deg, r) => {
    const a = deg * Math.PI / 180;
    return [r * Math.sin(a), -r * Math.cos(a)];
  };

  class Knob {
    constructor(host) {
      this.host = host;
      this.t = document.getElementById(host.dataset.for);
      this.isSel = this.t.tagName === 'SELECT';
      host.textContent = '';
      el('span', 'knob-label', host).textContent = host.dataset.label || '';
      this.dial = el('div', 'knob-dial', host);
      this.dial.tabIndex = 0;
      this.dial.setAttribute('role', 'slider');
      this.dial.setAttribute('aria-label', host.dataset.label || '');
      this.scale = document.createElementNS(NS, 'svg');
      this.scale.setAttribute('class', 'knob-scale');
      this.scale.setAttribute('viewBox', '-56 -56 112 112');
      this.scale.setAttribute('aria-hidden', 'true');
      this.dial.appendChild(this.scale);
      this.cap = el('div', 'knob-cap', this.dial);
      el('i', 'knob-ptr', this.cap);
      this.out = el('output', 'knob-val', host);
      if (host.dataset.noval !== undefined) this.out.hidden = true;
      this.bind();
      this.t.addEventListener('change', () => { if (!this.busy) this.draw(); });
      this.draw();
    }

    /* urrats kopurua eta uneko urratsa */
    get step() { return +this.t.step || 1; }
    get n() {
      return this.isSel ? this.t.options.length
        : Math.round((+this.t.max - +this.t.min) / this.step) + 1;
    }
    get i() {
      return this.isSel ? this.t.selectedIndex
        : Math.round((+this.t.value - +this.t.min) / this.step);
    }

    set(i) {
      if (this.t.disabled) return;
      i = Math.max(0, Math.min(this.n - 1, i));
      if (i === this.i) return;
      if (this.isSel) this.t.selectedIndex = i;
      else this.t.value = +this.t.min + i * this.step;
      this.draw();
      this.busy = true;
      this.t.dispatchEvent(new Event('input', { bubbles: true }));
      this.t.dispatchEvent(new Event('change', { bubbles: true }));
      this.busy = false;
    }

    text() {
      const d = this.host.dataset;
      if (this.isSel) { const o = this.t.options[this.i]; return o ? o.text + (d.unit ? ' ' + d.unit : '') : ''; }
      const v = +this.t.value;
      if (v === 0 && d.zero) return d.zero;
      return (d.sign !== undefined && v > 0 ? '+' : '') + v + (d.suffix || '') + (d.unit ? ' ' + d.unit : '');
    }

    draw() {
      const n = this.n, i = this.i;
      const a = n > 1 ? A0 + (A1 - A0) * i / (n - 1) : 0;
      this.cap.style.transform = `rotate(${a}deg)`;
      this.out.textContent = this.text();
      const d = this.dial;
      d.setAttribute('aria-valuetext', this.text());
      if (this.isSel) {
        d.setAttribute('aria-valuemin', 0); d.setAttribute('aria-valuemax', n - 1); d.setAttribute('aria-valuenow', i);
      } else {
        d.setAttribute('aria-valuemin', this.t.min); d.setAttribute('aria-valuemax', this.t.max); d.setAttribute('aria-valuenow', this.t.value);
      }
      this.host.classList.toggle('disabled', this.t.disabled);
      d.tabIndex = this.t.disabled ? -1 : 0;
      if (n !== this.drawnN) this.drawScale();
      this.scale.querySelectorAll('text').forEach((t, k) => t.classList.toggle('on', k === i));
    }

    /* eskala: urratsetakoetan marka + izen laburra; jarraituetan 11 marka */
    drawScale() {
      const n = this.n;
      this.drawnN = n;
      const labels = this.isSel && n <= 8;
      const marks = this.isSel || n <= 25 ? n : 11;
      let s = '';
      for (let k = 0; k < marks; k++) {
        const a = marks > 1 ? A0 + (A1 - A0) * k / (marks - 1) : 0;
        const big = !this.isSel && n > 25 ? k % 5 === 0 : true;
        const [x0, y0] = polar(a, 33), [x1, y1] = polar(a, big ? 39 : 36);
        s += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}"/>`;
        if (labels) {
          const o = this.t.options[k], [x, y] = polar(a, 48);
          s += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}">${(o.dataset.short || o.text).replace(/[<&]/g, '')}</text>`;
        }
      }
      this.scale.innerHTML = s;
    }

    bind() {
      const d = this.dial;
      let drag = null;
      d.addEventListener('pointerdown', e => {
        if (this.t.disabled || e.button > 0) return;
        e.preventDefault();
        d.focus();
        d.setPointerCapture(e.pointerId);
        drag = { x: e.clientX, y: e.clientY, i: this.i, moved: false };
        this.host.classList.add('grab');
      });
      d.addEventListener('pointermove', e => {
        if (!drag) return;
        const dist = (drag.y - e.clientY) + (e.clientX - drag.x);
        if (Math.abs(dist) > 4) drag.moved = true;
        const per = Math.min(24, 200 / Math.max(1, this.n - 1)); // pixel urrats bakoitzeko
        this.set(drag.i + Math.round(dist / per));
      });
      const end = () => {
        if (!drag) return;
        if (!drag.moved && (this.isSel || this.host.dataset.click !== undefined)) this.set((this.i + 1) % this.n);
        drag = null;
        this.host.classList.remove('grab');
      };
      d.addEventListener('pointerup', end);
      d.addEventListener('pointercancel', () => { drag = null; this.host.classList.remove('grab'); });
      /* data-reset: klik bikoitzak hasierako baliora itzultzen du */
      const initial = this.i;
      if (this.host.dataset.reset !== undefined) d.addEventListener('dblclick', () => this.set(initial));
      d.addEventListener('wheel', e => {
        if (this.t.disabled) return;
        e.preventDefault();
        const big = !this.isSel && this.n > 50 && e.shiftKey ? 10 : 1;
        this.set(this.i + (e.deltaY < 0 ? big : -big));
      }, { passive: false });
      d.addEventListener('keydown', e => {
        const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
        if (k) { e.preventDefault(); this.set(this.i + k); }
        else if (e.key === 'Home') { e.preventDefault(); this.set(0); }
        else if (e.key === 'End') { e.preventDefault(); this.set(this.n - 1); }
      });
    }
  }

  function init() {
    document.querySelectorAll('.knob[data-for]').forEach(h => {
      if (!knobs.has(h.dataset.for)) knobs.set(h.dataset.for, new Knob(h));
    });
  }
  /* kodeak balioa edo disabled aldatzen badu, biragailua eguneratu */
  function sync(id) { const k = knobs.get(id); if (k) { k.drawnN = -1; k.draw(); } }

  document.addEventListener('DOMContentLoaded', init);
  return { init, sync };
})();
