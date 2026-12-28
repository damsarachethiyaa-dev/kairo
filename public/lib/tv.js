// The TradingView look: white chart, green/black candles, TradingView-style drawings,
// the floating favourites bar and the toolbar of a selected drawing.
if (!localStorage.kairoAgy) { // the Antigravity look arrives once; later choices in Settings are kept
  localStorage.kairoAgy = '1'; if (localStorage.kairoLook !== 'classic') { localStorage.removeItem('kairoLook'); localStorage.removeItem('kairoChart'); }
  localStorage.kairoSide = '"explorer"'; localStorage.kairoSideOpen = 'true'; localStorage.kairoChatOpen = 'true';
  localStorage.kairoSideW = Math.round(Math.max(240, Math.min(323, innerWidth * .127))); localStorage.kairoPanelW = Math.round(Math.max(360, Math.min(640, innerWidth * .25)));
}
// 'agy' = the same TradingView chart on Antigravity's canvas, 'tv' = white, 'dark' = Kairo's old dark chart
const theme = localStorage.kairoChart || (localStorage.kairoLook ? 'tv' : 'agy'), night = theme === 'agy';
export const TV = { on: theme !== 'dark', dark: night, bg: night ? '#070708' : '#ffffff', up: night ? '#22ab94' : '#4caf50', down: night ? '#f7525f' : '#000000', blue: night ? '#4d86ee' : '#2962ff' };
export const setTheme = t => { localStorage.kairoChart = t; location.reload(); };

// ---- every colour drawn on the overlay passes through here, so dark-theme colours stay readable on white ----
const HEX = { '#e6e6e6': '#131722', '#f0f0f0': '#131722', '#f5f5f5': '#131722', '#d6d6d6': '#2a2e39', '#d8d8d8': '#2a2e39', '#d0d0d0': '#2a2e39', '#cfcfcf': '#2a2e39', '#c4c4c4': '#434651', '#bdbdbd': '#434651', '#9a9a9a': '#5d606b', '#8f8f8f': '#6a6d78', '#070707': '#ffffff', '#d8b65e': '#a87a12', '#b79a55': '#8a6d1f', '#ff8f98': '#c62838', '#6fd6ad': '#087a5b', '#22ab94': '#089981' };
const seen = new Map();
export function ink(c) {
  if (!TV.on || typeof c !== 'string') return c;
  if (TV.dark) return /^#(131722|000000|000|2a2e39)$/i.test(c) ? '#e4e5ea' : c; // drawings made on the white chart stay readable
  let v = seen.get(c); if (v !== undefined) return v;
  v = HEX[c.toLowerCase()] || c;
  const m = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(c);
  if (m) {
    const [r, g, b] = [+m[1], +m[2], +m[3]], a = m[4] ?? 1;
    if (r <= 20 && g <= 20 && b <= 20) v = `rgba(255,255,255,${a})`;
    else if ((r === g && g === b && r >= 180 && (r < 255 || a < .5))) v = `rgba(19,23,34,${a})`;
    else if (r === 216 && g === 182 && b === 94) v = `rgba(168,122,18,${a})`;
  }
  seen.set(c, v); return v;
}
export function inkContext(ctx) {
  for (const k of ['fillStyle', 'strokeStyle']) {
    const d = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, k);
    Object.defineProperty(ctx, k, { get() { return d.get.call(this); }, set(v) { d.set.call(this, ink(v)); } });
  }
}

