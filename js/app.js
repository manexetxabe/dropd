/* ==========================================================
   APP: atalen arteko lotura
   - fitxak (kanal-hautatzailea)
   - gertaerak: App.on('tab' | 'tuning', fn) / App.emit(...)
   - pilotu-argia: edozein atal soinua jotzen ari denean pizten da
   - App.tuning eta App.diagram progresioak.js-k betetzen ditu
   ========================================================== */
window.App = (function () {
  'use strict';
  const lamps = new Set();

  const App = {
    tuning: null,
    diagram: null,
    on(ev, fn) { document.addEventListener('app:' + ev, e => fn(e.detail)); },
    emit(ev, detail) { document.dispatchEvent(new CustomEvent('app:' + ev, { detail })); },
    lamp(key, on) {
      if (on) lamps.add(key); else lamps.delete(key);
      document.getElementById('lamp').classList.toggle('on', lamps.size > 0);
    },
  };

  /* fitxak: klik edo ezker/eskuin geziak */
  const tabs = [...document.querySelectorAll('[role=tab]')];
  function select(tab, focus) {
    tabs.forEach(t => {
      const on = t === tab;
      t.setAttribute('aria-selected', on);
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
    });
    if (focus) tab.focus();
    const id = tab.getAttribute('aria-controls');
    try { history.replaceState(null, '', id === 'p-prog' ? location.pathname : '#' + id.slice(2)); }
    catch (e) { /* nabigatzaile batzuek ez dute uzten file:// helbideetan */ }
    App.emit('tab', id);
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
    });
  });

  /* URLko #afinagailua bezalakoak: fitxa hori ireki (beste script-ak kargatu ondoren) */
  document.addEventListener('DOMContentLoaded', () => {
    const t = tabs.find(t => '#' + t.getAttribute('aria-controls').slice(2) === location.hash);
    if (t) select(t);
  });

  return App;
})();
