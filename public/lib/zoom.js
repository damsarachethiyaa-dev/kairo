// Zoom and move the way TradingView does: box zoom with "zoom out", the − + ‹ › reset buttons, and a jump back to the latest candle.
const el = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
const ico = d => `<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const RIGHT = 12, BAR = 8; // the chart's own empty space on the right, and pixels per candle

// api: chart, wrap, glide(from,to,ms), count(), pane(), key(), getAuto(), setAuto(on, priceRange), changed()
export function zoomKit(api) {
  const { chart, wrap } = api, ts = () => chart.timeScale(), stack = [];
  let aim = null, aimAt = 0;
  // where we are heading, so quick clicks add up while the chart is still gliding
  const range = () => (aim && performance.now() - aimAt < 200 ? aim : ts().getVisibleLogicalRange());
  const go = (from, to) => { aim = { from, to }; aimAt = performance.now(); api.glide(from, to, 180); };
  const move = bars => { const r = range(); if (!r) return; const n = api.count(), span = r.to - r.from, from = Math.max(-span + 5, Math.min(n - 5, r.from + bars)); go(from, from + span); };
  const zoomBy = dir => { // the right edge stays where it is
    const r = range(); if (!r) return; const span = r.to - r.from, next = Math.max(12, Math.min(api.count() * 1.5 + 40, dir > 0 ? span / 1.25 : span * 1.25)); go(r.to - next, r.to);
  };
  const step = () => { const r = range(); return r ? Math.max(1, Math.round((r.to - r.from) / 40)) : 1; };
  const reset = () => { const n = api.count(); api.setAuto(true); const bars = Math.max(30, api.pane().w / BAR); go(n + RIGHT - bars, n + RIGHT); };
  const latest = () => { const r = range(); if (!r) return; const to = api.count() + RIGHT; go(to - (r.to - r.from), to); };
  // box zoom: remembers the view so "zoom out" can bring it back
  const out = () => {
    while (stack.length) {
      const v = stack.pop(); if (v.key !== api.key()) continue;
      const n = api.count(); api.setAuto(v.auto, v.price); ts().setVisibleLogicalRange({ from: n - v.left, to: n + v.right }); break;
    }
    api.changed();
  };
  const box = (i1, i2, p1, p2) => {
    const r = ts().getVisibleLogicalRange(), [from, to] = [i1, i2].sort((a, b) => a - b), [lo, hi] = [p1, p2].sort((a, b) => a - b);
    if (!r || to - from < 2 || !(hi > lo)) return;
    const n = api.count(), ps = chart.priceScale('right');
    stack.push({ key: api.key(), left: n - r.from, right: r.to - n, auto: api.getAuto(), price: ps.getVisibleRange?.() });
    ts().setVisibleLogicalRange({ from, to }); api.setAuto(false, { from: lo, to: hi }); api.changed();
  };

  const nav = el('navbar', [['out', 'Zoom out (Ctrl+↓)', 'M4 9h10'], ['in', 'Zoom in (Ctrl+↑)', 'M4 9h10M9 4v10'], ['left', 'Scroll left (←)', 'm11 4-5 5 5 5'], ['right', 'Scroll right (→)', 'm7 4 5 5-5 5'],
    ['reset', 'Reset chart view (Alt+R)', 'M4.6 6.5A5.2 5.2 0 1 1 3.8 9M4.6 3v3.5h3.5']].map(([a, t, d]) => `<button data-a="${a}" title="${t}">${ico(d)}</button>`).join(''));
  const jump = el('tolatest', `<button title="Scroll to the latest candle (Alt+Shift+→)">${ico('m4 4 5 5-5 5M10 4l5 5-5 5')}</button>`);
  wrap.append(nav, jump); jump.hidden = true;
  const run = { out: () => zoomBy(-1), in: () => zoomBy(1), left: () => move(-step() * 3), right: () => move(step() * 3), reset };
  let wait = 0, again = 0;
  const stop = () => { clearTimeout(wait); clearInterval(again); };
  nav.querySelectorAll('button').forEach(b => {
    const a = b.dataset.a;
    b.addEventListener('pointerdown', e => { if (e.button !== 0) return; run[a](); stop(); if (a !== 'reset') wait = setTimeout(() => { again = setInterval(run[a], 90); }, 350); });
    b.addEventListener('click', e => { if (e.detail === 0) run[a](); }); // keyboard press
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
  });
  addEventListener('blur', stop);
  jump.querySelector('button').onclick = latest;

  const place = () => { const h = ts().height() + 'px'; nav.style.setProperty('--axis', h); jump.style.setProperty('--axis', h); jump.style.setProperty('--price', (wrap.clientWidth - api.pane().w) + 'px'); };
  wrap.addEventListener('pointermove', e => {
    const top = wrap.querySelector('#chart').getBoundingClientRect(), y = e.clientY - top.top, H = api.pane().h;
    const on = e.target.closest('.navbar') || (y > H - 110 && y <= H && e.clientX - top.left < api.pane().w);
    if (on) place(); nav.classList.toggle('on', !!on);
  }, { passive: true });
  wrap.addEventListener('pointerleave', () => { nav.classList.remove('on'); stop(); });
  ts().subscribeVisibleLogicalRangeChange(r => { const off = !!r && r.to < api.count() - 1; if (off) place(); jump.hidden = !off; });
  // the wheel keeps the right edge still; with Ctrl it keeps the candle under the mouse still
  chart.applyOptions({ timeScale: { rightBarStaysOnScroll: true } });
  wrap.addEventListener('wheel', e => chart.applyOptions({ timeScale: { rightBarStaysOnScroll: !e.ctrlKey } }), { passive: true, capture: true });

  return { box, out, reset, latest, zoomBy, move, step, canZoomOut: () => stack.some(v => v.key === api.key()) };
}