// ---- chart colours ----
export const chartLook = () => TV.dark ? {
  layout: { background: { type: 'solid', color: TV.bg }, textColor: '#87888f', panes: { separatorColor: '#1b1b1f', separatorHoverColor: '#2a2a30' } },
  grid: { vertLines: { color: 'transparent' }, horzLines: { color: 'transparent' } },
  crosshair: { mode: 0, vertLine: { color: '#636470', labelBackgroundColor: '#24252a' }, horzLine: { color: '#636470', labelBackgroundColor: '#24252a' } },
  rightPriceScale: { borderColor: '#17171a' }, timeScale: { borderColor: '#17171a' },
} : TV.on ? {
  layout: { background: { type: 'solid', color: '#ffffff' }, textColor: '#6a6d78', panes: { separatorColor: '#e0e3eb', separatorHoverColor: '#d1d4dc' } },
  grid: { vertLines: { color: 'transparent' }, horzLines: { color: 'transparent' } },
  crosshair: { mode: 0, vertLine: { color: '#9598a1', labelBackgroundColor: '#363a45' }, horzLine: { color: '#9598a1', labelBackgroundColor: '#363a45' } },
  rightPriceScale: { borderColor: '#e0e3eb' }, timeScale: { borderColor: '#e0e3eb' },
} : null;

// ---- icons on a 28px grid, like TradingView's ----
const o = (x, y) => `<circle cx="${x}" cy="${y}" r="2"/>`;
export const TV_ICONS = {
  cursor: '<path d="M14 3v8M14 17v8M3 14h8M17 14h8"/>',
  trend: `<path d="M8 20 20 8"/>${o(6.5, 21.5)}${o(21.5, 6.5)}`,
  ray: `<path d="M8 20 25 3"/>${o(6.5, 21.5)}${o(15, 13)}`,
  extended: `<path d="M3 25 8 20M11 17l6-6M20 8l5-5"/>${o(9.5, 18.5)}${o(18.5, 9.5)}`,
  hline: `<path d="M3 14h9M16 14h9"/>${o(14, 14)}`,
  hray: `<path d="M9 14h16"/>${o(7, 14)}`,
  vline: `<path d="M14 3v9M14 16v9"/>${o(14, 14)}`,
  cross: `<path d="M14 3v9M14 16v9M3 14h9M16 14h9"/>${o(14, 14)}`,
  fib: '<path d="M4 6h20M4 11h20M4 17h20M4 22h20"/>',
  rect: `<path d="M8.5 7h11M8.5 21h11M7 8.5v11M21 8.5v11"/>${o(7, 7)}${o(21, 7)}${o(7, 21)}${o(21, 21)}`,
  rrect: `<path d="M10 7.5 20.5 14M7.5 10 14 20.5M22 15.5 16 22M6 12l6-6"/>${o(8.5, 8.5)}${o(21.5, 14.5)}${o(14.5, 21.5)}`,
  circle: '<ellipse cx="14" cy="14" rx="10" ry="8"/>',
  path: `<path d="M5 21 11 11l5 6 7-11M18.5 6.5l4.8-.8.2 5"/>${o(4.5, 22)}${o(11, 11)}${o(16, 17)}`,
  polyline: `<path d="M6 20 9 7l8 5 6-4-4 13z"/>${o(9, 7)}${o(6, 20)}${o(19, 21)}${o(23, 8)}`,
  curve: `<path d="M6 21C7 10 13 7 22 7"/>${o(6, 22)}${o(23.5, 7)}${o(10.5, 11)}`,
  brush: '<path d="M4 23c4 1 7-1 7-4a3 3 0 0 0-6 0M11 18 21 6a2 2 0 0 1 3 3L13 20"/>',
  text: '<path d="M7 9V6h14v3M14 6v16M11 22h6"/>',
  arrow: `<path d="M8 20 19 9"/><path d="M22 6 20 14 14 8z" fill="currentColor"/>${o(6.5, 21.5)}`,
  arrowup: '<path d="M14 4 6 13h4.500v10h7V13H22z"/>',
  arrowdown: '<path d="M14 24 6 15h4.500V5h7v10H22z"/>',
  long: `<path d="M9 6h16M9 22h16"/><path d="M9 14h16" stroke-dasharray="2 2"/>${o(6, 6)}${o(6, 22)}<text x="3" y="17.500" font-size="10" stroke="none" fill="currentColor">L</text>`,
  short: `<path d="M9 6h16M9 22h16"/><path d="M9 14h16" stroke-dasharray="2 2"/>${o(6, 6)}${o(6, 22)}<text x="3" y="17.500" font-size="10" stroke="none" fill="currentColor">S</text>`,
  prange: `<path d="M6 5h16M6 23h16M14 21V8M11 11l3-3 3 3"/>`,
  drange: `<path d="M5 6v16M23 6v16M7 14h13M17 11l3 3-3 3"/>`,
  measure: '<path d="M3 19 19 3l6 6L9 25zM7 15l3 3M11 11l2 2M15 7l3 3"/>',
  zoom: '<circle cx="12" cy="12" r="8"/><path d="m18 18 6 6M8 12h8M12 8v8"/>',
  zoomout: '<circle cx="12" cy="12" r="8"/><path d="m18 18 6 6M8 12h8"/>',
  magnet: '<path d="M6 5v9a8 8 0 0 0 16 0V5h-5v9a3 3 0 0 1-6 0V5zM6 9h5M17 9h5"/>',
  lock: '<rect x="6" y="13" width="16" height="11" rx="2"/><path d="M9.500 13V9.500a4.500 4.500 0 0 1 9 0"/>',
  eye: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="14" cy="14" r="3.500"/>',
  trash: '<path d="M5 8h18M11 8V5h6v3M7.500 8l1 16h11l1-16M12 12v8M16 12v8"/>',
};
export const tvSvg = (k, cls = '') => `<svg viewBox="0 0 28 28" class="tvi ${cls}">${TV_ICONS[k] || ''}</svg>`;
export const NEW_NAMES = { hray: 'Horizontal ray', cross: 'Cross line', curve: 'Curve', brush: 'Brush', polyline: 'Polyline', rrect: 'Rotated rectangle', prange: 'Price range', drange: 'Date range', arrowup: 'Arrow mark up', arrowdown: 'Arrow mark down', zoom: 'Zoom in' };
export const NEW_POINTS = { hray: 1, cross: 1, curve: 2, brush: 99, polyline: 99, rrect: 3, prange: 2, drange: 2, arrowup: 1, arrowdown: 1, zoom: 2 };

