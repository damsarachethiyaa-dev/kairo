import * as LW from '/vendor/lwc.js';
import * as A from '/lib/analysis.js';
import { initChat, chatEvent, proposalCard, resumeChat } from '/chat.js';
import { initModels, refresh as refreshModels, modelName } from '/models.js';
import { symIcon } from '/icons.js';
import { isVsc, isAgy, setLook, initVsc } from '/vscode.js';
import { morph, tweenText, createCandleSmoother, dragEdge, liveColumn, leave, settle, glide } from '/lib/smooth.js';
import { TV, ink, inkContext, chartLook, setTheme, TV_ICONS, tvSvg, NEW_NAMES, NEW_POINTS, tvShape, tvHandles, DEF, axisTags, favs, toggleFav, favBar, selBar } from '/lib/tv.js';
import { zoomKit } from '/lib/zoom.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const disp = s => A.marketOf(s).label; // XAUUSDT -> XAUUSD, QQQUSDT -> NAS100
const toPx = (sym, v) => S.spotMatched && A.marketOf(sym).key === A.marketOf(S.symbol).key ? v * (S.scale || 1) - (S.offset || 0) : null;
const priceDecimals = (sym, p) => {
  if (A.isFx(sym)) return sym.endsWith('JPY') ? 3 : 5; // forex: down to a tenth of a pip
  if (sym?.startsWith('XAU') || sym === A.NAS) return 2;
  if (sym?.startsWith('XAG')) return 3;
  const v = Math.abs(Number(p) || 0);
  if (v >= 1000) return 2;
  if (v >= 10) return 2;
  if (v >= 1) return 3;
  if (v >= 0.05) return 4;
  return 5;
};
const fmt = (v, d) => {
  if (v == null || isNaN(v)) return '—';
  const dec = d != null ? d : priceDecimals(S?.symbol, v);
  return (NF[dec] ||= new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })).format(v);
};
const NF = []; // one formatter per number of decimals: building one for every price was the page's biggest cost
const put = (n, t) => { if (n && n.textContent !== t) n.textContent = t; }; // writing the same text again still costs a layout
const num = t => { const v = parseFloat(String(t ?? '').replace(/[,\s$]/g, '')); return v > 0 ? v : null; }; // "3,610.50" -> 3610.5
// Ask the server to do something: the answer, or an Error in plain words.
async function post(url, body, method = 'POST') {
  let r; try { r = await fetch(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); } catch { throw new Error('Kairo is not answering. Try again in a moment.'); }
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || 'That did not work. Try again.');
  return j ?? true;
}
const said = (title, p) => p.catch(e => { toast(title, e.message); return null; }); // nothing fails silently
const r3 = v => Math.round(v * 1000) / 1000;
const rDec = (v, sym = S?.symbol) => { const m = 10 ** priceDecimals(sym, v); return Math.round(v * m) / m; };
const uid = p => p + Math.random().toString(36).slice(2, 8);
const CID = Math.random().toString(36).slice(2, 10);
const UI_FONT = (isAgy() ? '"Google Sans Flex", ' : '') + '"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif', NUM_FONT = '"Cascadia Mono", "Cascadia Code", Consolas, monospace'; // same as --ui / --mono in styles.css
const UP = '#089981', DN = '#f23645';
const COL = { bull: '#22ab94', bear: '#f23645', gold: '#d8b65e', text: '#e6e6e6', muted: '#7a7a7a' };
const TFS = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];
const ALL_TFS = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d', '1w'];
if (/Electron/.test(navigator.userAgent)) document.body.classList.add('electron');

// ---------------- state ----------------
const S = {
  symbol: 'XAUUSDT', tf: '15m', full: [], candles: [], allDrawings: {}, drawings: [],
  indicators: [], smc: {}, alerts: [], notes: [], watchlist: [], chartType: 'candles',
  tool: 'cursor', draft: null, selected: null, drag: null, magnet: true, locked: false, hideAll: false,
  ov: null, hover: null, markers: [], loadingOlder: false, noOlder: false,
  replay: null, replayTimer: null, undo: [], redo: [], panel: 'chat',
  spotMatched: false, spot: null, liveTick: null, tickers: {}, gridOn: true,
};

// ---------------- chart ----------------
const chartEl = $('#chart');
const chart = LW.createChart(chartEl, {
  autoSize: true,
  layout: { background: { type: 'solid', color: '#070707' }, textColor: '#7a7a7a', fontFamily: UI_FONT, fontSize: 11, attributionLogo: true, panes: { separatorColor: '#1b1b1b', separatorHoverColor: '#2a2a2a' } },
  grid: { vertLines: { color: '#101010' }, horzLines: { color: '#101010' } },
  crosshair: { mode: 0, vertLine: { color: '#3a3a3a', labelBackgroundColor: '#222' }, horzLine: { color: '#3a3a3a', labelBackgroundColor: '#222' } },
  rightPriceScale: { borderColor: '#1b1b1b', scaleMargins: { top: 0.08, bottom: 0.08 }, minimumWidth: 72 },
  timeScale: { borderColor: '#1b1b1b', timeVisible: true, secondsVisible: false, rightOffset: 12, barSpacing: 8,
    tickMarkFormatter: (t, type) => {
      const d = new Date(t * 1000);
      if (type === 0) return String(d.getFullYear());
      if (type === 1) return d.toLocaleString('en-US', { month: 'short' });
      if (type === 2) return String(d.getDate());
      return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    } },
  localization: { timeFormatter: t => new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) },
});
if (TV.on) { document.body.classList.add('tv'); document.body.classList.toggle('tvw', !TV.dark); chart.applyOptions(chartLook()); S.gridOn = false; }
let mainSeries = null, markersApi = null;
let indSeries = [];

// chart types
const CHART_TYPES = {
  candles: { label: 'Candles', icon: '<path d="M6 3v14M14 3v14"/><rect x="4" y="6" width="4" height="7" rx=".5"/><rect x="12" y="8" width="4" height="5" rx=".5" fill="currentColor"/>' },
  hollow: { label: 'Hollow candles', icon: '<path d="M6 3v14M14 3v14"/><rect x="4" y="6" width="4" height="7" rx=".5"/><rect x="12" y="8" width="4" height="5" rx=".5"/>' },
  heikin: { label: 'Heikin Ashi', icon: '<path d="M6 3v14M14 5v12"/><rect x="4" y="6" width="4" height="7" rx="1.5"/><rect x="12" y="8" width="4" height="6" rx="1.5"/>' },
  bars: { label: 'Bars', icon: '<path d="M6 3v14M3 7h3M6 13h3M14 5v12M11 9h3M14 14h3"/>' },
  line: { label: 'Line', icon: '<path d="M2 14l5-5 4 3 7-8"/>' },
  area: { label: 'Area', icon: '<path d="M2 14l5-5 4 3 7-8v13H2z" fill="currentColor" fill-opacity=".15"/>' },
};
function heikin(c) {
  const out = []; let po, pc;
  for (const k of c) {
    const close = (k.open + k.high + k.low + k.close) / 4;
    const open = po == null ? (k.open + k.close) / 2 : (po + pc) / 2;
    out.push({ time: k.time, open, close, high: Math.max(k.high, open, close), low: Math.min(k.low, open, close) });
    po = open; pc = close;
  }
  return out;
}
function seriesData(c) {
  if (S.chartType === 'line' || S.chartType === 'area') return c.map(k => ({ time: k.time, value: k.close }));
  if (S.chartType === 'heikin') return heikin(c);
  return c;
}
// the forming candle glides to each new tick instead of snapping
const candleGlide = createCandleSmoother(b => { mainSeries?.update(seriesData([b])[0]); requestOverlay(); }, p => mainSeries?.priceToCoordinate(p));
function makeMainSeries() {
  candleGlide.reset();
  if (mainSeries) { chart.removeSeries(mainSeries); mainSeries = null; }
  const refPx = S.full.at(-1)?.close ?? S.tickers[S.symbol]?.price ?? 100;
  const dec = priceDecimals(S.symbol, refPx);
  const pf = { priceFormat: { type: 'price', precision: dec, minMove: +(10 ** -dec).toFixed(dec) }, priceLineStyle: 2 };
  const t = S.chartType, up = TV.on ? TV.up : UP, dn = TV.on ? TV.down : DN, mono = ink('#e6e6e6');
  if (t === 'line') mainSeries = chart.addSeries(LW.LineSeries, { ...pf, color: mono, lineWidth: 2 }, 0);
  else if (t === 'area') mainSeries = chart.addSeries(LW.AreaSeries, { ...pf, lineColor: mono, topColor: ink('rgba(230,230,230,.18)'), bottomColor: 'rgba(230,230,230,0)', lineWidth: 2 }, 0);
  else if (t === 'bars') mainSeries = chart.addSeries(LW.BarSeries, { ...pf, upColor: up, downColor: dn, thinBars: false }, 0);
  else mainSeries = chart.addSeries(LW.CandlestickSeries, {
    ...pf, upColor: t === 'hollow' ? 'rgba(0,0,0,0)' : up, downColor: dn,
    borderVisible: true, borderUpColor: up, borderDownColor: dn, wickUpColor: up, wickDownColor: dn,
  }, 0);
  markersApi = LW.createSeriesMarkers(mainSeries, S.markers);
  if (S.candles.length) mainSeries.setData(seriesData(S.candles));
  try { chart.panes()[0]?.moveTo?.(0); } catch {}
  updateTypeBtn();
}
function setChartType(t) { if (!CHART_TYPES[t]) throw new Error('Chart types: ' + Object.keys(CHART_TYPES).join(', ')); S.chartType = t; makeMainSeries(); buildIndicators(); enterChart(); save(); }
function updateTypeBtn() { $('#typeBtn').innerHTML = `<svg viewBox="0 0 20 20" width="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${CHART_TYPES[S.chartType].icon}</svg>`; }

// ---------------- coordinates ----------------
function paneRect() { const ps = chart.paneSize(0); return { x: 0, y: 0, w: ps.width, h: ps.height }; }
const tfSec = () => A.TF_SEC[S.tf] || 900;
function idxOfTime(t) {
  const c = S.candles; if (!c.length) return null;
  let lo = 0, hi = c.length - 1;
  if (t <= c[0].time) return (t - c[0].time) / tfSec();
  if (t >= c[hi].time) return hi + (t - c[hi].time) / tfSec();
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m].time <= t) lo = m; else hi = m; }
  return lo + (t - c[lo].time) / (c[hi].time - c[lo].time);
}
function tToX(t) { const l = idxOfTime(t); return l == null ? null : chart.timeScale().logicalToCoordinate(l); }
function xToT(x) {
  const l = chart.timeScale().coordinateToLogical(x); const c = S.candles;
  if (l == null || !c.length) return null;
  const i = Math.floor(l), f = l - i;
  if (i < 0) return Math.round(c[0].time + l * tfSec());
  if (i >= c.length - 1) return Math.round(c[c.length - 1].time + (l - (c.length - 1)) * tfSec());
  return Math.round(c[i].time + f * (c[i + 1].time - c[i].time));
}
const pToY = p => mainSeries.priceToCoordinate(p);
const yToP = y => mainSeries.coordinateToPrice(y);
function snapTime(t) {
  const c = S.candles; if (!c.length) return t;
  const l = Math.round(idxOfTime(t)); if (l >= 0 && l < c.length) return c[l].time;
  return c[c.length - 1].time + (l - (c.length - 1)) * tfSec();
}
function parseTime(v) {
  const c = S.candles; const last = c[c.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  if (v == null || v === 'last' || v === 'now') return last;
  if (typeof v === 'string' && /^bar:-?\d+$/.test(v)) v = +v.slice(4);
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) v = +v;
  if (typeof v === 'number') {
    if (v > 1e12) return Math.floor(v / 1000);
    if (v > 1e9) return Math.floor(v);
    const i = c.length - 1 + Math.round(v);
    if (i >= 0 && i < c.length) return c[i].time;
    return last + Math.round(v) * tfSec();
  }
  const d = Date.parse(v); if (!isNaN(d)) return Math.floor(d / 1000);
  throw new Error('Bad time: ' + v);
}
function parsePt(p) { return Array.isArray(p) ? { time: parseTime(p[0]), price: +p[1] } : { time: parseTime(p.time), price: +p.price }; }

// ---------------- data ----------------
let ws = null, loadGen = 0, lastLiveMsg = 0, livePollBusy = false;
function updateWatermark() {
  const wm = $('#watermark'); if (!wm) return;
  wm.textContent = `${disp(S.symbol)} · ${S.tf}`;
}
function setView() { S.candles = S.replay == null ? S.full : S.full.slice(0, S.replay + 1); }
// ---------------- chart loading ----------------
// Charts you have opened (or are about to open) stay in memory: switching back shows them at once, then only the missing candles are fetched.
const barCache = new Map(); // "SYMBOL|tf" -> { bars, offset, scale, matched, basis }
const cacheKey = (sym, tf) => sym + '|' + tf;
let shownKey = null; // which chart the candles in S.full belong to
function keepBars() {
  if (!shownKey || !S.full.length || S.noFeed) return;
  barCache.delete(shownKey); barCache.set(shownKey, { bars: S.full, mt5: S.mt5, offset: S.offset, scale: S.scale, matched: S.spotMatched, basis: S.basis });
  while (barCache.size > 30) barCache.delete(barCache.keys().next().value);
}
async function fetchBars(sym, tf) {
  const get = async u => { const r = await fetch(u); const j = await r.json(); if (!r.ok || j?.error) throw new Error(j?.error || 'Data error ' + r.status); return j; };
  const [b, bars] = await Promise.all([get('/api/basis?symbol=' + sym).catch(() => null), get(`/api/klines?symbol=${sym}&interval=${tf}&limit=1500`)]);
  if (!Array.isArray(bars) || !bars.length) throw new Error('No candles for ' + disp(sym));
  return { bars, mt5: !!b?.mt5, offset: b?.applied || 0, scale: b?.scale ?? 1, basis: b, matched: A.marketOf(sym).hours && b?.mode !== 'perp' };
}
const warming = new Map();
// Forex needs MetaTrader 5. When it is closed the chart says so and offers to open it; it starts again by itself.
function noFeed(why) {
  S.noFeed = why || null; document.body.classList.toggle('nofeed', !!why); document.body.classList.toggle('kept', !!why && S.full.length > 0);
  if (!why) return;
  S.broker = {}; // the last quote is history now
  const off = /not open/.test(why), line = /not connected/.test(why);
  put($('#noFeed b'), off ? 'MetaTrader 5 is closed' : line ? 'MetaTrader 5 has lost your broker' : 'Reconnecting to MetaTrader 5');
  put($('#noFeed p'), off ? 'Forex prices come from your broker. Open MetaTrader 5 and this chart starts by itself.' : line ? 'Check the connection in the bottom right corner of MetaTrader 5. This chart starts by itself when it is back.' : 'Kairo stopped getting prices and is trying again by itself.');
  const go = $('#noFeed button'); go.hidden = !off; go.disabled = false; put(go, 'Open MetaTrader 5'); $('#conn').classList.remove('live'); $('#conn').title = why;
}
$('#noFeed button').onclick = async e => {
  const go = e.currentTarget; go.disabled = true; put(go, 'Opening…');
  if (!await said('Could not open MetaTrader 5', post('/api/mt5/open'))) { go.disabled = false; put(go, 'Open MetaTrader 5'); return; }
  setTimeout(() => { if (S.noFeed) { go.disabled = false; put(go, 'Open MetaTrader 5'); } }, 45000);
};
function prefetch(sym, tf) { // quiet: used on hover and for the other open markets
  const k = cacheKey(sym, tf); if (barCache.has(k) || warming.has(k) || !A.TF_SEC[tf]) return warming.get(k);
  const p = fetchBars(sym, tf).then(d => { if (!barCache.has(k)) barCache.set(k, d); return d; }).catch(() => null).finally(() => warming.delete(k));
  warming.set(k, p); return p;
}
function enterChart() { const w = $('#chartWrap'); w.classList.remove('cold', 'enter'); void w.offsetWidth; w.classList.add('enter'); setTimeout(() => w.classList.remove('enter'), 320); }
function showBars(d, sym) {
  Object.assign(S, { mt5: d.mt5, offset: d.offset, scale: d.scale, spotMatched: d.matched, basis: d.basis || S.basis });
  S.full = d.bars; shownKey = cacheKey(sym, S.tf); if (S.noFeed) noFeed(null); setView();
  makeMainSeries(); buildIndicators();
  S.drawings = S.allDrawings[sym] ||= [];
  const un = undoBy[sym] ||= { undo: [], redo: [] }; S.undo = un.undo; S.redo = un.redo; updateUndoBtns(); // undo stays with its chart
  recompute(); applyView(); enterChart();
  connectLive(); updateQuote(); updateOrderBar(); renderLegend(); renderObjects(); renderWatch(); tkInfo(); VSC?.sync(); renderRead(); refreshRead();
}
async function loadData() {
  const gen = ++loadGen;
  const sym = S.symbol, tf = S.tf, key = cacheKey(sym, tf);
  if (shownKey !== key) keepBars();
  S.noOlder = false; S.loadingOlder = false; S.replay = null; stopReplayTimer();
  $('#replayBar').classList.remove('on'); $('#replayBtn').classList.remove('on'); $('#chartWrap').classList.remove('replay');
  lastPx = null; updateWatermark(); if (S.flow?.symbol !== sym) loadFlow();
  const hit = barCache.get(key);
  if (hit) { // already in memory: show it now, then fill in what happened since
    showBars(hit, sym);
    const b = await fetch('/api/basis?symbol=' + sym).then(r => r.json()).catch(() => null); if (gen !== loadGen) return;
    if (b && (Math.abs((b.applied || 0) - S.offset) >= 0.1 || (b.scale ?? 1) !== S.scale)) { barCache.delete(key); try { const d = await fetchBars(sym, tf); if (gen === loadGen) showBars(d, sym); } catch {} return; } // price match moved: take fresh candles
    await healGap(hit.bars.at(-1).time, true);
    warmOthers(gen); return;
  }
  // not in memory: let the old chart go, so its candles and prices never sit under the new name
  $('#chartWrap').classList.add('cold'); S.full = []; shownKey = null; S.hover = null; S.liveTick = null; setView(); requestOverlay(); updateQuote(); updateOrderBar(); renderLegend(); renderRead();
  if (S.noFeed) A.isFx(sym) ? noFeed(S.noFeed) : noFeed(null);
  for (let tries = 1; ; tries++) {
    try {
      const d = await (warming.get(key) || fetchBars(sym, tf)) || await fetchBars(sym, tf);
      if (gen !== loadGen) return;
      barCache.set(key, d); showBars(d, sym); break;
    } catch (e) {
      if (gen !== loadGen) return;
      if (A.isFx(sym)) { const m = await fetch('/api/mt5').then(r => r.json()).catch(() => null); if (gen !== loadGen) return; if (m && !m.ok && m.why !== 'starting') { noFeed(m.why); return; } }
      if (tries === 1) toast('Data is slow', `Trying again: ${String(e.message || e).slice(0, 120)}`);
      if (tries >= 6) { toast('Could not load this chart', 'Check the internet connection, then pick the market again.'); return; }
      await new Promise(r => setTimeout(r, Math.min(800 * tries, 4000))); if (gen !== loadGen) return;
    }
  }
  warmOthers(gen);
}
// when things are quiet, get the other markets ready on the timeframe each one was left on
let warmTimer = 0;
function warmOthers(gen) {
  clearTimeout(warmTimer);
  warmTimer = setTimeout(async () => { for (const s of S.watchlist) { if (gen !== loadGen || document.hidden) return; if (s !== S.symbol) { await prefetch(s, S.charts[s]?.tf || S.tf); await new Promise(r => setTimeout(r, 250)); } } }, 1500);
}
// pointing at a timeframe or a market gets it ready before the click
addEventListener('pointerover', e => {
  const t = e.target.closest?.('#tfs button, .vt, .vr[data-t=m], .wl'); if (!t) return;
  if (t.closest('#tfs')) { const tf = t.textContent.trim(); if (A.TF_SEC[tf] && tf !== S.tf) prefetch(S.symbol, tf); return; }
  const s = t.dataset.s || t.dataset.v; if (s && s !== S.symbol) prefetch(s, S.charts[s]?.tf || S.tf);
}, { passive: true });
// moves the chart to a place in one calm glide instead of a jump; touching the chart stops it
let glideId = 0, gliding = false;
const tScale = chart.timeScale(), rawRange = tScale.setVisibleLogicalRange.bind(tScale), rawFit = tScale.fitContent.bind(tScale);
tScale.setVisibleLogicalRange = r => { glideId++; gliding = false; rawRange(r); }; tScale.fitContent = () => { glideId++; gliding = false; rawFit(); }; // any direct move ends a glide
function glideTo(from, to, ms = 360) {
  const ts = chart.timeScale(), r = ts.getVisibleLogicalRange(), id = ++glideId, end = () => { if (id === glideId) { glideId++; gliding = false; rawRange({ from, to }); } };
  if (!r || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches || Math.abs(r.from - from) > 4 * Math.max(200, r.to - r.from)) return end(); // very far: a glide would only be a blur
  const t0 = performance.now(); gliding = true;
  const step = t => { if (id !== glideId) return; const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 4); if (k >= 1) return end(); rawRange({ from: r.from + (from - r.from) * e, to: r.to + (to - r.to) * e }); requestAnimationFrame(step); };
  requestAnimationFrame(step); setTimeout(end, ms + 120);
}
for (const ev of ['pointerdown', 'wheel']) $('#chartWrap').addEventListener(ev, () => { glideId++; gliding = false; }, { passive: true, capture: true });
// text labels follow the price at most 5x/s (numbers roll between updates)
let lblTimer = 0;
// The red ask line, as in MetaTrader: the candles are the bid price, you buy at this line.
let askPL = null, askOn = null;
function askLine() {
  const ask = S.mt5 && S.replay == null ? S.broker?.[S.symbol]?.ask : null;
  if (askPL && (askOn !== mainSeries || !(ask > 0))) { try { askOn.removePriceLine(askPL); } catch {} askPL = null; }
  if (!(ask > 0) || !mainSeries) return;
  if (askPL) askPL.applyOptions({ price: ask });
  else { askOn = mainSeries; askPL = mainSeries.createPriceLine({ price: ask, color: 'rgba(242,54,69,.7)', lineWidth: 1, lineStyle: 2, axisLabelVisible: false }); }
}
function liveLabels() {
  if (lblTimer) return;
  lblTimer = setTimeout(() => { lblTimer = 0; updateQuote(); updateOrderBar(); askLine(); tkInfo(); if (!S.hover) renderLegend(); }, S.mt5 ? 30 : 250); // broker prices: in step with the candle
}
function applyLiveBar(bar, closed) {
  if (S.spotMatched && A.spotClosedBar(bar.time, tfSec())) { $('#conn').title = 'Market closed'; return; }
  const c = S.full; const last = c[c.length - 1];
  if (last && bar.time === last.time) c[c.length - 1] = bar;
  else if (!last || bar.time > last.time) c.push(bar);
  else return;
  S.liveTick = bar.close;
  if (last && bar.time - last.time > tfSec() * 1.5 && !healing) healGap(last.time);
  if (S.replay != null) return;
  if (S.chartType === 'heikin') mainSeries.setData(seriesData(S.candles)); else if (TV.on || S.mt5) mainSeries.update(seriesData([bar])[0]); else candleGlide.push(bar); // TradingView jumps straight to each new price; the classic look glides
  liveLabels();
  requestOverlay();
  scheduleRecompute(closed);
}
// After sleep / lost connection: fetch the candles that were missed and merge them in place.
let healing = false, lastHeal = 0;
async function healGap(fromTime, now) {
  if (healing || (!now && Date.now() - lastHeal < 4000)) return;
  healing = true; lastHeal = Date.now();
  const sym = S.symbol, tf = S.tf, gen = loadGen;
  try {
    const need = Math.min(1500, Math.ceil((Date.now() / 1000 - fromTime) / tfSec()) + 5);
    const bars = await (await fetch(`/api/klines?symbol=${sym}&interval=${tf}&limit=${Math.max(20, need)}`)).json();
    if (gen !== loadGen || !Array.isArray(bars) || !bars.length) return;
    const map = new Map(S.full.map(c => [c.time, c])); for (const b of bars) map.set(b.time, b);
    const merged = [...map.values()].sort((a, b) => a.time - b.time);
    const r = chart.timeScale().getVisibleLogicalRange(); const added = merged.length - S.full.length;
    S.full = merged; setView(); candleGlide.reset(); mainSeries.setData(seriesData(S.candles));
    if (r && added > 0 && r.to >= S.candles.length - added - 5) chart.timeScale().setVisibleLogicalRange({ from: r.from + added, to: r.to + added }); // keep following the live edge
    recompute(); renderLegend(); updateQuote();
  } catch {} finally { healing = false; }
}
// Hole check: recent candles must be contiguous (except while spot gold is closed).
function findHole() {
  const c = S.full, step = tfSec(); if (c.length < 20 || step >= 86400) return null;
  for (let i = c.length - 1; i > Math.max(1, c.length - 120); i--) {
    const gap = c[i].time - c[i - 1].time; if (gap <= step * 1.01) continue;
    if (!S.spotMatched) return c[i - 1].time;
    for (let t = c[i - 1].time + step; t < c[i].time; t += step) if (!A.spotClosedBar(t, step)) return c[i - 1].time; // a real missing candle
  }
  return null;
}
setInterval(() => { if (document.hidden || S.replay != null || !S.full.length) return; const h = findHole(); if (h != null) healGap(h); }, 10000);
// wake-ups: laptop resume, network back, tab shown again -> check for missed data
let lastTickCheck = Date.now();
setInterval(() => { const gap = Date.now() - lastTickCheck; lastTickCheck = Date.now(); if (gap > 20000 && !document.hidden) wakeUp('sleep'); }, 5000); // timers jump after sleep
addEventListener('online', () => wakeUp('online'));
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - lastLiveMsg > 15000) wakeUp('visible'); });
function wakeUp(why) {
  const last = S.full.at(-1); if (last && marketStatus().open) healGap(last.time);
  if (Date.now() - lastLiveMsg > 8000) connectLive();
  refreshAllPanels();
}
async function refreshAllPanels() {
  const get = async u => { try { return await (await fetch(u)).json(); } catch { return null; } };
  const [paper, alerts, pb, notif] = await Promise.all([get('/api/paper'), get('/api/state'), get('/api/desk/playbook'), get('/api/notify')]);
  if (paper) { S.paper = paper; ovDirty++; renderPaper(); }
  if (alerts?.alerts) { S.alerts = alerts.alerts; renderAlerts(); }
  if (Array.isArray(pb)) S.playbook = pb;
  loadFlow(); loadBoard();
  if (notif?.list) { NOTIF.list = notif.list; NOTIF.prefs = notif.prefs; updateBadge(); }
  refreshConditions();
}
// Each trade nudges the forming candle (coalesced to ~10 updates/s; the glide smooths between them).
let tradeTimer = 0, tradeAcc = null;
function onTrade(price, qty, T, sym, tf, isBuy) {
  const step = tfSec(), last = S.full.at(-1); if (!last || !Number.isFinite(price)) return;
  const bucket = step <= 86400 ? Math.floor(T / 1000 / step) * step : last.time;
  if (bucket < last.time) return;
  const cur = tradeAcc && tradeAcc.time === bucket ? tradeAcc : bucket === last.time ? { ...last } : { time: bucket, open: price, high: price, low: price, close: price, volume: 0, buy: 0 };
  cur.close = price; cur.high = Math.max(cur.high, price); cur.low = Math.min(cur.low, price); cur.volume += qty; if (isBuy) cur.buy = (cur.buy || 0) + qty; tradeAcc = cur;
  if (tradeTimer) return;
  tradeTimer = setTimeout(() => { tradeTimer = 0; const b = tradeAcc; tradeAcc = null; if (b && S.symbol === sym && S.tf === tf) applyLiveBar(b, false); }, 160);
}
const watchMt5 = () => { if (S.mt5) fetch(`/api/mt5/watch?symbol=${S.symbol}&tf=${S.tf}`).catch(() => {}); };
setInterval(watchMt5, 10000);
addEventListener('visibilitychange', () => { if (!document.hidden) watchMt5(); }); // back on screen: candles move at once, not ten seconds later
addEventListener('focus', () => watchMt5());
function connectLive() {
  tradeAcc = null;
  if (ws) { ws.onclose = null; ws.onerror = null; try { ws.close(); } catch {} ws = null; }
  const sym = S.symbol, tf = S.tf, gen = loadGen;
  lastLiveMsg = Date.now();
  if (S.mt5) { watchMt5(); $('#conn').classList.add('live'); $('#conn').title = 'Live from your MetaTrader 5'; return; } // the server sends the broker's candles
  // candles + every trade: trades move the forming candle in real time, candle messages keep it exact
  ws = new WebSocket(`wss://fstream.binance.com/market/stream?streams=${sym.toLowerCase()}@kline_${tf}/${sym.toLowerCase()}@aggTrade`);
  ws.onopen = () => { if (gen === loadGen) { $('#conn').classList.add('live'); $('#conn').title = 'Live WebSocket feed'; } };
  ws.onclose = () => {
    if (gen !== loadGen) return;
    $('#conn').classList.remove('live');
    setTimeout(() => { if (S.symbol === sym && S.tf === tf && gen === loadGen) connectLive(); }, 2500);
  };
  ws.onerror = () => { try { ws?.close(); } catch {} };
  ws.onmessage = ev => {
    if (S.symbol !== sym || S.tf !== tf || gen !== loadGen) return;
    lastLiveMsg = Date.now();
    const msg = JSON.parse(ev.data); const d = msg.data || msg;
    const px = v => rDec(+v * (S.spotMatched ? S.scale || 1 : 1) - (S.spotMatched ? S.offset || 0 : 0), sym);
    if (d.e === 'aggTrade') { onTrade(px(d.p), +d.q, d.T, sym, tf, !d.m); return; }
    const k = d.k; if (!k) return;
    const bar = { time: Math.floor(k.t / 1000), open: px(k.o), high: px(k.h), low: px(k.l), close: px(k.c), volume: +k.v, buy: +k.V };
    tradeAcc = null; // the candle message is authoritative
    applyLiveBar(bar, k.x);
  };
}
// REST fallback if the browser WebSocket stalls silently while the market is open.
setInterval(async () => {
  if (document.hidden || livePollBusy || S.replay != null || !S.full.length) return;
  if (!marketStatus().open) return;
  if (Date.now() - lastLiveMsg < 6000) return;
  livePollBusy = true;
  const sym = S.symbol, tf = S.tf, gen = loadGen;
  try {
    const r = await fetch(`/api/klines?symbol=${sym}&interval=${tf}&limit=3`);
    const bars = await r.json();
    if (gen === loadGen && Array.isArray(bars)) for (const b of bars) applyLiveBar(b, false);
  } catch {} finally { livePollBusy = false; }
}, 4000);
let rcTimer = null, rcLast = 0;
function scheduleRecompute(now) { if (now || Date.now() - rcLast > 1500) { recompute(true); return; } clearTimeout(rcTimer); rcTimer = setTimeout(() => recompute(true), 1500); }
let olderAt = 0; // after a failed try, wait a moment before asking again
async function loadOlder() {
  if (S.loadingOlder || S.noOlder || !S.full.length || Date.now() < olderAt) return;
  S.loadingOlder = true; const gen = loadGen;
  try {
    const first = S.full[0].time;
    const r = await fetch(`/api/klines?symbol=${S.symbol}&interval=${S.tf}&limit=1000&endTime=${first * 1000 - 1}`);
    const got = await r.json(); if (gen !== loadGen) return; // switched meanwhile: these belong to another chart
    if (!Array.isArray(got)) { olderAt = Date.now() + 5000; return; }
    const older = got.filter(k => k.time < first);
    if (!older.length) { S.noOlder = true; return; }
    while (gliding || Date.now() - touching < 120) await new Promise(r => setTimeout(r, 40)); // do not shift the chart under a glide or a moving hand
    if (gen !== loadGen) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    S.full = older.concat(S.full); if (S.replay != null) S.replay += older.length; setView();
    mainSeries.setData(seriesData(S.candles));
    if (range) chart.timeScale().setVisibleLogicalRange({ from: range.from + older.length, to: range.to + older.length });
    recompute();
  } catch { olderAt = Date.now() + 5000; } finally { if (gen === loadGen) S.loadingOlder = false; }
}
chart.timeScale().subscribeVisibleLogicalRangeChange(r => { requestOverlay(); if (r && r.from < 250) loadOlder(); }); // early, so you never hit the edge

