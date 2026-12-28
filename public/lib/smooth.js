// Kairo smoothness helpers.
//  morph(el, html)      update a panel in place (only what changed), so CSS transitions keep running
//                       and nothing flickers; numbers that change roll to their new value.
//  tweenText(el, text)  roll a single number (prices, P&L, scores) to a new value.
//  smoothCandle(...)    glide the live candle to each new tick instead of snapping.
const calm = matchMedia('(prefers-reduced-motion: reduce)'), reduce = () => calm.matches;

// ---------- number rolling ----------
const NUM = /^(\D{0,4}?)(-?\d[\d,]*(?:\.\d+)?)(\D{0,4})$/;
const anim = new WeakMap();
// one shared 30 fps ticker for every rolling number (instead of one full-refresh loop each)
const running = new Set(); let ticker = 0;
function tick() { ticker = 0; const t = performance.now(); for (const st of [...running]) st.step(t); if (running.size) ticker = setTimeout(tick, 33); }
const startTick = () => { if (!ticker) ticker = setTimeout(tick, 16); };
function parse(t) {
  const m = NUM.exec(String(t).trim()); if (!m) return null;
  const raw = m[2]; const dec = (raw.split('.')[1] || '').length;
  return { pre: m[1], suf: m[3], v: parseFloat(raw.replace(/,/g, '')), dec, commas: raw.includes(',') };
}
const NF = []; // one formatter per number of decimals (making one for every frame is slow)
const fmtN = (v, p) => (p.commas ? (NF[p.dec] ||= new Intl.NumberFormat('en-US', { minimumFractionDigits: p.dec, maximumFractionDigits: p.dec })).format(v) : v.toFixed(p.dec));
// node: a Text node or an Element whose text is just the number
export function tweenText(node, next, ms = 380) {
  const isEl = node.nodeType === 1;
  const cur = isEl ? node.textContent : node.data;
  if (cur === next) return;
  const going = anim.get(node); if (going && going.target === next) return; // already rolling there
  const a = parse(cur), b = parse(next);
  const set = t => { if (isEl) node.textContent = t; else node.data = t; };
  const put = t => { const p = anim.get(node); if (p) { running.delete(p); anim.delete(node); } set(t); }; // set for good: a roll still running must never write over it
  if (!a || !b || a.pre !== b.pre || a.suf !== b.suf || a.dec !== b.dec || reduce() || Math.abs(b.v - a.v) > Math.abs(a.v) * 0.5 + 1e6) { put(next); return; }
  // a big jump means another market or timeframe: show it at once, never roll through prices that did not exist
  if (Math.abs(b.v - a.v) > Math.abs(a.v) * 0.02 && Math.abs(a.v) > 100) { put(next); return; }
  // tiny moves (a few units of the last digit) are set directly: a roll would be invisible but costs repaints
  if (!anim.has(node) && Math.abs(b.v - a.v) <= 6 * Math.pow(10, -b.dec)) { set(next); return; }
  // soft colour tick on the element that holds the number
  const host = isEl ? node : node.parentElement;
  if (host && b.v !== a.v) { host.classList.remove('tk-up', 'tk-dn'); void host.offsetWidth; host.classList.add(b.v > a.v ? 'tk-up' : 'tk-dn'); clearTimeout(host._tk); host._tk = setTimeout(() => host.classList.remove('tk-up', 'tk-dn'), 550); }
  const prev = anim.get(node); if (prev) running.delete(prev);
  const from = prev ? prev.now : a.v, to = b.v, t0 = performance.now();
  const st = { now: from, step: null, target: next }; anim.set(node, st);
  st.step = t => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    st.now = from + (to - from) * e;
    set(k < 1 ? b.pre + fmtN(st.now, b) + b.suf : next);
    if (k >= 1) { running.delete(st); if (anim.get(node) === st) anim.delete(node); }
  };
  running.add(st); startTick();
}