// The styles seen on the user's own TradingView (2026-12-22): colour, width, line style.
export const DEF = {
  trend: { c: '#000000', w: 1, s: 'dashed' }, ray: { c: '#000000', w: 1, s: 'dashed' }, extended: { c: '#000000', w: 1, s: 'dashed' },
  rect: { c: '#000000', w: 1, s: 'dashed' }, arrow: { c: '#4caf50', w: 1 }, path: { c: '#131722', w: 1 }, curve: { c: '#2962ff', w: 2 },
  polyline: { c: '#00bcd4', w: 1 }, rrect: { c: '#2962ff', w: 1 }, fib: { c: '#787b86', w: 1 }, brush: { c: '#2962ff', w: 2 },
  hline: { c: '#2962ff', w: 1 }, vline: { c: '#2962ff', w: 1 }, hray: { c: '#2962ff', w: 1 }, cross: { c: '#2962ff', w: 1 },
  prange: { c: '#2962ff', w: 1 }, drange: { c: '#2962ff', w: 1 },
};
// ---- shapes drawn the TradingView way. Returns true when it drew the drawing. ----
const FIB = [[0, '#787b86'], [0.236, '#f23645'], [0.382, '#ff9800'], [0.5, '#4caf50'], [0.618, '#089981'], [0.786, '#00bcd4'], [1, '#787b86']];
export function tvShape(d, pts, k) {
  const { ctx, R, col, w, dash, active, label, line, rgba, pToY, fmt, bars, last, tick, pips } = k;
  // TradingView's arrow head is two thin strokes, not a filled triangle
  const chevron = (b, a, s = 10) => { ctx.beginPath(); ctx.moveTo(b.x - s * Math.cos(a - .55), b.y - s * Math.sin(a - .55)); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x - s * Math.cos(a + .55), b.y - s * Math.sin(a + .55)); ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, w); ctx.stroke(); };
  const signed = v => (v < 0 ? '−' : '') + fmt(Math.abs(v));
  const box = (x, y, t) => { ctx.font = '500 11.5px "Segoe UI", sans-serif'; const wd = ctx.measureText(t).width + 14; const bx = Math.max(4, Math.min(R.w - wd - 4, x - wd / 2)); ctx.fillStyle = '#ffffff'; ctx.fillRect(bx, y - 11, wd, 22); ctx.strokeStyle = 'rgba(19,23,34,.16)'; ctx.lineWidth = 1; ctx.strokeRect(bx + .5, y - 10.5, wd, 22); ctx.fillStyle = '#131722'; ctx.textBaseline = 'middle'; ctx.fillText(t, bx + 7, y + .5); };
  const txtPill = (x, y, t, bg, fg = '#fff', align = 'center') => label(t, x, y, fg, { bg, align, size: 11.5, bold: true });
  const P = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); };
  const stroke = () => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(); ctx.setLineDash([]); };
  const note = () => { if (d.text) label(d.text, pts.at(-1).x + 8, pts.at(-1).y, col, { size: 12, bold: true }); };
  switch (d.type) {
    case 'hray': { const a = pts[0]; line(a.x, a.y, R.w, a.y, col, w, dash); if (d.text) label(d.text, a.x + 6, a.y - 10, col, { size: 12 }); return true; }
    case 'cross': { const a = pts[0]; line(0, a.y, R.w, a.y, col, w, dash); line(a.x, 0, a.x, R.h, col, w, dash); return true; }
    case 'polyline': { const a = pts[0], b = pts.at(-1); const closed = pts.length > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 12; P(); if (closed) { ctx.closePath(); ctx.fillStyle = rgba(col, .2); ctx.fill(); } stroke(); note(); return true; }
    case 'brush': { P(); stroke(); return true; }
    case 'curve': { const [a, b, c] = pts; if (!c) { P(); stroke(); return true; } ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(2 * c.x - (a.x + b.x) / 2, 2 * c.y - (a.y + b.y) / 2, b.x, b.y); stroke(); if (d.text) label(d.text, b.x + 8, b.y, col, { size: 12, bold: true }); return true; }
    case 'rrect': { const [a, b, c] = pts; if (!c) { P(); stroke(); return true; } const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, h = (c.x - a.x) * nx + (c.y - a.y) * ny;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(b.x + nx * h, b.y + ny * h); ctx.lineTo(a.x + nx * h, a.y + ny * h); ctx.closePath(); ctx.fillStyle = rgba(col, .2); ctx.fill(); stroke(); note(); return true; }
    case 'prange': case 'drange': {
      const [a, b] = pts, vert = d.type === 'prange', x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      ctx.fillStyle = rgba(col, .15); ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      if (vert) { line(x1, a.y, x2, a.y, col, w); line(x1, b.y, x2, b.y, col, w); line(mx, a.y, mx, b.y, col, w); chevron({ x: mx, y: b.y }, b.y < a.y ? -Math.PI / 2 : Math.PI / 2);
        const dp = d.points[1].price - d.points[0].price; box(mx, b.y < a.y ? y1 - 16 : y2 + 16, `${signed(dp)} (${(dp / d.points[0].price * 100).toFixed(2).replace('-', '−')}%) ${(pips ? pips(dp) : Math.round(dp / tick).toLocaleString('en-US')).replace('-', '−')}`); }
      else { line(a.x, y1, a.x, y2, col, w); line(b.x, y1, b.x, y2, col, w); line(a.x, my, b.x, my, col, w); chevron({ x: b.x, y: my }, b.x > a.x ? 0 : Math.PI);
        const n = bars(d.points[0].time, d.points[1].time), sec = Math.abs(d.points[1].time - d.points[0].time); box(mx, y2 + 16, `${n} bars, ${sec >= 3600 ? Math.floor(sec / 3600) + 'h ' : ''}${Math.round(sec % 3600 / 60)}m`); }
      return true;
    }
  }
  if (!TV.on) return false;
  const mine = d.by !== 'claude'; // the AI's arrows and paths keep their own look, so they stay easy to tell apart
  switch (d.type) {
    case 'arrow': { if (!mine) return false; const [a, b] = pts; line(a.x, a.y, b.x, b.y, col, w, dash); chevron(b, Math.atan2(b.y - a.y, b.x - a.x)); if (d.text) label(d.text, a.x, a.y - 12, col, { align: 'center', size: 12 }); return true; }
    case 'path': { if (!mine) return false; P(); stroke(); const b = pts.at(-1), a = pts.at(-2) || b; chevron(b, Math.atan2(b.y - a.y, b.x - a.x)); note(); return true; }
    case 'marker': {
      if (!mine) return false; const p = pts[0], up = d.dir !== 'down', s = up ? 1 : -1;
      ctx.beginPath(); [[0, 0], [7, 7], [3.5, 7], [3.5, 15], [-3.5, 15], [-3.5, 7], [-7, 7]].forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](p.x + x, p.y + s * y)); ctx.closePath();
      ctx.fillStyle = d.color || (up ? '#089981' : '#cc2f3c'); ctx.fill(); if (d.text) label(d.text, p.x, p.y + s * 27, ctx.fillStyle, { align: 'center', size: 12 }); return true;
    }
    case 'rect': {
      const [a, b] = pts, x1 = Math.min(a.x, d.extend === 'right' ? R.w : b.x), x2 = d.extend === 'right' ? R.w : Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      ctx.fillStyle = d.fill || (!d.color && mine ? 'rgba(33,33,33,.22)' : rgba(col, .2)); ctx.fillRect(x1, y1, x2 - x1, y2 - y1); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.strokeRect(x1 + .5, y1 + .5, x2 - x1 - 1, Math.max(0, y2 - y1 - 1)); ctx.setLineDash([]);
      if (d.text) label(d.text, Math.max(8, x1 + 8), y1 + 11, col, { size: 12, bold: true });
      return true;
    }
    case 'fib': {
      const [a, b] = pts, x1 = Math.min(a.x, b.x), x2 = d.extend === 'right' ? R.w : Math.max(a.x, b.x), pa = d.points[0].price, pb = d.points[1].price;
      const list = d.levels ? d.levels.map(v => FIB.find(f => f[0] === v) || [v, '#787b86']) : FIB;
      for (const [L, c] of list) { const p = pb + (pa - pb) * L, y = pToY(p); if (y == null) continue; line(x1, y, x2, y, c, 1); label(`${L} (${fmt(p)})`, x1 - 5, y, c, { align: 'right', size: 11 }); }
      line(a.x, a.y, b.x, b.y, '#787b86', 1, [6, 6]);
      return true;
    }
    case 'long': case 'short': {
      const [e, tp, sl] = d.points, x1 = pts[0].x, x2 = Math.max(x1 + 40, pts[1].x), ye = pts[0].y, yt = pts[1].y, ys = pts[2].y, mx = (x1 + x2) / 2;
      ctx.fillStyle = 'rgba(8,153,129,.18)'; ctx.fillRect(x1, Math.min(yt, ye), x2 - x1, Math.abs(ye - yt));
      ctx.fillStyle = 'rgba(242,54,69,.15)'; ctx.fillRect(x1, Math.min(ye, ys), x2 - x1, Math.abs(ys - ye));
      line(x1, ye, x2, ye, '#787b86', 1);
      if (active) {
        const rew = Math.abs(tp.price - e.price), risk = Math.abs(e.price - sl.price), part = v => `${fmt(v)} (${(v / e.price * 100).toFixed(3)}%) ${pips ? pips(v) : Math.round(v / tick).toLocaleString('en-US')}`;
        txtPill(mx, yt < ye ? yt - 13 : yt + 13, `Target: ${part(rew)}`, '#089981');
        txtPill(mx, ys > ye ? ys + 13 : ys - 13, `Stop: ${part(risk)}`, '#f23645');
        const pnl = last == null ? 0 : (last - e.price) * (d.type === 'long' ? 1 : -1), bg = pnl >= 0 ? '#089981' : '#f23645';
        const rows = [`Open P&L: ${signed(pnl)}, ${d.type === 'long' ? 'Buy' : 'Sell'} ${fmt(e.price)}`, `Risk/reward ratio: ${+(rew / (risk || 1)).toFixed(2)}`];
        ctx.font = '600 11.5px "Segoe UI", sans-serif'; const wd = Math.max(...rows.map(t => ctx.measureText(t).width)) + 16; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(mx - wd / 2, ye - 17, wd, 34, 4); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; rows.forEach((t, i) => ctx.fillText(t, mx - ctx.measureText(t).width / 2, ye - 7.5 + i * 15.5));
      }
      return true;
    }
  }
  return false;
}
export function tvHandles(ctx, list, col) {
  for (const p of list) { ctx.beginPath(); if (p.sq) ctx.roundRect(p.x - 5, p.y - 5, 10, 10, 2.5); else ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2); ctx.fillStyle = TV.on ? TV.bg : '#070707'; ctx.fill(); ctx.strokeStyle = TV.blue; ctx.lineWidth = 2; ctx.stroke(); }
}
// price and time tags on the axes for the selected drawing
export function axisTags(ctx, d, k) {
  const { R, sw, axisY, pts, fmt, timeText, font } = k;
  const tag = (x, y, t, center, bg = TV.blue) => { ctx.font = `600 11px ${font}`; const wd = ctx.measureText(t).width + 12; const bx = center ? Math.max(0, Math.min(R.w - wd, x - wd / 2)) : x; ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(bx, y - 9, center ? wd : sw - 2, 18, 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(t, bx + 6, y + .5); };
  const prices = d.type === 'vline' ? [] : d.points, times = d.type === 'hline' ? [] : d.points;
  if (prices.length > 1 && pts.length > 1) { const ys = pts.map(p => p.y).filter(v => v != null); ctx.fillStyle = 'rgba(41,98,255,.14)'; ctx.fillRect(R.w + 1, Math.min(...ys), sw - 1, Math.max(...ys) - Math.min(...ys)); }
  const xs = pts.map(p => p.x).filter(v => v != null);
  if (times.length > 1 && xs.length > 1) { ctx.fillStyle = 'rgba(41,98,255,.14)'; ctx.fillRect(Math.min(...xs), axisY, Math.max(...xs) - Math.min(...xs), 22); }
  const pos = d.type === 'long' || d.type === 'short';
  prices.slice(0, 4).forEach((q, i) => { const y = k.pToY(q.price); if (y != null && y > 0 && y < R.h) tag(R.w + 1, y, fmt(q.price), false, pos ? ['#787b86', '#089981', '#f23645'][i] : TV.blue); });
  for (const q of times.slice(0, 2)) { const x = k.tToX(q.time); if (x != null && x >= 0 && x <= R.w) tag(x, axisY + 11, timeText(q.time), true); }
}

// ---- floating favourites bar and the toolbar of the selected drawing ----
const DEFAULT_FAVS = ['short', 'long', 'path', 'curve', 'prange', 'arrow', 'trend', 'polyline', 'rect', 'arrowup', 'rrect', 'arrowdown'];
export const favs = () => { try { const v = JSON.parse(localStorage.kairoFavs); if (Array.isArray(v)) return v; } catch {} return DEFAULT_FAVS; };
export const toggleFav = k => { const v = favs(); localStorage.kairoFavs = JSON.stringify(v.includes(k) ? v.filter(x => x !== k) : [...v, k]); };
function draggable(bar, wrap, key) {
  const place = (x, y) => { const W = wrap.clientWidth, H = wrap.clientHeight; bar.style.left = Math.max(4, Math.min(W - bar.offsetWidth - 4, x)) + 'px'; bar.style.top = Math.max(4, Math.min(H - bar.offsetHeight - 4, y)) + 'px'; };
  bar.addEventListener('pointerdown', e => {
    e.stopPropagation(); if (!e.target.closest('.tvb-grip')) return;
    const sx = e.clientX - bar.offsetLeft, sy = e.clientY - bar.offsetTop; bar.setPointerCapture(e.pointerId);
    bar.onpointermove = m => place(m.clientX - sx, m.clientY - sy);
    bar.onpointerup = () => { bar.onpointermove = bar.onpointerup = null; localStorage[key] = JSON.stringify([bar.offsetLeft, bar.offsetTop]); };
  });
  for (const ev of ['dblclick', 'contextmenu', 'wheel']) bar.addEventListener(ev, e => { e.stopPropagation(); if (ev === 'contextmenu') e.preventDefault(); });
  return () => { let p; try { p = JSON.parse(localStorage[key]); } catch {} const W = wrap.clientWidth, top = W > 1050 ? 8 : wrap.clientHeight - 112; place(...(p || [Math.min(Math.round(W * .42), W - 78 - bar.offsetWidth), key === 'kairoSelPos' ? top + (W > 1050 ? 40 : -44) : top])); }; // beside the symbol name when there is room, else at the bottom, never over the prices
}
const GRIP = '<span class="tvb-grip" title="Drag to move"><svg viewBox="0 0 8 16" width="8"><path d="M2 3h.01M6 3h.01M2 8h.01M6 8h.01M2 13h.01M6 13h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>';
export function favBar(wrap, names, getTool, setTool) {
  const bar = document.createElement('div'); bar.className = 'tvbar tvfav'; wrap.append(bar); const restore = draggable(bar, wrap, 'kairoFavPos');
  const render = () => {
    const list = favs(); bar.style.display = list.length ? '' : 'none';
    bar.innerHTML = GRIP + list.map(k => `<button data-k="${k}" class="${getTool() === k ? 'on' : ''}" title="${names[k] || k}">${tvSvg(k)}</button>`).join('');
    bar.querySelectorAll('button').forEach(b => b.onclick = () => setTool(getTool() === b.dataset.k ? 'cursor' : b.dataset.k));
    restore();
  };
  new ResizeObserver(() => restore()).observe(wrap);
  return render;
}
const COLORS = ['#2962ff', '#089981', '#f23645', '#ff9800', '#9c27b0', '#000000', '#787b86', '#ffffff'];
export function selBar(wrap, names, api) {
  const bar = document.createElement('div'); bar.className = 'tvbar tvsel'; bar.hidden = true; wrap.append(bar); const restore = draggable(bar, wrap, 'kairoSelPos');
  let last = '';
  return () => {
    const d = api.selected(); const key = d ? [d.id, d.color, d.width, d.style, d.locked].join() : '';
    if (key === last) return; last = key; bar.hidden = !d; if (!d) return;
    bar.innerHTML = `${GRIP}<span class="tvb-n">${names[d.type] || d.type}</span>${COLORS.map(c => `<button class="tvb-c ${(d.color || '') === c ? 'on' : ''}" data-c="${c}" title="Colour"><i style="background:${c}"></i></button>`).join('')}
      <button data-a="width" title="Line thickness">${d.width || DEF[d.type]?.w || 1}px</button><button data-a="style" title="Line style">${{ dashed: '╌╌', dotted: '┈┈' }[d.style || DEF[d.type]?.s] || '──'}</button><button data-a="text" title="Text">T</button>
      <button data-a="clone" title="Copy this drawing">⧉</button><button data-a="lock" class="${d.locked ? 'on' : ''}" title="Lock">${tvSvg('lock')}</button><button data-a="del" title="Delete (Del)">${tvSvg('trash')}</button>`;
    bar.querySelectorAll('button').forEach(b => b.onclick = () => {
      const a = b.dataset.a;
      if (b.dataset.c) api.edit(q => { q.color = b.dataset.c; });
      else if (a === 'width') api.edit(q => { q.width = (q.width || DEF[q.type]?.w || 1) % 4 + 1; });
      else if (a === 'style') api.edit(q => { q.style = { solid: 'dashed', dashed: 'dotted', dotted: 'solid' }[q.style || DEF[q.type]?.s || 'solid']; });
      else if (a === 'lock') api.edit(q => { q.locked = !q.locked; });
      else if (a === 'text') api.text(); else if (a === 'clone') api.clone(); else if (a === 'del') api.remove();
    });
    restore();
  };
}