// ---------------- quote ----------------
let lastPx = null, flashTimer = null;
function currentPrice() {
  return S.full.at(-1)?.close ?? S.tickers[S.symbol]?.price ?? S.liveTick ?? null;
}
function updateQuote() {
  const c = S.full; const t24 = S.tickers[S.symbol];
  const p = c.at(-1)?.close ?? t24?.price; if (p == null) { put($('#px'), '—'); put($('#chg'), ''); lastPx = null; return; } // never another market's price
  const pxEl = $('#px');
  put($('#ql'), NICE[S.symbol] || disp(S.symbol));
  if (S.mt5) put(pxEl, fmt(p)); else tweenText(pxEl, fmt(p), 260); // broker ticks show at once, no rolling digits
  if (lastPx != null && p !== lastPx && S.mt5) { const up = p > lastPx; pxEl.classList.toggle('up', up); pxEl.classList.toggle('dn', !up); }
  else if (lastPx != null && p !== lastPx) {
    const up = p > lastPx;
    pxEl.classList.toggle('up', up); pxEl.classList.toggle('dn', !up);
    pxEl.classList.remove('flash-up', 'flash-dn');
    void pxEl.offsetWidth;
    pxEl.classList.add(up ? 'flash-up' : 'flash-dn');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => pxEl.classList.remove('flash-up', 'flash-dn'), 350);
  }
  lastPx = p;
  let ch, pct;
  if (t24?.open > 0) { ch = p - t24.open; pct = (ch / t24.open) * 100; }
  else if (c.length) {
    const dayStart = Math.floor(c[c.length - 1].time / 86400) * 86400;
    const open = (c.find(k => k.time >= dayStart) || c[0]).open;
    ch = p - open; pct = open > 0 ? (ch / open) * 100 : 0;
  }
  const chgEl = $('#chg');
  if (ch != null && Number.isFinite(pct)) {
    put(chgEl, `${ch >= 0 ? '+' : ''}${fmt(ch)} (${pctText(pct)})`);
    const cls = 'qc ' + (ch >= 0 ? 'bull' : 'bear'); if (chgEl.className !== cls) chgEl.className = cls;
  }
}
function updateOrderBar() {
  const bar = $('#tvOrderBar'); if (!bar) return;
  const open = marketStatus().open;
  bar.classList.toggle('closed', !open);
  const p = currentPrice();
  const q = ((S.mt5 || A.isFx(S.symbol)) && S.broker?.[S.symbol]) || (S.symbol.startsWith('XAU') && S.spotMatched && S.spot?.bid > 0 ? S.spot : null); // real bid and ask when there is one
  const bid = q ? q.bid : p;
  const ask = q ? q.ask : p;
  const sp = q ? q.ask - q.bid : null;
  put($('#tvBid'), fmt(bid)); put($('#tvAsk'), fmt(ask));
  put($('#tvSpread'), sp == null ? '—' : A.isFx(S.symbol) ? pipsText(S.symbol, sp) : fmt(sp, 2));
  if (!paneOn('trade')) return;
  put($('#tkSym'), disp(S.symbol)); put($('#tkPx'), fmt(p));
  put($('#tkSpread'), sp != null ? `spread ${A.isFx(S.symbol) ? pipsText(S.symbol, sp) : fmt(sp, 2)}` : (S.tickers[S.symbol]?.pct != null ? `${S.tickers[S.symbol].pct >= 0 ? '+' : ''}${S.tickers[S.symbol].pct.toFixed(2)}% today` : ''));
}
$('#tvSell')?.addEventListener('click', () => {
  showPanel('trade');
  document.querySelector('.tk-side [data-side="sell"]')?.click();
  $('#tkSl')?.focus();
});
$('#tvBuy')?.addEventListener('click', () => {
  showPanel('trade');
  document.querySelector('.tk-side [data-side="buy"]')?.click();
  $('#tkSl')?.focus();
});
const pipsText = (sym, d) => `${(d / A.pipOf(sym)).toFixed(1)} pips`;
const pill = html => morph($('#mkt'), html);
async function pollSpot() {
  const st = marketStatus(); const box = $('#mkt');
  box.classList.toggle('closed', !st.open);
  if (!st.open) {
    const at = new Date(st.opensAt * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    pill(`<span class="mk-dot"></span><span>Market closed</span><span class="mk-sep"></span><span class="mk-sub">Opens in <b>${dur(st.inSec)}</b></span>`);
    box.title = `${A.marketOf(S.symbol).name} is closed (${A.isFx(S.symbol) ? 'weekend' : 'weekend or the daily 17:00–18:00 New York break'}). Reopens ${at} your time.`;
    return;
  }
  const mine = S.mt5 || A.isFx(S.symbol) ? S.broker?.[S.symbol] : null; // the broker's own quote, for every market it has
  if (mine && S.noFeed) loadData(); // prices are back
  if (mine || A.isFx(S.symbol)) {
    const sp = mine ? (A.isFx(S.symbol) ? pipsText(S.symbol, mine.ask - mine.bid) : fmt(mine.ask - mine.bid, 2)) : null;
    pill(`<span class="mk-dot"></span><span>Market open</span><span class="mk-sep"></span><span class="mk-sub">${sp ? `Spread <b>${sp}</b>` : S.noFeed ? $('#noFeed b').textContent : S.mt5 ? 'MetaTrader 5' : 'Waiting for MetaTrader 5'}</span>`);
    box.title = mine ? `Your broker through MetaTrader 5: bid ${fmt(mine.bid)} / ask ${fmt(mine.ask)}` : 'Open MetaTrader 5 for live forex prices'; updateOrderBar(); return;
  }
  if (A.marketOf(S.symbol).key === 'NAS') { pill('<span class="mk-dot"></span><span>Market open</span><span class="mk-sep"></span><span class="mk-sub">Live</span>'); box.title = 'Real live QQQ trades, shown in Nasdaq-100 points'; updateOrderBar(); return; }
  if (!S.symbol.startsWith('XAU')) { pill(`<span class="mk-dot"></span><span>${S.mt5 ? 'Market open' : 'Live 24/7'}</span>`); box.title = S.mt5 ? 'Live from your broker through MetaTrader 5' : 'Binance USDT perpetual live stream'; updateOrderBar(); return; }
  try {
    const at = S.symbol, s = await (await fetch('/api/spot')).json(); if (!(s?.bid > 0) || at !== S.symbol) return;
    S.spot = s;
    pill(`<span class="mk-dot"></span><span>Market open</span><span class="mk-sep"></span><span class="mk-sub">Spread <b>${fmt(s.ask - s.bid, 2)}</b></span>`);
    box.title = `Swissquote spot XAU/USD bid ${s.bid} / ask ${s.ask}`;
    updateOrderBar();
  } catch {}
}
setInterval(pollSpot, 3000);
// market dot: one calm pulse every 6s instead of a nonstop animation (keeps the GPU idle)
setInterval(() => { if (document.hidden) return; const e = $('#mkt'); if (!e || e.classList.contains('closed') || !e.offsetParent) return; e.classList.remove('pulse'); void e.offsetWidth; e.classList.add('pulse'); }, 12000);

// ---------------- indicators ----------------
const IND_DEFS = {
  ema: { label: p => `EMA ${p.length}`, defaults: { length: 50 }, pane: false },
  sma: { label: p => `SMA ${p.length}`, defaults: { length: 20 }, pane: false },
  vwap: { label: () => 'VWAP', defaults: {}, pane: false },
  bb: { label: p => `BB ${p.length} ${p.mult}`, defaults: { length: 20, mult: 2 }, pane: false },
  volume: { label: () => 'Volume', defaults: {}, pane: false },
  rsi: { label: p => `RSI ${p.length}`, defaults: { length: 14 }, pane: true },
  macd: { label: () => 'MACD 12 26 9', defaults: {}, pane: true },
  delta: { label: () => 'Delta (buy minus sell)', defaults: {}, pane: true },
  atr: { label: p => `ATR ${p.length}`, defaults: { length: 14 }, pane: true },
};
const LINE_COLORS = ['#d8b65e', '#9aa7ff', '#e6e6e6', '#7fd1e0', '#d79ad8', '#a0a0a0'];
const lineOpts = (color, extra = {}) => ({ color: ink(color), lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, ...extra });
function toLine(values) { const c = S.candles; const out = []; for (let i = 0; i < c.length; i++) if (values[i] != null) out.push({ time: c[i].time, value: values[i] }); return out; }
function buildIndicators() {
  requestOverlay();
  for (const s of indSeries) for (const x of s.series) chart.removeSeries(x);
  for (const x of scriptSeries) { try { chart.removeSeries(x); } catch {} } // their panes are rebuilt below
  scriptSeries = []; indSeries = [];
  while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
  let pane = 1, ci = 0;
  for (const ind of S.indicators) {
    const def = IND_DEFS[ind.name]; if (!def) continue;
    ind.params = { ...def.defaults, ...ind.params };
    const color = ind.color || LINE_COLORS[ci++ % LINE_COLORS.length]; ind.color = color;
    const rec = { id: ind.id, ind, series: [], pane: def.pane ? pane++ : 0 };
    const add = (type, o) => { const s = chart.addSeries(type, o, rec.pane); rec.series.push(s); return s; };
    if (['ema', 'sma', 'vwap'].includes(ind.name)) add(LW.LineSeries, lineOpts(color));
    if (ind.name === 'bb') { add(LW.LineSeries, lineOpts(color, { lineWidth: 1 })); add(LW.LineSeries, lineOpts(color, { lineWidth: 1, lineStyle: 2, lastValueVisible: false })); add(LW.LineSeries, lineOpts(color, { lineWidth: 1 })); }
    if (ind.name === 'volume') { const s = add(LW.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }); s.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } }); }
    if (ind.name === 'rsi') { const s = add(LW.LineSeries, lineOpts(color || '#d8d8d8')); s.createPriceLine({ price: 70, color: '#333', lineStyle: 2, lineWidth: 1, axisLabelVisible: false }); s.createPriceLine({ price: 50, color: '#222', lineStyle: 3, lineWidth: 1, axisLabelVisible: false }); s.createPriceLine({ price: 30, color: '#333', lineStyle: 2, lineWidth: 1, axisLabelVisible: false }); }
    if (ind.name === 'macd') { add(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }); add(LW.LineSeries, lineOpts('#e6e6e6', { lineWidth: 1 })); add(LW.LineSeries, lineOpts('#d8b65e', { lineWidth: 1 })); }
    if (ind.name === 'delta') add(LW.HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false });
    if (ind.name === 'atr') add(LW.LineSeries, lineOpts('#bdbdbd'));
    indSeries.push(rec);
  }
  const panes = chart.panes();
  for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(0.28);
  if (panes[0]) panes[0].setStretchFactor(1);
  fillIndicators(); renderLegend();
  refreshScripts(true);
}

// ---------------- custom indicator scripts (sandboxed worker) ----------------
let scriptSeries = []; let scriptMarkers = [];
function runScriptCode(code, candles, limit = candles.length > 3000 ? 8000 : 2000) {
  return new Promise(resolve => {
    const w = new Worker('/lib/script-worker.js');
    const t = setTimeout(() => { w.terminate(); resolve({ ok: false, error: `Timed out (over ${limit / 1000} seconds)` }); }, limit);
    w.onmessage = e => { clearTimeout(t); w.terminate(); resolve(e.data); };
    w.onerror = e => { clearTimeout(t); w.terminate(); resolve({ ok: false, error: e.message || 'Script error' }); };
    w.postMessage({ code, candles });
  });
}
let scriptsBusy = false, scriptsAgain = false, scriptsLast = 0;
async function refreshScripts(force) {
  if (scriptsBusy) { if (force) scriptsAgain = true; return; }
  if (!force && Date.now() - scriptsLast < 5000) return;
  const on = (S.scripts || []).filter(x => x.enabled !== false);
  if (!on.length && !scriptSeries.length && !scriptMarkers.length) return;
  scriptsBusy = true; scriptsLast = Date.now(); const gen = loadGen, c = S.candles;
  try {
    const done = [];
    if (c.length) for (const sc of on) { const r = await runScriptCode(sc.code, c); sc.lastError = r.ok ? null : r.error; if (r.ok) done.push(r); }
    if (gen !== loadGen) { scriptsAgain = true; return; } // the chart changed meanwhile: these belong to the old one
    const plots = done.flatMap((r, ri) => r.plots.map((p, i) => ({ ...p, ri, col: p.color || ['#d8b65e', '#9aa7ff', '#7fd1e0', '#d79ad8'][i % 4] })));
    const shape = plots.map(p => [p.ri, p.pane, p.style, p.col, p.width].join()).join('|') + '#' + indSeries.length;
    const data = p => { const o = []; p.values.forEach((v, j) => { if (v != null && c[j]) o.push({ time: c[j].time, value: v }); }); return o; };
    if (shape === scriptSeries.shape && scriptSeries.length === plots.length) plots.forEach((p, i) => scriptSeries[i].setData(data(p))); // same lines: only new values, no blinking
    else {
      for (const x of scriptSeries) { try { chart.removeSeries(x); } catch {} }
      scriptSeries = []; let pane = chart.panes().length; const paneOf = {};
      for (const p of plots) {
        const target = p.pane === 'below' ? (paneOf[p.ri] ??= pane++) : 0;
        const ser = p.style === 'histogram' ? chart.addSeries(LW.HistogramSeries, { color: p.col, priceLineVisible: false, lastValueVisible: false }, target)
          : chart.addSeries(LW.LineSeries, { color: p.col, lineWidth: p.width, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, title: '' }, target);
        ser.setData(data(p)); scriptSeries.push(ser);
      }
      scriptSeries.shape = shape;
      const panes = chart.panes(); for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(0.28);
    }
    scriptMarkers = done.flatMap(r => r.markers.filter(m => c[m.i]).map(m => ({ time: c[m.i].time, position: m.dir === 'down' ? 'aboveBar' : 'belowBar', shape: m.dir === 'down' ? 'arrowDown' : 'arrowUp', color: m.color || (m.dir === 'down' ? '#f23645' : '#089981'), text: m.text })));
    showMarkers();
  } finally { scriptsBusy = false; if (scriptsAgain) { scriptsAgain = false; refreshScripts(true); } }
}
const showMarkers = () => markersApi?.setMarkers([...S.markers, ...scriptMarkers].sort((p, q) => p.time - q.time)); // the AI's marks and script marks together
function fillIndicators() {
  const c = S.candles; if (!c.length) return;
  const closes = c.map(k => k.close);
  for (const { ind, series } of indSeries) {
    const p = ind.params;
    if (ind.name === 'ema') series[0].setData(toLine(A.ema(closes, p.length)));
    if (ind.name === 'sma') series[0].setData(toLine(A.sma(closes, p.length)));
    if (ind.name === 'vwap') series[0].setData(toLine(A.vwap(c)));
    if (ind.name === 'bb') { const b = A.bollinger(closes, p.length, p.mult); series[0].setData(toLine(b.up)); series[1].setData(toLine(b.mid)); series[2].setData(toLine(b.lo)); }
    if (ind.name === 'volume') series[0].setData(c.map(k => ({ time: k.time, value: k.volume, color: k.close >= k.open ? 'rgba(8,153,129,.35)' : 'rgba(242,54,69,.35)' })));
    if (ind.name === 'rsi') series[0].setData(toLine(A.rsi(closes, p.length)));
    if (ind.name === 'macd') { const m = A.macd(closes); series[0].setData(toLine(m.hist).map(d => ({ ...d, color: d.value >= 0 ? 'rgba(111,214,173,.5)' : 'rgba(238,128,128,.5)' }))); series[1].setData(toLine(m.line)); series[2].setData(toLine(m.signal)); }
    if (ind.name === 'delta') series[0].setData(c.filter(k => k.buy != null).map(k => { const v = 2 * k.buy - k.volume; return { time: k.time, value: v, color: v >= 0 ? 'rgba(34,171,148,.6)' : 'rgba(242,54,69,.6)' }; }));
    if (ind.name === 'atr') series[0].setData(toLine(A.atr(c, p.length)));
  }
}

// ---------------- SMC computation ----------------
let touching = 0; // a finger or mouse is moving the chart: calculations wait until it stops
for (const ev of ['pointerdown', 'wheel']) addEventListener(ev, e => { if (e.target.closest?.('#chartWrap')) touching = Date.now(); }, { passive: true, capture: true });
addEventListener('pointermove', e => { if (e.buttons && touching) touching = Date.now(); }, { passive: true, capture: true });
function recompute(live) {
  if (live === true && Date.now() - touching < 350) { clearTimeout(rcTimer); rcTimer = setTimeout(() => recompute(true), 400); return; }
  rcLast = Date.now();
  const c = S.candles; if (c.length < 30) return;
  fillIndicators(); refreshScripts();
  if (live === true && S.ov && !SMC_ITEMS.some(([k]) => S.smc[k])) { S.ov.old = true; renderAnalysis(); return; } // no overlay is shown: nothing to redraw
  const st = A.structure(c, S.smc.swingLen || 5);
  S.ov = { st, fvg: A.fvgs(c, 0.15), sweeps: A.sweeps(c, st.swings), eq: A.equalLevels(c, st.swings), pd: A.premiumDiscount(c, st.swings), levels: A.keyLevels(c), sessions: A.sessions(c, tfSec()), _n: ++ovCount };
  requestOverlay();
  renderAnalysis();
}

// ---------------- overlay rendering ----------------
const cv = $('#overlay'); const ctx = cv.getContext('2d'); inkContext(ctx);
function resizeOverlay() {
  const r = $('#chart').getBoundingClientRect(); const d = devicePixelRatio || 1; // same box as the candles, also while an edge is dragged
  if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; }
}
const rgba = (hex, a) => { if (!hex.startsWith('#')) return hex; const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function label(text, x, y, color, opt = {}) {
  ctx.font = `${opt.bold ? 600 : 500} ${opt.size || 10.5}px ${UI_FONT}`;
  const w = ctx.measureText(text).width;
  if (opt.bg) {
    const pad = 5, h = (opt.size || 10.5) + 7;
    const bx = opt.align === 'right' ? x - w - pad * 2 : opt.align === 'center' ? x - w / 2 - pad : x;
    ctx.fillStyle = opt.bg; ctx.beginPath(); ctx.roundRect(bx, y - h / 2, w + pad * 2, h, 4); ctx.fill();
    ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + pad, y + 0.5); return;
  }
  ctx.fillStyle = color; ctx.textBaseline = 'middle';
  ctx.fillText(text, opt.align === 'right' ? x - w : opt.align === 'center' ? x - w / 2 : x, y);
}
function line(x1, y1, x2, y2, color, w = 1, dash = []) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]); }
const DASH = { solid: [], dashed: [6, 4], dotted: [1.5, 3] };

function drawSMC(R) {
  const o = S.ov, sm = S.smc; if (!o) return;
  const c = S.candles; const right = R.w;
  const vis = chart.timeScale().getVisibleLogicalRange(); if (!vis) return;
  const fromT = c[Math.max(0, Math.floor(vis.from))]?.time ?? 0;
  const px = c[c.length - 1].close;
  const nearPx = (arr, n) => arr.sort((p, q) => Math.abs((p.top + p.bottom) / 2 - px) - Math.abs((q.top + q.bottom) / 2 - px)).slice(0, n);
  if (sm.sessions) for (const s of o.sessions) {
    if (s.end < fromT) continue;
    const x1 = tToX(s.start), x2 = tToX(Math.min(s.end, c[c.length - 1].time + tfSec())), y1 = pToY(s.high), y2 = pToY(s.low);
    if ([x1, x2, y1, y2].some(v => v == null)) continue;
    const col = s.name === 'Asia' ? '#9aa7ff' : s.name === 'London' ? '#d8b65e' : '#7fd1e0';
    ctx.fillStyle = rgba(col, 0.035); ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    ctx.strokeStyle = rgba(col, 0.25); ctx.lineWidth = 1; ctx.strokeRect(x1 + .5, y1 + .5, x2 - x1, y2 - y1);
    label(s.name, x1 + 4, y1 - 7, rgba(col, 0.7), { size: 9.5 });
  }
  if (sm.pd && o.pd) {
    const x = tToX(o.pd.fromTime); const yT = pToY(o.pd.top), yB = pToY(o.pd.bottom), yE = pToY(o.pd.eq);
    if (x != null && yT != null && yB != null) {
      const band = (yB - yT) * 0.25;
      ctx.fillStyle = rgba(COL.bear, 0.05); ctx.fillRect(x, yT, right - x, band);
      ctx.fillStyle = rgba(COL.bull, 0.05); ctx.fillRect(x, yB - band, right - x, band);
      line(x, yE, right, yE, '#444', 1, DASH.dashed);
      label('Premium', right - 8, yT + 9, rgba(COL.bear, .7), { align: 'right', size: 9.5 });
      label('Equilibrium', right - 8, yE - 8, '#777', { align: 'right', size: 9.5 });
      label('Discount', right - 8, yB - 9, rgba(COL.bull, .7), { align: 'right', size: 9.5 });
    }
  }
  if (sm.fvg) for (const g of nearPx(o.fvg.filter(g => !g.filled && g.time >= fromT - 300 * tfSec()), 4)) {
    const x1 = tToX(g.time), y1 = pToY(g.top), y2 = pToY(g.bottom); if (x1 == null || y1 == null || y2 == null) continue;
    const col = g.dir === 'bull' ? COL.bull : COL.bear;
    ctx.fillStyle = rgba(col, 0.065); ctx.fillRect(x1, y1, right - x1, y2 - y1);
    label('FVG', right - 6, (y1 + y2) / 2, rgba(col, .75), { align: 'right', size: 9 });
  }
  if (sm.ob) for (const b of nearPx(o.st.obs.filter(b => !b.mitigated && b.time >= fromT - 400 * tfSec()), 4)) {
    const x1 = tToX(b.time), y1 = pToY(b.top), y2 = pToY(b.bottom); if (x1 == null || y1 == null || y2 == null) continue;
    const col = b.dir === 'bull' ? COL.bull : COL.bear;
    ctx.fillStyle = rgba(col, 0.16); ctx.fillRect(x1, y1, right - x1, y2 - y1);
    line(x1, y1, right, y1, rgba(col, .45)); line(x1, y2, right, y2, rgba(col, .45));
    label(b.dir === 'bull' ? 'Bull OB' : 'Bear OB', x1 + 5, (y1 + y2) / 2, rgba(col, .95), { size: 9.5, bold: true });
  }
  if (sm.structure) for (const e of o.st.events.slice(-24)) {
    if (e.time < fromT) continue;
    const x1 = tToX(e.fromTime), x2 = tToX(e.time), y = pToY(e.level); if (x1 == null || x2 == null || y == null) continue;
    const col = e.dir === 'bull' ? COL.bull : COL.bear;
    line(x1, y, x2, y, rgba(col, .8), 1, e.type === 'CHoCH' ? DASH.dashed : []);
    label(e.type, (x1 + x2) / 2, y + (e.dir === 'bull' ? -8 : 8), col, { align: 'center', size: 9.5, bold: true });
  }
  if (sm.swings) for (const s of o.st.swings) {
    if (s.time < fromT) continue;
    const x = tToX(s.time), y = pToY(s.price); if (x == null || y == null) continue;
    label(s.label, x, y + (s.type === 'high' ? -10 : 10), s.label === 'HH' || s.label === 'HL' ? '#bdbdbd' : '#8a8a8a', { align: 'center', size: 9.5 });
  }
  if (sm.sweeps) for (const s of o.sweeps.slice(-15)) {
    if (s.time < fromT) continue;
    const x1 = tToX(s.fromTime), x2 = tToX(s.time), y = pToY(s.level); if (x1 == null || x2 == null || y == null) continue;
    const col = s.dir === 'bull' ? COL.bull : COL.bear;
    line(x1, y, x2, y, rgba(col, .6), 1, DASH.dotted);
    ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x2 - 4, y - 4); ctx.lineTo(x2 + 4, y + 4); ctx.moveTo(x2 + 4, y - 4); ctx.lineTo(x2 - 4, y + 4); ctx.stroke();
    label('sweep', x2 + 7, y, rgba(col, .8), { size: 9 });
  }
  if (sm.eq) for (const e of o.eq.filter(q => !q.taken).slice(-6)) {
    const x1 = tToX(e.fromTime), y = pToY(e.price); if (x1 == null || y == null) continue;
    line(x1, y, right, y, '#9a9a9a', 1, DASH.dotted); tag(e.type === 'EQH' ? 'Equal highs' : 'Equal lows', y, '#aaa', 1);
  }
  if (sm.levels && o.levels) {
    const L = o.levels;
    for (const [name, p, t] of [['PDH', L.pdh, L.pdStart], ['PDL', L.pdl, L.pdStart], ['PWH', L.pwh, L.pwStart], ['PWL', L.pwl, L.pwStart]]) {
      if (p == null) continue; const y = pToY(p); if (y == null) continue;
      line(Math.max(0, tToX(t) ?? 0), y, right, y, name.startsWith('PW') ? '#5a5a5a' : '#6d6d6d', 1, DASH.dashed);
      tag({ PDH: 'Yesterday high', PDL: 'Yesterday low', PWH: 'Last week high', PWL: 'Last week low' }[name], y, '#9a9a9a', 1);
    }
  }
}