// ---------- in-place DOM update ----------
const tpl = document.createElement('template');
function sameKind(a, b) { return a.nodeType === b.nodeType && a.nodeName === b.nodeName && (a.nodeType !== 1 || (a.dataset?.key ?? '') === (b.dataset?.key ?? '')); }
function syncAttrs(a, b) {
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
}
function morphNode(a, b) {
  if (a.nodeType === 3) { if (a.data !== b.data) tweenText(a, b.data); return; }
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  syncAttrs(a, b);
  morphChildren(a, b);
}
const keyOf = n => (n?.nodeType === 1 ? n.dataset.key : undefined);
function morphChildren(a, b) {
  const bn = [...b.childNodes]; let x = a.firstChild, old = null, want = null;
  for (let i = 0; i < bn.length; i++) {
    const y = bn[i], k = keyOf(y);
    if (x && sameKind(x, y)) { const next = x.nextSibling; morphNode(x, y); x = next; continue; }
    // rows with a name keep their own element when others are added, removed or moved, so nothing blinks
    if (k != null) {
      if (!old) { old = new Map(); for (let e = x; e; e = e.nextSibling) if (keyOf(e) != null) old.set(keyOf(e), e); }
      const e = old.get(k); if (e && e.parentNode === a && sameKind(e, y)) { old.delete(k); if (e === x) x = x.nextSibling; else a.insertBefore(e, x); morphNode(e, y); continue; }
    }
    const c = y.cloneNode(true); if (!x) { a.appendChild(c); continue; }
    want ||= new Set(bn.map(keyOf).filter(v => v != null));
    if (keyOf(x) != null && want.has(keyOf(x))) a.insertBefore(c, x); else { const next = x.nextSibling; a.replaceChild(c, x); x = next; }
  }
  while (x) { const next = x.nextSibling; a.removeChild(x); x = next; }
}
export function morph(el, html) {
  if (!el) return;
  if (!el.firstChild) { el.innerHTML = html; return; }
  tpl.innerHTML = html; morphChildren(el, tpl.content);
}

// ---------- smooth live candle ----------
// Glides the forming candle's close (body) from the last shown value to the new tick.
// pxOf(price) -> screen y: moves under half a pixel are drawn once instead of animated (they'd be invisible).
export function createCandleSmoother(draw, pxOf = null, ms = 220) {
  const tiny = (a, b) => { if (!pxOf) return false; const x = pxOf(a), y = pxOf(b); return x != null && y != null && Math.abs(x - y) < 0.5; };
  let shown = null, from = null, to = null, t0 = 0, raf = 0;
  let lastDraw = 0;
  const step = t => {
    raf = 0; if (!to) return; // reset while a step was pending
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    if (k < 1 && t - lastDraw < 48) { raf = 1; setTimeout(() => { raf = requestAnimationFrame(step); }, 48 - (t - lastDraw)); return; } // ~30 fps, sleeping between frames
    lastDraw = t;
    const c = from + (to.close - from) * e;
    shown = { ...to, close: c, high: Math.max(to.high, c), low: Math.min(to.low, c) };
    draw(k < 1 ? shown : to);
    if (k < 1) { raf = 1; setTimeout(() => { raf = requestAnimationFrame(step); }, 42); } else shown = to;
  };
  return {
    push(bar) {
      if (reduce() || !shown || shown.time !== bar.time || document.hidden) { if (raf > 1) cancelAnimationFrame(raf); raf = 0; shown = bar; from = bar.close; to = bar; draw(bar); return; }
      if (tiny(shown.close, bar.close) && !raf) { shown = bar; to = bar; from = bar.close; draw(bar); return; }
      from = shown.close; to = bar; t0 = performance.now();
      if (!raf) raf = requestAnimationFrame(step);
    },
    reset() { if (raf > 1) cancelAnimationFrame(raf); raf = 0; shown = null; to = null; },
  };
}