const ptXY = p => ({ x: tToX(p.time), y: pToY(p.price) });
function arrowHead(b, ang, col, size = 10) { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - size * Math.cos(ang - .4), b.y - size * Math.sin(ang - .4)); ctx.lineTo(b.x - size * Math.cos(ang + .4), b.y - size * Math.sin(ang + .4)); ctx.fill(); }
const clip = (t, n) => t.length > n ? t.slice(0, n).replace(/[\s,;:=·-]+\S*$/, '') + '…' : t; // chart labels stay short; the full text is in the Object tree
function drawShape(d, sel, preview) {
  const def = TV.on && d.by !== 'claude' ? DEF[d.type] : null;
  const col = d.color || (d.by === 'claude' ? COL.gold : def?.c || (TV.on ? TV.blue : '#e6e6e6'));
  const w = d.width || def?.w || 1.5; const dash = DASH[d.style || def?.s || 'solid'] || [];
  const R = paneRect(); const pts = d.points.map(ptXY);
  if (pts.some(p => p.x == null || p.y == null) && !['hline', 'vline'].includes(d.type)) return;
  ctx.globalAlpha = preview ? 0.65 : 1;
  const pill = (text, x, y, color, opt = {}) => label(text, x, y, color, { bg: 'rgba(8,8,8,0.88)', ...opt });
  const ext = (a, b, both) => {
    const dx = b.x - a.x, dy = b.y - a.y; if (Math.abs(dx) < 1e-6) return [a, b];
    const k = dy / dx; const end = { x: dx > 0 ? R.w : 0 }; end.y = a.y + k * (end.x - a.x);
    if (!both) return [a, end];
    const st = { x: dx > 0 ? 0 : R.w }; st.y = a.y + k * (st.x - a.x); return [st, end];
  };
  const active = sel || preview || S.hoverId === d.id;
  if (!tvShape(d, pts, { ctx, R, col, w, dash, active, label, line, arrowHead, rgba, pToY, fmt, bars: (a, b) => Math.round(Math.abs(idxOfTime(b) - idxOfTime(a))), last: S.candles.at(-1)?.close, tick: 10 ** -priceDecimals(S.symbol, S.candles.at(-1)?.close ?? 1), pips: A.isFx(S.symbol) ? v => `${(v / A.pipOf(S.symbol)).toFixed(1)} pips` : null })) switch (d.type) {
    case 'hline': {
      const y = pToY(d.points[0].price); if (y == null || y < -20 || y > R.h + 20) break;
      line(0, y, R.w, y, rgba(col, 0.72), Math.min(w, 1.4), dash);
      const txt = (d.text ? clip(d.text, 26) + '  ' : '') + fmt(d.points[0].price);
      tag(txt, y, col, 3);
      break;
    }
    case 'vline': {
      const x = tToX(d.points[0].time); if (x == null) break;
      line(x, 0, x, R.h, rgba(col, 0.65), Math.min(w, 1.2), dash);
      if (d.text) pill(d.text, x + 6, 16, col, { size: 9.5, bold: true });
      break;
    }
    case 'trend': case 'ray': case 'extended': {
      let [a, b] = pts;
      if (d.type === 'ray' || d.extend === 'right') b = ext(a, b)[1];
      if (d.type === 'extended' || d.extend === 'both') [a, b] = ext(pts[0], pts[1], true);
      line(a.x, a.y, b.x, b.y, col, w, dash);
      if (d.text) pill(d.text, (pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2 - 12, col, { align: 'center', size: 10, bold: true });
      break;
    }
    case 'arrow': {
      const [a, b] = pts; line(a.x, a.y, b.x, b.y, col, w, dash);
      arrowHead(b, Math.atan2(b.y - a.y, b.x - a.x), col);
      if (d.text) pill(d.text, a.x, a.y - 12, col, { align: 'center', size: 10, bold: true });
      break;
    }
    case 'path': {
      ctx.strokeStyle = rgba(col, 0.88); ctx.lineWidth = Math.max(1.4, w); ctx.setLineDash(dash.length ? dash : [5, 4]);
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke(); ctx.setLineDash([]);
      // Subtle waypoint dots for a clean editorial projection line
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.fillStyle = '#070707'; ctx.strokeStyle = col; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(pts[i].x, pts[i].y, i === 0 ? 3.5 : 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      const b = pts[pts.length - 1], a = pts[pts.length - 2] || b;
      arrowHead(b, Math.atan2(b.y - a.y, b.x - a.x), col, 9);
      if (d.text) pill(d.text, Math.min(R.w - 14, b.x + 10), Math.min(R.h - 14, Math.max(14, b.y)), col, { size: 10, bold: true });
      break;
    }
    case 'rect': {
      const [a, b] = pts;
      const x1 = Math.min(a.x, d.extend === 'right' ? R.w : b.x);
      const x2 = d.extend === 'right' ? R.w : Math.max(a.x, b.x);
      const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
      const rw = Math.max(1, x2 - x1), rh = Math.max(1, y2 - y1);
      ctx.fillStyle = d.fill || rgba(col, 0.09);
      ctx.beginPath(); ctx.roundRect(x1, y1, rw, rh, 4); ctx.fill();
      ctx.strokeStyle = rgba(col, 0.48); ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.roundRect(x1 + 0.5, y1 + 0.5, Math.max(0, rw - 1), Math.max(0, rh - 1), 4); ctx.stroke(); ctx.setLineDash([]);
      if (d.text) {
        // Clamp label inside visible chart even if the zone starts off the left edge
        const lx = Math.max(10, Math.min(x1 + 8, R.w - 200));
        const ly = rh >= 26 ? y1 + rh / 2 : y1 - 11;
        pill(clip(d.text, 30), lx, ly, col, { size: 10.5, bold: true, bg: 'rgba(9,9,9,0.88)' });
      }
      break;
    }
    case 'fib': {
      const [a, b] = pts; const levels = d.levels || [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1];
      const x1 = Math.max(0, Math.min(a.x, b.x)), x2 = d.extend === 'right' ? R.w : Math.max(a.x, b.x);
      const pa = d.points[0].price, pb = d.points[1].price;
      for (const L of levels) {
        const p = pb + (pa - pb) * L; const y = pToY(p); if (y == null) continue;
        const key = L === 0.618 || L === 0.705 || L === 0.5;
        line(x1, y, x2, y, rgba(col, key ? 0.9 : 0.42), 1);
        pill(`${L}  ${fmt(p)}`, x1 + 6, y - 9, rgba(col, key ? 1 : 0.72), { size: 9.5, bg: 'rgba(8,8,8,0.75)' });
      }
      const y618 = pToY(pb + (pa - pb) * 0.618), y786 = pToY(pb + (pa - pb) * 0.786);
      if (y618 != null && y786 != null) { ctx.fillStyle = rgba(COL.gold, 0.08); ctx.fillRect(x1, y618, x2 - x1, y786 - y618); }
      line(a.x, a.y, b.x, b.y, 'rgba(230,230,230,.22)', 1, DASH.dashed);
      break;
    }
    case 'long': case 'short': {
      const [e, tp, sl] = d.points; const x1 = tToX(e.time), x2 = tToX(tp.time);
      const ye = pToY(e.price), yt = pToY(tp.price), ys = pToY(sl.price); if ([x1, x2, ye, yt, ys].some(v => v == null)) break;
      const bw = Math.max(12, x2 - x1);
      // Clean translucent reward & risk bands with subtle borders
      const tTop = Math.min(yt, ye), tH = Math.abs(ye - yt);
      const sTop = Math.min(ye, ys), sH = Math.abs(ys - ye);
      ctx.fillStyle = rgba(COL.bull, 0.08); ctx.fillRect(x1, tTop, bw, tH);
      ctx.strokeStyle = rgba(COL.bull, 0.28); ctx.lineWidth = 1; ctx.strokeRect(x1 + 0.5, tTop + 0.5, bw - 1, Math.max(0, tH - 1));
      ctx.fillStyle = rgba(COL.bear, 0.08); ctx.fillRect(x1, sTop, bw, sH);
      ctx.strokeStyle = rgba(COL.bear, 0.28); ctx.lineWidth = 1; ctx.strokeRect(x1 + 0.5, sTop + 0.5, bw - 1, Math.max(0, sH - 1));
      line(x1, ye, x1 + bw, ye, '#e6e6e6', 1.2);
      const risk = Math.abs(e.price - sl.price), rew = Math.abs(tp.price - e.price);
      const rr = (rew / (risk || 1)).toFixed(2);
      const rx = Math.min(R.w - 10, x1 + bw + 6);
      const align = rx + 120 > R.w ? 'right' : 'left';
      const lx = align === 'right' ? x1 + bw - 6 : rx;
      pill(`Target ${fmt(tp.price)}  ${(+rr).toFixed(1)}R`, lx, yt, COL.bull, { align, size: 9.5, bold: true, bg: 'rgba(8,8,8,0.92)' });
      pill(`Stop ${fmt(sl.price)}`, lx, ys, COL.bear, { align, size: 9.5, bold: true, bg: 'rgba(8,8,8,0.92)' });
      pill(`${d.type === 'long' ? 'Buy' : 'Sell'} ${fmt(e.price)}${d.text ? '  ' + clip(d.text, 24) : ''}`, x1 + 6, ye, '#f0f0f0', { size: 9.5, bold: true, bg: 'rgba(14,14,14,0.95)' });
      break;
    }
    case 'measure': {
      const [a, b] = pts; const dp = d.points[1].price - d.points[0].price; const up = dp >= 0; const c2 = up ? COL.bull : COL.bear;
      ctx.fillStyle = rgba(c2, 0.1); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      line(a.x, a.y, b.x, b.y, c2, 1, DASH.dashed);
      const bars = Math.round(Math.abs(idxOfTime(d.points[1].time) - idxOfTime(d.points[0].time)));
      label(`${up ? '+' : ''}${fmt(dp)} (${((dp / d.points[0].price) * 100).toFixed(2)}%) · ${bars} bars`, (a.x + b.x) / 2, b.y + (up ? -14 : 14), '#fff', { align: 'center', size: 10, bold: true, bg: rgba(c2, 0.85) });
      break;
    }
    case 'text': { const p = pts[0]; pill(d.text || 'Text', p.x, p.y, col, { size: d.size || 10.5, bold: true, bg: d.bg || 'rgba(10,10,10,0.9)' }); break; }
    case 'marker': {
      const p = pts[0]; const up = d.dir !== 'down'; ctx.fillStyle = col; ctx.beginPath();
      if (up) { ctx.moveTo(p.x, p.y + 6); ctx.lineTo(p.x - 6, p.y + 16); ctx.lineTo(p.x + 6, p.y + 16); } else { ctx.moveTo(p.x, p.y - 6); ctx.lineTo(p.x - 6, p.y - 16); ctx.lineTo(p.x + 6, p.y - 16); }
      ctx.fill(); if (d.text) pill(d.text, p.x, up ? p.y + 28 : p.y - 28, col, { align: 'center', size: 10, bold: true });
      break;
    }
    case 'circle': {
      const [a, b] = pts; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.beginPath();
      ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2 || 1, Math.abs(b.y - a.y) / 2 || 1, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      if (d.text) pill(d.text, b.x + 6, a.y, col, { size: 10, bold: true });
      break;
    }
  }
  ctx.globalAlpha = 1;
  if (active && !preview && d.type !== 'brush') tvHandles(ctx, handles(d), col);
}
function handles(d) {
  const R = paneRect();
  if (d.type === 'hline') { const y = pToY(d.points[0].price); return y == null ? [] : [{ x: R.w / 2, y, i: 0 }]; }
  if (d.type === 'vline') { const x = tToX(d.points[0].time); return x == null ? [] : [{ x, y: R.h / 2, i: 0 }]; }
  if (TV.on && (d.type === 'long' || d.type === 'short')) { // as TradingView: squares for target and stop, a dot for the entry, one for the width
    const x1 = tToX(d.points[0].time), x2 = tToX(d.points[1].time), [ye, yt, ys] = d.points.map(q => pToY(q.price));
    return [x1, x2, ye, yt, ys].some(v => v == null) ? [] : [{ x: x1, y: ye, i: 0 }, { x: x1, y: yt, i: 1, sq: true }, { x: x1, y: ys, i: 2, sq: true }, { x: Math.max(x1 + 40, x2), y: ye, i: 3, sq: true }];
  }
  return d.points.map((p, i) => ({ ...ptXY(p), i })).filter(p => d.type !== 'brush' || !p.i || p.i === d.points.length - 1).filter(p => p.x != null && p.y != null);
}
// Spot market status (gold): closed weekends and the daily 17:00-18:00 New York break.
function marketStatus() {
  const fx = A.isFx(S.symbol), shut = t => A.closedAt(S.symbol, t);
  if (!fx && !S.spotMatched) return { open: true };
  const now = Date.now() / 1000;
  if (!shut(now)) return { open: true };
  let t = Math.ceil(now / 3600) * 3600; for (let i = 0; i < 80 && shut(t); i++) t += 3600;
  return { open: false, opensAt: t, inSec: t - now };
}
const dur = s => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
function drawCountdown(R) {
  const c = S.candles; if (!c.length || S.replay != null) return;
  const last = c[c.length - 1]; const y = pToY(last.close); if (y == null || y < 0 || y > R.h) return;
  const xLast = tToX(last.time); if (xLast != null && xLast < -40) return;
  const left = Math.max(0, last.time + tfSec() - Date.now() / 1000);
  const h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), s = Math.floor(left % 60);
  const open = marketStatus().open;
  const txt = !open ? 'Closed' : (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
  const sw = chart.priceScale('right').width();
  const py = Math.min(R.h - 17, Math.max(2, y + 10));
  ctx.fillStyle = !open ? '#2a2a2a' : TV.on ? (last.close >= last.open ? TV.up : TV.down) : (last.close >= last.open ? 'rgba(8,153,129,.92)' : 'rgba(242,54,69,.92)');
  ctx.fillRect(R.w + 1, py, sw - 1, 15);
  ctx.font = `600 10px ${NUM_FONT}`;
  ctx.fillStyle = !open ? '#a0a0a0' : '#fff';
  ctx.textBaseline = 'middle';
  ctx.fillText(txt, R.w + 7, py + 7.8);
}
function drawPositions(R) {
  const P = S.paper; if (!P) return;
  for (const p of P.positions) {
    if (p.symbol !== S.symbol) continue;
    const ye = pToY(p.entry); if (ye == null) continue;
    const up = p.pnl >= 0, side = p.side === 'buy' ? 'BUY' : 'SELL';
    const tag = (y, txt, col, bg) => { if (y == null) return; line(0, y, R.w, y, col, 1, [6, 4]); label(txt, R.w - 70, y, '#0a0a0a', { align: 'right', size: 10.5, bold: true, bg }); };
    if (p.sl != null) tag(pToY(p.sl), `SL ${fmt(p.sl)}`, 'rgba(242,54,69,.8)', '#f23645');
    if (p.tp != null) tag(pToY(p.tp), `TP ${fmt(p.tp)}`, 'rgba(8,153,129,.9)', '#089981');
    line(0, ye, R.w, ye, '#bdbdbd', 1.2);
    label(`${side} ${p.lots} @ ${fmt(p.entry)}   ${up ? '+' : ''}$${fmt(p.pnl)}`, R.w - 70, ye, '#fff', { align: 'right', size: 11, bold: true, bg: up ? 'rgba(8,153,129,.92)' : 'rgba(242,54,69,.92)' });
  }
}
// the AI's pointer on the chart: the same four dots as in the chat
function dots4(x, y, ts, s = 14) {
  const T = 1800, p = (ts % T) / T, e = p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(7,7,7,.85)'; ctx.beginPath(); ctx.arc(0, 0, s * .85, 0, 7); ctx.fill();
  ctx.rotate(Math.PI * e); ctx.fillStyle = COL.gold; const g = ctx.globalAlpha;
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([dx, dy], i) => { const w = .5 + .5 * Math.cos((p + i / 4) * 2 * Math.PI); ctx.globalAlpha = g * (.4 + .6 * w); ctx.beginPath(); ctx.arc(dx * s * .25, dy * s * .25, s * .21 * (.5 + .5 * w), 0, 7); ctx.fill(); });
  ctx.restore();
}
function drawFlash(R, ts) {
  const f = S.flash; if (!f) return;
  const k = (ts - f.start) / f.ms; if (k >= 1) { S.flash = null; return; }
  const a = Math.sin(Math.min(1, k * 4) * Math.PI / 2) * (1 - Math.max(0, (k - .7) / .3)); // ease in, fade out
  const pulse = 0.55 + 0.45 * Math.sin(ts / 180);
  ctx.save(); ctx.globalAlpha = a;
  if (f.top != null && f.bottom != null) {
    const y1 = pToY(f.top), y2 = pToY(f.bottom);
    if (y1 != null && y2 != null) { ctx.fillStyle = `rgba(216,182,94,${0.10 + 0.08 * pulse})`; ctx.fillRect(0, y1, R.w, y2 - y1); ctx.strokeStyle = COL.gold; ctx.lineWidth = 1.5; ctx.strokeRect(0.5, y1, R.w - 1, y2 - y1); if (f.price == null) dots4(24, (y1 + y2) / 2, ts); }
  }
  if (f.price != null) { const y = pToY(f.price); if (y != null) { ctx.fillStyle = `rgba(216,182,94,${0.08 * pulse})`; ctx.fillRect(0, y - 9, R.w, 18); line(0, y, R.w, y, COL.gold, 2); label(`${f.text ? f.text + '  ' : ''}${fmt(f.price)}`, 42, y - 18, COL.gold, { size: 11, bold: true, bg: 'rgba(7,7,7,.85)' }); dots4(24, y - 18, ts); } }
  if (f.time != null) { const x = tToX(f.time); if (x != null) { ctx.fillStyle = `rgba(216,182,94,${0.08 * pulse})`; ctx.fillRect(x - 10, 0, 20, R.h); line(x, 0, x, R.h, COL.gold, 1.5, [4, 4]); dots4(x, 48, ts); } }
  if (f.text && f.price == null) label(f.text, R.w / 2, 22, COL.gold, { align: 'center', size: 12, bold: true, bg: 'rgba(7,7,7,.85)' });
  ctx.restore();
}
let lastFrame = 0;
// Redraw only when something the overlay shows has actually changed.
let lastSig = '', ovDirty = 0;
var ovCount; ovCount = ovCount || 0; // hoisted: recompute may run before this line
export function overlayDirty() { ovDirty++; }
function overlaySignature(R) {
  const r = chart.timeScale().getVisibleLogicalRange();
  const last = S.candles[S.candles.length - 1]; if (!last) return 'none';
  const y1 = pToY(last.close), y2 = pToY(last.close * 1.01); // both change when the price scale moves
  const f = v => v == null ? 'x' : A.rp(v);
  return [f(r?.from), f(r?.to), R.w, R.h, f(y1), f(y2), last.time, S.candles.length, S.selected, S.hoverId, S.hideAll, S.drawings.length, S.ov ? S.ov._n : 0, cv.width, cv.height, ovDirty, Math.floor(Date.now() / 1000)].join('|');
}
// The overlay sleeps until something asks for a redraw (price tick, scroll, mouse, drawings, countdown).
let ovRaf = 0;
function requestOverlay() { if (!ovRaf && !document.hidden) ovRaf = requestAnimationFrame(frame); }
function frame(ts) {
  ovRaf = 0;
  if (document.hidden || !mainSeries) return;
  lastFrame = ts; // no speed limit: on a fast monitor the levels would trail behind the candles
  resizeOverlay();
  const busy = S.flash || S.draft || S.drag;
  const sig = busy ? '' : overlaySignature(paneRect());
  if (busy) requestOverlay();
  if (!busy && sig === lastSig) return;
  lastSig = sig;
  renderSel();
  const d = devicePixelRatio || 1; ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.candles.length) return;
  const R = paneRect();
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, R.w, R.h); ctx.clip();
  drawFoot(R); drawSMC(R); drawNews(R); drawMap(R); drawSmall(R); drawBig(R);
  if (!S.hideAll) for (const dr of S.drawings) if (!dr.hidden) drawShape(dr, S.selected === dr.id);
  if (S.draft) drawShape(S.draft, false, true);
  drawPositions(R); flushTags(R);
  drawFlash(R, ts);
  ctx.restore();
  drawCountdown(R);
  const picked = !S.hideAll && S.drawings.find(q => q.id === S.selected && !q.hidden);
  if (picked) axisTags(ctx, picked, { R, sw: chart.priceScale('right').width(), axisY: cv.clientHeight - chart.timeScale().height(), pts: picked.points.map(ptXY), fmt, pToY, tToX, font: NUM_FONT, timeText: t => new Date(t * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) });
}
requestOverlay();
setInterval(requestOverlay, 1000); // countdown to the next candle
new ResizeObserver(requestOverlay).observe($('#chartWrap'));
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastSig = ''; requestOverlay(); } });
for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'wheel']) $('#chartWrap').addEventListener(ev, requestOverlay, { passive: true, capture: true });

// ---------------- drawing tools ----------------
const ICONS = {
  cursor: '<path d="M5 3l11 6-5 1.5L8.5 16z"/>',
  trend: '<path d="M3 16 16 4"/><circle cx="3.5" cy="15.5" r="1.6"/><circle cx="15.5" cy="4.5" r="1.6"/>',
  ray: '<path d="M4 15 18 4"/><circle cx="4.5" cy="14.5" r="1.6"/>',
  extended: '<path d="M1 17 19 3"/><circle cx="7" cy="12.3" r="1.6"/><circle cx="13" cy="7.7" r="1.6"/>',
  hline: '<path d="M2 10h16"/><circle cx="10" cy="10" r="1.6"/>',
  vline: '<path d="M10 2v16"/><circle cx="10" cy="10" r="1.6"/>',
  fib: '<path d="M3 4h14M3 8h14M3 12h14M3 16h14"/>',
  rect: '<rect x="3" y="5" width="14" height="10" rx="1"/>',
  circle: '<ellipse cx="10" cy="10" rx="7" ry="5.5"/>',
  path: '<path d="M2 15l5-6 4 4 7-8" stroke-dasharray="2.5 2"/>',
  text: '<path d="M4 5h12M10 5v11"/>',
  arrow: '<path d="M4 16 15 5M9 5h6v6"/>',
  marker: '<path d="M10 4 5 13h10z"/>',
  long: '<path d="M3 15h14M3 15V5h14v10"/><path d="M6 11l3-3 2 2 3-3"/>',
  short: '<path d="M3 5h14M3 5v10h14V5"/><path d="M6 8l3 3 2-2 3 3"/>',
  measure: '<path d="M3 17 17 3M3 12v5h5M17 8V3h-5"/>',
  magnet: '<path d="M5 3v7a5 5 0 0 0 10 0V3h-3v7a2 2 0 0 1-4 0V3z"/>',
  lock: '<rect x="4" y="9" width="12" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
  eye: '<path d="M2 10s3-5.5 8-5.5S18 10 18 10s-3 5.5-8 5.5S2 10 2 10z"/><circle cx="10" cy="10" r="2.3"/>',
  trash: '<path d="M4 6h12M8 6V4h4v2M6 6l1 11h6l1-11"/>',
};
const NAMES = { cursor: 'Cursor', trend: 'Trend line', ray: 'Ray', extended: 'Extended line', hline: 'Horizontal line', vline: 'Vertical line', fib: 'Fib retracement', rect: 'Zone / rectangle', circle: 'Ellipse', path: 'Path (projection)', text: 'Text', arrow: 'Arrow', marker: 'Marker', long: 'Long position', short: 'Short position', measure: 'Measure' };
Object.assign(ICONS, TV_ICONS); Object.assign(NAMES, NEW_NAMES);
const KEYS = { hray: 'Alt+J', cross: 'Alt+C', trend: 'Alt+T', hline: 'Alt+H', vline: 'Alt+V', rect: 'Alt+Shift+R', fib: 'Alt+F', long: 'Alt+L', short: 'Alt+S', measure: 'Alt+M' };
const GROUPS = [['cursor'], 'gap', ['trend', 'ray', 'extended', 'hline', 'hray', 'vline', 'cross'], ['fib'], ['path', 'polyline', 'curve'], ['long', 'short', 'prange', 'drange'], ['brush', 'rect', 'rrect', 'circle'], ['text'], ['arrow', 'arrowup', 'arrowdown', 'marker'], 'gap', ['measure'], ['zoom'], 'gap'];
const POINTS_NEEDED = { trend: 2, ray: 2, extended: 2, rect: 2, fib: 2, arrow: 2, long: 2, short: 2, measure: 2, circle: 2, path: 99, hline: 1, vline: 1, text: 1, marker: 1, ...NEW_POINTS };
const groupCur = {};
const svg = tvSvg;
const renderFavs = favBar($('#chartWrap'), NAMES, () => S.tool, setTool);
let Z = null; // zoom and move controls
function buildTools() {
  const t = $('#tools'); t.innerHTML = '';
  GROUPS.forEach((g, gi) => {
    if (g === 'gap') { t.append(el('div', 'gap')); return; }
    const cur = groupCur[gi] ||= g[0];
    const wrap = el('div', 'tb'); const b = el('button', g.includes(S.tool) ? 'on' : '', svg(g.includes(S.tool) ? S.tool : cur));
    b.title = NAMES[cur] + (KEYS[cur] ? ` (${KEYS[cur]})` : ''); b.onclick = () => setTool(g.includes(S.tool) ? S.tool : cur);
    wrap.append(b);
    if (g.length > 1) {
      const more = el('button', 'more'); more.title = 'More tools'; wrap.append(more);
      const open = e => { e.preventDefault(); e.stopPropagation(); openMenu(b, m => { for (const k of g) { const r = mi(m, `${svg(k, 'ti')}${NAMES[k]}`, false, () => { groupCur[gi] = k; closeMenu(); setTool(k); }, `<span>${KEYS[k] ? `<kbd>${KEYS[k]}</kbd> ` : ''}<b class="fav" title="Show in the floating bar">${favs().includes(k) ? '★' : '☆'}</b></span>`); if (k === S.tool) r.classList.add('cur'); r.querySelector('.fav').onclick = ev => { ev.stopPropagation(); ev.preventDefault(); toggleFav(k); ev.target.textContent = favs().includes(k) ? '★' : '☆'; renderFavs(); }; } }, 'right'); };
      more.onclick = open; b.oncontextmenu = open;
    }
    t.append(wrap);
    if (g[0] === 'zoom' && Z?.canZoomOut()) { const w = el('div', 'tb'); const o = el('button', '', svg('zoomout')); o.title = 'Zoom out'; o.onclick = () => Z.out(); w.append(o); t.append(w); }
  });
  const toggles = [['magnet', 'Magnet: snap to open/high/low/close', () => S.magnet, () => { S.magnet = !S.magnet; }],
    ['lock', 'Lock all drawings', () => S.locked, () => { S.locked = !S.locked; }],
    ['eye', 'Hide all drawings', () => S.hideAll, () => { S.hideAll = !S.hideAll; }]];
  for (const [k, title, get, flip] of toggles) {
    const wrap = el('div', 'tb'); const b = el('button', get() ? 'on' : '', svg(k)); b.title = title;
    b.onclick = () => { flip(); buildTools(); }; wrap.append(b); t.append(wrap);
  }
  const wrap = el('div', 'tb'); const b = el('button', '', svg('trash')); b.title = 'Remove drawings';
  b.onclick = () => openMenu(b, m => {
    mi(m, 'Remove my drawings', false, () => { closeMenu(); setDrawings(S.drawings.filter(d => d.by !== 'you')); }, '<span></span>');
    mi(m, "Remove Claude's drawings", false, () => { closeMenu(); setDrawings(S.drawings.filter(d => d.by !== 'claude')); }, '<span></span>');
    mi(m, 'Remove all drawings', false, () => { closeMenu(); setDrawings([]); }, '<span></span>');
  }, 'right');
  wrap.append(b); t.append(wrap);
  renderFavs();
}
function setTool(id) {
  S.tool = id; S.draft = null; buildTools(); requestOverlay();
  hint(id === 'cursor' ? '' : id === 'path' ? 'Path — click points, double-click or Enter to finish · Esc cancels' : `${NAMES[id]} — click on the chart${POINTS_NEEDED[id] === 2 ? ' twice' : POINTS_NEEDED[id] === 3 ? ' three times' : ''} · Esc cancels`);
  if (id === 'brush') hint('Brush: hold the mouse button and draw · Esc cancels');
}
// A small question box. (Electron has no window.prompt, so the Text tool, labels and renaming did nothing in the desktop app.)
function askBox(title, inner, ok, read) {
  return new Promise(resolve => {
    const d = el('dialog', 'ask', `<form method="dialog"><b></b>${inner}<div><button type="button" class="btn ghost" data-a="no">Cancel</button><button class="btn" data-a="ok"></button></div></form>`);
    d.querySelector('b').textContent = title; d.querySelector('[data-a=ok]').textContent = ok;
    let open = true; const done = v => { if (!open) return; open = false; resolve(v); leave(d, () => d.remove()); }; // answer at once, also while the window is behind others
    d.querySelector('form').onsubmit = e => { e.preventDefault(); done(read(d)); };
    d.querySelector('[data-a=no]').onclick = () => done(null); d.onclick = e => { if (e.target === d) done(null); };
    d.onclose = () => done(null); d.oncancel = e => { e.preventDefault(); done(null); };
    document.body.append(d); d.showModal();
  });
}
function askText(title, value = '') {
  const p = askBox(title, '<input type="text" maxlength="200">', 'OK', d => d.querySelector('input').value.trim());
  const i = [...document.querySelectorAll('dialog.ask input')].at(-1); i.value = value; i.focus(); i.select(); return p;
}
// Anything that cannot be undone asks first. Resolves to true or null.
function askYes(title, text, ok = 'Delete') {
  const p = askBox(title, '<p></p>', ok, () => true), d = [...document.querySelectorAll('dialog.ask')].at(-1);
  d.classList.add('sure'); d.querySelector('p').textContent = text; d.querySelector('[data-a=no]').focus(); return p;
}
let hintTimer;
function hint(t, ms = 4000) { const h = $('#hint'); h.textContent = t; h.classList.toggle('on', !!t); clearTimeout(hintTimer); if (t && ms) hintTimer = setTimeout(() => h.classList.remove('on'), ms); }

function localXY(e) { const r = chartEl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function inPane(p) { const R = paneRect(); return p.x >= 0 && p.y >= 0 && p.x <= R.w && p.y <= R.h; }
// Shift keeps a line flat, upright or at 45 degrees; Ctrl turns the magnet on or off while it is held.
function straight(p, from, ev) {
  const a = from && ptXY(from); if (!ev?.shiftKey || !a || a.x == null || a.y == null) return p;
  const dx = p.x - a.x, dy = p.y - a.y, step = Math.PI / 4, ang = Math.round(Math.atan2(dy, dx) / step) * step, len = Math.abs(Math.cos(ang)) > .9 ? Math.abs(dx) : Math.abs(Math.sin(ang)) > .9 ? Math.abs(dy) : Math.hypot(dx, dy);
  return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
}
function mousePt(p, ev) {
  const time = snapTime(xToT(p.x)); let price = yToP(p.y);
  if (S.magnet !== !!ev?.ctrlKey && S.tool !== 'cursor' && S.tool !== 'brush' && S.tool !== 'zoom') {
    const k = S.candles[Math.round(idxOfTime(time))];
    if (k) { let best = null; for (const v of [k.open, k.high, k.low, k.close]) { const dy = Math.abs(pToY(v) - p.y); if (dy < 14 && (!best || dy < best.dy)) best = { v, dy }; } if (best) price = best.v; }
  }
  return { time, price: rDec(price) };
}
function distSeg(p, a, b) { const dx = b.x - a.x, dy = b.y - a.y; const l2 = dx * dx + dy * dy; let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)); }
function hitTest(p) {
  if (S.hideAll) return null;
  for (let k = S.drawings.length - 1; k >= 0; k--) {
    const d = S.drawings[k]; if (d.hidden) continue;
    for (const h of handles(d)) if (Math.hypot(h.x - p.x, h.y - p.y) < 7 && S.selected === d.id) return { d, handle: h.i };
    const pts = d.points.map(ptXY); const R = paneRect(); let hit = false;
    if (d.type === 'hline') { const y = pToY(d.points[0].price); hit = y != null && Math.abs(y - p.y) < 5; }
    else if (d.type === 'vline') { const x = tToX(d.points[0].time); hit = x != null && Math.abs(x - p.x) < 5; }
    else if (pts.some(q => q.x == null || q.y == null)) continue;
    else if (d.type === 'hray') hit = Math.abs(pts[0].y - p.y) < 5 && p.x >= pts[0].x - 4;
    else if (d.type === 'cross') hit = Math.abs(pts[0].y - p.y) < 5 || Math.abs(pts[0].x - p.x) < 5;
    else if (d.type === 'curve' && pts[2]) hit = distSeg(p, pts[0], pts[2]) < 8 || distSeg(p, pts[2], pts[1]) < 8;
    else if (['rect', 'fib', 'measure', 'long', 'short', 'circle', 'prange', 'drange', 'rrect'].includes(d.type)) {
      const xs = pts.map(q => q.x), ys = pts.map(q => q.y); const x2 = d.extend === 'right' ? R.w : Math.max(...xs);
      hit = p.x >= Math.min(...xs) - 4 && p.x <= x2 + 4 && p.y >= Math.min(...ys) - 4 && p.y <= Math.max(...ys) + 4;
    } else if (d.type === 'text' || d.type === 'marker') hit = Math.hypot(pts[0].x - p.x, pts[0].y - p.y) < 20 || (d.type === 'text' && p.x >= pts[0].x - 4 && p.x <= pts[0].x + (d.text || '').length * 7.5 && Math.abs(p.y - pts[0].y) < 9);
    else if (d.type === 'ray' || d.type === 'extended') { const a = pts[0], b = pts[1]; const far = { x: a.x + (b.x - a.x) * 50, y: a.y + (b.y - a.y) * 50 }; hit = distSeg(p, d.type === 'extended' ? { x: a.x - (b.x - a.x) * 50, y: a.y - (b.y - a.y) * 50 } : a, far) < 5; }
    else for (let i = 1; i < pts.length; i++) if (distSeg(p, pts[i - 1], pts[i]) < 5) hit = true;
    if (hit) return { d, handle: null };
  }
  return null;
}

const wrapEl = $('#chartWrap');
Z = zoomKit({ chart, wrap: wrapEl, glide: glideTo, count: () => S.candles.length, pane: paneRect, key: () => S.symbol + '|' + S.tf, changed: () => buildTools(),
  getAuto: () => autoOn, setAuto: (on, price) => { autoOn = on; const ps = chart.priceScale('right'); ps.applyOptions({ autoScale: on }); if (!on && price) try { ps.setVisibleRange?.(price); } catch {} $('#autoBtn').classList.toggle('on', on); requestOverlay(); } });
wrapEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button, input, select, a, .tvbar, .navbar')) return; // a button over the chart is not a click on the chart
  const p = localXY(e); if (!inPane(p)) return;
  if (S.replayPick) { e.stopPropagation(); e.preventDefault(); startReplayAt(xToT(p.x)); return; }
  if (S.tool !== 'cursor') {
    e.stopPropagation(); e.preventDefault();
    const pt = mousePt(straight(p, S.draft?.points.at(-2), e), e);
    if (!S.draft) {
      const type = S.tool; const n = POINTS_NEEDED[type];
      if (n === 1) {
        const d = { id: uid('d'), type, points: [pt], by: 'you' };
        if (type === 'text') { const at = S.symbol; setTool('cursor'); askText('Text on the chart').then(t => { if (t && S.symbol === at) { d.text = t; addDrawing(d); } }); return; }
        if (type === 'marker') d.dir = pt.price <= (S.candles[Math.round(idxOfTime(pt.time))]?.low ?? 0) + 0.01 ? 'up' : 'down';
        if (type === 'arrowup' || type === 'arrowdown') { d.type = 'marker'; d.dir = type === 'arrowup' ? 'up' : 'down'; }
        addDrawing(d); setTool('cursor'); return;
      }
      if (type === 'brush') { S.draft = { id: uid('d'), type, points: [pt], by: 'you' }; wrapEl.setPointerCapture(e.pointerId); return; }
      S.draft = { id: uid('d'), type, points: [pt, { ...pt }], by: 'you' };
      if (type === 'long' || type === 'short') S.draft.points.push({ ...pt });
    } else if (S.draft.type === 'path' || S.draft.type === 'polyline') { S.draft.points.splice(S.draft.points.length - 1, 0, pt); }
    else if (S.draft.type === 'rrect' && S.draft.points.length < 3) { S.draft.points[1] = pt; S.draft.points.push({ ...pt }); }
    else finishDraft(pt);
    return;
  }
  const h = hitTest(p);
  if (h && !S.locked && !h.d.locked) {
    e.stopPropagation(); e.preventDefault();
    S.selected = h.d.id; renderObjects();
    S.drag = { d: h.d, handle: h.handle, orig: structuredClone(h.d.points), startXY: p, before: snapshot() };
    chart.applyOptions({ handleScroll: false, handleScale: false });
    wrapEl.setPointerCapture(e.pointerId);
  } else if (h) { S.selected = h.d.id; renderObjects(); }
  else if (S.selected) { S.selected = null; renderObjects(); }
}, true);
function finishDraft(pt) {
  const d = S.draft; S.draft = null;
  if (d.type === 'path' || d.type === 'polyline') { d.points.pop(); if (d.points.length < 2) return; addDrawing(d); setTool('cursor'); return; }
  if (d.type === 'brush') { if (d.points.length > 1) addDrawing(d); setTool('cursor'); return; }
  if (d.type === 'zoom') { Z.box(idxOfTime(d.points[0].time), idxOfTime(pt.time), d.points[0].price, pt.price); setTool('cursor'); return; }
  if (d.type === 'long' || d.type === 'short') setPosition(d, pt); else if (d.type === 'rrect') d.points[2] = pt; else d.points[1] = pt;
  if (d.points[0].time === d.points[1].time && d.points[0].price === d.points[1].price) return;
  if (d.type === 'curve') { const a = ptXY(d.points[0]), b = ptXY(pt); d.points[2] = { time: snapTime((d.points[0].time + pt.time) / 2), price: rDec(yToP((a.y + b.y) / 2 + Math.hypot(b.x - a.x, b.y - a.y) * .14)) }; } // it starts as a gentle dip, like TradingView's
  addDrawing(d); setTool('cursor');
}
function setPosition(d, pt) {
  const e = d.points[0]; const risk = Math.abs(e.price - pt.price) || 1; const long = d.type === 'long';
  const end = Math.max(pt.time, e.time + 20 * tfSec());
  d.points = [e, { time: end, price: long ? e.price + 2 * risk : e.price - 2 * risk }, { time: end, price: long ? e.price - risk : e.price + risk }];
}
wrapEl.addEventListener('pointermove', e => {
  const p = localXY(e);
  if (S.draft) {
    if (S.draft.type === 'brush') { const q = S.draft.points.at(-1), a = ptXY(q); if (Math.hypot(a.x - p.x, a.y - p.y) > 3) S.draft.points.push({ time: xToT(p.x), price: rDec(yToP(p.y)) }); return; }
    const pt = mousePt(straight(p, S.draft.points.at(-2), e), e);
    if (S.draft.type === 'long' || S.draft.type === 'short') { const t = structuredClone(S.draft); setPosition(t, pt); S.draft.points = [S.draft.points[0], t.points[1], t.points[2]]; }
    else S.draft.points[S.draft.points.length - 1] = pt;
    return;
  }
  if (S.drag && !e.buttons) dropDrag(); // the button came up outside the window
  if (S.drag) {
    const { d, handle, orig, startXY } = S.drag; const now = mousePt(straight(p, d.points.length === 2 && handle != null ? orig[1 - handle] : null, e), e);
    if (handle != null) {
      if (d.type === 'hline') d.points[0].price = now.price;
      else if (d.type === 'vline') d.points[0].time = now.time;
      else if ((d.type === 'long' || d.type === 'short') && handle > 0) { if (handle < 3) d.points[handle].price = now.price; if (handle === 3 || !TV.on) d.points[1].time = d.points[2].time = Math.max(now.time, d.points[0].time + tfSec()); }
      else d.points[handle] = now;
    } else {
      const t1 = xToT(p.x), t0 = xToT(startXY.x), p1 = yToP(p.y), p0 = yToP(startXY.y);
      if ([t1, t0, p1, p0].some(v => v == null)) return;
      const dt = t1 - t0, dp = p1 - p0;
      d.points = orig.map(q => ({ time: snapTime(q.time + dt), price: rDec(q.price + dp) }));
    }
    return;
  }
  if (S.tool === 'cursor') { const over = inPane(p) ? hitTest(p) : null; wrapEl.style.cursor = S.replayPick ? 'crosshair' : over ? 'pointer' : ''; if ((over?.d.id ?? null) !== (S.hoverId ?? null)) { S.hoverId = over?.d.id ?? null; requestOverlay(); } }
});
wrapEl.addEventListener('pointerleave', () => { if (S.hoverId) { S.hoverId = null; requestOverlay(); } });
const dropDrag = () => { if (!S.drag) return; const before = S.drag.before; S.drag = null; chart.applyOptions({ handleScroll: true, handleScale: true }); pushUndo(before); changed(); };
for (const t of ['pointercancel', 'lostpointercapture']) wrapEl.addEventListener(t, () => { if (S.draft?.type === 'brush') finishDraft(S.draft.points.at(-1)); dropDrag(); });
wrapEl.addEventListener('pointerup', e => {
  if (S.draft?.type === 'brush') finishDraft(S.draft.points.at(-1));
  if (S.draft?.type === 'zoom') { const a = ptXY(S.draft.points[0]), p = localXY(e); if (Math.hypot(p.x - a.x, p.y - a.y) > 12) finishDraft(mousePt(p, e)); } // drag a box, or click twice
  dropDrag();
});
wrapEl.addEventListener('dblclick', e => {
  if (S.draft?.type === 'path' || S.draft?.type === 'polyline') { S.draft.points.pop(); if (S.draft.points.length) finishDraft(S.draft.points[S.draft.points.length - 1]); else S.draft = null; return; }
  const h = hitTest(localXY(e)); if (!h) return;
  askText('Label', h.d.text || '').then(t => { if (t != null && S.drawings.includes(h.d)) { pushUndo(); h.d.text = t; changed(); } });
});
// TradingView-style right-click context menu on the chart
wrapEl.addEventListener('contextmenu', e => {
  if (S.tool !== 'cursor') return;
  const p = localXY(e); if (!inPane(p)) return;
  e.preventDefault();
  const clickPrice = rDec(yToP(p.y) ?? currentPrice() ?? 0);
  const anchor = { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 }) };
  openMenu(anchor, m => {
    m.append(el('div', 'mh', `${disp(S.symbol)} · ${fmt(clickPrice)}`));
    mi(m, `Add alert @ ${fmt(clickPrice)}`, false, () => {
      closeMenu(); addAlert(clickPrice);
    }, '<span></span>');
    mi(m, `Draw horizontal line @ ${fmt(clickPrice)}`, false, () => {
      closeMenu();
      addDrawing({ id: uid('d'), type: 'hline', points: [{ time: parseTime('last'), price: clickPrice }], by: 'you' });
    }, '<span></span>');
    mi(m, `Paper Buy (SL @ ${fmt(clickPrice)})`, false, () => {
      closeMenu(); showPanel('trade'); document.querySelector('.tk-side [data-side="buy"]')?.click(); setTkUnit('price', false); $('#tkSl').value = clickPrice; tkInfo();
    }, '<span></span>');
    mi(m, `Paper Sell (SL @ ${fmt(clickPrice)})`, false, () => {
      closeMenu(); showPanel('trade'); document.querySelector('.tk-side [data-side="sell"]')?.click(); setTkUnit('price', false); $('#tkSl').value = clickPrice; tkInfo();
    }, '<span></span>');
    mi(m, `Copy price (${fmt(clickPrice)})`, false, () => {
      closeMenu(); navigator.clipboard.writeText(String(clickPrice)).then(() => toast('Copied', fmt(clickPrice)), () => toast('Could not copy', 'Click the chart once and try again.'));
    }, '<span></span>');
    m.append(el('div', 'mh', 'Chart'));
    mi(m, 'Reset chart view', false, () => { closeMenu(); Z.reset(); }, '<kbd>Alt+R</kbd>');
    mi(m, 'Show all candles', false, () => { closeMenu(); $('#fitBtn').click(); }, '<span></span>');
    mi(m, HUD.off ? 'Show chart bar and levels' : 'Hide chart bar and levels', false, () => { closeMenu(); hudHide(); }, '<kbd>H</kbd>');
    mi(m, 'White chart', TV.on && !TV.dark, () => { closeMenu(); setTheme(TV.on && !TV.dark ? (document.body.classList.contains('agy') ? 'agy' : 'dark') : 'tv'); });
    mi(m, 'Grid lines', S.gridOn, () => {
      closeMenu(); S.gridOn = !S.gridOn;
      const col = S.gridOn ? (TV.on && !TV.dark ? '#f0f3fa' : '#131317') : 'transparent';
      chart.applyOptions({ grid: { vertLines: { color: col }, horzLines: { color: col } } });
    });
    mi(m, 'Clear AI drawings', false, () => { closeMenu(); setDrawings(S.drawings.filter(d => d.by !== 'claude')); }, '<span></span>');
  });
});
addEventListener('keydown', e => {
  if (e.target.matches('input, textarea, select')) return;
  if (e.key.toLowerCase() === 'h' && !e.ctrlKey && !e.altKey && !e.metaKey) hudHide();
  if (e.key === 'Escape') { S.draft = null; S.replayPick = false; setTool('cursor'); closeMenu(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && S.selected && !String(getSelection())) clip_ = structuredClone(S.drawings.find(d => d.id === S.selected));
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clip_) cloneDrawing(clip_);
  if (e.key === 'Enter' && (S.draft?.type === 'path' || S.draft?.type === 'polyline')) finishDraft(S.draft.points[S.draft.points.length - 1]);
  if ((e.key === 'Delete' || e.key === 'Backspace') && S.selected) { pushUndo(); removeDrawing(S.selected); S.selected = null; }
  if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
  const hot = { j: 'hray', c: 'cross', t: 'trend', h: 'hline', v: 'vline', f: 'fib', l: 'long', s: 'short', m: 'measure' };
  if (e.altKey && hot[e.key]) { e.preventDefault(); setTool(hot[e.key]); }
  if (e.altKey && e.code === 'KeyR') { e.preventDefault(); if (e.shiftKey) setTool('rect'); else Z.reset(); }
  if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); Z.zoomBy(e.key === 'ArrowUp' ? 1 : -1); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (e.altKey && e.shiftKey && dir > 0) { e.preventDefault(); Z.latest(); }
    else if (e.ctrlKey) { e.preventDefault(); Z.move(dir * Z.step() * 8); }
    else if (S.replay == null && !e.altKey && (e.target === document.body || e.target.closest?.('#chartWrap, #tools'))) { e.preventDefault(); Z.move(dir); }
  }
  if (S.replay != null) {
    if (e.key === 'ArrowRight' && !e.ctrlKey && !e.altKey) { e.preventDefault(); replayStep(1); }
    if (e.key === 'ArrowLeft' && !e.ctrlKey && !e.altKey) { e.preventDefault(); replayStep(-1); }
    if (e.key === ' ') { e.preventDefault(); toggleReplayPlay(); }
  }
});

// ---------------- drawings, undo/redo ----------------
let clip_ = null;
const picked = () => S.drawings.find(d => d.id === S.selected) || null;
function cloneDrawing(src) { if (!src) return; const step = tfSec() * 4, d = { ...structuredClone(src), id: uid('d'), by: 'you', locked: false }; d.points = d.points.map(q => ({ ...q, time: q.time + step })); addDrawing(d); S.selected = d.id; renderObjects(); }
const renderSel = selBar($('#chartWrap'), NAMES, {
  selected: () => (S.hideAll ? null : picked()),
  edit: fn => { const d = picked(); if (!d) return; pushUndo(); fn(d); changed(); },
  text: () => { const d = picked(); if (d) askText('Label', d.text || '').then(t => { if (t != null && S.drawings.includes(d)) { pushUndo(); d.text = t; changed(); } }); },
  clone: () => cloneDrawing(picked()),
  remove: () => { if (!picked()) return; pushUndo(); removeDrawing(S.selected); S.selected = null; renderObjects(); changed(); },
});
const snapshot = () => JSON.stringify(S.drawings);
function pushUndo(snap = snapshot()) { S.undo.push(snap); if (S.undo.length > 100) S.undo.shift(); S.redo.length = 0; updateUndoBtns(); }
function restore(json) { S.drawings.splice(0, S.drawings.length, ...JSON.parse(json)); S.selected = null; changed(); }
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); restore(S.undo.pop()); updateUndoBtns(); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); restore(S.redo.pop()); updateUndoBtns(); }
function updateUndoBtns() { $('#undoBtn').disabled = !S.undo.length; $('#redoBtn').disabled = !S.redo.length; }
$('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
function addDrawing(d) { pushUndo(); S.drawings.push(d); changed(); return d; }
function removeDrawing(id) { const i = S.drawings.findIndex(d => d.id === id); if (i >= 0) S.drawings.splice(i, 1); changed(); }
function setDrawings(list) { pushUndo(); S.drawings.splice(0, S.drawings.length, ...list); changed(); }
function changed() { ovDirty++; requestOverlay(); renderObjects(); save(); }

// ---------------- replay ----------------
$('#replayBtn').onclick = () => {
  if (S.replay != null) { exitReplay(); return; }
  S.replayPick = true; hint('Replay — click the candle to start from · Esc cancels', 0);
};
function startReplayAt(t) {
  S.replayPick = false; hint('');
  const i = Math.max(30, Math.min(S.full.length - 2, Math.round(idxOfTime(t))));
  S.replay = i; setView(); mainSeries.setData(seriesData(S.candles)); recompute(); renderLegend();
  $('#replayBar').classList.add('on'); $('#replayBtn').classList.add('on'); $('#chartWrap').classList.add('replay');
}
function replayStep(n) {
  if (S.replay == null) return;
  S.replay = Math.max(30, Math.min(S.full.length - 1, S.replay + n)); setView();
  mainSeries.setData(seriesData(S.candles)); scheduleRecompute(true); renderLegend();
  if (S.replay >= S.full.length - 1) stopReplayTimer();
}
function stopReplayTimer() { clearInterval(S.replayTimer); S.replayTimer = null; const b = document.querySelector('[data-r="play"]'); if (b) b.innerHTML = '<svg viewBox="0 0 20 20"><path d="M6 4l10 6-10 6z"/></svg>'; }
function toggleReplayPlay() {
  if (S.replayTimer) { stopReplayTimer(); return; }
  S.replayTimer = setInterval(() => replayStep(1), +$('#replaySpeed').value);
  document.querySelector('[data-r="play"]').innerHTML = '<svg viewBox="0 0 20 20"><path d="M6 4h3v12H6zM11 4h3v12h-3z"/></svg>';
}
function exitReplay() {
  stopReplayTimer(); S.replay = null; setView(); mainSeries.setData(seriesData(S.candles)); recompute(); renderLegend();
  $('#replayBar').classList.remove('on'); $('#replayBtn').classList.remove('on'); $('#chartWrap').classList.remove('replay'); updateQuote();
}
$('#replayBar').onclick = e => { const b = e.target.closest('button'); if (!b) return; const r = b.dataset.r; if (r === 'back') replayStep(-1); if (r === 'fwd') replayStep(1); if (r === 'play') toggleReplayPlay(); if (r === 'exit') exitReplay(); };
$('#replaySpeed').onchange = () => { if (S.replayTimer) { stopReplayTimer(); toggleReplayPlay(); } };

// ---------------- legend ----------------
let crossParam = null;
let hovRaf = 0;
chart.subscribeCrosshairMove(param => {
  crossParam = param?.time ? param : null; const i = param?.logical;
  S.hover = !param?.time ? null : S.candles[i]?.time === param.time ? S.candles[i] : S.candles.find(x => x.time === param.time) || null;
  if (!hovRaf) hovRaf = requestAnimationFrame(() => { hovRaf = 0; renderLegend(); });
});
function indValue(series) {
  const d = crossParam?.seriesData?.get(series) ?? series.data().at(-1);
  return d?.value;
}
function renderLegend() {
  const k = S.hover || S.candles[S.candles.length - 1];
  const name = `${symIcon(S.symbol)}<span class="lg-sym">${A.marketOf(S.symbol).key === 'NAS' ? 'NAS<em>100</em>' : A.isFx(S.symbol) ? `${S.symbol.slice(0, 3)}<em>${S.symbol.slice(3)}</em>` : `${S.symbol.replace(/USDT$/, '')}<em>${S.symbol.endsWith('USDT') ? 'USD' : ''}</em>`}</span><span class="lg-tf">${S.tf}</span>`;
  if (!k) { morph($('#legend'), `<div class="lg-row">${name}</div><div class="lg-row lg-ohlc">&nbsp;</div>`); return; } // still loading: the new name, never the old one
  const up = k.close >= k.open; const cls = up ? 'bull' : 'bear'; const ch = k.close - k.open; const pct = k.open > 0 ? ch / k.open * 100 : 0;
  const nas = A.marketOf(S.symbol).key === 'NAS';
  const src = S.mt5 ? `<span class="lg-chip" title="Candles, price and spread straight from your MetaTrader 5">MetaTrader 5</span>` : nas && S.spotMatched ? `<span class="lg-chip" title="Real live QQQ trades from Binance x ${S.scale}, matched to Nasdaq-100 futures. Usually within a few points; your broker can differ slightly.">Live · futures-matched</span>` : S.spotMatched ? `<span class="lg-chip" title="Binance XAUUSDT perpetual minus its live basis to spot (${fmt(S.offset, 2)}), so prices match spot XAU/USD">Spot-matched</span>` : '';
  // each value keeps its own place, so nothing slides into its neighbour when the time chip appears
  const past = S.hover && S.hover !== S.candles[S.candles.length - 1] && S.hover.time !== S.candles[S.candles.length - 1]?.time ? `<span class="lg-chip gold" data-key="past" title="Values of the candle under your mouse, not the live price">${new Date(k.time * 1000).toLocaleString('en-GB', tfSec() >= 86400 ? { day: 'numeric', month: 'short' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : '';
  const rp = S.replay != null ? '<span class="lg-chip gold">Replay</span>' : '';
  const openPos = S.paper?.positions?.filter(p => p.symbol === S.symbol) || [];
  const pnlSum = openPos.reduce((a, p) => a + (p.pnl || 0), 0);
  const pnlChip = openPos.length ? `<span class="lg-chip live-pnl ${pnlSum >= 0 ? 'bull' : 'bear'}" id="lgPnl">${openPos.length} open · ${pnlSum >= 0 ? '+' : ''}$${fmt(pnlSum, 2)}</span>` : '';
  const ohlc = [['O', k.open], ['H', k.high], ['L', k.low], ['C', k.close]].map(([l, v]) => `<span class="lg-k" data-key="k${l}">${l}</span><span class="lg-v ${l === 'C' ? cls : ''}" data-key="v${l}">${fmt(v)}</span>`).join('');
  const volStr = k.volume != null ? `<span class="lg-k" data-key="kV">V</span><span class="lg-v" data-key="vV">${k.volume >= 1000 ? (k.volume / 1000).toFixed(1) + 'K' : k.volume.toFixed(1)}</span>` : '';
  let inds = '';
  for (const r of indSeries) {
    if (r.ind.name === 'volume') continue;
    const v = indValue(r.series[r.ind.name === 'bb' ? 1 : r.ind.name === 'macd' ? 1 : 0]);
    inds += `<span class="lg-ind" data-ind="${r.id}"><i style="background:${r.ind.color}"></i>${IND_DEFS[r.ind.name].label(r.ind.params)}<b>${r.ind.name === 'delta' ? (v < 0 ? '-' : '+') + qty(Math.abs(v)) : fmt(v)}</b><button class="lg-x" title="Remove indicator">×</button></span>`;
  }
  morph($('#legend'), `<div class="lg-row">${name}${src}${rp}${pnlChip}</div>
    <div class="lg-row lg-ohlc">${past}${ohlc}${volStr}<span class="lg-ch ${cls}">${ch >= 0 ? '+' : ''}${fmt(ch)} (${pctText(pct)})</span></div>
    ${inds ? `<div class="lg-row">${inds}</div>` : ''}`);
  $('#lgPnl')?.addEventListener('click', () => showPanel('trade'));
  $('#legend').querySelectorAll('.lg-x').forEach(btn => {
    btn.onclick = e => {
      e.stopPropagation();
      const id = btn.closest('.lg-ind')?.dataset.ind;
      S.indicators = S.indicators.filter(i => i.id !== id);
      buildIndicators(); save();
    };
  });
}

// ---------------- chart bar: what it shows is your choice ----------------
const HUD = { read: true, ohlc: true, trade: true, map: true, big: true, small: true, foot: false, off: false, ...(() => { try { return JSON.parse(localStorage.kairoHud); } catch { return {}; } })() };
const HUD_ITEMS = [['read', 'Market read'], ['ohlc', 'Candle values'], ['trade', 'Buy / Sell'], ['map', 'Levels on the chart'], ['small', 'Small setups'], ['big', 'Big trades'], ['foot', 'Buy and sell by price']];
function applyHud() {
  localStorage.kairoHud = JSON.stringify(HUD); const n = $('#chartHud'); n.classList.toggle('off', HUD.off); for (const [k] of HUD_ITEMS) n.classList.toggle('no-' + k, !HUD[k]);
  ovDirty++; requestOverlay();
}
const hudHide = v => { HUD.off = v ?? !HUD.off; applyHud(); };
$('#hudBtn').onclick = e => { if (HUD.off) return hudHide(false); openMenu(e.currentTarget, m => { m.append(el('div', 'mh', 'Show on the chart')); for (const [k, t] of HUD_ITEMS) mi(m, t, HUD[k], () => { HUD[k] = !HUD[k]; applyHud(); closeMenu(); if (k === 'foot' && HUD.foot) footZoom(); }); { const on = S.indicators.some(i => i.name === 'delta'); mi(m, 'Delta', on, () => { closeMenu(); if (on) S.indicators = S.indicators.filter(i => i.name !== 'delta'); else S.indicators.push({ id: uid('i'), name: 'delta', params: {} }); buildIndicators(); save(); }); } mi(m, 'Hide everything', false, () => { closeMenu(); hudHide(true); }, '<kbd>H</kbd>'); }); };
S.reads = {}; let readOpen = false;
const lvText = v => v == null ? '' : fmt(v, A.isFx(S.symbol) ? priceDecimals(S.symbol, v) : A.marketOf(S.symbol).key === 'NAS' ? 0 : v < 100 ? 2 : 1);
const goodPlan = r => r?.plan && r.plan.rr >= 1.5 && r.record?.verdict !== 'loses' && !['closed', 'avoid'].includes(r.state);
async function refreshRead() { const s = S.symbol; try { const r = await (await fetch('/api/read?symbol=' + s)).json(); if (r.symbol) S.reads[r.symbol] = r; } catch {} if (s === S.symbol) renderRead(); }
function renderRead() {
  const r = S.reads[S.symbol], b = $('#readBar'); ovDirty++; requestOverlay(); if (!r) { morph(b, ''); return; }
  const up = r.levels.above[0], dn = r.levels.below[0], ar = { bullish: '↑', bearish: '↓', neutral: '·' };
  morph(b, `<button class="rb ${r.state} ${r.plan?.dir || ''}" data-a="open"><i></i><b>${esc(r.headline)}</b><span>${[dn ? lvText(dn.price) + ' below' : '', up ? lvText(up.price) + ' above' : ''].filter(Boolean).join(' · ')}</span><svg class="chev ${readOpen ? 'on' : ''}" viewBox="0 0 10 10"><path d="M3 1.5 6.8 5 3 8.5"/></svg></button>
    ${readOpen ? `<div class="rb-x"><div class="rb-t">${Object.entries(r.timeframes).map(([t, v]) => `<span>${t} <b>${ar[v]}</b></span>`).join('')}</div>${r.why.slice(1).map(w => { const i = w.indexOf(':'); return `<p><span>${esc(w.slice(0, i))}</span>${esc(w.slice(i + 1).trim())}</p>`; }).join('')}${r.move ? `<p><span>Usual move</span>${lvText(r.move.range)} in the next ${r.move.hours} hours</p>` : ''}<div class="rb-a">${goodPlan(r) ? '<button data-a="plan">Show the plan</button>' : ''}<button data-a="ask">Ask the AI</button></div></div>` : ''}`);
}
$('#readBar').onclick = e => {
  const k = e.target.closest('[data-a]')?.dataset.a, r = S.reads[S.symbol]; if (!k || !r) return;
  if (k === 'open') { readOpen = !readOpen; renderRead(); }
  if (k === 'plan') cmds.planDraw({ side: r.plan.dir === 'up' ? 'long' : 'short', entry: r.plan.entry, stop: r.plan.stop, target: r.plan.target });
  if (k === 'ask') { showPanel('chat'); window.kairoSend?.('Read this market for me now. What matters, and what should I wait for?'); }
};
// levels that really held, drawn quietly on the right side
function drawMap(R) {
  const r = S.reads[S.symbol]; if (!r || !HUD.map || HUD.off || S.replay != null) return;
  const last = tToX(S.candles[S.candles.length - 1].time) ?? R.w, x = Math.max(0, Math.min(last - 160, R.w * 0.6));
  for (const [list, name, col] of [[r.levels.above.slice(0, 2), 'Resistance', COL.bear], [r.levels.below.slice(0, 2), 'Support', COL.bull]]) list.forEach((l, i) => {
    const y = pToY(l.price), y1 = pToY(l.top), y2 = pToY(l.bottom); if (y == null || y < 4 || y > R.h - 4) return;
    ctx.fillStyle = rgba(col, i ? 0.025 : 0.05); ctx.fillRect(x, y1, R.w - x, Math.max(2, y2 - y1)); line(x, y, R.w, y, rgba(col, i ? 0.3 : 0.55), 1, DASH.dashed);
    tag(`${l.name || name} ${lvText(l.price)}${l.tests ? `  held ${l.held}/${l.tests}` : ''}`, y, i ? '#8f8f8f' : '#c4c4c4', 1);
  });
}
// ---------------- order flow: Binance trades ----------------
S.flow = null; let bigHits = [], bigHot = null;
const flowMin = s => s.split(';').filter(Boolean).map(x => x.split(',').map(Number));
async function loadFlow() {
  const sym = S.symbol; if (S.flow?.symbol !== sym) S.flow = null;
  try { const f = await (await fetch('/api/flow?symbol=' + sym)).json(); if (sym !== S.symbol || f.symbol !== sym) return; S.flow = { ...f, mins: new Map(f.mins.map(([t, s]) => [t, flowMin(s)])), bars: new Map() }; ovDirty++; requestOverlay(); } catch {}
}
function onFlow(c) {
  const f = S.flow; if (!f || c.symbol !== f.symbol || f.symbol !== S.symbol) return;
  f.step = c.step; f.since = c.since; f.gaps = c.gaps; if (c.big) { f.big = c.big; f.th = c.th; }
  for (const [t, s] of c.mins) { f.mins.set(t, flowMin(s)); f.bars.clear(); } // rebuilt when drawn
  if (c.big || HUD.foot) { ovDirty++; requestOverlay(); }
}
const flowPx = p => p * (S.spotMatched ? S.scale || 1 : 1) - (S.spotMatched ? S.offset || 0 : 0);
const usdShort = v => v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + Math.round(v / 1e3) + 'K';
const flowOff = () => HUD.off || S.replay != null || S.flow?.symbol !== S.symbol;
function barAt(t) { const c = S.candles, l = idxOfTime(t); if (l == null || !c.length) return -1; const i = Math.min(c.length - 1, Math.floor(l + 1e-9)); return i >= 0 && t < c[i].time + tfSec() ? i : -1; } // -1: no candle there (market closed)
// the largest orders as circles where they traded: green = a buyer started it, red = a seller
function drawBig(R) {
  bigHits = []; if (flowOff() || !HUD.big) return;
  const f = S.flow, r = chart.timeScale().getVisibleLogicalRange(); if (!r) return; const seen = [];
  for (const b of f.big) { const i = barAt(b[0] / 1000); if (i < r.from - 1 || i > r.to + 1 || i < 0) continue; const x = chart.timeScale().logicalToCoordinate(i), y = pToY(flowPx(b[1])); if (x != null && y != null && y > -20 && y < R.h + 20) seen.push({ b, x, y }); }
  seen.sort((p, q) => q.b[3] - p.b[3]); const top = seen.slice(0, 60);
  for (const h of top) {
    h.r = Math.min(20, 4 + 3.2 * Math.sqrt(h.b[3] / f.th - 0.6)); const col = h.b[4] > 0 ? COL.bull : COL.bear, hot = bigHot === h.b[0] + '|' + h.b[1];
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, 6.2832); ctx.fillStyle = rgba(col, hot ? 0.45 : 0.22); ctx.fill(); ctx.strokeStyle = hot ? '#fff' : rgba(col, 0.95); ctx.lineWidth = 1.2; ctx.stroke();
  }
  bigHits = top; const h = top.find(q => bigHot === q.b[0] + '|' + q.b[1]);
  if (h) { const right = h.x > R.w - 230; label(`Big ${h.b[4] > 0 ? 'buy' : 'sell'} ${usdShort(h.b[3])} at ${fmt(flowPx(h.b[1]))} · ${new Date(h.b[0]).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`, right ? h.x - h.r - 6 : h.x + h.r + 6, h.y, '#e6e6e6', { size: 11.5, bold: true, bg: 'rgba(16,16,16,.96)', align: right ? 'right' : 'left' }); }
}
$('#chartWrap').addEventListener('pointermove', e => {
  if (!bigHits.length && !bigHot) return; const q = cv.getBoundingClientRect(), x = e.clientX - q.left, y = e.clientY - q.top;
  const h = bigHits.filter(v => Math.hypot(v.x - x, v.y - y) <= v.r + 3).sort((a, b) => a.r - b.r)[0], id = h ? h.b[0] + '|' + h.b[1] : null; if (id !== bigHot) { bigHot = id; ovDirty++; requestOverlay(); }
}, { passive: true });
// the small setup that is running now: entry, stop and target, nothing else
function drawSmall(R) {
  if (!HUD.small || HUD.off || S.replay != null || tfSec() > 3600) return;
  for (const b of S.board || []) { if (!b.small || b.symbol !== S.symbol) continue;
    const q = b.rows.at(-1); if (q?.status !== 'open') continue; const t0 = q.t + (A.TF_SEC[b.tf] || 300); if (Date.now() / 1000 > t0 + b.hold) continue;
    const x = tToX(t0), x2 = Math.max(x + 90, tToX(Date.now() / 1000) + 40), y = pToY(q.entry), ys = pToY(q.sl), yt = pToY(q.tp); if ([x, y, ys, yt].some(v => v == null)) continue;
    ctx.fillStyle = rgba(COL.bear, 0.13); ctx.fillRect(x, Math.min(y, ys), x2 - x, Math.abs(ys - y)); ctx.fillStyle = rgba(COL.bull, 0.13); ctx.fillRect(x, Math.min(y, yt), x2 - x, Math.abs(yt - y)); line(x, y, x2, y, '#d6d6d6', 1.2);
    label(`Small ${q.dir > 0 ? 'buy' : 'sell'} ${fmt(q.entry)}`, x2 + 5, y, '#e6e6e6', { size: 11, bold: true, bg: 'rgba(12,12,12,.94)' }); label(`Stop ${fmt(q.sl)}`, x2 + 5, ys, '#ff8f98', { size: 10.5, bg: 'rgba(12,12,12,.94)' }); label(`Target ${fmt(q.tp)}`, x2 + 5, yt, '#6fd6ad', { size: 10.5, bg: 'rgba(12,12,12,.94)' });
  }
}
// volume at each price inside a candle; only candles whose every trade is known
function footOf(k, rowPx) {
  const f = S.flow, span = tfSec(), key = k.time + '|' + rowPx; if (f.bars.has(key)) return f.bars.get(key);
  let v = null; const scale = S.spotMatched ? S.scale || 1 : 1, size = f.step * scale, per = Math.max(1, Math.ceil(rowPx / size));
  if (f.since && k.time >= f.since && span <= 14400 && !f.gaps.some(g => g[0] < k.time + span && g[1] > k.time)) {
    const m = new Map(); let max = 0, buy = 0, sell = 0;
    for (let t = k.time; t < k.time + span; t += 60) for (const [b, p, q] of f.mins.get(t) || []) { const i = Math.floor(b / per); let x = m.get(i); if (!x) m.set(i, x = [0, 0]); x[0] += p; x[1] += q; buy += p; sell += q; }
    for (const x of m.values()) max = Math.max(max, x[0] + x[1]);
    if (m.size) v = { rows: [...m].sort((a, b) => b[0] - a[0]).map(([i, x]) => ({ lo: flowPx(i * per * f.step), hi: flowPx((i + 1) * per * f.step), buy: x[0], sell: x[1] })), max, buy, sell };
  }
  f.bars.set(key, v); return v;
}
const qty = v => v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'K' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'K' : v >= 10 ? String(Math.round(v)) : v > 0 ? v.toFixed(1) : '0';
const footZoom = () => { const n = S.candles.length, bars = Math.max(6, Math.floor(paneRect().w / 105)); chart.timeScale().setVisibleLogicalRange({ from: n - bars + 1, to: n + 1 }); if (tfSec() > 14400) toast('Buy and sell by price', 'Works on 1m to 4h candles.'); };
function drawFoot(R) {
  if (flowOff() || !HUD.foot || !S.flow.step) return;
  const c = S.candles, r = chart.timeScale().getVisibleLogicalRange(), a = Math.max(0, Math.floor(r.from)), z = Math.min(c.length - 1, Math.ceil(r.to)), w = R.w / (r.to - r.from); if (w < 24) return; // zoomed out: too small to read
  const y0 = pToY(c.at(-1).close), y1 = pToY(c.at(-1).close * 1.001); if (y0 == null || y1 == null) return;
  const pxPer = Math.abs(y1 - y0) / (c.at(-1).close * 0.001), row = 15 / pxPer, nice = [1, 2, 5, 10].map(m => m * 10 ** Math.floor(Math.log10(row))).find(v => v >= row), text = w >= 76;
  for (let i = a; i <= z; i++) {
    const v = footOf(c[i], nice); if (!v) continue; const x = chart.timeScale().logicalToCoordinate(i); if (x == null) continue; const half = w / 2 - 4;
    for (const q of v.rows) {
      const top = pToY(q.hi), h = pToY(q.lo) - top; if (top > R.h || top + h < 0) continue;
      ctx.fillStyle = 'rgba(9,9,9,.88)'; ctx.fillRect(x - half, top, half * 2, h - 1);
      ctx.fillStyle = rgba(COL.bear, 0.32); ctx.fillRect(x - half * q.sell / v.max, top, half * q.sell / v.max, h - 1); ctx.fillStyle = rgba(COL.bull, 0.32); ctx.fillRect(x, top, half * q.buy / v.max, h - 1);
      if (text && h >= 11) { ctx.font = `500 10.5px ${NUM_FONT}`; ctx.textBaseline = 'middle'; ctx.fillStyle = q.sell > q.buy * 2 ? '#ff8f98' : '#bdbdbd'; const s = qty(q.sell); ctx.fillText(s, x - 5 - ctx.measureText(s).width, top + h / 2); ctx.fillStyle = q.buy > q.sell * 2 ? '#6fd6ad' : '#bdbdbd'; ctx.fillText(qty(q.buy), x + 5, top + h / 2); }
    }
    line(x, pToY(v.rows[0].hi), x, pToY(v.rows.at(-1).lo), 'rgba(255,255,255,.14)');
    if (text) { const d = v.buy - v.sell, y = Math.min(R.h - 10, pToY(v.rows.at(-1).lo) + 11); label((d >= 0 ? '+' : '-') + qty(Math.abs(d)), x, y, d >= 0 ? COL.bull : COL.bear, { align: 'center', size: 11, bold: true }); }
  }
}
function drawNews(R) {
  if (!HUD.map || HUD.off || S.replay != null || tfSec() > 14400) return;
  for (const e of S.cond?.upcoming || []) { if (e.impact !== 'High') continue; const x = tToX(e.time); if (x == null || x < 0 || x > R.w - 4) continue; line(x, 0, x, R.h, 'rgba(216,182,94,.35)', 1, DASH.dotted); label(clip(e.title, 22), x + 5, R.h - 12, '#b79a55', { size: 10.5, bg: 'rgba(9,9,9,.9)' }); }
}
// right-side labels share one column and move apart, so two texts never sit on each other
let TAGS = [];
const tag = (text, y, col, prio = 2) => TAGS.push({ text, y, at: y, col, prio });
function flushTags(R) {
  const H = 17, t = TAGS.filter(q => q.y > -8 && q.y < R.h + 8).sort((p, q) => p.y - q.y || q.prio - p.prio); TAGS = [];
  for (const q of t) q.at = Math.max(9, q.y); for (let i = 1; i < t.length; i++) t[i].at = Math.max(t[i].at, t[i - 1].at + H);
  let floor = R.h - 9; for (let i = t.length - 1; i >= 0; i--) { t[i].at = Math.min(t[i].at, floor); floor = t[i].at - H; }
  for (const q of t) label(q.text, R.w - 8, q.at, q.col, { align: 'right', size: 10.5, bold: q.prio > 1, bg: 'rgba(9,9,9,.9)' });
}

// ---------------- top bar ----------------
const buildTfs = () => glide($('#tfs'), '.on', drawTfs);
function drawTfs() {
  const box = $('#tfs'); box.innerHTML = '';
  const list = TFS.includes(S.tf) ? TFS : [...TFS, S.tf];
  for (const tf of list) { const b = el('button', tf === S.tf ? 'on' : '', tf); b.onclick = () => setTf(tf); box.append(b); }
  const more = el('button', '', '<svg viewBox="0 0 10 6" width="9"><path d="M1 1l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.4"/></svg>'); more.title = 'More timeframes';
  more.onclick = () => openMenu(more, m => { for (const tf of ALL_TFS) mi(m, tf, false, () => { closeMenu(); setTf(tf); }, tf === S.tf ? '<span>•</span>' : '<span></span>'); });
  box.append(more);
}
// ---------------- every chart remembers its own setup ----------------
// S.charts[symbol] = timeframe, chart type, indicators, overlays, scripts, scale, marks and the zoom of each timeframe.
// Drawings (S.allDrawings) and alerts were already per market. Nothing done on one chart may change another.
S.charts = {}; const undoBy = {};
let viewKey = null; // "SYMBOL|tf" once that chart's own zoom is on screen (never record a zoom while loading)
const cloneInds = l => (l || []).map(({ id, name, params, color }) => ({ id, name, params: { ...(params || {}) }, color }));
function remember() {
  const old = S.charts[S.symbol] || {}, view = { ...(old.view || {}) };
  if (viewKey === S.symbol + '|' + S.tf && S.replay == null && S.candles.length) {
    const r = chart.timeScale().getVisibleLogicalRange(), n = S.candles.length;
    if (r) {
      const v = { bars: +(r.to - r.from).toFixed(1), right: +(r.to - n).toFixed(1) };
      if (v.right < -5) v.at = S.candles[Math.max(0, Math.min(n - 1, Math.round(r.to)))].time; // scrolled back: remember the date
      const ps = chart.priceScale('right'); if (!ps.options().autoScale) { const p = ps.getVisibleRange?.(); if (p) v.price = { from: p.from, to: p.to }; }
      view[S.tf] = v;
    }
  }
  S.charts[S.symbol] = { tf: S.tf, chartType: S.chartType, indicators: cloneInds(S.indicators), smc: { ...S.smc }, scriptsOn: (S.scripts || []).filter(x => x.enabled !== false).map(x => x.id), mode: logOn ? 1 : pctOn ? 2 : 0, marks: S.markers.slice(-200), view };
  return S.charts[S.symbol];
}
function recall(sym) {
  // a market opened for the first time starts clean, on the timeframe you were using
  const c = S.charts[sym] || { tf: S.tf, chartType: 'candles', indicators: [], smc: { ...Object.fromEntries(Object.keys(S.smc).map(k => [k, false])), swingLen: 5 }, scriptsOn: [], mode: 0, marks: [], view: {} };
  viewKey = null;
  S.tf = A.TF_SEC[c.tf] ? c.tf : S.tf; S.chartType = CHART_TYPES[c.chartType] ? c.chartType : 'candles';
  S.indicators = cloneInds(c.indicators); S.smc = { ...c.smc }; S.markers = [...(c.marks || [])];
  for (const x of S.scripts || []) x.enabled = (c.scriptsOn || []).includes(x.id);
  logOn = c.mode === 1; pctOn = c.mode === 2; chart.priceScale('right').applyOptions({ mode: c.mode || 0 });
  $('#logBtn').classList.toggle('on', logOn); $('#pctBtn')?.classList.toggle('on', pctOn);
  S.drawings = S.allDrawings[sym] ||= []; // right away, so nothing can be drawn into the previous market
  buildTfs(); updateSmcBtn(); ovDirty++;
}
function applyView() {
  const n = S.candles.length, v = S.charts[S.symbol]?.view?.[S.tf], ps = chart.priceScale('right');
  let to = n + 12, bars = Math.min(160, n) + 12;
  if (v && v.bars > 3) {
    bars = v.bars; to = n + v.right;
    if (v.at) { const i = v.at >= S.candles[0]?.time ? S.candles.findIndex(k => k.time >= v.at) : -1; to = i >= 0 ? i : n + 12; }
  }
  chart.timeScale().setVisibleLogicalRange({ from: to - bars, to });
  buildTools(); // the zoom out button belongs to the chart it was made on
  autoOn = !v?.price; ps.applyOptions({ autoScale: autoOn }); if (v?.price) try { ps.setVisibleRange?.(v.price); } catch {}
  $('#autoBtn').classList.toggle('on', autoOn);
  // the zoom can only be read back after the chart has drawn it; until then the saved one stays as it is
  const key = S.symbol + '|' + S.tf, gen = loadGen;
  requestAnimationFrame(() => requestAnimationFrame(() => { if (gen === loadGen && key === S.symbol + '|' + S.tf) viewKey = key; }));
}
// zoom, scale and marks have no save() of their own: save when this chart's setup really changed
let lastSetup = '';
setInterval(() => {
  if (!viewKey || S.replay != null || document.hidden) return;
  const now = JSON.stringify(remember()); if (now !== lastSetup) { if (lastSetup) save(); lastSetup = now; }
}, 2000);
async function setTf(tf) { if (!A.TF_SEC[tf]) throw new Error('Unknown timeframe ' + tf); remember(); viewKey = null; S.tf = tf; buildTfs(); VSC?.sync(); save(); await loadData(); }
async function setSymbol(sym) {
  const r = A.resolveSym(sym); sym = known(r) ? r : await realMarket(sym);
  remember(); S.symbol = sym; recall(sym); symUi(); S.selected = null; scriptMarkers = []; markersApi.setMarkers([]); save();
  const told = fetch('/api/state', { method: 'POST', body: JSON.stringify({ cid: CID, symbol: sym, tf: S.tf, smc: S.smc }) }).catch(() => {}); // the server (AI, desk, news) must know the market right away
  await Promise.all([loadData(), told]); if (S.symbol !== sym) return; pollSpot(); refreshConditions();
}
// the backtest box asks for forex spread in pips, everything else in dollars
function btSpread() { const fx = A.isFx(S.symbol); $('#btSp').value = fx ? A.FX[S.symbol] : A.spreadOf(S.symbol, currentPrice()); $('#btSpL').textContent = fx ? 'Spread (pips)' : 'Spread ($)'; }
function symUi() { VSC?.sync(); $('#symName').textContent = disp(S.symbol); const sp = $('#btSp'); if (sp) btSpread(); const t = [$('#tkSl'), $('#tkTp')]; if (symUi.last && symUi.last !== S.symbol) for (const i of t) i.value = ''; symUi.last = S.symbol; tkUnit = localStorage.kairoTkUnit === 'price' ? 'price' : 'pips'; tkUnitUi(); /* a gold stop must not stay in a Nasdaq ticket */ }
let menuOpen = null, menuDraw = null, pressed = null;
function openMenu(anchor, build, side) {
  const m = $('#menu'), again = menuOpen === anchor && m.classList.contains('on'); // a menu that redraws itself (a tick on or off) must not jump or blink
  const at = again ? m.scrollTop : 0; menuDraw = build;
  if (again && pressed === anchor) { pressed = null; return closeMenu(); } // the same button again: close
  m.className = 'menu' + (again ? ' on' + (m.classList.contains('up') ? ' up' : '') : ''); if (!again) m.style.cssText = ''; m.innerHTML = ''; build(m);
  menuOpen = anchor; if (again) { m.scrollTop = at; return; }
  const r = anchor.getBoundingClientRect(), below = innerHeight - r.bottom - 16, above = r.top - 18;
  if (!side && (r.top > innerHeight * 0.7 || (m.offsetHeight > below && above > below))) side = 'up'; // it opens where there is room
  const left = x => Math.max(8, Math.min(x, innerWidth - m.offsetWidth - 10));
  m.classList.toggle('up', side === 'up');
  if (side === 'right') { m.style.left = left(r.right + 8) + 'px'; m.style.maxHeight = innerHeight - 24 + 'px'; m.style.top = Math.max(12, Math.min(r.top, innerHeight - m.offsetHeight - 12)) + 'px'; }
  else if (side === 'up') { m.style.left = left(r.left) + 'px'; m.style.bottom = innerHeight - r.top + 8 + 'px'; m.style.maxHeight = Math.max(140, above) + 'px'; }
  else { m.style.left = left(r.left) + 'px'; m.style.top = r.bottom + 6 + 'px'; m.style.maxHeight = Math.max(140, below) + 'px'; }
  m.style.setProperty('--ox', Math.round(Math.max(0, Math.min(m.offsetWidth, r.left + r.width / 2 - parseFloat(m.style.left)))) + 'px'); // it grows out of the button you pressed
  m.classList.add('on');
}
function closeMenu() { $('#menu').classList.remove('on'); menuOpen = null; }
addEventListener('pointerdown', e => { pressed = menuOpen?.contains?.(e.target) ? menuOpen : null; if (menuOpen && !pressed && !e.target.closest('#menu')) closeMenu(); });
addEventListener('resize', () => { if (menuOpen) closeMenu(); });
// arrows move through a menu, Enter picks, Escape closes (also while you type in it)
addEventListener('keydown', e => {
  const m = $('#menu'); if (!menuOpen || !m.classList.contains('on')) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); const a = menuOpen; closeMenu(); a.focus?.({ preventScroll: true }); return; }
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key) || (e.target.closest?.('#menu') && e.target.matches('input:not([data-find]), textarea, select, button'))) return;
  const rows = [...m.querySelectorAll('.mi')].filter(x => x.onclick && x.offsetParent), i = rows.findIndex(x => x.classList.contains('kb')); if (!rows.length) return;
  if (e.key === 'Enter') { if (i < 0) return; e.preventDefault(); e.stopImmediatePropagation(); rows[i].click(); return; }
  e.preventDefault(); e.stopImmediatePropagation(); const j = i < 0 ? (e.key === 'ArrowDown' ? 0 : rows.length - 1) : (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  rows[i]?.classList.remove('kb'); rows[j].classList.add('kb'); rows[j].scrollIntoView({ block: 'nearest' });
}, true);
function mi(m, html, on, click, extra) { const r = el('div', 'mi' + (on ? ' on' : ''), `<span>${html}</span>${extra || '<span class="ck"></span>'}`); r.onclick = click; m.append(r); return r; }
// ---------------- find a market ----------------
const FIND = { XAUUSDT: 'gold xau', XAGUSDT: 'silver xag', QQQUSDT: 'nasdaq nas100 us100 nq qqq ustec', BTCUSDT: 'bitcoin btc', ETHUSDT: 'ethereum eth', EURUSD: 'fiber', GBPUSD: 'cable' };
const niceName = s => NICE[s] || (A.isFx(s) ? A.marketOf(s).name : 'Binance');
const known = s => A.isFx(s) || !!NICE[s] || S.watchlist.includes(s) || !!S.tickers[s];
// A name nobody knows is asked for first, so a typing mistake never empties the chart.
async function realMarket(text) {
  const s = A.resolveSym(text); if (known(s)) return s;
  const c = await post(`/api/klines?symbol=${encodeURIComponent(s)}&interval=1h&limit=2`, undefined, 'GET'); if (!c?.length) throw new Error(`There is no market called ${String(text).trim().toUpperCase()}.`);
  return s;
}
function findMarket(m) {
  m.classList.add('find');
  const inp = el('input'), list = el('div', 'mlist'); inp.placeholder = 'Search markets'; inp.dataset.find = '1'; inp.spellcheck = false; m.append(inp, list);
  const all = [...new Set([...S.watchlist, ...Object.keys(A.FX), ...Object.keys(FIND)])];
  const go = async s => {
    let real; try { real = await realMarket(s); } catch (e) { const n = list.querySelector('.mnone') || list.appendChild(el('div', 'mnone')); n.textContent = e.message; return; }
    closeMenu(); if (real !== S.symbol) said('Could not open ' + disp(real), setSymbol(real));
  };
  const draw = () => {
    const q = inp.value.trim().toLowerCase().replace(/[\/\s]+/g, ' '), flat = q.replace(/ /g, ''); list.innerHTML = '';
    const hit = s => !q || disp(s).toLowerCase().includes(flat) || s.toLowerCase().includes(flat) || `${niceName(s)} ${FIND[s] || ''}`.toLowerCase().includes(q);
    const add = (title, L) => {
      if (!L.length) return; list.append(el('div', 'mh', title));
      for (const s of L) { const t = tick[s], p = moved(t); const r = mi(list, `${symIcon(s)}<b>${esc(disp(s))}</b><small>${esc(niceName(s))}</small>`, false, () => go(s), t ? `<span class="mp"><b>${fmt(t.c, priceDecimals(s, t.c))}</b><small class="${pctCls(p)}">${pctText(p)}</small></span>` : '<span></span>'); if (s === S.symbol) r.classList.add('cur'); }
    };
    add(q ? 'Markets' : 'My markets', S.watchlist.filter(hit)); add(q ? 'Other markets' : 'More markets', all.filter(s => !S.watchlist.includes(s) && hit(s)));
    if (q && !list.children.length) mi(list, `Look for <b>${esc(inp.value.trim().toUpperCase())}</b>`, false, () => go(inp.value), '<span></span>');
    if (q) list.querySelector('.mi')?.classList.add('kb');
  };
  inp.oninput = draw; draw(); setTimeout(() => inp.focus(), 30);
}
$('#symBtn').onclick = e => openMenu(e.currentTarget, findMarket);
$('#typeBtn').onclick = e => openMenu(e.currentTarget, m => {
  for (const [k, v] of Object.entries(CHART_TYPES)) { const r = mi(m, `<svg viewBox="0 0 20 20" class="ti">${v.icon}</svg>${v.label}`, false, () => { closeMenu(); setChartType(k); }, '<span></span>'); if (k === S.chartType) r.classList.add('cur'); }
});
const redraw = () => { if (menuOpen) openMenu(menuOpen, menuDraw); };
$('#indBtn').onclick = e => openMenu(e.currentTarget, m => {
  const has = (name, len) => S.indicators.find(i => i.name === name && (!len || i.params?.length === len));
  const tog = (name, params) => { const f = has(name, params?.length); if (f) S.indicators = S.indicators.filter(i => i !== f); else S.indicators.push({ id: uid('i'), name, params: params || {} }); buildIndicators(); save(); redraw(); };
  m.append(el('div', 'mh', 'On the chart'));
  for (const n of [20, 50, 200]) mi(m, `EMA ${n}`, has('ema', n), () => tog('ema', { length: n }));
  mi(m, 'SMA 20', has('sma', 20), () => tog('sma', { length: 20 }));
  mi(m, 'VWAP (daily)', has('vwap'), () => tog('vwap'));
  mi(m, 'Bollinger Bands', has('bb'), () => tog('bb'));
  mi(m, 'Volume', has('volume'), () => tog('volume'));
  mi(m, 'Delta (buy minus sell)', has('delta'), () => tog('delta'));
  m.append(el('div', 'mh', 'Below the chart'));
  mi(m, 'RSI 14', has('rsi'), () => tog('rsi'));
  mi(m, 'MACD', has('macd'), () => tog('macd'));
  mi(m, 'ATR 14', has('atr'), () => tog('atr'));
  m.append(el('div', 'mh', 'My scripts'));
  if (!(S.scripts || []).length) m.append(el('div', 'mi', '<span class="sub">Ask Claude to write one, e.g. "make an indicator that marks London breakouts".</span><span></span>'));
  for (const sc of S.scripts || []) {
    const r = mi(m, esc(sc.name) + (sc.lastError ? ' <span class="bear">· error</span>' : ''), sc.enabled !== false, () => { sc.enabled = sc.enabled === false; save(); refreshScripts(true); redraw(); });
    const x = el('button', 'mx', '×'); x.title = 'Delete script'; x.onclick = async ev => { ev.stopPropagation(); closeMenu(); if (await askYes(`Delete “${sc.name}”?`, 'The script is removed from every chart. This can\'t be undone.')) { S.scripts = S.scripts.filter(q => q !== sc); save(); refreshScripts(true); } }; r.lastChild.before(x);
  }
});
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SMC_ITEMS = [['structure', 'Structure (BOS / CHoCH)'], ['swings', 'Swing labels (HH HL LH LL)'], ['ob', 'Order blocks'], ['fvg', 'Fair value gaps'], ['sweeps', 'Liquidity sweeps'], ['eq', 'Equal highs / lows'], ['pd', 'Premium / discount'], ['levels', 'PDH PDL PWH PWL'], ['sessions', 'Sessions (Asia / London / NY)']];
$('#smcBtn').onclick = e => openMenu(e.currentTarget, m => {
  for (const [k, t] of SMC_ITEMS) mi(m, t, S.smc[k], () => { S.smc[k] = !S.smc[k]; if (S.ov?.old) recompute(); ovDirty++; requestOverlay(); save(); updateSmcBtn(); redraw(); });
  const r = el('div', 'mi', '<span>Swing length</span>'); const n = el('input', 'num'); n.type = 'number'; n.min = 2; n.max = 30; n.value = S.smc.swingLen || 5;
  n.onchange = () => { S.smc.swingLen = Math.max(2, Math.min(30, +n.value)); save(); recompute(); }; r.append(n); m.append(r);
});
function updateSmcBtn() { $('#smcBtn').classList.toggle('on', SMC_ITEMS.some(([k]) => S.smc[k])); }
$('#alertBtn').onclick = async () => {
  const sym = S.symbol, def = currentPrice(), v = await askText(`Alert when ${disp(sym)} reaches`, def ? String(rDec(def)) : ''); if (!v) return;
  addAlert(num(v), 'cross', sym);
};
const ALERT_SAYS = { cross: 'when price reaches', above: 'when price rises above', below: 'when price falls below' };
async function addAlert(price, cond = 'cross', symbol = S.symbol) {
  if (!price) { toast('Alert not set', `Type a price, for example ${fmt(currentPrice())}.`); return false; }
  if (!await said('Alert not set', post('/api/alerts', { symbol, price, cond }))) return false;
  toast('Alert set', `${disp(symbol)} ${ALERT_SAYS[cond]} ${pfmt(price, symbol)}`); return true;
}
$('#shotBtn').onclick = () => { const r = cmds.screenshot(); const a = el('a'); a.href = r.dataUrl; a.download = `kairo-${S.symbol}-${S.tf}-${Date.now()}.png`; a.click(); };

// ---------------- bottom bar ----------------
const RANGES = [['1D', 1], ['5D', 5], ['1M', 30], ['3M', 90], ['6M', 180], ['1Y', 365], ['All', 0]];
const RANGE_TF = { 1: '1m', 5: '5m', 30: '30m', 90: '1h', 180: '4h', 365: '1d', 0: '1d' };
(function buildRanges() {
  const box = $('#ranges');
  for (const [lbl, days] of RANGES) {
    const b = el('button', '', lbl); b.title = days ? `Last ${lbl}` : 'All loaded history';
    b.onclick = async () => {
      glide(box, '.on', () => box.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)));
      const need = RANGE_TF[days]; const bars = days * 86400 / A.TF_SEC[S.tf];
      if ((days && bars > 1400) || (!days && S.tf !== '1d' && S.tf !== '1w')) await setTf(need);
      if (!days || !S.candles.length) { chart.timeScale().fitContent(); return; }
      const last = S.candles[S.candles.length - 1].time; zoomTimes(last - days * 86400, last);
    };
    box.append(b);
  }
})();
function zoomTimes(from, to, pad = 6) { const f = idxOfTime(from), t = idxOfTime(to); if (f == null || t == null) return; glideTo(Math.max(0, f), t + pad); }
$('#fitBtn')?.addEventListener('click', () => { chart.timeScale().fitContent(); chart.priceScale('right').applyOptions({ autoScale: true }); autoOn = true; $('#autoBtn').classList.add('on'); });
// the classic look keeps its own way to the VS Code look
if (!isVsc()) { const b = el('button', 'bbtn', 'VS Code look'); b.title = 'Switch to the VS Code look'; b.onclick = () => setLook('vscode'); $('#pctBtn').before(b); const n = el('span', 'clock'); n.id = 'nextOpen'; n.style.marginRight = '14px'; $('#clock').before(n); const w = el('button', 'news'); w.id = 'newsChip'; w.onclick = () => showPanel('desk'); n.before(w); }
$('#gotoBtn').onclick = e => openMenu(e.currentTarget, m => {
  m.append(el('div', 'mh', 'Go to date'));
  const inp = el('input'); inp.type = 'datetime-local'; m.append(inp);
  const go = el('button', 'btn', 'Go'); go.style.width = '100%'; m.append(go);
  go.onclick = () => { if (inp.value) { goTo(Math.floor(new Date(inp.value).getTime() / 1000)); closeMenu(); } };
});
let logOn = false, pctOn = false, autoOn = true, lastPanel = 'chat';
$('#pctBtn')?.addEventListener('click', () => {
  pctOn = !pctOn; if (pctOn) logOn = false;
  chart.priceScale('right').applyOptions({ mode: pctOn ? 2 : 0 });
  $('#pctBtn').classList.toggle('on', pctOn); $('#logBtn').classList.toggle('on', logOn);
});
$('#logBtn').onclick = () => {
  logOn = !logOn; if (logOn) pctOn = false;
  chart.priceScale('right').applyOptions({ mode: logOn ? 1 : 0 });
  $('#logBtn').classList.toggle('on', logOn); $('#pctBtn')?.classList.toggle('on', pctOn);
};
$('#autoBtn').onclick = () => { autoOn = !autoOn; chart.priceScale('right').applyOptions({ autoScale: autoOn }); $('#autoBtn').classList.toggle('on', autoOn); };
$('#expandBtn')?.addEventListener('click', () => {
  if (VSC) return VSC.expand();
  if (S.panel) { lastPanel = S.panel; showPanel(null); $('#expandBtn').classList.add('on'); }
  else { showPanel(lastPanel || 'chat'); $('#expandBtn').classList.remove('on'); }
});
chart.priceScale('right').applyOptions({}); // keep
const pad2 = n => String(n).padStart(2, '0'), zone = () => { const m = -new Date().getTimezoneOffset(), h = Math.floor(Math.abs(m) / 60); return `UTC${m < 0 ? '-' : '+'}${h}${m % 60 ? ':' + pad2(Math.abs(m) % 60) : ''}`; };
setInterval(() => {
  const d = new Date(); put($('#clock'), `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} (${zone()})`); const nb = $('#nextOpen'); if (nb) { const nx = A.nextOpen(S.symbol); put(nb, nx?.text || ''); nb.title = nx?.title || ''; }
  const p = currentPrice(), title = p == null ? 'Kairo' : `${fmt(p)} · ${A.marketOf(S.symbol).label} · Kairo`; if (document.title !== title) document.title = title;
  if (!autoOn && chart.priceScale('right').options().autoScale) { autoOn = true; $('#autoBtn').classList.add('on'); } }, 1000);
chartEl.addEventListener('wheel', () => {}, { passive: true });

// ---------------- right panel ----------------
const PANELS = [
  ['chat', 'AI Assistant', '<path d="M4 4h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/>'],
  ['watch', 'Watchlist', '<path d="M3 6h14M3 10h14M3 14h9"/><circle cx="15.5" cy="14.5" r="2"/>'],
  ['trade', 'Paper trading', '<path d="M3 15l4-4 3 3 7-8"/><path d="M13 6h4v4"/>'],
  ['backtest', 'Backtest', '<path d="M3 17h14M5 13l3-4 3 2 4-6"/><circle cx="15" cy="5" r="1.5"/>'],
  ['analysis', 'Analysis', '<path d="M3 17V9M8 17V4M13 17v-6M18 17v-9"/>'],
  ['scan', 'Scanner', '<circle cx="9" cy="9" r="5.5"/><path d="m13 13 4 4M6.5 9h5M9 6.5v5"/>'],
  ['alerts', 'Alerts', '<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 1.5h-13zM8 17.5a2 2 0 0 0 4 0"/>'],
  ['objects', 'Object tree', '<path d="M4 4h5v5H4zM11 11h5v5h-5zM6.5 9v4.5H11"/>'],
];
function buildRail() {
  const r = $('#rail'); r.innerHTML = '';
  for (const [id, title, ic] of PANELS) {
    const b = el('button', S.panel === id ? 'on' : '', `<svg viewBox="0 0 20 20">${ic}</svg>${id === 'chat' ? '<span class="dot" id="chatDot"></span>' : id === 'trade' ? '<span class="dot"></span>' : ''}`); b.title = title; b.dataset.p = id;
    b.onclick = () => showPanel(S.panel === id ? null : id); r.append(b);
  }
}
let VSC = null; // the VS Code look (vscode.js), set at startup
// A closed panel does no work: it is drawn when it opens and kept up to date while it is open.
const paneOn = id => $('#p-' + id).classList.contains('on') && !$('#app').classList.contains(VSC ? 'noside' : 'nopanel');
function drawPane(id) { ({ watch: renderWatch, trade: () => { renderPaper(); updateOrderBar(); tkInfo(); }, analysis: renderAnalysis, alerts: renderAlerts, objects: renderObjects })[id]?.(); }
function showPanel(id) {
  if (id === 'desk') return; // the Desk panel was removed (its alerts still arrive as notifications)
  if (VSC) return VSC.show(id);
  S.panel = id; localStorage.kairoPanel = id || '';
  $('#app').classList.toggle('nopanel', !id);
  document.querySelectorAll('#rail button').forEach(b => b.classList.toggle('on', b.dataset.p === id));
  document.querySelectorAll('#panel .pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + id));
  const P = PANELS.find(p => p[0] === id); $('#panelTitle').textContent = P ? P[1] : '';
  const act = $('#panelActions'); act.innerHTML = '';
  if (id === 'chat') chatHeader(); else drawPane(id);
  if (id === 'chat') setTimeout(() => $('#chatInput').focus(), 50);
}
function chatHeader() {
  const act = $('#panelActions'); act.innerHTML = '';
  {
    $('#panelTitle').innerHTML = `<button class="ct-btn" id="chatTitle" title="Chat history"><span>${esc(S.chatTitle || 'AI Assistant')}</span><svg viewBox="0 0 10 6" width="9"><path d="M1 1l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.4"/></svg></button>`;
    $('#chatTitle').onclick = e => openChatHistory(e.currentTarget);
    const kb = el('button', 'tbtn icon', '<svg viewBox="0 0 20 20" width="15"><circle cx="7" cy="10" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 10h7M14 10v3M16.5 10v2.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>');
    kb.title = 'AI provider keys (Gemini & Claude)'; kb.onclick = e => openKeysMenu(e.currentTarget); act.append(kb);
    const b = el('button', 'tbtn icon', '<svg viewBox="0 0 20 20" width="15"><path d="M10 4v12M4 10h12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'); b.title = 'New chat'; b.onclick = () => said('No new chat', post('/api/chat/reset')); act.append(b);
  }
}
{
  const setW = w => document.documentElement.style.setProperty('--panelW', Math.round(w) + 'px'), w0 = +localStorage.kairoPanelW; if (w0) setW(w0);
  // the chat sits left of the chart in the Antigravity look, right of it in the others
  dragEdge($('#resizer'), { width: () => $('#panel').getBoundingClientRect().width, set: w => (document.body.classList.contains('agy') ? liveColumn('chat', w) : setW(w)), done: w => { if (document.body.classList.contains('agy')) liveColumn('chat', null); if (VSC) return VSC.sized('chat', w); setW(w); localStorage.kairoPanelW = w; }, min: 280, max: () => (VSC ? VSC.most('chat') : Math.max(420, innerWidth * .55)), flip: () => !document.body.classList.contains('agy') });
}

// watchlist with live prices
let wlWs = null; const tick = {};
// the change since the day opened, one way everywhere; nothing that rounds to zero gets a sign or a colour
const moved = t => { const v = t?.o > 0 ? (t.c - t.o) / t.o * 100 : null; return v != null && Math.abs(v) < .005 ? 0 : v; }, pctText = v => { if (v == null) return ''; if (Math.abs(v) < .005) v = 0; return `${v > 0 ? '+' : ''}${v.toFixed(2)}%`; }, pctCls = (v, up = 'bull', down = 'bear') => (v > 0 ? up : v < 0 ? down : '');
// Live prices from your broker, several times a second: forex, gold, silver and the Nasdaq alike.
function onBoard(board) {
  for (const [sym, q] of Object.entries(board)) {
    (S.broker ||= {})[sym] = { bid: q.bid, ask: q.ask };
    const prev = tick[sym]?.c, open = q.o || tick[sym]?.o || q.bid;
    tick[sym] = { c: q.bid, o: open, dir: prev == null || prev === q.bid ? tick[sym]?.dir || 0 : Math.sign(q.bid - prev) };
    S.tickers[sym] = { price: q.bid, open, pct: ((q.bid - open) / open) * 100, high: q.h, low: q.l, at: Date.now() };
    updateWatchRow(sym);
  }
  if (board[S.symbol] && S.replay == null) { S.liveTick = board[S.symbol].bid; liveLabels(); }
}
// Trend, range and news of every pair: for the ticket's news warning and for the AI.
async function refreshBoard() { try { const r = await fetch('/api/fx/board'); if (r.ok) S.fxBoard = await r.json(); } catch {} }
setTimeout(refreshBoard, 1500); setInterval(() => { if (!document.hidden) refreshBoard(); }, 60000);
function connectWatch() {
  if (wlWs) { wlWs.onclose = null; wlWs.onerror = null; try { wlWs.close(); } catch {} wlWs = null; }
  const onExchange = S.watchlist.filter(s => !A.isFx(s)); // forex rows are fed by MetaTrader 5
  if (!onExchange.length) return;
  wlWs = new WebSocket('wss://fstream.binance.com/market/stream?streams=' + onExchange.map(s => s.toLowerCase() + '@miniTicker').join('/'));
  wlWs.onmessage = ev => {
    let d; try { d = JSON.parse(ev.data).data; } catch { return; } if (!d || !S.broker || S.broker[d.s]) return; // your broker quotes this market: one price, never two feeds taking turns
    // the day's open comes from the server, so the change means the same everywhere; matched markets (gold, Nasdaq) only move here while their chart is open
    const c = A.marketOf(d.s).hours ? toPx(d.s, +d.c) : +d.c, op = S.tickers[d.s]?.open;
    if (c == null || !(op > 0)) return;
    const prev = tick[d.s]?.c;
    tick[d.s] = { c, o: op, dir: prev == null ? 0 : Math.sign(c - prev) };
    S.tickers[d.s] = { ...S.tickers[d.s], price: c, pct: ((c - op) / op) * 100, at: Date.now() };
    updateWatchRow(d.s);
    if (d.s === S.symbol) { updateQuote(); updateOrderBar(); }
  };
  wlWs.onerror = () => { try { wlWs?.close(); } catch {} };
  wlWs.onclose = () => setTimeout(connectWatch, 3000);
}
const NICE = { XAUUSDT: 'Gold', QQQUSDT: 'Nasdaq 100', XAGUSDT: 'Silver', BTCUSDT: 'Bitcoin', ETHUSDT: 'Ethereum', SOLUSDT: 'Solana' };
function renderWatch() {
  if (!paneOn('watch')) return;
  morph($('#wlList'), S.watchlist.map(s => {
    const t = tick[s], ch = moved(t);
    return `<div class="wl ${s === S.symbol ? 'sel' : ''}" data-key="${esc(s)}" data-s="${esc(s)}">${symIcon(s)}<div class="s"><b>${esc(disp(s))}</b><small>${esc(niceName(s))}</small></div><div class="p">${t ? fmt(t.c, priceDecimals(s, t.c)) : '—'}</div><div class="c ${pctCls(ch)}">${pctText(ch)}</div><button class="x" title="Remove from the list" aria-label="Remove ${esc(disp(s))}">×</button></div>`;
  }).join('') || '<div class="empty">The list is empty. Add a market above.</div>');
}
function updateWatchRow(s) {
  if (!paneOn('watch')) return; const t = tick[s], r = t && $(`.wl[data-s="${s}"]`); if (!r) return;
  const p = r.querySelector('.p'), c = r.querySelector('.c'), ch = moved(t);
  put(p, fmt(t.c, priceDecimals(s, t.c))); p.classList.toggle('up', t.dir > 0); p.classList.toggle('dn', t.dir < 0);
  put(c, pctText(ch)); c.classList.toggle('bull', ch > 0); c.classList.toggle('bear', ch < 0);
}
const setWatch = list => { S.watchlist = list; settle($('#wlList'), renderWatch); save(); connectWatch(); VSC?.sync(); };
$('#wlList').onclick = e => {
  const s = e.target.closest('.wl')?.dataset.s; if (!s) return;
  if (e.target.closest('.x')) setWatch(S.watchlist.filter(x => x !== s)); else if (s !== S.symbol) said('Could not open ' + disp(s), setSymbol(s));
};
$('#wlAdd').onkeydown = async e => {
  const i = e.currentTarget, text = i.value.trim(); if (e.key !== 'Enter' || !text) return;
  i.disabled = true;
  try { const s = await realMarket(text); if (S.watchlist.includes(s)) throw new Error(`${disp(s)} is already in your list.`); setWatch([...S.watchlist, s]); i.value = ''; } catch (x) { toast('Not added', x.message); }
  i.disabled = false; i.focus();
};

const SWING = { HH: 'Higher high', HL: 'Higher low', LH: 'Lower high', LL: 'Lower low' };
function renderAnalysis() {
  if (!paneOn('analysis')) return; const c = S.candles, box = $('#p-analysis');
  if (c.length < 60) { morph(box, '<div class="empty">Not enough candles on this chart yet.</div>'); return; }
  const a = A.analyze(c, { swingLen: S.smc.swingLen }), way = d => (/^bull/.test(d) ? 'up' : /^bear/.test(d) ? 'down' : 'flat'), tone = d => ({ up: 'bull', down: 'bear', flat: '' })[way(d)];
  const row = (k, v, cls = '', at = null, tip = '') => `<div class="an-r ${at != null ? 'go' : ''}" data-key="${esc(k)}"${at != null ? ` data-p="${at}"` : ''}${tip ? ` title="${esc(tip)}"` : ''}><span>${k}</span><b class="${cls}">${v}</b></div>`;
  const zone = (k, z, tip) => row(k, z ? `${fmt(z.bottom)} – ${fmt(z.top)}` : 'none', z ? '' : 'none', z ? A.rp((z.top + z.bottom) / 2) : null, tip), level = (k, v) => row(k, v == null ? '—' : fmt(v), '', v);
  const inside = [...a.inOB.map(x => `${x.dir === 'bull' ? 'bullish' : 'bearish'} block`), ...a.inFVG.map(x => `${x.dir === 'bull' ? 'bullish' : 'bearish'} gap`)], e = a.lastEvent, s = a.recentSweep, pd = a.premiumDiscount, K = a.keyLevels;
  morph(box, `<div class="an-top ${tone(a.bias)}" data-key="top"><b>${a.bias[0].toUpperCase() + a.bias.slice(1)}</b><span>${disp(S.symbol)} · ${S.tf} · ${S.replay != null ? 'replay' : 'live'}</span></div>
    <div class="an" data-key="now">${row('Score', `${a.score > 0 ? '+' : ''}${a.score}`, '', null, 'Structure, averages and sweeps added up. +2 or more is bullish, -2 or less is bearish.')}${row('Trend', way(a.trend), tone(a.trend))}
      ${e ? row('Last break', `${e.type} ${way(e.dir)}, ${e.barsAgo} candles ago`, tone(e.dir), null, e.type === 'CHoCH' ? 'CHoCH: the first break against the trend' : 'BOS: a break in the direction of the trend') + level('Broken level', e.level) : row('Last break', 'none', 'none')}
      ${row('Place in the range', pd ? `${pd.zone === 'premium' ? 'high' : pd.zone === 'discount' ? 'low' : 'middle'}, ${pd.pct}%` : '—')}${row('RSI 14', fmt(a.rsi, 1))}${row('Usual candle (ATR)', A.isFx(S.symbol) && a.atr != null ? `${(a.atr / A.pipOf(S.symbol)).toFixed(1)} pips` : fmt(a.atr))}${level('Average 50', a.ema50)}${level('Average 200', a.ema200)}</div>
    <div class="h">Zones</div><div class="an" data-key="zones">${row('Price is inside', inside.length ? inside.join(', ') : 'none', inside.length ? '' : 'none')}${zone('Bullish block', a.nearestBullOB, 'Order block: the last down candle before a strong move up')}${zone('Bearish block', a.nearestBearOB, 'Order block: the last up candle before a strong move down')}${zone('Bullish gap', a.nearestBullFVG, 'Fair value gap left by a fast move up')}${zone('Bearish gap', a.nearestBearFVG, 'Fair value gap left by a fast move down')}
      ${s ? row('Last sweep', `${way(s.dir)} from ${fmt(s.level)}`, tone(s.dir), s.level, 'Price took the orders beyond a level, then came back') : row('Last sweep', 'none', 'none')}${a.equalLevels.map((q, i) => row(q.type === 'EQH' ? 'Equal highs' : 'Equal lows', fmt(q.price), '', q.price).replace('data-key="', `data-key="${i}`)).join('')}</div>
    <div class="h">Key levels</div><div class="an" data-key="levels">${level('Yesterday high', K.pdh)}${level('Yesterday low', K.pdl)}${level('Last week high', K.pwh)}${level('Last week low', K.pwl)}${a.swings.slice(-4).map((q, i) => level(SWING[q.label] || q.label || 'Swing', q.price).replace('data-key="', `data-key="${i}`)).join('')}</div>`);
}
$('#p-analysis').onclick = e => { const r = e.target.closest('[data-p]'); if (r) cmds.spotlight({ price: +r.dataset.p, text: r.firstChild.textContent, ms: 4500 }); };
function renderScan(res) {
  const by = new Map(); for (const r of res.rows || []) (by.get(r.symbol) || by.set(r.symbol, []).get(r.symbol)).push(r);
  const word = r => r.bias === 'bullish' ? '↑ Up' : r.bias === 'bearish' ? '↓ Down' : '· Flat';
  $('#scanOut').innerHTML = [...by].map(([sym, rows]) => { const ok = rows.filter(r => !r.error), up = ok.filter(r => r.bias === 'bullish').length, dn = ok.filter(r => r.bias === 'bearish').length;
    return `<div class="sc-h">${symIcon(sym)}<b>${esc(disp(sym))}</b><span>${up === ok.length && up ? 'all up' : dn === ok.length && dn ? 'all down' : `${up} up · ${dn} down`}</span></div>${rows.map(r => r.error ? `<div class="sc-r"><b>${r.tf}</b><span class="sub">${esc(r.error)}</span></div>` : `<button class="sc-r" data-s="${esc(r.symbol)}" data-tf="${r.tf}" title="${esc(`Trend ${r.trend}. Last break: ${r.lastEvent ? `${r.lastEvent.type} ${r.lastEvent.dir}, ${r.lastEvent.barsAgo} candles ago` : 'none'}${r.recentSweep ? `. ${r.recentSweep.dir} sweep at ${r.recentSweep.level}` : ''}`)}"><b>${r.tf}</b><span>${word(r)}</span><em>${r.premiumDiscount ? (r.premiumDiscount.zone === 'premium' ? 'high in range' : 'low in range') : ''}</em><i>RSI ${fmt(r.rsi, 0)}</i></button>`).join('')}`; }).join('') + `<div class="sc-t">Checked ${new Date(res.at * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Click a row to open it.</div>`;
  $('#scanOut').querySelectorAll('button[data-s]').forEach(tr => tr.onclick = async () => { if (tr.dataset.s !== S.symbol) await setSymbol(tr.dataset.s); await setTf(tr.dataset.tf); });
}
$('#scanBtn').onclick = async () => {
  const b = $('#scanBtn'); b.disabled = true; b.textContent = 'Scanning…';
  $('#scanOut').classList.add('loading');
  const r = await said('Scan failed', post('/api/scan', { symbols: $('#scanWatch').checked ? S.watchlist : [S.symbol] })); if (r) renderScan(r);
  $('#scanOut').classList.remove('loading'); b.disabled = false; b.textContent = 'Scan all timeframes';
};
let alertsOld = false;
const ALERT_ROW = { cross: 'at', above: 'above', below: 'below' };
function renderAlerts() {
  if (!paneOn('alerts')) return; const L = $('#alertList'), on = S.alerts.filter(a => a.active).reverse(), off = S.alerts.filter(a => !a.active).reverse();
  $('#alPrice').placeholder = fmt(currentPrice());
  const row = a => {
    const sub = [a.active ? '' : 'Hit ' + new Date(a.triggered).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }), a.note || ''].filter(Boolean).join(' · ');
    return `<div class="li ${a.active ? '' : 'hit'}" data-key="${esc(a.id)}" data-id="${esc(a.id)}" title="${esc(a.note || 'Show on the chart')}">${symIcon(a.symbol)}<span class="grow"><span>${esc(disp(a.symbol))} ${ALERT_ROW[a.cond] || a.cond} ${pfmt(a.price, a.symbol)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span><button class="x" data-a="del" title="Remove" aria-label="Remove this alert">×</button></div>`;
  };
  settle(L, () => morph(L, (on.map(row).join('') || '<div class="empty" data-key="none">No active alerts. Add one above, or right-click the chart.</div>')
    + (off.length ? `<div class="al-old" data-key="old"><button data-a="old">${off.length} finished ${alertsOld ? '▴' : '▾'}</button><button data-a="clear">Remove all</button></div>${alertsOld ? off.slice(0, 30).map(row).join('') : ''}` : '')));
}
const dropAlert = id => said('Not removed', post('/api/alerts?id=' + encodeURIComponent(id), undefined, 'DELETE'));
$('#alertList').onclick = async e => {
  const k = e.target.closest('[data-a]')?.dataset.a, a = S.alerts.find(x => x.id === e.target.closest('[data-id]')?.dataset.id);
  if (k === 'old') { alertsOld = !alertsOld; renderAlerts(); return; }
  if (k === 'clear') { for (const x of S.alerts.filter(q => !q.active)) if (!await dropAlert(x.id)) break; return; }
  if (!a) return; if (k === 'del') return dropAlert(a.id);
  if (a.symbol !== S.symbol) await said('Could not open ' + disp(a.symbol), setSymbol(a.symbol)); if (S.symbol === a.symbol) cmds.spotlight({ price: a.price, text: 'Alert', ms: 4000 });
};
$('#alForm').onsubmit = async e => { e.preventDefault(); const i = $('#alPrice'); if (await addAlert(num(i.value), $('#alCond').value)) i.value = ''; i.focus(); };
function renderObjects() {
  if (!paneOn('objects')) return; const L = $('#objList');
  $('#clrMine').disabled = !S.drawings.some(d => d.by === 'you'); $('#clrClaude').disabled = !S.drawings.some(d => d.by === 'claude');
  settle(L, () => morph(L, [...S.drawings].reverse().map(d => {
    const at = d.type === 'hline' ? fmt(d.points[0].price) : d.type === 'vline' ? new Date(d.points[0].time * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : [...new Set(d.points.slice(0, 3).map(p => fmt(p.price)))].join(' → ');
    return `<div class="li ${S.selected === d.id ? 'sel' : ''}" data-key="${esc(d.id)}" data-id="${esc(d.id)}" title="Show on the chart"><span class="sw" style="background:${esc(d.color || (d.by === 'claude' ? COL.gold : '#e6e6e6'))}"></span><span class="grow"><span>${esc(NAMES[d.type] || d.type)}${d.text ? ' · ' + esc(d.text) : ''}</span><small>${at}${d.by === 'claude' ? ' · AI' : d.by === 'backtest' ? ' · backtest' : ''}</small></span><button class="x" title="Remove" aria-label="Remove this drawing">×</button></div>`;
  }).join('') || `<div class="empty" data-key="none">No drawings on ${esc(disp(S.symbol))} yet. Pick a tool at the left edge of the chart, or ask the AI to mark levels.</div>`));
}
$('#objList').onclick = e => {
  const d = S.drawings.find(x => x.id === e.target.closest('[data-id]')?.dataset.id); if (!d) return;
  if (e.target.closest('.x')) { pushUndo(); removeDrawing(d.id); return; }
  S.selected = d.id; renderObjects(); goTo(d.points[0].time);
};
const clearBy = by => { const n = S.drawings.filter(d => d.by === by).length; if (!n) return; setDrawings(S.drawings.filter(d => d.by !== by)); toast(`${n} drawing${n > 1 ? 's' : ''} removed`, 'Ctrl+Z brings them back.'); };
$('#clrMine').onclick = () => clearBy('you');
$('#clrClaude').onclick = () => clearBy('claude');
// Messages at the corner: they stack, make room for each other, and wait while the pointer is on them.
function dropToast(t, ms) {
  const box = $('#toast'); settle(box, () => { box.append(t); while (box.children.length > 4) box.firstChild.remove(); });
  let timer; const arm = () => { timer = setTimeout(() => leave(t, () => settle(box, () => t.remove())), ms); };
  t.onpointerenter = () => clearTimeout(timer); t.onpointerleave = arm; arm();
}
function toast(title, text) {
  const t = el('div', 'toast', '<b></b><span></span>'); t.querySelector('b').textContent = title; t.querySelector('span').textContent = text || ''; if (!text) t.lastChild.remove();
  dropToast(t, 6000);
}
function goTo(time, bars) {
  const i = idxOfTime(time); if (i == null) return;
  const r = chart.timeScale().getVisibleLogicalRange(); const span = bars || (r ? r.to - r.from : 150);
  glideTo(i - span * 0.6, i + span * 0.4);
}

// ---------------- chat history menu ----------------
const ago = t => { const m = (Date.now() - t) / 60000; return m < 1 ? 'now' : m < 60 ? `${Math.floor(m)}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }); };
async function openChatHistory(anchor) {
  const list = await said('Chats could not be loaded', post('/api/chats', undefined, 'GET')); if (!list) return;
  openMenu(anchor, m => {
    m.classList.add('hist');
    const nb = mi(m, '<svg viewBox="0 0 20 20" class="ti"><path d="M10 4v12M4 10h12"/></svg>New chat', false, () => { closeMenu(); said('No new chat', post('/api/chat/reset')); }, '<span></span>');
    nb.classList.add('new');
    m.append(el('div', 'mh', list.length ? 'Recent chats' : 'No saved chats yet'));
    for (const c of list) {
      const r = el('div', 'mi hrow', `<span class="hl"><b></b><small>${ago(c.updated)} · ${Math.ceil(c.count / 2)} messages</small></span><span class="hacts"><button data-a="pin" title="${c.pinned ? 'Unpin' : 'Pin'}">${c.pinned ? '★' : '☆'}</button><button data-a="ren" title="Rename">✎</button><button data-a="del" title="Delete">×</button></span>`);
      r.querySelector('b').textContent = c.title || 'Chat';
      r.onclick = async ev => {
        const a = ev.target.closest('button')?.dataset.a;
        if (a === 'pin') { await said('Not pinned', post('/api/chats/pin', { id: c.id })); return openChatHistory(anchor); }
        if (a === 'ren') { const t = await askText('Rename chat', c.title); if (t && await said('Not renamed', post('/api/chats/rename', { id: c.id, title: t })) && c.current) setChatTitle(t); return openChatHistory(anchor); }
        if (a === 'del') { if (await askYes(`Delete “${c.title || 'Chat'}”?`, 'The whole conversation is removed. This can\'t be undone.')) await said('Not deleted', post('/api/chats/delete', { id: c.id })); return openChatHistory(anchor); }
        closeMenu(); said('Could not open this chat', post('/api/chats/open', { id: c.id }));
      };
      m.append(r);
    }
  });
}
function setChatTitle(t) { S.chatTitle = t; const b = $('#chatTitle span'); if (b) b.textContent = t; }
let aiStatus = null;
async function refreshAiStatus() {
  try { aiStatus = await (await fetch('/api/chat/status')).json(); } catch {}
  refreshModels();
  return aiStatus;
}
async function openKeysMenu(anchor) {
  const st = await refreshAiStatus();
  const gemOk = st?.providers?.gemini?.configured;
  const clOk = st?.providers?.claude?.configured;
  openMenu(anchor, m => {
    m.classList.add('keys-menu');
    m.append(el('div', 'mh', 'AI Providers'));
    const mkRow = (label, ok, desc, keyName, ph) => {
      const box = el('div', 'keybox', `<div class="kb-h"><b>${label}</b><span class="kb-pill${ok ? ' ok' : ''}">${ok ? 'Ready' : 'Key needed'}</span></div><small>${desc}</small><div class="kb-row"><input type="password" placeholder="${ph}"><button class="btn" type="button">Save</button>${ok ? '<button class="btn ghost clr" type="button" title="Clear saved key">Clear</button>' : ''}</div>`);
      const inp = box.querySelector('input');
      box.querySelector('.btn:not(.clr)').onclick = async () => {
        const val = inp.value.trim(); if (!val) return;
        if (keyName === 'claude' && st?.installed && !val.startsWith('sk-ant-api')) return toast('Key not saved', 'This version takes an Anthropic API key. It starts with sk-ant-api.');
        const body = keyName === 'claude' ? (val.startsWith('sk-ant-api') ? { apiKey: val } : { oauthToken: val }) : { [keyName]: val };
        if (!await said('Key not saved', post('/api/chat/secrets', body))) return;
        toast('Saved', `Your ${label} key stays on this computer.`); closeMenu(); refreshAiStatus();
      };
      box.querySelector('.clr')?.addEventListener('click', async () => {
        const body = keyName === 'claude' ? { apiKey: '', oauthToken: '' } : { [keyName]: '' };
        if (!await said('Key not removed', post('/api/chat/secrets', body))) return;
        toast('Removed', `The ${label} key is gone from this computer.`); closeMenu(); refreshAiStatus();
      });
      return box;
    };
    m.append(mkRow('Gemini', gemOk, 'Used for Gemini Helium, Carbon, Neon & Flash Lite. Get a key at Google AI Studio.', 'geminiApiKey', 'AIza…'));
    m.append(st?.installed ? mkRow('Claude', clOk, 'Needs an API key from Claude Console, and Claude Code installed on this computer.', 'claude', 'sk-ant-api…')
      : mkRow('Claude', clOk, 'Optional if Claude Code is already signed in (`claude auth login`).', 'claude', 'API key or OAuth token'));
    const foot = el('div', 'kb-foot', '<a class="mdl" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Get Gemini API key ↗</a>');
    m.append(foot);
  });
}

// ---------------- paper trading panel ----------------
let tkSide = 'buy';
document.querySelectorAll('.tk-side button').forEach(b => b.onclick = () => { tkSide = b.dataset.side; document.querySelectorAll('.tk-side button').forEach(x => x.classList.toggle('on', x === b)); $('#tkGo').textContent = 'Place ' + tkSide; $('#tkGo').className = 'btn tk-go ' + tkSide; tkInfo(); });
['#tkLots', '#tkSl', '#tkTp'].forEach(q => $(q).addEventListener('input', tkInfo));
const livePrices = () => Object.fromEntries(Object.entries(S.tickers).map(([k, t]) => [k, t.price]));
const lotUsd = sym => A.isFx(sym) ? Math.round(A.fxLotUsd(sym, S.tickers[sym]?.price ?? currentPrice(), livePrices())) : A.marketOf(sym).key === 'XAU' ? S.paper?.settings?.ozPerLot || 100 : A.marketOf(sym).lot; // $ per 1.00 move for one lot
const liveSpread = () => S.symbol.startsWith('XAU') && S.spot?.ask > S.spot?.bid ? S.spot.ask - S.spot.bid : A.spreadOf(S.symbol, currentPrice());
const tkFill = () => { const p = currentPrice(); return p ? p + (tkSide === 'buy' ? 1 : -1) * liveSpread() / 2 : null; };
// Forex traders think in pips: the boxes take a distance in pips, or a price if you switch.
let tkUnit = localStorage.kairoTkUnit === 'price' ? 'price' : 'pips';
const tkPips = () => A.isFx(S.symbol) && tkUnit === 'pips';
function tkPrices(px = tkFill()) {
  const sl = +$('#tkSl').value, tp = +$('#tkTp').value;
  if (!tkPips()) return { sl, tp };
  const d = (tkSide === 'buy' ? 1 : -1) * A.pipOf(S.symbol);
  return { sl: sl > 0 && px ? A.rp(px - d * sl) : 0, tp: tp > 0 && px ? A.rp(px + d * tp) : 0 };
}
function tkUnitUi() {
  const fx = A.isFx(S.symbol); $('#tkUnit').hidden = !fx;
  $('#tkUnit').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.u === tkUnit));
  for (const q of ['#tkSl', '#tkTp']) $(q).placeholder = tkPips() ? 'pips' : 'price';
}
function setTkUnit(u, keep = true) {
  if (u === tkUnit) return tkUnitUi();
  const now = tkPrices(), px = tkFill(); tkUnit = u; if (keep) localStorage.kairoTkUnit = u;
  if (A.isFx(S.symbol) && px) for (const [q, v] of [['#tkSl', now.sl], ['#tkTp', now.tp]]) $(q).value = v > 0 ? (u === 'pips' ? +(Math.abs(px - v) / A.pipOf(S.symbol)).toFixed(1) : v) : '';
  tkUnitUi(); tkInfo();
}
$('#tkUnit').onclick = e => { const b = e.target.closest('button'); if (b) setTkUnit(b.dataset.u); };
// big news about to hit this market, said before the order goes in
function tkNews() {
  if (A.isFx(S.symbol)) {
    const r = S.fxBoard?.rows.find(x => x.symbol === S.symbol); if (!r?.news) return '';
    const min = Math.round(r.news.inMin - (Date.now() / 1000 - S.fxBoard.at) / 60);
    return min >= 0 && min <= 60 ? `<div class="tk-news">High-impact ${esc(r.news.currency)} news in ${min} min: ${esc(r.news.title)}</div>` : '';
  }
  const nx = S.cond?.nextHighImpact, min = nx?.time ? Math.round((nx.time - Date.now() / 1000) / 60) : -1;
  return min >= 0 && min <= 60 ? `<div class="tk-news">High-impact news in ${min} min: ${esc(nx.title)}</div>` : '';
}
function tkInfo() {
  if (!paneOn('trade')) return;
  const px = tkFill(), lots = +$('#tkLots').value, { sl, tp } = tkPrices(px), box = { set innerHTML(h) { if (tkInfo.was !== h) $('#tkInfo').innerHTML = tkInfo.was = h; } }, max = S.paper?.settings?.maxRiskPct || 2;
  const fx = A.isFx(S.symbol), pip = fx ? A.pipOf(S.symbol) : 0;
  const pipLine = fx && lots > 0 ? ` 1 pip = $${fmt(lots * lotUsd(S.symbol) * pip, 2)} at ${lots} lots.` : '';
  const wrong = px && sl > 0 && (tkSide === 'buy' ? sl >= px : sl <= px);
  document.querySelectorAll('#tkRisk button').forEach(b => { b.disabled = !(px && sl > 0) || wrong; });
  if (!px || !(sl > 0) || !(lots > 0)) { box.innerHTML = (fx ? `Set a stop, then pick your risk.${pipLine}` : `Set a stop, then pick your risk. 1 lot = $${lotUsd(S.symbol)} per 1.00 move.`) + tkNews(); return; }
  if (wrong) { box.innerHTML = `<b>The stop must be ${tkSide === 'buy' ? 'below' : 'above'} ${fmt(px)}</b>` + tkNews(); return; }
  const risk = Math.abs(px - sl) * lots * lotUsd(S.symbol), pct = risk / (S.paper?.balance || 10000) * 100;
  box.innerHTML = `Risk <b class="${pct > max ? 'bear' : ''}">$${fmt(risk, 2)} · ${pct.toFixed(2)}%</b>${pct > max ? ` over your ${max}% limit` : ''}${tp > 0 ? ` · R:R <b>${(Math.abs(tp - px) / Math.abs(px - sl)).toFixed(1)}</b>` : ''}`
    + (fx ? `<div>${tkPips() ? `Stop at ${fmt(sl)}${tp > 0 ? `, target at ${fmt(tp)}` : ''}` : `Stop ${(Math.abs(px - sl) / pip).toFixed(1)} pips away`}.${pipLine}</div>` : '') + tkNews();
}
// pick a risk: the lot size follows from the stop
$('#tkRisk').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const px = tkFill(), sl = tkPrices(px).sl; if (!px || !(sl > 0)) return;
  const lots = Math.floor((S.paper?.balance || 10000) * +b.dataset.r / 100 / (Math.abs(px - sl) * lotUsd(S.symbol)) * 100) / 100;
  if (lots < 0.01) { toast('Stop is too far', `Even 0.01 lots would risk more than ${b.dataset.r}%.`); return; }
  $('#tkLots').value = lots; if (!$('#tkTp').value) $('#tkTp').value = tkPips() ? +(+$('#tkSl').value * 2).toFixed(1) : rDec(px + (px - sl) * 2); tkInfo();
};
$('#tkGo').onclick = async () => {
  const b = $('#tkGo'); b.disabled = true;
  try {
    const at = tkPrices(); if (!(+$('#tkLots').value >= 0.01)) throw new Error('Type the size first: 0.01 lots or more.');
    const body = { symbol: S.symbol, side: tkSide, lots: +$('#tkLots').value, sl: at.sl > 0 ? at.sl : null, tp: at.tp > 0 ? at.tp : null };
    if (!(body.sl > 0)) throw new Error('Set a valid stop price first. Every paper trade needs one.');
    const j = await post('/api/paper/open', body); toast('Paper order filled', `${j.side === 'buy' ? 'Buy' : 'Sell'} ${j.lots} ${disp(j.symbol)} @ ${pfmt(j.entry, j.symbol)}`);
  } catch (e) { toast('Order not placed', e.message); } finally { b.disabled = false; }
};
$('#paperReset').onclick = async () => { if (await askYes('Reset the paper account?', 'It goes back to $10,000 and its history is cleared. This can\'t be undone.', 'Reset')) said('Not reset', post('/api/paper/reset', { balance: 10000 })); };
const money = v => `${v < 0 ? '-' : ''}$${fmt(Math.abs(v), 2)}`;
const pfmt = (v, sym) => fmt(v, priceDecimals(sym, v)); // each position in its own market's decimals
// position buttons (delegated, so in-place updates keep them working)
$('#posList').addEventListener('click', async e => {
  const b = e.target.closest('button[data-a]'); if (!b || b.disabled) return; b.disabled = true; const { a, id, entry } = b.dataset;
  await (a === 'close' ? said('Could not close', post('/api/paper/close', { id })) : said('Could not move the stop', post('/api/paper/modify', { id, sl: +entry })));
  b.disabled = false;
});
const HOW = { stop: 'stop hit', target: 'target hit', manual: 'closed by you', you: 'closed by you', claude: 'closed by the AI' };
function renderPaper() {
  const P = S.paper; if (!P) return; $('#rail [data-p=trade] .dot')?.classList.toggle('on', P.proposals.length > 0);
  if (!paneOn('trade')) return;
  const cls = v => v > 0 ? 'bull' : v < 0 ? 'bear' : '', all = P.equity - P.start, sum = (k, v, c = '', x = '') => `<div data-key="${k}"><span>${k}</span>${x ? `<small>${x}</small>` : ''}<b class="${c}">${v}</b></div>`;
  morph($('#acct'), `<div class="ac-main"><b>${money(P.equity)}</b><em class="${cls(all)}">${all >= 0 ? '+' : ''}${money(all)} all-time</em></div>
    <div class="ac-grid">${sum('Balance', money(P.balance))}${sum('Open profit', money(P.openPnl), cls(P.openPnl))}${sum('Today', money(P.dayPnl), cls(P.dayPnl))}${sum('Win rate', P.stats.trades ? P.stats.winRate + '%' : '—', '', `${P.stats.trades} trade${P.stats.trades === 1 ? '' : 's'}`)}</div>`);
  const L = $('#posList'), same = L._ids === (L._ids = P.positions.map(p => p.id).join() || 'none');
  const draw = () => morph(L, P.positions.map(p => `<div class="pos" data-key="${p.id}"><div class="ps-top">${symIcon(p.symbol)}<b>${disp(p.symbol)}</b><span class="ps-side ${p.side}">${p.side === 'buy' ? 'Buy' : 'Sell'} ${p.lots}</span><span class="ps-pnl ${cls(p.pnl)}">${money(p.pnl)}</span></div>
      <div class="ps-sub"><span>${pfmt(p.entry, p.symbol)} → ${pfmt(p.price, p.symbol)}</span>${p.r != null ? `<b class="${cls(p.r)}">${p.r >= 0 ? '+' : ''}${p.r}R</b>` : ''}</div>
      <div class="ps-sub"><span>Stop ${p.sl != null ? pfmt(p.sl, p.symbol) : '—'}</span><span>Target ${p.tp != null ? pfmt(p.tp, p.symbol) : '—'}</span></div>
      <div class="ps-act"><button data-a="be" data-id="${p.id}" data-entry="${p.entry}" title="Move the stop to your entry price">Stop to entry</button><button data-a="close" data-id="${p.id}">Close</button></div></div>`).join('') || '<div class="empty" data-key="none">No open positions.</div>');
  same ? draw() : settle(L, draw);
  const propSig = P.proposals.map(x => x.id + x.status).join(), Q = $('#propList');
  if (Q._sig !== propSig) { Q._sig = propSig; Q.innerHTML = P.proposals.length ? '' : '<div class="empty">Nothing waiting. AI order ideas appear here and in the chat.</div>'; for (const pr of P.proposals) Q.append(proposalCard(pr)); }
  const H = $('#histList'), histSig = P.history.length + ':' + (P.history[0]?.id || 'none'); if (H._sig === histSig) return; H._sig = histSig;
  settle(H, () => morph(H, P.history.slice(0, 20).map(h => `<div class="li flat" data-key="${esc(h.id)}">${symIcon(h.symbol)}<span class="grow"><span>${h.side === 'buy' ? 'Buy' : 'Sell'} ${h.lots} ${disp(h.symbol)}</span><small title="${pfmt(h.entry, h.symbol)} → ${pfmt(h.exit, h.symbol)}">${new Date(h.closedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${esc(HOW[h.reason] || h.reason)}</small></span><span class="end"><b class="${cls(h.pnl)}">${money(h.pnl)}</b><small>${h.r != null ? `${h.r > 0 ? '+' : ''}${h.r}R` : ''}</small></span></div>`).join('') || '<div class="empty" data-key="none">No closed trades yet.</div>'));
}