// Drag a column edge. One width change per frame, and the drag always ends: button up, focus lost, capture lost
// or a move with no button held. body.sizing (panels follow the pointer instead of easing) can never stay behind.
export function dragEdge(handle, { width, set, done, min, max, flip = () => false }) {
  let x0 = 0, w0 = 0, w = null, id = null, raf = 0, pinned = [];
  // While dragging, the chart keeps one size (the largest it can reach) held at its right edge, so it is uncovered or
  // covered instead of being redrawn on every step. It takes its real size once, at the end.
  const pin = () => {
    if (!document.body.classList.contains('agy')) return; const wrap = document.querySelector('#chartWrap'); if (!wrap) return;
    const full = wrap.clientWidth + Math.max(0, w0 - min); pinned = [...wrap.querySelectorAll(':scope > #chart, :scope > #overlay')];
    for (const e of pinned) Object.assign(e.style, { left: 'auto', right: '0', width: full + 'px' });
  };
  const unpin = () => { for (const e of pinned) e.style.left = e.style.right = e.style.width = ''; pinned = []; };
  const paint = () => { raf = 0; if (w != null) set(w); };
  const end = () => {
    if (id == null) return; unpin(); const p = id; id = null; cancelAnimationFrame(raf); paint();
    handle.classList.remove('on'); document.body.classList.remove('sizing');
    try { handle.releasePointerCapture(p); } catch {}
    if (w != null) { done(Math.round(w)); dispatchEvent(new Event('kairo:sized')); } w = null;
  };
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return; end(); e.preventDefault();
    id = e.pointerId; x0 = e.clientX; w0 = width(); w = null; pin();
    try { handle.setPointerCapture(id); } catch {}
    handle.classList.add('on'); document.body.classList.add('sizing');
  });
  handle.addEventListener('pointermove', e => {
    if (id == null) return; if (!e.buttons) return end();
    w = Math.max(min, Math.min(typeof max === 'function' ? max() : max, w0 + (e.clientX - x0) * (flip() ? -1 : 1))); raf ||= requestAnimationFrame(paint);
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(t, end);
  addEventListener('blur', end);
}

// Let something go softly: it plays its way out (class "out" in the style sheet), then `after` removes it. It always
// ends, also in a hidden window.
export function leave(e, after) {
  if (reduce() || document.hidden || !e.isConnected) return after();
  let gone = false; const end = () => { if (gone) return; gone = true; after(); };
  e.classList.add('out'); e.addEventListener('animationend', x => { if (x.target === e) end(); }); setTimeout(end, 240);
}
// Change a list, then let the rows that stay glide to their new place. New rows bring their own entrance.
export function settle(box, change, ms = 220) {
  if (reduce() || document.hidden || !box.children.length || box.children.length > 60) return change();
  const was = new Map(); for (const e of box.children) was.set(e, e.getBoundingClientRect().top);
  change();
  for (const e of box.children) { const t = was.get(e), d = t == null ? 0 : t - e.getBoundingClientRect().top; if (Math.abs(d) > 1) e.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.23,1,.32,1)' }); }
}

// Move a highlight: `change` picks another item in the box, and the marker (the item's ::before) glides there from the old one.
export function glide(box, item, change, ms = 280) {
  const old = reduce() || document.hidden ? null : box.querySelector(item), p = old?.getBoundingClientRect(); change();
  const now = p?.width ? box.querySelector(item) : null; if (!now) return;
  const q = now.getBoundingClientRect(), x = p.left - q.left, y = p.top - q.top; if (!q.width || Math.abs(x) + Math.abs(y) < 2) return;
  now.animate([{ transform: `translate(${x}px, ${y}px) scale(${p.width / q.width}, ${p.height / q.height})` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.65,0,.35,1)', pseudoElement: '::before' });
}

// Change a layout, then slide the pieces from where they were. The layout runs once; the slide is transform only, so the
// graphics card does it and a busy chart cannot make it stutter.
export function slide(els, change, ms = 500) {
  if (reduce()) return change();
  const was = els.map(e => e.getBoundingClientRect().left); change();
  els.forEach((e, i) => {
    for (const a of e.getAnimations()) if (a.id === 'slide') a.cancel();
    const d = was[i] - e.getBoundingClientRect().left;
    if (Math.abs(d) > 1) e.animate([{ transform: `translateX(${d}px)` }, { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.16,1,.3,1)', id: 'slide' });
  });
}

// Column widths live in CSS variables, but changing a variable re-checks every element that could inherit it. While an
// edge is dragged the few moving parts get their size directly; the variable is written once, when the drag ends.
export function liveColumn(which, w) {
  const $ = q => document.querySelector(q), app = $('#app'), px = w == null ? '' : Math.round(w) + 'px';
  if (which === 'chat') { app.style.gridTemplateColumns = px && `${app.classList.contains('noside') ? '8px' : 'var(--sideW)'} ${px} var(--toolsW) minmax(0,1fr) 8px`; $('.at-m').style.flexBasis = px; $('#p-chat').style.width = px && `calc(${px} - 1px)`; }
  else { app.style.gridTemplateColumns = px && `${px} ${app.classList.contains('nopanel') ? '0px' : 'var(--panelW)'} var(--toolsW) minmax(0,1fr) 8px`; $('.at-l').style.flexBasis = px; for (const e of $('#side').children) if (e.id !== 'sideRz') e.style.width = px; }
}