// ---------------- backtest panel ----------------
const STRAT_NAMES = { asia_breakout: 'Asia breakout', london_orb: 'London opening range', ny_orb: 'New York opening range', ema_pullback: 'EMA trend pullback', sweep_reversal: 'Liquidity sweep reversal', fvg_retest: 'FVG retest' };
let lastBT = null;
async function buildBacktestPanel() {
  const strat = await said('Backtest is not ready', post('/api/strategies', undefined, 'GET')); if (!strat) return;
  const P = $('#p-backtest');
  P.innerHTML = `<div class="bt-form">
    <label class="full">Setup<select id="btStrat">${Object.keys(strat).map(k => `<option value="${k}" data-desc="${strat[k].replace(/"/g, '&quot;')}">${STRAT_NAMES[k] || k}</option>`).join('')}</select></label>
    <div class="bt-rules full" id="btRules"></div>
    <label>Timeframe<select id="btTf"><option>5m</option><option selected>15m</option><option>30m</option><option>1h</option></select></label>
    <label>History<select id="btBars"><option value="3000">3,000 bars</option><option value="6000" selected>6,000 bars</option><option value="12000">12,000 bars</option><option value="20000">20,000 bars</option></select></label>
    <label>Target (R)<input id="btRr" type="number" step="0.25" min="0.5" value="2"></label>
    <label><span id="btSpL">Spread ($)</span><input id="btSp" type="number" step="any" min="0" value="0.3"></label>
    <button class="btn full" id="btRun">Run backtest</button></div>
    <div id="btOut"><div class="empty">Runs on real history of the open market, with the spread paid on every trade. If stop and target are both hit in one candle, it counts as a loss.</div></div>
    <div class="h">Every setup at once</div><button class="btn ghost full" id="btAll">Test all setups on all pairs</button><div id="btSetups"></div>`;
  P.querySelectorAll('select').forEach(enhanceSelect);
  btSpread();
  const rules = () => { $('#btRules').textContent = strat[$('#btStrat').value]; };
  $('#btStrat').addEventListener('change', rules); rules();
  $('#btAll').onclick = runSetupTest;
  fetch('/api/fx/setups').then(r => r.json()).then(renderSetups).catch(() => {});
  $('#btSetups').onclick = async e => {
    const row = e.target.closest('.su'); if (!row) return;
    await setSymbol(row.dataset.s);
    for (const [q, v] of [['#btStrat', row.dataset.k], ['#btTf', '15m'], ['#btBars', '20000'], ['#btRr', '2']]) { $(q).value = v; $(q).dispatchEvent(new Event('change', { bubbles: true })); }
    btSpread(); $('#btRun').click();
  };
  $('#btRun').onclick = async () => {
    const b = $('#btRun'); b.disabled = true; b.textContent = 'Running on real history…'; $('#btOut').classList.add('loading');
    try {
      if (!(+$('#btRr').value > 0)) throw new Error('Type a target of 0.5R or more.');
      await post('/api/backtest', { strategy: $('#btStrat').value, tf: $('#btTf').value, bars: +$('#btBars').value, rr: +$('#btRr').value, spread: Math.max(0, +$('#btSp').value) * (A.isFx(S.symbol) ? A.pipOf(S.symbol) : 1) }); // the 'backtest' event draws the result
    } catch (e) { toast('Backtest failed', e.message); } finally { b.disabled = false; b.textContent = 'Run backtest'; $('#btOut').classList.remove('loading'); }
  };
}
async function runSetupTest() {
  const b = $('#btAll'); b.disabled = true; b.textContent = 'Testing… this takes a moment';
  const r = await said('Setup test failed', post('/api/fx/setups')); if (r) renderSetups(r);
  b.disabled = false; b.textContent = 'Test all setups on all pairs';
}
function renderSetups(v) {
  const box = $('#btSetups'); if (!box || !v?.held) return;
  const sign = n => (n > 0 ? '+' : '') + n.toFixed(2);
  box.innerHTML = `<div class="h" title="15-minute candles, target 2R, usual spread">Held up in both halves</div>`
    + (v.held.length ? v.held.slice(0, 12).map(r => `<button class="su" data-s="${r.symbol}" data-k="${r.strategy}" title="${r.trades} trades, win rate ${r.winRate}%, profit factor ${r.profitFactor}. Click to see it."><b>${disp(r.symbol)}</b><span>${STRAT_NAMES[r.strategy] || r.strategy}</span><em>${sign(r.older.avgR)}R · ${sign(r.newer.avgR)}R</em></button>`).join('') : '<div class="empty">None. No setup made money in both halves, so there is nothing here to trust today.</div>')
    + `<div class="bt-note">${v.held.length} of ${v.tested} passed (average per trade, older half · newer half). With this many tries some pass by luck: paper trade one before you trust it.${v.missed?.length ? ` No history for ${v.missed.join(', ')}.` : ''}</div>`;
}
function renderBacktest(r) {
  lastBT = r; const out = $('#btOut'); if (!out) return;
  const cls = v => v > 0 ? 'bull' : v < 0 ? 'bear' : '';
  const mc = r.monteCarlo;
  out.innerHTML = `<div class="bt-head"><b>${STRAT_NAMES[r.strategy] || r.strategy}</b><span>${disp(r.symbol)} · ${r.tf} · ${r.rr}R · ${new Date(r.from * 1000).toLocaleDateString('en-GB')} – ${new Date(r.to * 1000).toLocaleDateString('en-GB')}</span></div>
    <div class="bt-ans">${r.trades < 30 ? 'Too few trades to trust' : (r.profitFactor ?? 0) >= 1.2 && (mc?.probProfit ?? 0) >= 80 ? 'Held up on this history' : (r.profitFactor ?? 0) >= 1 ? 'About break-even' : 'Lost money on this history'}<b class="${cls(r.totalR)}">${r.totalR > 0 ? '+' : ''}${r.totalR}R</b></div>
    <canvas id="btCurve" height="140"></canvas>
    <div class="bt-rows">${[['Trades', r.trades], ['Win rate', r.winRate + '%'], ['Profit factor', r.profitFactor ?? '—'], ['Average trade', (r.avgR > 0 ? '+' : '') + r.avgR + 'R'], ['Worst drop', r.maxDrawdownR + 'R'], ['Longest losing run', r.worstLosingStreak], ...(mc ? [['Chance of profit', mc.probProfit + '%', 'Trades reshuffled ' + mc.runs + ' times'], ['Likely range', `${mc.finalR.p5}R to ${mc.finalR.p95}R`, '5% to 95% of the reshuffles']] : [])].map(([k, v, t]) => `<div title="${t || ''}"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
    <div class="bt-note">Past results only. ${r.trades < 30 ? 'Use more history.' : 'Not a prediction.'}</div>
    <div class="row"><button class="btn ghost" id="btDraw">Show last trades on chart</button></div>
    <div class="h">Trades (newest first)</div><div id="btTrades"></div>`;
  drawCurve($('#btCurve'), r.all || r.recent);
  const L = $('#btTrades');
  for (const t of [...(r.all || r.recent)].reverse().slice(0, 60)) {
    const row = el('div', 'li'); row.innerHTML = `<span class="sw" style="background:${t.r > 0 ? 'var(--bull)' : 'var(--bear)'}"></span><span class="grow">${t.dir} @ ${fmt(t.entry)} → ${fmt(t.exit)} · ${t.outcome}<div class="sub">${new Date(t.time * 1000).toLocaleString('en-GB')}</div></span><b class="${cls(t.r)}">${t.r > 0 ? '+' : ''}${t.r}R</b>`;
    row.onclick = async () => { if (S.tf !== r.tf) await setTf(r.tf); goTo(t.time, 120); cmds.spotlight({ time: t.time, ms: 3500 }); };
    L.append(row);
  }
  $('#btDraw').onclick = async () => {
    if (S.tf !== r.tf) await setTf(r.tf);
    const trades = (r.all || r.recent).slice(-8);
    setDrawings(S.drawings.filter(d => d.by !== 'backtest'));
    for (const t of trades) S.drawings.push({ id: uid('b'), by: 'backtest', type: t.dir, color: '#9aa7ff', text: `${t.r > 0 ? '+' : ''}${t.r}R`, points: [{ time: t.time, price: t.entry }, { time: t.exitTime, price: t.tp }, { time: t.exitTime, price: t.sl }] });
    changed(); goTo(trades[trades.length - 1].time, 300); toast('Backtest trades drawn', 'Remove them from the Object tree or the trash tool.');
  };
}
function drawCurve(cv2, trades) {
  const d = devicePixelRatio || 1, W = cv2.clientWidth, H = 140; cv2.width = W * d; cv2.height = H * d;
  const g = cv2.getContext('2d'); g.scale(d, d);
  const pts = [0]; for (const t of trades) pts.push(pts[pts.length - 1] + t.r);
  const min = Math.min(0, ...pts), max = Math.max(0, ...pts), pad = 10;
  const X = i => pad + (W - pad * 2) * i / Math.max(1, pts.length - 1), Y = v => pad + (H - pad * 2) * (1 - (v - min) / (max - min || 1));
  g.strokeStyle = '#262626'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(pad, Y(0)); g.lineTo(W - pad, Y(0)); g.stroke(); g.setLineDash([]);
  const up = pts[pts.length - 1] >= 0, col = up ? '#22ab94' : '#f23645';
  const grad = g.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, up ? 'rgba(34,171,148,.28)' : 'rgba(242,54,69,.25)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  let n = 0; const total = pts.length;
  (function anim() { // draw the curve in, calmly
    n = Math.min(total, n + Math.max(1, Math.ceil(total / 40)));
    g.clearRect(0, 0, W, H); g.strokeStyle = '#262626'; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(pad, Y(0)); g.lineTo(W - pad, Y(0)); g.stroke(); g.setLineDash([]);
    g.beginPath(); pts.slice(0, n).forEach((v, i) => i ? g.lineTo(X(i), Y(v)) : g.moveTo(X(i), Y(v)));
    const path = new Path2D(); pts.slice(0, n).forEach((v, i) => i ? path.lineTo(X(i), Y(v)) : path.moveTo(X(i), Y(v))); path.lineTo(X(n - 1), Y(min)); path.lineTo(X(0), Y(min)); path.closePath();
    g.fillStyle = grad; g.fill(path); g.strokeStyle = col; g.lineWidth = 1.8; g.stroke();
    g.fillStyle = '#7a7a7a'; g.font = `10.5px ${NUM_FONT}`; g.fillText(`${pts[n - 1] >= 0 ? '+' : ''}${pts[n - 1].toFixed(1)}R`, Math.max(pad, Math.min(X(n - 1) - 40, W - 52)), Math.max(14, Y(pts[n - 1]) - 6));
    if (n < total) requestAnimationFrame(anim);
  })();
}

// ---------------- news chip, scoreboard, small setups ----------------
// the next big news, always in view: quiet when far, gold within 3 hours, red within 30 minutes
function renderNews() {
  const b = $('#newsChip'); if (!b) return; const c = S.cond, now = Date.now() / 1000, n = (c?.upcoming || []).filter(e => e.impact === 'High' && e.time > now - 1800).sort((x, y) => x.time - y.time)[0];
  if (!c) { b.textContent = ''; return; }
  const m = n ? Math.round((n.time - now) / 60) : null, name = n?.title.replace(/ Price Index| m\/m| q\/q| y\/y/g, '');
  b.className = 'news ' + (c.newsKnown === false ? 'soon' : m == null ? '' : m <= 30 ? 'now' : m <= 180 ? 'soon' : '');
  b.innerHTML = '<svg viewBox="0 0 20 20"><path d="M3 5h11v11H5a2 2 0 0 1-2-2zM14 8h3v6a2 2 0 0 1-2 2"/><path d="M6 8h5M6 11h5"/></svg><span></span>';
  b.lastChild.textContent = c.newsKnown === false ? 'News unknown' : m == null ? 'No big news in 3 days' : m <= 0 ? `${name} is out` : m < 180 ? `${name} in ${m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + m % 60 + 'm'}` : `${name} ${newsWhen({ ...n, inMin: m })}`;
  b.title = c.newsKnown === false ? 'The calendar cannot be reached. Check the news yourself.' : (c.upcoming || []).filter(e => e.time > now).slice(0, 5).map(e => `${e.localTime}  ${e.title}${e.impact === 'High' ? '  (big)' : ''}`).join('\n') || 'Nothing scheduled';
}
setInterval(renderNews, 20000);
const newsWhen = nx => nx.inMin < 120 ? `in ${nx.inMin} min` : nx.localTime.replace(/^(\w+),? .*?(\d\d:\d\d)$/, '$1 $2');
async function refreshConditions() { try { const r = await fetch('/api/desk/conditions'); if (!r.ok) return; S.cond = await r.json(); } catch { return; } renderNews(); ovDirty++; }
// what the best strategies really do from now on: every signal is written down as it happens
async function loadBoard() { try { const b = await (await fetch('/api/board')).json(); if (Array.isArray(b)) renderBoard(b); } catch {} }
function renderBoard(list) { S.board = list; ovDirty++; requestOverlay(); }
// Live signals: run every playbook setup that holds up (and has live alerts on) on the latest closed candles.
const liveSeen = new Set(JSON.parse(localStorage.kairoLiveSeen || '[]'));
const boardDone = {}; // strategy -> last closed candle already written down
async function scanPlaybookLive() {
  if (!S.playbook) return; await loadBoard();
  if (A.spotClosedAt(Date.now() / 1000)) return; // gold and Nasdaq are closed
  const live = (S.playbook || []).filter(p => p.code && !/^\[check\]/i.test(p.name) && (p.small || (p.results?.profitFactor ?? 0) >= 1.15 && (p.results?.trades ?? 0) >= 30));
  for (const p of live) {
    const sym = p.symbol || 'XAUUSDT', quiet = p.small ? S.symbol !== sym : A.marketOf(S.symbol).key === 'NAS'; // no pop-ups about a market you are not watching; the scoreboard still counts them
    try {
      const tf = p.tf || '15m';
      const c = await (await fetch(`/api/klines?symbol=${sym}&interval=${tf}&limit=1500`)).json(); if (!Array.isArray(c)) continue;
      const span = A.TF_SEC[tf] || 900, bd = (S.board || []).find(b => b.id === p.id);
      const closed = c.filter(k => k.time + span <= Date.now() / 1000); // only fully closed candles
      const lastI = closed.length - 1; if (lastI < 100 || boardDone[p.id] === closed[lastI].time + (bd?.hash || '')) continue; // once per candle
      const r = await runScriptCode(p.code, closed); if (!r.ok) continue;
      if (bd) {
        const signals = r.signals.filter(x => closed[x.i] && (closed[x.i].time + span) * 1000 >= bd.since).map(x => { const k = closed[x.i]; return { time: k.time, dir: x.dir, entry: k.close, sl: x.sl, tp: x.tp, flow: k.buy != null && k.volume > 0 ? 2 * k.buy / k.volume - 1 : null }; });
        await fetch('/api/board', { method: 'POST', body: JSON.stringify({ id: p.id, hash: bd.hash, signals }) });
      }
      boardDone[p.id] = closed[lastI].time + (bd?.hash || ''); if (quiet || p.live === false) continue;
      for (const sg of r.signals.filter(x => x.i === lastI)) {
        const key = `sig:${p.id}:${closed[lastI].time}`; if (liveSeen.has(key)) continue;
        liveSeen.add(key); localStorage.kairoLiveSeen = JSON.stringify([...liveSeen].slice(-200));
        const entry = closed[lastI].close, risk = Math.abs(entry - sg.sl), tp = sg.tp ?? entry + sg.dir * (p.rr || 2) * risk;
        await fetch('/api/notify/emit', { method: 'POST', body: JSON.stringify(p.small ? { kind: 'setup', level: 'info', key: 'small:' + key, title: `Small ${sg.dir > 0 ? 'buy' : 'sell'} setup: ${A.marketOf(sym).label}`, body: `Entry ${entry.toFixed(2)}, stop ${sg.sl.toFixed(2)}, target ${tp.toFixed(2)}. Not proven yet: practice only.`, data: { symbol: sym, price: entry } } : { kind: 'signal', level: 'good', key,
          title: `${sg.dir > 0 ? 'LONG' : 'SHORT'} signal: ${p.name}`,
          body: `Entry ~${A.rp(entry)} · stop ${A.rp(sg.sl)} · target ${A.rp(tp)} (${(Math.abs(tp - entry) / risk).toFixed(1)}R). Backtest: PF ${p.results.profitFactor}, ${p.results.trades} trades. Check the news before acting.`,
          data: { price: entry, sl: sg.sl, tp, pf: p.results.profitFactor, playbookId: p.id } }) });
      }
    } catch {}
  }
}
let scanning = false; setInterval(async () => { if (scanning) return; scanning = true; try { await scanPlaybookLive(); } finally { scanning = false; } }, 20000); setTimeout(scanPlaybookLive, 20000);
async function initMarket() {
  try { S.playbook = await post('/api/desk/playbook', undefined, 'GET'); } catch {}
  loadBoard(); refreshConditions(); setInterval(() => { if (!document.hidden) refreshConditions(); }, 60000);
}

// ---------------- notifications: center, toasts, sound ----------------
const nIc = d => `<svg viewBox="0 0 20 20">${d}</svg>`;
const NK = {
  window: [nIc('<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/>'), 'Good and bad times to trade'], news: [nIc('<path d="M10 3 18 17H2z"/><path d="M10 8v4M10 14.4v.2"/>'), 'Big news soon'],
  setup: [nIc('<circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="2.5"/>'), 'Price at a setup'], signal: [nIc('<path d="M11 2 4 11h5l-1 7 7-9h-5z"/>'), 'Playbook signals'],
  move: [nIc('<path d="M3 14l4-4 3 3 7-8"/><path d="M13 5h4v4"/>'), 'Big moves'], idea: [nIc('<path d="M4 4h12v9H9l-4 3v-3H4z"/>'), 'New briefings'],
  alert: [nIc('<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 1.5h-13z"/>'), 'Price alerts'], trade: [nIc('<rect x="3" y="5" width="14" height="10" rx="1.5"/><path d="M3 8.5h14"/>'), 'Paper trades'],
};
const important = n => n.level === 'urgent' || ['alert', 'trade', 'news'].includes(n.kind) || (n.kind === 'setup' && n.level === 'good') || (n.kind === 'idea' && n.level === 'good');
let ncAll = false;
const NOTIF = { list: [], prefs: null };
let audioCtx = null;
function chime(level) { // soft, calm two-note chime
  if (!NOTIF.prefs?.sound) return;
  try {
    audioCtx ||= new AudioContext(); const t = audioCtx.currentTime;
    const notes = level === 'urgent' ? [660, 520, 660] : level === 'good' ? [523, 784] : [587, 698];
    notes.forEach((f, i) => { const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0, t + i * .14); g.gain.linearRampToValueAtTime(.06, t + i * .14 + .02); g.gain.exponentialRampToValueAtTime(.0001, t + i * .14 + .5); o.connect(g).connect(audioCtx.destination); o.start(t + i * .14); o.stop(t + i * .14 + .55); });
  } catch {}
}
function updateBadge() { const n = NOTIF.list.filter(x => !x.read).length; const b = $('#bellBadge'); b.textContent = n > 99 ? '99+' : n || ''; b.classList.toggle('on', n > 0); }
function notifToast(n) {
  const t = el('div', 'toast nt ' + (n.level || 'info'), `<span class="nt-ic">${n.data?.symbol ? symIcon(n.data.symbol) : NK[n.kind]?.[0] || ''}</span><div><b></b><span></span></div>`);
  t.querySelector('b').textContent = n.title; t.querySelector('span:last-child').textContent = n.body || '';
  t.onclick = () => { openNotif(n.id); leave(t, () => t.remove()); }; dropToast(t, n.level === 'urgent' ? 14000 : 8000);
}
function openNotif(id) {
  const n = NOTIF.list.find(x => x.id === id); if (!n) return;
  if (!n.read) post('/api/notify/read', { id }).catch(() => {});
  if (n.data?.price) { const go = () => cmds.spotlight({ price: n.data.price, text: n.title.slice(0, 40), ms: 6000 }); const s = n.data.symbol; if (s && s !== S.symbol) said('Could not open ' + disp(s), setSymbol(s).then(() => { go(); return true; })); else go(); }
  if (n.kind === 'idea' || n.kind === 'window' || n.kind === 'news' || n.kind === 'signal') showPanel('chat');
  if (n.kind === 'trade') showPanel('trade');
  closeMenu();
}
window.kairoOpenNotif = openNotif;
let ncNew = new Set(); // what was unread when the list opened: it stays marked until the list closes
function renderCenter(m) {
  m.classList.add('nc'); m.dataset.view = 'list'; m.innerHTML = '';
  const snooze = NOTIF.prefs?.snooze > Date.now(), send = (u, b = {}) => said('Not saved', post('/api/notify/' + u, b));
  const head = el('div', 'nc-h', `<button data-a="imp" class="${ncAll ? '' : 'on'}">Important</button><button data-a="all" class="${ncAll ? 'on' : ''}">All</button><span class="grow"></span><button data-a="snooze" title="Only urgent alerts pop up">${snooze ? 'Snoozed until ' + new Date(NOTIF.prefs.snooze).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'Snooze 1h'}</button><button data-a="clear">Clear</button><button data-a="set" title="Settings">Settings</button>`);
  head.onclick = async e => { const k = e.target.closest('button')?.dataset.a; if (!k) return; e.stopPropagation(); if (k === 'imp' || k === 'all') { ncAll = k === 'all'; renderCenter(m); } if (k === 'snooze') { const p = await send('snooze', { min: snooze ? 0 : 60 }); if (p) NOTIF.prefs = p; renderCenter(m); } if (k === 'clear') send('clear'); if (k === 'set') renderSettings(m); };
  m.append(head); if (NOTIF.list.some(n => !n.read)) { for (const n of NOTIF.list) if (!n.read) ncNew.add(n.id); post('/api/notify/read', {}).catch(() => {}); } // opening the list is reading it, once
  const list = NOTIF.list.filter(n => ncAll || important(n)), day = t => { const d = new Date(t).toDateString(); return d === new Date().toDateString() ? 'Today' : d === new Date(Date.now() - 864e5).toDateString() ? 'Yesterday' : new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); };
  if (!list.length) { m.append(el('div', 'empty nc-empty', NOTIF.list.length ? 'Nothing important. See <b>All</b> for the rest.' : 'Nothing yet. You will hear when price reaches your level, news is close or a trade closes.')); return; }
  let d0 = '', prev = null;
  for (const n of list.slice(0, 40)) {
    if (day(n.at) !== d0) { d0 = day(n.at); m.append(el('div', 'nc-d', d0)); prev = null; }
    if (prev && prev.n.title === n.title) { prev.c++; prev.r.querySelector('u').textContent = '×' + prev.c; continue; } // the same thing again: count it
    const r = el('div', 'nc-i ' + (n.level || 'info') + (ncNew.has(n.id) ? ' unread' : ''), `<span class="nt-ic">${n.data?.symbol ? symIcon(n.data.symbol) : NK[n.kind]?.[0] || ''}</span><div class="nc-t"><b></b><span></span></div><u></u><em>${new Date(n.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</em>`);
    r.querySelector('b').textContent = n.title; r.querySelector('.nc-t span').textContent = n.body || ''; r.onclick = () => openNotif(n.id); m.append(r); prev = { n, r, c: 1 };
  }
}
async function renderSettings(m) {
  const ds = await said('Settings could not be loaded', post('/api/desk/state', undefined, 'GET')), P = NOTIF.prefs; if (!ds || !P || !m.classList.contains('nc')) return;
  m.dataset.view = 'set'; m.innerHTML = ''; const set = b => said('Not saved', post('/api/notify/prefs', b)), opt = b => said('Not saved', post('/api/desk/opts', b));
  const head = el('div', 'nc-h', '<button data-a="back">←</button><b>Alert settings</b>'); head.querySelector('button').onclick = () => renderCenter(m); m.append(head);
  const sw = (label, on, fn, sub) => { const r = el('label', 'ns-r', `<span><b></b>${sub ? '<small></small>' : ''}</span><input type="checkbox" ${on ? 'checked' : ''}>`); r.querySelector('b').textContent = label; if (sub) r.querySelector('small').textContent = sub; r.querySelector('input').onchange = e => fn(e.target.checked); m.append(r); };
  m.append(el('div', 'mh', 'What to alert me about'));
  for (const [k, [, label]] of Object.entries(NK)) sw(label, P.kinds[k] !== false, v => set({ kinds: { [k]: v } }));
  m.append(el('div', 'mh', 'Automatic decisions'));
  sw('Automatic briefings', ds.auto, v => said('Not saved', post('/api/desk/auto', { auto: v })), 'Claude looks at the market before London, before New York and before big news');
  sw('Decide on important events', ds.eventBriefs, v => opt({ eventBriefs: v }), 'Claude decides when a prime window opens, a signal fires or London breaks Asia (max 6/day)');
  sw('Turn trade-ready setups into paper proposals', ds.autoPropose, v => opt({ autoPropose: v }), 'You still approve or reject each one');
  m.append(el('div', 'mh', 'Delivery'));
  sw('Windows notifications', P.native, v => set({ native: v }));
  sw('Sound', P.sound, v => set({ sound: v }));
  const q = el('div', 'ns-r', `<span><b>Quiet hours</b><small>Only urgent alerts (big news) get through</small></span><span class="qh"><input type="checkbox" ${P.quiet?.on ? 'checked' : ''}><input type="time" value="${P.quiet?.from || '00:00'}"><input type="time" value="${P.quiet?.to || '07:00'}"></span>`);
  const [qOn, qFrom, qTo] = q.querySelectorAll('input'); const upd = () => set({ quiet: { on: qOn.checked, from: qFrom.value, to: qTo.value } });
  [qOn, qFrom, qTo].forEach(x => x.onchange = upd); m.append(q);
  const tb = el('button', 'btn ghost nc-test', 'Send a test notification'); tb.onclick = () => said('Not sent', post('/api/notify/test')); m.append(tb);
}
$('#bellBtn').onclick = e => { if (menuOpen !== e.currentTarget) ncNew = new Set(); openMenu(e.currentTarget, renderCenter); };
const listOpen = () => { const m = $('#menu'); return m.classList.contains('on') && m.classList.contains('nc') && m.dataset.view === 'list'; };
async function initNotify() {
  const r = await (await fetch('/api/notify')).json(); if (!Array.isArray(r.list)) return; NOTIF.list = r.list; NOTIF.prefs = r.prefs; updateBadge();
  if (!document.body.classList.contains('electron') && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}

// ---------------- persistence ----------------
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fetch('/api/state', { method: 'POST', body: JSON.stringify({ cid: CID, symbol: S.symbol, tf: S.tf, chartType: S.chartType, drawings: S.allDrawings, indicators: S.indicators.map(({ id, name, params, color }) => ({ id, name, params, color })), smc: S.smc, charts: (remember(), S.charts), watchlist: S.watchlist, scripts: (S.scripts || []).map(({ id, name, code, description, enabled }) => ({ id, name, code, description, enabled })) }) }), 400);
}

// ---------------- command bridge (Claude) ----------------
function normDrawing(a, existing) {
  const d = existing || { id: a.id || uid('c'), by: a.by || 'claude' };
  for (const k of ['type', 'color', 'width', 'style', 'text', 'extend', 'fill', 'levels', 'dir', 'size', 'bg', 'hidden']) if (a[k] !== undefined) d[k] = a[k];
  if (!d.type) throw new Error('draw needs type: hline, vline, trend, ray, extended, rect, fib, arrow, path, text, marker, long, short, measure, circle');
  if (a.price != null && !a.points) a.points = [{ time: a.time ?? 'last', price: a.price }];
  if (a.time != null && !a.points && d.type === 'vline') a.points = [{ time: a.time, price: 0 }];
  if ((d.type === 'long' || d.type === 'short') && a.entry != null) {
    const t1 = parseTime(a.time ?? 'last'), t2 = a.endTime != null ? parseTime(a.endTime) : t1 + 30 * tfSec();
    d.points = [{ time: t1, price: +a.entry }, { time: t2, price: +a.tp }, { time: t2, price: +a.sl }];
  } else if (d.type === 'rect' && a.top != null) { d.points = [{ time: parseTime(a.from ?? a.time ?? -50), price: +a.top }, { time: parseTime(a.to ?? 'last'), price: +a.bottom }]; }
  else if (a.points) d.points = a.points.map(parsePt);
  if (!d.points?.length) throw new Error('draw needs points [{time, price}] (or price for hline, entry/sl/tp for long/short, top/bottom for rect)');
  return d;
}
const cmds = {
  askText: a => askText(a.title || 'Text', a.value || ''),
  state() {
    const c = S.candles; const r = chart.timeScale().getVisibleLogicalRange();
    const vis = r ? c.slice(Math.max(0, Math.floor(r.from)), Math.min(c.length, Math.ceil(r.to) + 1)) : [];
    return {
      symbol: S.symbol, tf: S.tf, chartType: S.chartType, replay: S.replay != null ? { at: c[c.length - 1]?.time } : null,
      market: (() => { const m = marketStatus(); return m.open ? { spotOpen: true } : { spotOpen: false, reopens: new Date(m.opensAt * 1000).toISOString(), inHours: +(m.inSec / 3600).toFixed(1), note: 'Market closed; the last bar is the last traded price before the close.' }; })(),
      market_name: A.marketOf(S.symbol).name + ' (' + disp(S.symbol) + ')',
      forexBoard: S.fxBoard?.rows.map(r => `${r.symbol} trend 15m/1h/4h/day ${r.trend.map(t => ['down', 'flat', 'up'][t + 1]).join('/')}, ${r.adrUsed}% of its usual ${r.adrPips}-pip day used, spread ${r.spreadPips} pips${r.news ? `, ${r.news.currency} ${r.news.title} in ${r.news.inMin} min` : ''}`),
      priceSource: A.isFx(S.symbol) ? "the user's own MetaTrader 5 broker feed, forex pair (real bid candles and spread; volume is tick count; quote pips, not points)" : S.mt5 ? "the user's own MetaTrader 5 broker feed (real bid candles and spread; volume is tick count)" : A.marketOf(S.symbol).key === 'NAS' ? `real live QQQ trades (Binance) x ${S.scale}, matched to Nasdaq-100 futures points` : S.offset ? `spot-matched (Binance XAUUSDT perp minus basis ${S.offset})` : 'exchange price',
      price: c[c.length - 1]?.close, lastBar: c[c.length - 1], bars: c.length,
      visible: vis.length ? { from: vis[0].time, to: vis[vis.length - 1].time, high: Math.max(...vis.map(k => k.high)), low: Math.min(...vis.map(k => k.low)), bars: vis.length } : null,
      indicators: S.indicators.map(i => ({ id: i.id, name: i.name, params: i.params })), smc: S.smc,
      drawings: S.drawings, alerts: S.alerts.filter(a => a.active), selected: S.selected,
    };
  },
  candles(a) { return S.candles.slice(-(a.n || 100)); },
  visible() { const r = chart.timeScale().getVisibleLogicalRange(); return S.candles.slice(Math.max(0, Math.floor(r.from)), Math.ceil(r.to) + 1); },
  async symbol(a) { await setSymbol(a.symbol); return { symbol: S.symbol, tf: S.tf, note: 'each market keeps its own timeframe, indicators and drawings' }; },
  async tf(a) { await setTf(a.tf); return { tf: S.tf }; },
  chartType(a) { setChartType(a.type); return { chartType: S.chartType }; },
  draw(a) {
    const list = Array.isArray(a.items) ? a.items : [a];
    pushUndo();
    const out = list.map(x => { const d = normDrawing(x); const i = S.drawings.findIndex(q => q.id === d.id); if (i >= 0) S.drawings[i] = d; else S.drawings.push(d); return d.id; });
    // the AI's board stays readable: the oldest of its drawings leave when there are too many
    const mine = S.drawings.filter(d => d.by === 'claude' && !String(d.id).startsWith('plan-')); for (const d of mine.slice(0, Math.max(0, mine.length - 8))) S.drawings.splice(S.drawings.indexOf(d), 1);
    changed(); return { ids: out, ...(mine.length > 8 ? { note: 'Only your newest 8 drawings are kept so the chart stays clean.' } : {}) };
  },
  update(a) { const d = S.drawings.find(q => q.id === a.id); if (!d) throw new Error('No drawing ' + a.id); pushUndo(); normDrawing(a, d); changed(); return d; },
  remove(a) { const ids = [].concat(a.id || a.ids || []); const n = S.drawings.length; setDrawings(S.drawings.filter(d => !ids.includes(d.id))); return { removed: n - S.drawings.length }; },
  clear(a) { const by = a.by || 'claude'; const n = S.drawings.length; setDrawings(by === 'all' ? [] : S.drawings.filter(d => d.by !== by)); if (by !== 'you') { S.markers = []; showMarkers(); } return { removed: n - S.drawings.length }; },
  drawings() { return S.drawings; },
  // the one current plan: a new one replaces the old
  planDraw(a) {
    pushUndo(); const keep = S.drawings.filter(d => !String(d.id).startsWith('plan-')); S.drawings.splice(0, S.drawings.length, ...keep);
    if (a.side !== 'wait') { const t = S.candles[S.candles.length - 1].time, e = t + 40 * tfSec(); S.drawings.push({ id: 'plan-' + uid(''), by: 'claude', type: a.side, points: [{ time: t, price: +a.entry }, { time: e, price: +a.target }, { time: e, price: +a.stop }] }); }
    changed(); return { ok: true };
  },
  // fill the paper ticket (you still press the button)
  async ticket(a) {
    if (a.symbol && a.symbol !== S.symbol) await setSymbol(a.symbol); showPanel('trade'); document.querySelector(`.tk-side [data-side="${a.side}"]`)?.click();
    if (a.lots) $('#tkLots').value = a.lots; setTkUnit('price', false); $('#tkSl').value = a.sl ?? ''; $('#tkTp').value = a.tp ?? ''; tkInfo(); return { ok: true };
  },
  look(a) { if (a.v) setTimeout(() => setLook(['classic', 'vscode'].includes(a.v) ? a.v : 'agy'), 100); return { look: isAgy() ? 'antigravity' : isVsc() ? 'vscode' : 'classic', version: S.version }; },
  hud(a) { for (const k of ['read', 'ohlc', 'trade', 'map', 'big', 'small', 'foot', 'off']) if (k in a) HUD[k] = !!a[k]; applyHud(); return { ...HUD }; },
  indicator(a) {
    const act = a.action || 'add';
    if (act === 'add') { if (!IND_DEFS[a.name]) throw new Error('Indicators: ' + Object.keys(IND_DEFS).join(', ')); S.indicators.push({ id: a.id || uid('i'), name: a.name, params: a.params || {}, color: a.color }); }
    if (act === 'remove') S.indicators = S.indicators.filter(i => i.id !== a.id && !(a.name && i.name === a.name && (!a.params?.length || i.params?.length === a.params.length)));
    if (act === 'clear') S.indicators = [];
    buildIndicators(); save(); return S.indicators.map(i => ({ id: i.id, name: i.name, params: i.params }));
  },
  smc(a) { if (a.all !== undefined) for (const [k] of SMC_ITEMS) S.smc[k] = !!a.all; for (const [k] of SMC_ITEMS) if (a[k] !== undefined) S.smc[k] = !!a[k]; if (a.swingLen) S.smc.swingLen = +a.swingLen; save(); recompute(); updateSmcBtn(); return S.smc; },
  analyze() { return A.analyze(S.candles, { swingLen: S.smc.swingLen }); },
  smcData(a) {
    if (!S.ov || S.ov.old) recompute();
    const o = S.ov; const n = a.n || 10;
    return { events: o.st.events.slice(-n), activeOB: o.st.obs.filter(b => !b.mitigated).slice(-n), openFVG: o.fvg.filter(g => !g.filled).slice(-n), sweeps: o.sweeps.slice(-n), equal: o.eq.filter(e => !e.taken).slice(-n), swings: o.st.swings.slice(-n * 2), pd: o.pd, levels: o.levels, sessions: o.sessions.slice(-6) };
  },
  note(a) { toast(a.title || 'Claude', a.text || ''); return { ok: true }; },
  goto(a) { goTo(parseTime(a.time), a.bars); return { ok: true }; },
  fit() { chart.timeScale().fitContent(); return { ok: true }; },
  zoom(a) {
    if (a.from != null) zoomTimes(parseTime(a.from), parseTime(a.to ?? 'last'), a.pad ?? 8);
    else { const n = a.bars || 120; const L = S.candles.length; chart.timeScale().setVisibleLogicalRange({ from: L - n, to: L + 10 }); }
    return { ok: true };
  },
  mark(a) {
    const list = Array.isArray(a.items) ? a.items : [a];
    for (const m of list) S.markers.push({ time: snapTime(parseTime(m.time)), position: m.position || (m.dir === 'down' ? 'aboveBar' : 'belowBar'), shape: m.shape || (m.dir === 'down' ? 'arrowDown' : m.dir === 'up' ? 'arrowUp' : 'circle'), color: m.color || COL.gold, text: m.text || '' });
    S.markers.sort((p, q) => p.time - q.time); showMarkers(); save(); return { count: S.markers.length };
  },
  clearMarks() { S.markers = []; showMarkers(); return { ok: true }; },
  // Point at something while explaining: zoom to it and flash a highlight for a few seconds.
  spotlight(a) {
    const ms = a.ms ?? 4500;
    if (a.from != null) zoomTimes(parseTime(a.from), parseTime(a.to ?? 'last'), 10);
    else if (a.time != null) goTo(parseTime(a.time), a.bars || 120);
    requestOverlay();
    S.flash = { price: a.price != null ? +a.price : null, top: a.top != null ? +a.top : null, bottom: a.bottom != null ? +a.bottom : null,
      time: a.time != null ? parseTime(a.time) : null, text: a.text || '', start: performance.now(), ms };
    if (S.flash.price != null && a.from == null && a.time == null) {
      const p = S.flash.price; const y = pToY(p); const R = paneRect();
      if (y == null || y < 0 || y > R.h) { // bring the level into view
        const n = S.candles.length; let lo = p, hi = p; for (const k of S.candles.slice(-150)) { lo = Math.min(lo, k.low); hi = Math.max(hi, k.high); }
        chart.timeScale().setVisibleLogicalRange({ from: n - 150, to: n + 10 });
      }
    }
    return { ok: true };
  },
  select(a) { S.selected = a.id || null; renderObjects(); return { ok: true }; },
  screenshot() {
    const shot = chart.takeScreenshot(true);
    const out = document.createElement('canvas'); out.width = shot.width; out.height = shot.height;
    const o = out.getContext('2d'); if (TV.on) { o.fillStyle = TV.bg; o.fillRect(0, 0, out.width, out.height); } o.drawImage(shot, 0, 0); o.drawImage(cv, 0, 0, shot.width, shot.height);
    const k = S.candles[S.candles.length - 1]; const dpr = devicePixelRatio || 1;
    o.font = `600 ${13 * dpr}px ${UI_FONT}`; o.fillStyle = TV.on && !TV.dark ? '#131722' : '#e6e6e6'; o.textBaseline = 'top';
    o.fillText(`${disp(S.symbol)} · ${S.tf} · ${fmt(k?.close)} · ${new Date().toLocaleString('en-GB')}${S.replay != null ? ' · REPLAY' : ''}`, 12 * dpr, 10 * dpr);
    return { dataUrl: out.toDataURL('image/png'), width: out.width, height: out.height };
  },
  async script(a) {
    if (!a.code || !a.name) throw new Error('script needs name and code');
    const r = await runScriptCode(a.code, S.candles);
    if (!r.ok) return { ok: false, error: r.error, hint: 'Fix the code and call again. API: candles, open, high, low, close, volume, time arrays; ta.sma/ema/rsi/atr/stdev/highest/lowest/crossover(a,b,i)/crossunder/change/hour(t); plot(name, values, {color, pane:"main"|"below", style:"line"|"histogram"}); mark(index, "up"|"down", text).' };
    S.scripts ||= []; const old = S.scripts.find(x => x.name === a.name);
    if (old) Object.assign(old, { code: a.code, enabled: true, description: a.description || old.description }); else S.scripts.push({ id: uid('s'), name: a.name, code: a.code, description: a.description || '', enabled: true });
    save(); await refreshScripts(true);
    const last = r.plots.map(p => ({ name: p.name, last: p.values.filter(v => v != null).at(-1) ?? null, pane: p.pane }));
    return { ok: true, plots: last, markers: r.markers.length, lastMarkers: r.markers.slice(-5).map(m => ({ time: S.candles[m.i]?.time, dir: m.dir, text: m.text })) };
  },
  // Backtest a strategy written as code (from research): runs sandboxed, then simulated on real history.
  async testStrategy(a) {
    if (!a.code) throw new Error('testStrategy needs code');
    const tf = a.tf || '15m', bars = Math.min(a.bars || 8000, 20000);
    const sym = A.resolveSym(a.symbol || S.symbol), c = await (await fetch(`/api/klines?symbol=${sym}&interval=${tf}&limit=${bars}`)).json();
    if (!Array.isArray(c)) throw new Error(c.error || 'No history');
    const r = await runScriptCode(a.code, c);
    if (!r.ok) return { ok: false, error: r.error, hint: 'Use signal(i, "long"|"short", stop, target?) for entries; ta.* helpers; arrays open/high/low/close/time.' };
    if (!r.signals.length) return { ok: false, error: 'The code produced no signals on this history. Check the conditions.' };
    const { all, ...res } = A.simulate(c, r.signals, { rr: a.rr ?? 2, spread: a.spread ?? A.spreadOf(sym, c.at(-1)?.close), all: true });
    const mc = all.length ? A.monteCarlo(all.map(t => t.r)) : null;
    return { ok: true, tf, ...res, monteCarlo: mc, curve: all.map(t => t.r) };
  },
  scripts() { return (S.scripts || []).map(x => ({ name: x.name, enabled: x.enabled !== false, description: x.description, error: x.lastError || null })); },
  scriptToggle(a) { const sc = (S.scripts || []).find(x => x.name === a.name); if (!sc) throw new Error('No script ' + a.name); if (a.remove) S.scripts = S.scripts.filter(x => x !== sc); else sc.enabled = a.enabled ?? !sc.enabled; save(); refreshScripts(true); return { ok: true }; },
  async watchlist(a) {
    const real = []; for (const x of [].concat(a.set || a.add || [])) real.push(await realMarket(x));
    const out = [].concat(a.remove || []).map(A.resolveSym); if (a.set || a.add || a.remove) setWatch([...new Set([...(a.set ? [] : S.watchlist), ...real])].filter(s => !out.includes(s)));
    return S.watchlist;
  },
  panel(a) { if (a.panel && !PANELS.some(p => p[0] === a.panel)) throw new Error(`There is no panel called ${a.panel}. Panels: ${PANELS.map(p => p[0]).join(', ')}.`); showPanel(a.panel || null); return { ok: true }; },
  replay(a) {
    if (a.action === 'exit') { exitReplay(); return { ok: true }; }
    if (a.action === 'step') { replayStep(a.n || 1); return { at: S.candles[S.candles.length - 1].time }; }
    startReplayAt(parseTime(a.time)); return { at: S.candles[S.candles.length - 1].time };
  },
  tool(a) { setTool(a.tool || 'cursor'); return { ok: true }; },
  reload() { setTimeout(() => location.reload(), 100); return { ok: true }; },
  async selftest() { const m = await import('/lib/selftest.js?t=' + Date.now()); return m.selfTest(); },
};

function connectEvents() {
  const cid = CID;
  const es = new EventSource('/api/events?cid=' + cid);
  let opened = 0; es.addEventListener('open', () => { if (opened++ > 0) { refreshAllPanels(); resumeChat(); } }); // reconnected: catch up
  const claim = () => { if (!document.hidden) fetch('/api/active', { method: 'POST', body: JSON.stringify({ cid }) }); };
  addEventListener('focus', claim); document.addEventListener('visibilitychange', claim); addEventListener('pointerdown', claim);
  es.addEventListener('cmd', async ev => {
    const { id, cmd, args } = JSON.parse(ev.data);
    let result, error;
    try { if (!cmds[cmd]) throw new Error('Unknown command ' + cmd + '. Known: ' + Object.keys(cmds).join(', ')); result = await cmds[cmd](args || {}); } catch (e) { error = String(e.message || e); }
    await fetch('/api/result', { method: 'POST', body: JSON.stringify({ id, result, error }) });
  });
  es.addEventListener('scan', ev => renderScan(JSON.parse(ev.data)));
  es.addEventListener('alerts', ev => { S.alerts = JSON.parse(ev.data); renderAlerts(); });
  es.addEventListener('alertHit', ev => {
    const a = JSON.parse(ev.data); if (NOTIF.prefs) return; toast('Alert hit', `${a.symbol} ${a.cond} ${fmt(a.price)} — now ${fmt(a.triggerPrice)}${a.note ? '\n' + a.note : ''}`);
    if ('Notification' in window && Notification.permission === 'granted') new Notification('Kairo alert', { body: `${a.symbol} ${a.cond} ${fmt(a.price)} @ ${fmt(a.triggerPrice)}` });
  });
  es.addEventListener('chat', ev => chatEvent(JSON.parse(ev.data)));
  es.addEventListener('notify', ev => {
    const n = JSON.parse(ev.data); NOTIF.list.unshift(n); updateBadge();
    if (NOTIF.prefs?.kinds?.[n.kind] === false) return;
    // one pop-up only: Kairo's own while you are in it, the Windows one while you are in another app
    if (!document.body.classList.contains('electron') || document.hasFocus() || NOTIF.prefs?.native === false) { if (n.level === 'urgent' || !(NOTIF.prefs?.snooze > Date.now())) { notifToast(n); chime(n.level); } }
    // outside the desktop app, use the browser's notifications (the desktop app shows Windows ones)
    if (!document.body.classList.contains('electron') && document.hidden && 'Notification' in window && Notification.permission === 'granted') { const w = new Notification(n.title, { body: n.body, icon: '/icon.svg' }); w.onclick = () => { window.focus(); openNotif(n.id); }; }
    if (listOpen()) renderCenter($('#menu'));
  });
  es.addEventListener('notifyRead', ev => { const d = JSON.parse(ev.data); if (d.cleared) NOTIF.list = []; else NOTIF.list.forEach(x => { if (!d.id || x.id === d.id) x.read = true; }); updateBadge(); if (d.cleared && listOpen()) renderCenter($('#menu')); }); // reading must not redraw the list: that would mark it as read again, and again
  es.addEventListener('read', ev => { const r = JSON.parse(ev.data); S.reads[r.symbol] = r; if (r.symbol === S.symbol) renderRead(); });
  es.addEventListener('notifyPrefs', ev => { NOTIF.prefs = JSON.parse(ev.data); });
  es.addEventListener('open', () => watchMt5()); // after a restart of the server, ask for live candles again
  es.addEventListener('mt5bar', ev => {
    const m = JSON.parse(ev.data); if (!S.mt5 || m.symbol !== S.symbol || m.tf !== S.tf || !S.full.length) return;
    lastLiveMsg = Date.now();
    for (const b of m.bars) { const last = S.full.at(-1); if (b.time >= last.time) applyLiveBar(b, b.time > last.time); }
  });
  // MetaTrader 5 was opened or closed: load the charts again from whichever feed is there now
  es.addEventListener('source', async ev => {
    barCache.clear(); warming.clear();
    if (!JSON.parse(ev.data).mt5 && A.isFx(S.symbol) && S.full.length) { const m = await fetch('/api/mt5').then(r => r.json()).catch(() => null); if (m && !m.ok) noFeed(m.why); return; } // keep the candles you were looking at
    loadData();
  });
  es.addEventListener('basis', ev => {
    const b = JSON.parse(ev.data);
    if (S.mt5) { // the broker's candles never move; the difference only places the Binance big-trade marks
      if (b.symbol === A.NAS && S.symbol === A.NAS && b.scale > 0) { S.scale = b.scale; requestOverlay(); }
      if (b.symbol === 'XAUUSDT' && S.symbol.startsWith('XAU')) { S.basis = b; S.offset = b.applied || 0; requestOverlay(); }
      return;
    }
    if (b.symbol === A.NAS && S.symbol === A.NAS && b.scale > 0 && b.scale !== S.scale) {
      const f = b.scale / (S.scale || b.scale); S.scale = b.scale; tradeAcc = null;
      for (const k of S.full) for (const q of ['open', 'high', 'low', 'close']) k[q] = rDec(k[q] * f); // keep history and live on one scale
      setView(); candleGlide.reset(); mainSeries.setData(seriesData(S.candles)); recompute(); renderLegend(); return;
    }
    if (b.symbol === 'XAUUSDT' && S.symbol.startsWith('XAU')) {
      const by = (S.offset || 0) - (b.applied || 0), was = S.spotMatched; S.basis = b; S.spotMatched = b.mode !== 'perp';
      if (S.spotMatched !== was) { barCache.clear(); loadData(); return; }
      if (Math.abs(by) < 0.1 || !S.full.length) return; // too small to see
      S.offset = b.applied || 0; tradeAcc = null;
      for (const k of S.full) for (const q of ['open', 'high', 'low', 'close']) k[q] = rDec(k[q] + by);
      setView(); candleGlide.reset(); mainSeries.setData(seriesData(S.candles)); recompute(); if (!S.hover) renderLegend();
    }
  });
  es.addEventListener('fx', ev => onBoard(JSON.parse(ev.data)));
  es.addEventListener('quote', ev => {
    const q = JSON.parse(ev.data);
    if (q.spot) S.spot = q.spot;
    S.broker = q.broker || {}; if (S.mt5) updateOrderBar();
    if (q.tickers) {
      for (const [sym, t] of Object.entries(q.tickers)) {
        const prev = tick[sym]?.c;
        tick[sym] = { c: t.price, o: t.open, dir: prev == null ? 0 : Math.sign(t.price - prev) };
        S.tickers[sym] = t;
        updateWatchRow(sym);
      }
    }
    if (q.prices?.[S.symbol] != null && S.replay == null) {
      S.liveTick = q.prices[S.symbol]; liveLabels();
    }
  });
  es.addEventListener('briefing', ev => { const b = JSON.parse(ev.data); if (b.error) toast('Briefing failed', b.error); });
  es.addEventListener('playbook', ev => { S.playbook = JSON.parse(ev.data); loadBoard(); });
  es.addEventListener('board', ev => renderBoard(JSON.parse(ev.data)));
  es.addEventListener('flow', ev => onFlow(JSON.parse(ev.data)));
  es.addEventListener('backtest', ev => { renderBacktest(JSON.parse(ev.data)); });
  es.addEventListener('setups', ev => { const p = JSON.parse(ev.data), b = $('#btAll'); if (b?.disabled) b.textContent = `Testing ${disp(p.symbol)}… ${p.done + 1} of ${p.total}`; });
  es.addEventListener('paper', ev => { S.paper = JSON.parse(ev.data); ovDirty++; requestOverlay(); renderPaper(); liveLabels(); });
  es.addEventListener('proposal', ev => {
    const pr = JSON.parse(ev.data); chatEvent({ type: 'proposal', proposal: pr });
    if (pr.status === 'failed') toast('Order not filled', pr.error || 'Unknown error');
    if (pr.status === 'approved' && pr.kind === 'open') toast('Paper order filled', `${pr.side.toUpperCase()} ${pr.lots} @ ${fmt(pr.result?.entry)}`);
    if (pr.status === 'pending' && S.panel !== 'chat' && S.panel !== 'trade') toast('New trade proposal', 'Approve or reject it in the chat or the Trading panel.');
  });
  es.addEventListener('paperFill', ev => { const h = JSON.parse(ev.data); if (NOTIF.prefs) return; toast(h.reason === 'stop' ? 'Stop hit' : h.reason === 'target' ? 'Target hit' : 'Position closed', `${h.side.toUpperCase()} ${h.lots} @ ${fmt(h.entry)} → ${fmt(h.exit)} · ${money(h.pnl)}`); });
  // keep every open Kairo window in sync (desktop app + browser tabs)
  es.addEventListener('drawings', ev => {
    const d = JSON.parse(ev.data); if (d.from === CID) return;
    S.allDrawings = d.drawings || {}; S.drawings = S.allDrawings[S.symbol] ||= []; S.selected = null; renderObjects();
  });
}

// ---------------- custom dropdowns (replace native <select>) ----------------
function enhanceSelect(sel) {
  if (sel.dataset.enhanced) return; sel.dataset.enhanced = '1';
  const wrap = el('div', 'csel'); sel.after(wrap); wrap.append(sel);
  const btn = el('button', 'csel-btn'); btn.type = 'button'; wrap.append(btn);
  const label = () => { const o = sel.options[sel.selectedIndex]; btn.innerHTML = `<span>${o ? o.textContent : ''}</span><svg viewBox="0 0 10 6" width="9"><path d="M1 1l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.4"/></svg>`; };
  label(); sel.addEventListener('change', label);
  new MutationObserver(label).observe(sel, { attributes: true, childList: true, subtree: true });
  const origSet = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(sel, 'value', { get() { return origSet.get.call(this); }, set(v) { origSet.set.call(this, v); label(); } });
  btn.onclick = () => {
    const up = sel.dataset.up === '1';
    openMenu(btn, m => {
      const renderOpt = o => {
        const r = el('div', 'mi opt' + (o.selected ? ' cur' : ''), `<span class="ol"><b></b>${o.dataset.desc ? '<small></small>' : ''}</span><span class="tick">${o.selected ? '<svg viewBox="0 0 16 16" width="13"><path d="M3.5 8.5l3 3 6-7" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span>`);
        r.querySelector('b').textContent = o.textContent; if (o.dataset.desc) r.querySelector('small').textContent = o.dataset.desc;
        r.onclick = () => { sel.value = o.value; sel.dispatchEvent(new Event('change')); closeMenu(); };
        m.append(r);
      };
      const groups = sel.querySelectorAll('optgroup');
      if (groups.length) {
        groups.forEach(g => {
          m.append(el('div', 'mh', g.label));
          g.querySelectorAll('option').forEach(renderOpt);
        });
      } else {
        [...sel.options].forEach(renderOpt);
      }
    }, up ? 'up' : undefined);
  };
}
document.querySelectorAll('select').forEach(enhanceSelect);

// ---------------- boot ----------------
(async function boot() {
  const st = await (await fetch('/api/state')).json();
  Object.assign(S, { symbol: st.symbol, tf: st.tf, chartType: st.chartType || 'candles', allDrawings: st.drawings || {}, indicators: st.indicators || [], smc: st.smc || {}, alerts: st.alerts || [], watchlist: st.watchlist || ['XAUUSDT'], scripts: st.scripts || [], charts: st.charts || {} });
  if (!st.charts) { remember(); for (const s of S.watchlist) if (s !== S.symbol) S.charts[s] = structuredClone({ ...S.charts[S.symbol], marks: [], view: {} }); } // first run: every chart starts from today's shared setup, then goes its own way
  applyHud(); recall(S.symbol); symUi();
  fetch('/api/version').then(r => r.json()).then(v => { S.version = v.version; document.querySelectorAll('.ver').forEach(n => { n.textContent = v.version; n.title = 'Kairo version ' + v.version; }); }).catch(() => {});
  makeMainSeries(); buildTools(); buildTfs(); buildRail(); updateSmcBtn(); renderAlerts(); updateUndoBtns();
  if (isVsc()) {
    S.panel = localStorage.kairoPanel || 'chat';
    VSC = initVsc({ S, chart, PANELS, NAMES, NICE, tick, fmt, disp, dec: priceDecimals, openMenu, closeMenu, menuAnchor: () => menuOpen, mi, setSymbol, setTf, chatHeader, drawPane, post, said, moved, pctText, pctCls, goTo, cmds, notif: () => NOTIF, tfs: ALL_TFS, indLabel: i => IND_DEFS[i.name]?.label(i.params || {}) || i.name });
    const tfBar = $('#tfs'), acts = $('.vacts'); // TradingView keeps intervals and chart actions in one row
    if (TV.on && tfBar && acts && !document.body.classList.contains('agy')) tfBar.parentElement.prepend(tfBar, el('i', 'tvsepv'), acts);
  } else showPanel(localStorage.kairoPanel || 'chat');
  renderWatch(); connectWatch();
  try {
    const tk = await (await fetch('/api/tickers')).json();
    if (tk.tickers) {
      S.tickers = tk.tickers;
      for (const [sym, t] of Object.entries(tk.tickers)) { tick[sym] = { c: t.price, o: t.open, dir: 0 }; updateWatchRow(sym); }
    }
  } catch {}
  await Promise.race([loadData(), new Promise(r => setTimeout(r, 1200))]); // a slow first chart never holds up the chat and the panels
  pollSpot(); connectEvents();
  try { S.paper = await (await fetch('/api/paper')).json(); renderPaper(); } catch {}
  buildBacktestPanel(); initMarket(); initNotify().catch(() => {});
  initModels({ openMenu, closeMenu, menuAnchor: () => menuOpen, openKeys: openKeysMenu, toast });
  initChat({ toast, modelName, idle: () => !menuOpen && !S.draft && (!S.tool || S.tool === 'cursor'), showPanel: () => showPanel('chat'), onTitle: setChatTitle, onStatus: refreshAiStatus });
  refreshAiStatus();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
})();
window.kairo = { S, chart, cmds, setTool, toast }; // for the checks in lib/selftest.js
