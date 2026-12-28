// Kairo server — static files, market data proxy, state, alerts, scanner,
// and the command bridge Claude uses to drive the open chart.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';
// Record crashes instead of dying silently (this server also runs inside the desktop app).
let crashes = 0;
for (const ev of ['uncaughtException', 'unhandledRejection']) process.on(ev, e => {
  if (++crashes > 200) return; // the same fault over and over must not fill the disk
  try { appendFileSync(process.env.KAIRO_DATA ? `${process.env.KAIRO_DATA}/crash.log` : new URL('./data/crash.log', import.meta.url), `${new Date().toISOString()} ${ev}: ${e?.stack || e}\n`); } catch {}
});
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayIndex, signalsFor, isFx, rp, fxLotUsd, fxClosedAt, closedAt, FX, marketOf, resolveSym, NAS, analyze, TF_SEC, spotClosedBar, spotClosedAt, backtest, monteCarlo, STRATEGIES, sessions, keyLevels, atr, spreadOf, dayTimes, midnight, nyHour, activeSessions } from './public/lib/analysis.js';
import { saveSoon, loadJson } from './safe-json.mjs';
import * as EV from './public/lib/evidence.js';
import { createAgent } from './agent.mjs';
import { createPaper } from './paper.mjs';
import { createBoard } from './scoreboard.mjs';
import { createFlow } from './flow.mjs';
import { createMt5 } from './mt5.mjs';
import { createDesk } from './desk.mjs';
import { createNotifier, startMonitors, KINDS } from './notify.mjs';
import { confluence } from './confluence.mjs';
import { testInWorker } from './setups.mjs';
import { createSignals } from './signals.mjs';
import { createAlerts, step, REACHED } from './alerts.mjs';
import { allowed, readBody as body, SHAPES, fileName, whole } from './guard.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4380);
const DATA = process.env.KAIRO_DATA || path.join(ROOT, 'data'); // the installed app keeps it in AppData
const STATE_FILE = path.join(DATA, 'state.json');
const SHOTS = path.join(DATA, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const r3 = v => Math.round(v * 1000) / 1000;
const FAPI = 'https://fapi.binance.com/fapi/v1';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };

// ---------- state ----------
const DEFAULT_STATE = {
  symbol: 'XAUUSDT', tf: '15m',
  drawings: {},            // { [symbol]: Drawing[] }
  indicators: [{ id: 'ema50', name: 'ema', params: { length: 50 } }, { id: 'ema200', name: 'ema', params: { length: 200 } }, { id: 'vol', name: 'volume', params: {} }],
  smc: { swings: true, structure: true, ob: true, fvg: true, sweeps: false, eq: false, pd: false, sessions: false, levels: true, swingLen: 5 },
  alerts: [],
  watchlist: ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSDT', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD', 'GBPJPY', 'EURJPY', NAS, 'XAGUSDT'],
  notes: [],
};
let state = loadState();
function loadState() {
  return { ...structuredClone(DEFAULT_STATE), ...loadJson(STATE_FILE, {}) }; // falls back to the backup if the file is damaged
}
if (!state.nasAdded) { state.nasAdded = true; if (!state.watchlist.includes(NAS)) state.watchlist.splice(1, 0, NAS); } // Nasdaq joins the watchlist once
if (!state.fxAdded) { // forex first, crypto out (once; anything can be added back by name)
  state.fxAdded = true;
  state.watchlist = [...DEFAULT_STATE.watchlist, ...state.watchlist.filter(s => !DEFAULT_STATE.watchlist.includes(s) && !/^(BTC|ETH|SOL)/.test(s))];
}
function saveState() { saveSoon(STATE_FILE, () => state); }

// ---------- market data ----------
const klineCache = new Map();
async function rawKlines(symbol, interval, limit, endTime) {
  const u = new URL(FAPI + '/klines');
  u.searchParams.set('symbol', symbol); u.searchParams.set('interval', interval); u.searchParams.set('limit', String(Math.min(limit, 1500)));
  if (endTime) u.searchParams.set('endTime', String(endTime));
  for (let tries = 1; ; tries++) { // one hiccup must not leave a hole in the chart
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
      if (r.ok) return await r.json();
      const said = (await r.text()).slice(0, 200), e = new Error(/-1121/.test(said) ? `There is no market called ${symbol}.` : `Binance ${r.status}: ${said}`); e.final = r.status >= 400 && r.status < 500; throw e;
    } catch (e) { if (e.final || tries >= 3) throw e; await new Promise(r => setTimeout(r, 400 * tries)); }
  }
}
// Spot-matched gold: hide bars from hours when spot XAU/USD is closed (weekends, daily break),
// so the chart looks like TradingView/OANDA instead of thin weekend perp drift.
const spotMode = symbol => marketOf(symbol).hours && state.priceMode !== 'perp';
const klineBusy = new Map(); // the same request asked twice at once is fetched once
setInterval(() => { for (const [k, v] of klineCache) if (Date.now() - v.t > 10 * 60000) klineCache.delete(k); }, 60000); // long histories are big: let go of them
async function klines(symbol, interval, limit = 1000, endTime) {
  symbol = resolveSym(symbol); limit = whole(limit, 1000, 1, 20000); endTime = whole(endTime, undefined, 1, 1e14);
  if (!TF_SEC[interval]) throw new Error('Unknown timeframe ' + interval);
  const key = `${symbol}|${interval}|${limit}|${endTime || ''}`;
  const hit = klineCache.get(key);
  if (hit && Date.now() - hit.t < (endTime ? 600000 : limit > 2000 ? 60000 : limit > 1000 ? 8000 : 3000)) return hit.v;
  if (klineBusy.has(key)) return klineBusy.get(key);
  const job = loadKlines(symbol, interval, limit, endTime, key).finally(() => klineBusy.delete(key));
  klineBusy.set(key, job); return job;
}
async function loadKlines(symbol, interval, limit, endTime, key) {
  if (isFx(symbol)) for (let i = 0; i < 40 && !mt5.has(symbol) && mt5.status().why === 'starting'; i++) await new Promise(r => setTimeout(r, 250)); // just after start the bridge needs a few seconds
  if (mt5Has(symbol)) {
    try {
      const v = (await mt5.bars(symbol, interval, limit, endTime)).filter(b => !endTime || b.time * 1000 <= +endTime);
      klineCache.set(key, { t: Date.now(), v });
      if (klineCache.size > 200) klineCache.delete(klineCache.keys().next().value);
      return v;
    } catch (e) {
      console.error('mt5 candles:', symbol, interval, e.message);
      if (isFx(symbol)) throw new Error('MetaTrader 5 has not sent this chart yet (' + e.message + '). Try again in a moment.');
    } // gold, silver and Nasdaq fall back to the exchange feed for this request
  }
  if (isFx(symbol)) throw new Error('Open MetaTrader 5 to see forex prices.');
  const fit = await fitFor(symbol), px = v => r3(+v * fit.scale - fit.offset);
  const span = TF_SEC[interval] || 60;
  const filter = spotMode(symbol);
  let out = [], end = endTime;
  const maxBatches = Math.ceil(limit / 1500) + (filter ? 5 : 1);
  for (let batch = 0; batch < maxBatches; batch++) {
    const raw = await rawKlines(symbol, interval, 1500, end);
    if (!raw.length) break;
    let bars = raw.map(k => ({ time: Math.floor(k[0] / 1000), open: px(k[1]), high: px(k[2]), low: px(k[3]), close: px(k[4]), volume: +k[5], buy: +k[9] }));
    if (filter) bars = bars.filter(b => !spotClosedBar(b.time, span));
    out = bars.concat(out);
    if (out.length >= limit || raw.length < 1500) break;
    end = raw[0][0] - 1;
  }
  const v = out.slice(-limit);
  klineCache.set(key, { t: Date.now(), v });
  if (klineCache.size > 200) klineCache.delete(klineCache.keys().next().value);
  return v;
}

// ---------- MetaTrader 5 (read-only) ----------
const fxDirty = new Set(); // pairs that ticked since the last push to the screen
const lotUsdFor = (sym, price) => (isFx(sym) ? fxLotUsd(sym, price, lastPx) : marketOf(sym).key === 'XAU' ? state.paper?.settings?.ozPerLot || 100 : marketOf(sym).lot);
const mt5 = createMt5({
  root: ROOT,
  onTick: (sym, q) => { if (!mt5Has(sym)) return; fxDirty.add(sym); brokerDay(sym, q); try { onPrice(sym, q.bid); } catch (e) { console.error('mt5 tick:', e.message); } },
  onBar: (sym, tf, bars) => { if (mt5Has(sym)) broadcast('mt5bar', { symbol: sym, tf, bars }); },
  onStatus: s => { if (s.path && s.path !== state.mt5Path) { state.mt5Path = s.path; saveState(); } klineCache.clear(); basisCache = { t: 0, v: null }; if (!s.ok) { for (const k of Object.keys(ticker24)) if (!isFx(k)) delete ticker24[k]; seedPrices().catch(() => {}); } broadcast('source', { mt5: s.ok }); },
});
function mt5Has(sym) { if (isFx(sym)) return mt5.has(sym); return state.dataSource !== 'exchange' && state.priceMode !== 'perp' && mt5.has(sym); }
// Today's numbers of a market the broker has: from its own day open, the same as MetaTrader shows. One source, so the change never jumps.
function brokerDay(sym, q) { if (q.o > 0) ticker24[sym] = { price: q.bid, open: q.o, pct: +(((q.bid - q.o) / q.o) * 100).toFixed(2), high: q.h, low: q.l, at: Date.now() }; }
// A market your broker does not quote right now: the same trading day as on the chart (from 18:00 New York for gold,
// silver and the Nasdaq, from midnight UTC for crypto). Worked out again every minute, so it never goes stale.
async function exchangeDay(sym) {
  const c = await klines(sym, '1h', 60); if (!c.length || mt5Has(sym)) return;
  const day = dayIndex(c), now = c.at(-1), today = c.filter(k => day(k.time) === day(now.time)), open = today[0].open, price = lastPx[sym] ??= now.close; pxAt[sym] ??= Date.now();
  ticker24[sym] = { price, open, pct: +((price - open) / open * 100).toFixed(2), high: Math.max(...today.map(k => k.high)), low: Math.min(...today.map(k => k.low)), at: Date.now() };
}
// Start MetaTrader 5 when you press the button for it: the copy Kairo last read from, else the one in Program Files.
function openTerminal() {
  const inside = d => { try { return fs.readdirSync(d).map(x => path.join(d, x, 'terminal64.exe')); } catch { return []; } };
  const exe = [state.mt5Path && path.join(state.mt5Path, 'terminal64.exe'), ...inside(process.env.ProgramFiles || 'C:\\Program Files')].find(f => f && fs.existsSync(f));
  if (!exe) throw new Error('MetaTrader 5 was not found on this computer. Open it yourself, Kairo connects by itself.');
  spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).on('error', e => console.error('mt5 open:', e.message)).unref();
}
// Are prices of this market arriving right now?
const pxAt = {};
function live(sym) { const q = mt5Has(sym) && mt5.quote(sym); return q ? Date.now() - q.seen < 10 * 60000 : !isFx(sym) && Date.now() - (pxAt[sym] || 0) < 5 * 60000; }
let spotCache = { t: 0, v: null };
async function spot() {
  const q = mt5Has('XAUUSDT') && mt5.quote('XAUUSDT');
  if (q && Date.now() - q.seen < 60000) { spotCache = { t: Date.now(), v: { bid: q.bid, ask: q.ask, mid: +((q.bid + q.ask) / 2).toFixed(3), spread: +(q.ask - q.bid).toFixed(3), ts: q.ts, source: 'MetaTrader 5 (your broker)' } }; return spotCache.v; }
  if (Date.now() - spotCache.t < 2000 && spotCache.v) return spotCache.v;
  const r = await fetch('https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD', { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('Swissquote ' + r.status);
  const j = await r.json();
  const p = j[0]?.spreadProfilePrices?.find(x => x.spreadProfile === 'elite') || j[0]?.spreadProfilePrices?.[0];
  if (!p || !(p.bid > 0) || !(p.ask > 0)) throw new Error('Invalid spot quote');
  spotCache = { t: Date.now(), v: { bid: p.bid, ask: p.ask, mid: +((p.bid + p.ask) / 2).toFixed(3), spread: +(p.ask - p.bid).toFixed(3), ts: j[0].ts, source: 'Swissquote XAU/USD' } };
  return spotCache.v;
}

// ---------- spot matching ----------
// Binance XAUUSDT perp trades a few dollars above spot gold. We measure the live
// basis (perp - Swissquote spot mid) while spot is open and subtract it, so the
// chart lines up with spot XAU/USD (OANDA / TradingView). When spot is closed
// (weekend) the last measured basis is kept.
let basisCache = { t: 0, v: null }; const basisRead = [];
async function basisInfo(symbol = 'XAUUSDT', force = false) {
  symbol = resolveSym(symbol);
  if (symbol === NAS) return nasInfo(force);
  if (!symbol.startsWith('XAU')) return { applied: 0, basis: 0, spotOpen: true, mode: 'exchange' };
  if (!force && basisCache.v && Date.now() - basisCache.t < 15000) return basisCache.v;
  let fresh = false, measured = null;
  try {
    const [sp, tk] = await Promise.all([
      spot(),
      fetch(FAPI + '/ticker/bookTicker?symbol=XAUUSDT', { signal: AbortSignal.timeout(6000) }).then(r => r.json()),
    ]);
    const perpMid = (+tk.bidPrice + +tk.askPrice) / 2;
    if (Number.isFinite(perpMid) && perpMid > 0 && Number.isFinite(sp?.mid) && sp.mid > 0) {
      fresh = Date.now() - sp.ts < 3 * 60 * 1000;
      measured = +(perpMid - sp.mid).toFixed(3);
      if (!fresh) {
        // spot closed: compare spot's last quote with the perp price at that same minute
        const k = await fetch(`${FAPI}/klines?symbol=XAUUSDT&interval=1m&limit=1&startTime=${Math.floor(sp.ts / 60000) * 60000}`, { signal: AbortSignal.timeout(6000) }).then(r => r.json());
        if (k?.[0]) measured = +(+k[0][4] - sp.mid).toFixed(3);
      }
      if (measured != null && Number.isFinite(measured) && Math.abs(measured) < 50 && (fresh || state.basis == null)) {
        // one reading jumps around by tens of cents; the middle of the last 9 is steady
        if (fresh) { basisRead.push(measured); if (basisRead.length > 9) basisRead.shift(); }
        const mid = fresh ? [...basisRead].sort((a, b) => a - b)[Math.floor(basisRead.length / 2)] : measured;
        if (state.basis == null || Math.abs(mid - state.basis) >= 0.05) {
          state.basis = mid; saveState();
          for (const k of klineCache.keys()) if (k.startsWith('XAU')) klineCache.delete(k); // history and live on one offset
        }
      }
    }
  } catch {}
  const applied = state.priceMode === 'perp' ? 0 : (state.basis ?? 0);
  basisCache = { t: Date.now(), v: { applied, basis: state.basis ?? null, measured, spotOpen: fresh, mode: state.priceMode || 'spot' } };
  return basisCache.v;
}
// Raw exchange price -> displayed price: raw * scale - offset.
async function fitFor(symbol) {
  const b = await basisInfo(symbol);
  if (b.scale === null) throw new Error('Cannot match Nasdaq prices yet (index feed unreachable). Retrying.');
  return { scale: b.scale ?? 1, offset: b.applied || 0 };
}
// Same thing without waiting, for the live streams. null = not known yet, so skip the tick.
function fitNow(sym) {
  if (state.priceMode === 'perp') return { scale: 1, offset: 0 };
  if (sym === NAS) return state.nasScale ? { scale: state.nasScale, offset: 0 } : null;
  return { scale: 1, offset: sym.startsWith('XAU') ? state.basis || 0 : 0 };
}
// ---------- Nasdaq matching ----------
// QQQ trades live on Binance at about 1/41 of the Nasdaq-100. The factor comes from comparing the SAME minutes of
// QQQ and Nasdaq futures (Yahoo NQ=F, about 10 min delayed), so the delay does not matter: the live moves are real QQQ trades.
let nasT = 0, nasBusy = null;
async function nasInfo(force) {
  if (state.priceMode !== 'perp' && (force || !state.nasScale || Date.now() - nasT > 5 * 60000)) {
    nasBusy ||= measureNas().catch(() => {}).finally(() => { nasBusy = null; });
    if (!state.nasScale) await nasBusy;
  }
  return { applied: 0, basis: 0, scale: state.priceMode === 'perp' ? 1 : state.nasScale ?? null, spotOpen: !spotClosedAt(Date.now() / 1000), mode: state.priceMode || 'spot' };
}
async function measureNas() {
  nasT = Date.now();
  const mq = mt5Has(NAS) && mt5.quote(NAS);
  if (mq) { // the broker's index price over the live QQQ price, so the big-trade marks sit on the broker's candles
    const k = await rawKlines(NAS, '1m', 1);
    const v = +((mq.bid + mq.ask) / 2 / +k.at(-1)[4]).toFixed(5);
    if (v > 30 && v < 60 && !(state.nasScale && Math.abs(v / state.nasScale - 1) < 0.00015)) { state.nasScale = v; saveState(); broadcast('basis', { symbol: NAS, applied: 0, scale: v, mode: 'spot', mt5: true }); }
    return;
  }
  const y = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/NQ=F?interval=1m&range=1d', { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) }).then(r => r.json());
  const r = y.chart.result[0], q = r.indicators.quote[0].close;
  const nq = r.timestamp.map((t, i) => [t, q[i]]).filter(x => x[1] > 0).slice(-60);
  const k = await rawKlines(NAS, '1m', 90, (nq.at(-1)[0] + 59) * 1000);
  const m = new Map(k.map(x => [x[0] / 1000, +x[4]]));
  const s = nq.filter(([t]) => m.get(t) > 0).slice(-30).map(([t, v]) => v / m.get(t)).sort((a, b) => a - b);
  if (s.length < 10) return;
  const v = +s[Math.floor(s.length / 2)].toFixed(5);
  if (!(v > 30 && v < 60)) return;
  if (state.nasScale && Math.abs(v / state.nasScale - 1) < 0.00015) return; // under ~4 points: noise, keep the chart still
  const old = state.nasScale; state.nasScale = v; saveState();
  for (const key of klineCache.keys()) if (key.startsWith(NAS + '|')) klineCache.delete(key);
  if (old) { delete lastPx[NAS]; delete ticker24[NAS]; ensurePrice(NAS).catch(() => {}); }
  broadcast('basis', { symbol: NAS, applied: 0, scale: v, mode: state.priceMode || 'spot' });
}
// Periodically refresh gold basis and push to connected charts so live candles stay spot-matched.
setInterval(async () => {
  try {
    const b = await basisInfo('XAUUSDT', true);
    broadcast('basis', { symbol: 'XAUUSDT', ...b });
    if (sockets.has(NAS.toLowerCase())) await nasInfo();
  } catch {}
}, 20000);

// ---------- economic calendar (ForexFactory weekly feed) ----------
// Kept on disk: the feed limits requests, and a restart must not make Kairo forget the news. Not knowing is reported, never shown as "no news".
const CAL_FILE = path.join(DATA, 'calendar.json');
let calCache = { t: 0, v: null, ...loadJson(CAL_FILE, {}) }, calTry = 0, calBusy = null;
const calKnown = () => !!calCache.v && Date.now() - calCache.t < 4 * 86400e3 && calCache.v.some(e => Date.parse(e.date) > Date.now() - 86400e3);
async function loadCalendar() {
  calTry = Date.now();
  const r = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Calendar feed ' + r.status);
  const v = await r.json(); if (Array.isArray(v) && v.length) { calCache = { t: Date.now(), v }; saveSoon(CAL_FILE, () => calCache); }
}
async function calendar(a = {}) {
  if (Date.now() - calCache.t > 60 * 60000 && Date.now() - calTry > 5 * 60000) { calBusy ||= loadCalendar().catch(() => {}).finally(() => { calBusy = null; }); }
  if (calBusy && !calKnown()) await calBusy;
  if (!calKnown()) throw new Error('The news calendar cannot be reached right now. Upcoming news is UNKNOWN: tell the user to check it before trading.');
  const now = Date.now(); const hours = a.hours ?? 168;
  const ccy = a.currency === 'all' ? null : [].concat(a.currency || 'USD');
  const minImpact = a.minImpact || 'Medium'; const rank = { Low: 1, Medium: 2, High: 3, Holiday: 0 };
  return calCache.v
    .map(e => ({ ...e, t: Date.parse(e.date) }))
    .filter(e => (!ccy || ccy.includes(e.country)) && (rank[e.impact] || 0) >= (rank[minImpact] || 0) && e.t >= now - 12 * 3600e3 && e.t <= now + hours * 3600e3)
    .map(e => ({ title: e.title, currency: e.country, impact: e.impact, time: Math.floor(e.t / 1000), localTime: new Date(e.t).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }), inHours: +((e.t - now) / 3600e3).toFixed(1), forecast: e.forecast, previous: e.previous }));
}

// ---------- forex board: the day-trading facts for every pair at a glance ----------
let boardCache = { t: 0, v: null }, boardBusy = null;
async function buildBoard() {
  let news = null; try { news = await calendar({ hours: 24, minImpact: 'High', currency: 'all' }); } catch {}
  const now = Date.now() / 1000;
  const rows = await Promise.all(Object.keys(FX).map(async sym => {
    try {
      const [m15, h1, h4, d1] = await Promise.all([['15m', 400], ['1h', 400], ['4h', 400], ['1d', 250]].map(([tf, n]) => klines(sym, tf, n)));
      const past = d1.slice(-15, -1), today = d1.at(-1), pip = marketOf(sym).pip;
      const adr = past.reduce((s, k) => s + k.high - k.low, 0) / past.length, range = today.high - today.low;
      const trend = [m15, h1, h4, d1].map(c => ({ bullish: 1, bearish: -1 })[analyze(c).bias] || 0);
      const q = mt5Has(sym) && mt5.quote(sym), ev = news?.find(e => e.time >= now && (e.currency === sym.slice(0, 3) || e.currency === sym.slice(3)));
      return { symbol: sym, trend, adrPips: Math.round(adr / pip), rangePips: Math.round(range / pip), adrUsed: adr > 0 ? Math.round(range / adr * 100) : null,
        spreadPips: q ? +((q.ask - q.bid) / pip).toFixed(1) : null, prevHigh: d1.at(-2)?.high, prevLow: d1.at(-2)?.low,
        news: ev ? { title: ev.title, currency: ev.currency, inMin: Math.round((ev.time - now) / 60) } : null };
    } catch { return null; }
  }));
  return { at: Math.floor(now), newsKnown: !!news, rows: rows.filter(Boolean) };
}
async function fxBoard() {
  if (Date.now() - boardCache.t < 60000 && boardCache.v?.rows.length) return boardCache.v;
  boardBusy ||= buildBoard().then(v => { boardCache = { t: Date.now(), v }; return v; }).finally(() => { boardBusy = null; });
  return boardBusy;
}

// ---------- setup test: every strategy on every pair and gold ----------
let setupsCache = null, setupsBusy = null;
async function runSetups() {
  const list = [...Object.keys(FX), 'XAUUSDT'], rows = [], missed = [];
  for (const [i, sym] of list.entries()) {
    broadcast('setups', { done: i, total: list.length, symbol: sym });
    try {
      const c = await klines(sym, '15m', 20000);
      if (c.length < 3000) throw new Error('not enough history');
      rows.push(...await testInWorker(sym, c, spreadOf(sym, c.at(-1).close))); // the usual spread, not a demo account's tighter one
    } catch (e) { missed.push(sym); }
  }
  setupsCache = { at: Math.floor(Date.now() / 1000), tested: rows.length, missed, held: rows.filter(r => r.held).sort((a, b) => Math.min(b.older.avgR, b.newer.avgR) - Math.min(a.older.avgR, a.newer.avgR)) };
  return setupsCache;
}

// ---------- scanner ----------
async function scan({ symbols, tfs } = {}) {
  symbols = (symbols || [state.symbol]).map(resolveSym);
  tfs = tfs || ['5m', '15m', '1h', '4h', '1d'];
  const rows = [];
  await Promise.all(symbols.flatMap(sym => tfs.map(async tf => {
    try {
      const c = await klines(sym, tf, 600);
      const a = analyze(c, { swingLen: state.smc.swingLen });
      rows.push({ symbol: sym, tf, ...a });
    } catch (e) { rows.push({ symbol: sym, tf, error: String(e.message || e) }); }
  })));
  const order = s => symbols.indexOf(s.symbol) * 100 + Object.keys(TF_SEC).indexOf(s.tf);
  rows.sort((p, q) => order(p) - order(q));
  const result = { at: Math.floor(Date.now() / 1000), rows };
  broadcast('scan', result);
  return result;
}

// ---------- SSE + command bridge ----------
const clients = new Set();
const byCid = new Map(); // page id -> response
let activeCid = null;     // the page that gets commands (most recently focused)
function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    if (res.writableLength > 8e6) { clients.delete(res); res.destroy(); continue; } // it stopped reading: let go, a page that is alive connects again
    try { res.write(msg); } catch { clients.delete(res); }
  }
}
const pending = new Map();
let seq = 0;
function sendToPage(cmd, args, timeout = cmd === 'selftest' ? 150000 : 20000) {
  return new Promise((resolve, reject) => {
    if (!clients.size) return reject(new Error('No chart page is open. Open http://localhost:' + PORT));
    const target = byCid.get(activeCid) || [...clients].pop();
    const id = ++seq;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('Chart page did not answer in time')); }, timeout);
    pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
    target.write(`event: cmd\ndata: ${JSON.stringify({ id, cmd, args })}\n\n`);
  });
}

// Commands the server answers itself (work without the page open).
const serverCmds = {
  async ping() { return { ok: true, pages: clients.size, active: activeCid, symbol: state.symbol, tf: state.tf }; },
  async scan(a) { return scan(a); },
  async spot() { return spot(); },
  async fetch(a) {
    const c = await klines(a.symbol || state.symbol, a.tf || state.tf, a.limit || 200);
    return c.slice(-(a.n || a.limit || 200));
  },
  async analyzeTf(a) {
    const c = await klines(a.symbol || state.symbol, a.tf || state.tf, 600);
    return analyze(c, { swingLen: a.swingLen ?? state.smc.swingLen });
  },
  async alert(a) {
    if (!(+a.price > 0)) throw new Error('An alert needs a price');
    if (!['cross', 'above', 'below'].includes(a.cond || 'cross')) throw new Error('Alert condition must be cross, above or below');
    const al = { id: 'al' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), symbol: resolveSym(a.symbol || state.symbol), price: +a.price, cond: a.cond || 'cross', note: a.note || '', active: true, created: Date.now(), by: a.by || 'assistant', watch: !!a.watch, prompt: a.prompt || '' };
    if (lastPx[al.symbol] != null && live(al.symbol)) step(al, lastPx[al.symbol]);
    state.alerts.push(al); saveState(); watchSymbols(); broadcast('alerts', state.alerts);
    return al;
  },
  async alerts() { return state.alerts; },
  async backtest(a) {
    const sym = resolveSym(a.symbol || state.symbol), tf = a.tf || '15m'; const c = await klines(sym, tf, whole(a.bars, 6000, 200, 20000)); a = { ...a, spread: a.spread ?? spreadOf(sym, c.at(-1)?.close) };
    const r = backtest(c, { ...a, all: true });
    const mc = monteCarlo(r.all.map(t => t.r));
    broadcast('backtest', { symbol: sym, tf, ...r, monteCarlo: mc, params: a });
    const { all, ...rest } = r;
    return { symbol: sym, tf, ...rest, monteCarlo: mc };
  },
  async strategies() { return STRATEGIES; },
  async conditions(a) { return desk.conditions(resolveSym(a.symbol || state.symbol)); },
  async trackRecord() { try { await desk.evaluateIdeas(); } catch {} return desk.trackRecord(); },
  async read(a) { return getRead(a.symbol || state.symbol); },
  // the AI's plan: checked here, so a card can never show levels that do not fit together
  async checkPlan(a) {
    const sym = resolveSym(a.symbol || state.symbol), mk = marketOf(sym); await ensurePrice(sym); const px = lastPx[sym], r = await getRead(sym).catch(() => null), base = { symbol: sym, label: mk.label, price: px, record: r?.record || null };
    if (a.side === 'wait') return { ...base, side: 'wait' };
    const [en, st, tg] = [+a.entry, +a.stop, +a.target], up = a.side === 'long'; if (![en, st, tg].every(v => v > 0)) throw new Error('A long or short plan needs entry, stop and target');
    if (up ? !(st < en && en < tg) : !(tg < en && en < st)) throw new Error(`These levels do not fit a ${a.side}: stop must be ${up ? 'below' : 'above'} the entry and target ${up ? 'above' : 'below'} it`);
    if (Math.abs(en - px) > px * 0.05) throw new Error(`Entry ${en} is far from the price ${px}`);
    const acct = paper.summary(), lot = lotUsdFor(sym, px), sp = spreadOf(sym, px), risk = Math.abs(en - st), lots = Math.floor(acct.balance * 0.01 / ((risk + sp) * lot) * 100) / 100;
    return { ...base, side: a.side, entry: en, stop: st, target: tg, rr: +((Math.abs(tg - en) - sp) / (risk + sp)).toFixed(1), lots, riskUsd: +(lots * (risk + sp) * lot).toFixed(0), distance: rp(en - px) };
  },
  async confluence(a) { return getConfluence(resolveSym(a.symbol || state.symbol)); },
  async news(a) { return desk.headlines(resolveSym(a.symbol || state.symbol)); },
  async savePlaybook(a) { return desk.saveStrategy(a); },
  async playbook() { const v = new Map(board.view().map(b => [b.id, b])); return desk.playbook().map(({ code, ...p }) => { const b = v.get(p.id); return b ? { ...p, liveScoreboard: { since: new Date(b.since).toISOString(), finished: b.live, oldTest: b.test, verdict: b.verdict.text, withOrderFlow: b.flow } } : p; }); },
  async orderFlow(a) { return orderFlow(a.symbol); },
  async addIdea(a) { return desk.addIdea({ symbol: state.symbol, ...a }); },
  async paper() { return paper.summary(); },
  async propose(a) { if (a.kind === 'open') a = { ...a, symbol: resolveSym(a.symbol || state.symbol) }; await ensurePrice(a.symbol); const r = paper.propose(a); return r; },
  async paperDecide(a) { return paper.decide(a.id, !!a.approve, a.edits || {}); },
  async calendar(a) { return calendar(a); },
  async sessionLevels(a) {
    const sym = resolveSym(a.symbol || state.symbol);
    const c = await klines(sym, '15m', 600);
    const ss = sessions(c, 900).slice(-9).map(x => ({ name: x.name, start: x.start, end: x.end, high: x.high, low: x.low, range: rp(x.high - x.low) }));
    const now = Date.now() / 1000, active = activeSessions(now), D = dayTimes(midnight(now)), at = t => new Date(t * 1000).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' });
    const a14 = atr(c, 14).at(-1);
    return { symbol: sym, now, spotOpen: marketOf(sym).hours ? !closedAt(sym, now) : true, activeSessions: active, todaySriLankaTime: { londonOpen: at(D.london[0]), usCashOpen: at(D.cash), usCashClose: at(D.cashClose) }, atr15m: rp(a14), last: c.at(-1)?.close, sessions: ss, keyLevels: keyLevels(await klines(sym, '1h', 400)) };
  },
  async positionSize(a) {
    // Gold: 1 lot = 100 oz ($1 move = $100). Nasdaq: 1 lot = $1 per point.
    const mk = marketOf(resolveSym(a.symbol || state.symbol)); await ensurePrice(resolveSym(a.symbol || state.symbol)).catch(() => {}); const bal = +a.balance, riskPct = +(a.riskPct ?? 1), entry = +a.entry, sl = +a.sl, oz = +(a.ozPerLot ?? (mk.fx ? lotUsdFor(mk.key, entry) : mk.lot));
    const dist = Math.abs(entry - sl); if (!(bal > 0) || !(dist > 0)) throw new Error('Need balance, entry and sl');
    const riskUsd = bal * riskPct / 100; const lots = riskUsd / (dist * oz);
    return { market: mk.label, riskUsd: +riskUsd.toFixed(2), stopDistance: rp(dist), ...(mk.fx ? { stopPips: +(dist / mk.pip).toFixed(1) } : {}), lots: +lots.toFixed(2), microLots: Math.floor(lots * 100), perDollarMovePerLot: oz, note: mk.key === 'NAS' ? 'Assumes $1 per point per lot. Brokers differ ($1, $10 or $20): check your contract size.' : 'Check your broker contract size; most use 100 oz per lot.' };
  },
  async removeAlert(a) { state.alerts = state.alerts.filter(x => x.id !== a.id); saveState(); broadcast('alerts', state.alerts); return { ok: true }; },
};

const desk = createDesk({ dataDir: DATA, klines, calendar, broadcast });
setInterval(() => { if (!calKnown()) calendar().catch(() => {}); }, 5 * 60000 + 5000);
const hub = createNotifier({ dataDir: DATA, state, saveState, broadcast });
const board = createBoard({ dataDir: DATA, klines, playbook: () => desk.playbook(), broadcast });
setTimeout(() => board.evaluate().catch(() => {}), 12000); setInterval(() => board.evaluate().catch(() => {}), 60000);
const recentSignals = []; // live playbook signals feed the confluence engine
const confCaches = new Map(); // symbol -> { t, v }
async function getConfluence(sym = state.symbol) {
  const hit = confCaches.get(sym); if (hit && Date.now() - hit.t < 30000) return hit.v;
  const now = Date.now();
  const sigs = marketOf(sym).key !== 'XAU' ? [] : recentSignals.filter(s => now - s.at < 90 * 60000).map(s => ({ name: s.name, dir: s.dir, pf: s.pf, ago: Math.round((now - s.at) / 60000) }));
  const v = await confluence({ klines, conditions: await desk.conditions(sym), symbol: sym, playbookSignals: sigs });
  confCaches.set(sym, { t: Date.now(), v }); return v;
}
// ---------- the market read: free, automatic, on every closed 15m candle ----------
const reads = new Map(), planRecords = new Map(), oddsAt = new Map(); // symbol -> read / { day, v } / { candle, v }
const readBusy = new Map();
async function getRead(sym = state.symbol, fresh = false) {
  sym = resolveSym(sym); const old = reads.get(sym); if (!fresh && old && Date.now() / 1000 - old.at < 45) return old;
  if (readBusy.has(sym)) return readBusy.get(sym);
  const job = (async () => {
    const [m15, h1, h4, d1] = await Promise.all([klines(sym, '15m', 12000), klines(sym, '1h', 3000), klines(sym, '4h', 1200), klines(sym, '1d', 400)]);
    const now = Date.now() / 1000, data = { '15m': m15.filter(k => k.time + 900 <= now), '1h': h1, '4h': h4, '1d': d1 }; if (data['15m'].length < 300) throw new Error('Not enough history for ' + sym);
    const day = Math.floor(now / 86400); let rec = planRecords.get(sym);
    if (rec?.day !== day) { rec = { day, v: await EV.planTest({ data, symbol: sym, spread: spreadOf(sym, m15.at(-1).close), pause: () => new Promise(r => setImmediate(r)) }) }; planRecords.set(sym, rec); }
    const candle = data['15m'].at(-1).time; let od = oddsAt.get(sym); if (od?.candle !== candle) { od = { candle, v: await EV.oddsAsync(data['15m'], {}, () => new Promise(r => setImmediate(r))) }; oddsAt.set(sym, od); }
    const live = lastPx[sym]; if (live) data['15m'] = [...data['15m'].slice(0, -1), { ...data['15m'].at(-1), close: live }]; // where price is right now
    const r = EV.read({ data, conditions: await desk.conditions(sym), symbol: sym, record: rec.v, oddsNow: od.v });
    reads.set(sym, r); broadcast('read', r); return r;
  })().finally(() => readBusy.delete(sym));
  readBusy.set(sym, job); return job;
}
const readMarkets = () => new Set([...['XAUUSDT', NAS].filter(s => (state.watchlist || []).includes(s)), state.symbol]);
// ---------- order flow (Binance trades only) ----------
const flow = createFlow({ dataDir: DATA, wanted: readMarkets, fetchTrades: async (sym, q) => {
  const u = new URL(FAPI + '/aggTrades'); u.searchParams.set('symbol', sym); u.searchParams.set('limit', '1000'); for (const k in q) u.searchParams.set(k, String(Math.floor(q[k])));
  const r = await fetch(u, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('Trades ' + r.status); return r.json();
} });
setInterval(() => flow.fill(), 1500); setInterval(() => flow.tidy(), 30000);
setInterval(() => { if (!clients.size) return; const c = flow.changes(state.symbol); if (c?.step) broadcast('flow', c); }, 1000);
async function orderFlow(sym) {
  sym = resolveSym(sym || state.symbol); const fit = await fitFor(sym), v = flow.view(sym), now = Date.now() / 1000, px = p => +(p * fit.scale - fit.offset).toFixed(2), who = s => s > 0.1 ? 'buyers' : s < -0.1 ? 'sellers' : 'balanced';
  const part = min => { if (!v.since || v.since > now - min * 60 || v.gaps.some(g => g[1] > now - min * 60)) return null; const t = flow.totals(sym, now - min * 60, now + 60); return { ...t, lead: who(t.share) }; };
  const hours = v.since ? +((now - v.since) / 3600).toFixed(1) : 0;
  return { symbol: sym, source: 'Binance trades only, not the whole market', hoursKnown: hours, stillFilling: v.gaps.length > 0, last15m: part(15), last1h: part(60), last4h: part(240), bigFromUsd: Number.isFinite(v.th) ? v.th : null,
    bigTrades: v.big.slice(-12).reverse().map(b => ({ minAgo: Math.round((now - b[0] / 1000) / 60), side: b[4] > 0 ? 'buy' : 'sell', price: px(b[1]), usd: b[3] })), note: 'A clue, not a signal. On 156 past London Breakout trades, order flow agreeing or not made no real difference. null = still loading.' };
}
async function readTick() {
  for (const sym of readMarkets()) try {
    const old = reads.get(sym), px = lastPx[sym], candle = Math.floor(Date.now() / 900e3) * 900 - 900;
    if (old && old.candle >= candle && px && Math.abs(px - old.price) < old.levels.unit * 0.25 && Date.now() / 1000 - old.at < 300) continue;
    const r = await getRead(sym, true);
    if (old && r.state === 'ready' && old.state !== 'ready' && r.record?.verdict === 'works') hub.notify({ kind: 'setup', level: 'good', title: `${marketOf(sym).name} is at the ${r.plan.dir === 'up' ? 'buy' : 'sell'} zone ${r.plan.level}`, body: `Stop ${r.plan.stop}, target ${r.plan.target} (${r.plan.rr}R). ${r.why.at(-1)}.`, key: `ready:${sym}:${r.plan.dir}:${Math.round(r.plan.level / r.levels.unit)}:${Math.floor(Date.now() / 864e5)}`, data: { symbol: sym, price: r.plan.entry } });
  } catch {}
}
setTimeout(readTick, 6000); setInterval(readTick, 60000);
// strong confluence while the market is tradable -> alert (and the event-decision hook may run a briefing)
let lastConfAlert = null;
setInterval(async () => {
  try {
    const c = await getConfluence(); broadcast('confluence', c);
    const strong = c.direction !== 'none' && c.conviction >= 60 ? c.direction : null;
    if (strong && strong + c.symbol !== lastConfAlert) hub.notify({ kind: 'setup', level: 'good', title: `${marketOf(c.symbol).name}: most signals point ${strong === 'long' ? 'up' : 'down'}`, body: `${c[strong + 'Score']} of 100. Wait for a trigger.`, key: 'conf:' + c.symbol + strong + ':' + Math.floor(Date.now() / 3600e3), data: { symbol: c.symbol } });
    lastConfAlert = strong && strong + c.symbol;
  } catch {}
}, 120000);
export function setNotifier(fn) { hub.setNative(fn); }
async function runCmd(cmd, args = {}) { return serverCmds[cmd] ? serverCmds[cmd](args) : sendToPage(cmd, args); }
const agent = createAgent({ dataDir: DATA, runCmd, broadcast, getState: () => state });

// ---------- live alerts for the setups that held up ----------
const SETUP_NAMES = { asia_breakout: 'Asia breakout', london_orb: 'London opening range', ny_orb: 'New York opening range', ema_pullback: 'EMA trend pullback', sweep_reversal: 'Liquidity sweep', fvg_retest: 'FVG retest' };
// Everything Claude is told about a signal, all measured from the broker's candles and the news calendar.
async function signalFacts(w, sig) {
  const sym = w.symbol, mk = marketOf(sym), q = mt5.quote(sym);
  const [m15, h1, h4, d1] = await Promise.all([['15m', 300], ['1h', 400], ['4h', 400], ['1d', 250]].map(([tf, n]) => klines(sym, tf, n)));
  const past = d1.slice(-15, -1), today = d1.at(-1), adr = past.reduce((s, k) => s + k.high - k.low, 0) / past.length;
  let news; try { news = (await calendar({ hours: 6, minImpact: 'High', currency: isFx(sym) ? [sym.slice(0, 3), sym.slice(3)] : 'USD' })).map(e => ({ title: e.title, currency: e.currency, inMinutes: Math.round((e.time - Date.now() / 1000) / 60) })); }
  catch { news = 'calendar unavailable: upcoming news is unknown'; }
  return {
    market: mk.label, setup: SETUP_NAMES[w.strategy], rules: STRATEGIES[w.strategy], direction: sig.dir === 1 ? 'buy' : 'sell', timeNowUTC: new Date().toISOString().slice(0, 16),
    signalClose: sig.close, stop: sig.sl, targetR: 2, bid: q?.bid, ask: q?.ask, stopDistance: rp(Math.abs(sig.close - sig.sl)), spread: q ? rp(q.ask - q.bid) : null,
    trend: { '1h': analyze(h1).bias, '4h': analyze(h4).bias, '1d': analyze(d1).bias },
    percentOfUsualDayRangeUsed: adr > 0 ? Math.round((today.high - today.low) / adr * 100) : null,
    yesterday: { high: d1.at(-2)?.high, low: d1.at(-2)?.low }, highImpactNewsNext6h: news,
    pastTest: w.test, last20Candles15m_openHighLowClose: m15.filter(k => k.time + 900 <= Date.now() / 1000).slice(-20).map(k => [k.open, k.high, k.low, k.close]),
  };
}
const signals = createSignals({
  dataDir: DATA, klines, mt5, broadcast, review: f => agent.review(f), facts: signalFacts, testSetups: () => (setupsBusy ||= runSetups().finally(() => { setupsBusy = null; })),
  name: k => SETUP_NAMES[k] || k,
  notify: s => {
    const label = signals.label(s), r = s.review;
    if (s.status === 'closed') hub.notify({ kind: 'setup', level: s.r > 0 ? 'good' : 'info', title: `${label}: ${s.outcome === 'win' ? 'target hit' : s.outcome === 'loss' ? 'stop hit' : 'time exit'} ${s.r > 0 ? '+' : ''}${s.r}R`, body: `Entry ${s.entry}, exit ${s.exit}.`, key: 'live-end:' + s.id });
    else hub.notify({ kind: 'setup', level: r.verdict === 'skip' ? 'info' : 'urgent', title: `${label} · Claude: ${r.verdict}`, body: `Entry ${s.entry} · stop ${s.stop} · target ${s.target}. ${r.reason}`, key: 'live:' + s.id });
  },
});

// ---------- auto briefings (scheduler) ----------
state.desk ||= { auto: !process.env.KAIRO_INSTALLED, fired: [] }; // installed: off, each run costs money on an API key
state.desk.autoPropose ??= true;   // trade-ready decisions become paper proposals (still need approval)
state.desk.eventBriefs ??= true;   // run a decision when the market does something important
// Event-driven decisions: a prime window opens, a playbook signal fires, London breaks the Asia range.
let lastEventBrief = 0; const eventBriefs = [];
hub.onNotify(item => {
  if (!state.desk.auto || !state.desk.eventBriefs) return;
  const trigger = (item.kind === 'window' && item.level === 'good') || item.kind === 'signal' || (item.kind === 'move' && /Asia range/.test(item.title)) || (item.kind === 'setup' && /^(conf|ready):/.test(item.key || ''));
  if (!trigger) return;
  const today = new Date().toISOString().slice(0, 10);
  const todays = eventBriefs.filter(d => d === today).length;
  if (Date.now() - lastEventBrief < 40 * 60000 || todays >= 6 || agent.briefingBusy()) return;
  lastEventBrief = Date.now(); eventBriefs.push(today);
  runBriefing(`Triggered by: ${item.title}. ${item.body || ''}`).catch(e => fs.appendFile(path.join(DATA, 'briefing.log'), `${new Date().toISOString()} FAIL event (${item.title}): ${String(e?.message || e).slice(0, 300)}\n`, () => {}));
});
// one short sentence, for pop-ups
const short = (t, max = 90) => { t = String(t || '').trim(); const m = t.match(/^.*?[.!?](?=\s|$)/s); const x = m ? m[0] : t; return x.length > max ? x.slice(0, max).replace(/[\s,;:]+\S*$/, '') + '…' : x; };
async function runBriefing(reason) {
  const r = await agent.brief(reason);
  if (r && !r.busy) {
    const idea = desk.addIdea(r); broadcast('idea', idea);
    const verdict = { 'trade-ready': 'Trade-ready', wait: 'Wait', 'stand-aside': 'Stand aside' }[idea.verdict] || 'Briefing';
    const lv = idea.entry != null ? ` Entry ${idea.entry} · stop ${idea.stop ?? '-'} · targets ${(idea.targets || []).join(' / ')}.` : '';
    hub.notify({ kind: 'idea', level: idea.verdict === 'trade-ready' ? 'good' : 'info', title: `${verdict}: ${idea.title || 'New briefing'}`, body: (lv.trim() || short(idea.summary)), key: 'idea:' + idea.id, data: { ideaId: idea.id, symbol: idea.symbol, price: idea.entry ?? undefined } });
    // trade-ready with full levels -> a paper proposal you can approve in one click
    if (state.desk.autoPropose && idea.verdict === 'trade-ready' && idea.entry != null && idea.stop != null && (idea.targets || []).length) {
      try {
        const side = idea.stop > idea.entry ? 'sell' : 'buy';
        const usd = paper.summary().balance * 0.01; const lots = Math.max(0.01, Math.floor(usd / (Math.abs(idea.entry - idea.stop) * (isFx(idea.symbol) ? lotUsdFor(idea.symbol, idea.entry) : marketOf(idea.symbol).key === 'XAU' ? paper.summary().settings.ozPerLot || 100 : marketOf(idea.symbol).lot)) * 100) / 100);
        await ensurePrice(idea.symbol);
        paper.propose({ kind: 'open', symbol: idea.symbol, side, lots, sl: idea.stop, tp: idea.targets[0], note: `Auto from briefing: ${idea.title}. Planned entry ${idea.entry}; check price is near it before approving.` });
      } catch {}
    }
    return idea;
  }
  return r;
}
// Scheduled briefings retry up to 3 times and never fail silently.
const briefTries = new Map();
async function scheduledBriefing(key, reason) {
  const log = line => fs.appendFile(path.join(DATA, 'briefing.log'), new Date().toISOString() + ' ' + line + '\n', () => {});
  try {
    const r = await runBriefing(reason);
    if (r?.busy) { state.desk.fired = state.desk.fired.filter(k => k !== key); saveState(); return; } // another one is running: try again next minute
    log(`OK ${key} (${reason})`); briefTries.delete(key);
  } catch (e) {
    const n = (briefTries.get(key) || 0) + 1; briefTries.set(key, n);
    log(`FAIL #${n} ${key} (${reason}): ${String(e?.message || e).slice(0, 300)}`);
    if (n < 3) { state.desk.fired = state.desk.fired.filter(k => k !== key); saveState(); } // retry on the next scheduler tick
    else hub.notify({ kind: 'idea', level: 'warn', title: 'Briefing could not run', body: `${reason}: ${String(e?.message || e).slice(0, 160)}. You can press "Brief me now" to try again.`, key: 'brieffail:' + key });
  }
}
setInterval(async () => {
  try {
    if (!state.desk.auto) return;
    const now = Math.floor(Date.now() / 1000), d = new Date(), day = d.toISOString().slice(0, 10), dow = d.getUTCDay(), D = dayTimes(midnight(now)), before = (t, a, b) => now >= t - a * 60 && now < t - b * 60;
    const due = [];
    if (dow >= 1 && dow <= 5 && before(D.london[0], 35, 5)) due.push([day + '-london', 'Before the London open']);
    if (dow >= 1 && dow <= 5 && before(D.cash, 45, 10)) due.push([day + '-ny', 'Before the New York open']);
    if (dow === 0 && nyHour(now) >= 18.08 && nyHour(now) < 18.75) due.push([day + '-reopen', 'Market reopened for the week']);
    try { for (const e of await calendar({ hours: 1, minImpact: 'High' })) if (e.time - now <= 35 * 60 && e.time - now > 15 * 60) due.push(['news-' + e.time, `30 minutes before ${e.title}`]); } catch {}
    for (const [key, reason] of due) {
      if (state.desk.fired.includes(key) || agent.briefingBusy()) continue;
      state.desk.fired.push(key); state.desk.fired = state.desk.fired.slice(-100); saveState();
      scheduledBriefing(key, reason);
      break;
    }
  } catch {}
}, 60000);

// ---------- alerts & live prices from Binance ----------
const lastPx = {};
const ticker24 = {}; // { [SYMBOL]: { price, open, pct, high, low, volume, at } }
async function ensurePrice(sym) {
  sym = resolveSym(sym || state.symbol); const q = mt5Has(sym) && mt5.quote(sym);
  if (q) { if (lastPx[sym] == null) { lastPx[sym] = q.bid; pxAt[sym] = q.seen; } brokerDay(sym, q); }
  else if ((lastPx[sym] == null || !ticker24[sym]) && !isFx(sym)) await exchangeDay(sym);
  watchSymbols();
}
setInterval(() => { if (clients.size) for (const s of Object.keys(ticker24)) if (!isFx(s) && !mt5Has(s)) exchangeDay(s).catch(() => {}); }, 60000);
async function seedPrices() {
  const syms = new Set(['XAUUSDT', state.symbol, ...(state.watchlist || []), ...paper.symbols()].filter(Boolean).map(s => s.toUpperCase()));
  await Promise.allSettled([...syms].map(s => ensurePrice(s)));
}
const paper = createPaper({ state, saveState, live, broadcast: (ev, d) => {
  broadcast(ev, d);
  if (ev === 'paperFill') hub?.notify({ kind: 'trade', level: d.pnl >= 0 ? 'good' : 'warn', title: `${d.reason === 'stop' ? 'Stop hit' : d.reason === 'target' ? 'Target hit' : 'Position closed'}: ${d.pnl >= 0 ? '+' : '-'}$${Math.abs(d.pnl).toFixed(2)}`, body: `${d.side.toUpperCase()} ${d.lots} ${marketOf(d.symbol).label} ${d.entry} -> ${d.exit}`, key: 'fill:' + d.id });
  if (ev === 'proposal' && d.status === 'pending') hub?.notify({ kind: 'trade', level: 'good', title: `New trade proposal: ${d.kind === 'open' ? (d.side === 'buy' ? 'Buy' : 'Sell') + ' ' + d.lots + ' lots' : d.kind === 'close' ? 'close a position' : 'move stop/target'}`, body: `${d.note || ''} Approve or reject in Kairo.`, key: 'prop:' + d.id });
}, lastPx, spreadFor: sym => { if (isFx(sym)) { const f = mt5.quote(sym); return f && f.ask > f.bid ? +(f.ask - f.bid).toFixed(5) : marketOf(sym).spread; } const q = spotCache.v; return sym.startsWith('XAU') && q && Date.now() - q.ts < 60000 && q.spread > 0 && q.spread < 10 ? q.spread : spreadOf(sym, lastPx[sym]); }, log: line => fs.appendFile(path.join(DATA, 'paper.log'), new Date().toISOString() + ' ' + line + '\n', () => {}) });
startMonitors({ hub, desk, klines, calendar, lastPx, state, savePrefs: saveState });
// follow every idea on real prices
const checkIdeas = () => desk.evaluateIdeas().catch(() => {});
setTimeout(checkIdeas, 8000); setInterval(checkIdeas, 3 * 60000);
const sockets = new Map();
const socketSeen = new Map();
function watchSymbols() {
  const need = new Set([
    ...state.alerts.filter(a => a.active).map(a => a.symbol),
    ...paper.symbols(),
    ...(state.watchlist || []),
    state.symbol,
    'XAUUSDT',
  ].filter(x => x && !isFx(x)).map(x => x.toLowerCase())); // forex prices come from the broker, not the exchange
  for (const [s, ws] of sockets) if (!need.has(s)) { try { ws.close(); } catch {} sockets.delete(s); socketSeen.delete(s); }
  for (const s of need) if (!sockets.has(s)) openSocket(s);
}
function openSocket(s) {
  const ws = new WebSocket(`wss://fstream.binance.com/market/ws/${s}@aggTrade`); // trade streams live under /market since Binance split its endpoints
  sockets.set(s, ws);
  socketSeen.set(s, Date.now());
  let throttle = 0;
  ws.onmessage = ev => {
    socketSeen.set(s, Date.now());
    const sym = s.toUpperCase(), tr = JSON.parse(ev.data); try { flow.onTrade(sym, tr); } catch {}
    const now = Date.now(); if (now - throttle < 100) return; throttle = now;
    const rawP = +tr.p;
    if (!Number.isFinite(rawP)) return;
    const fit = fitNow(sym); if (!fit) return;
    if (mt5Has(sym)) return; // the broker's own ticks drive the price
    onPrice(sym, Math.round((rawP * fit.scale - fit.offset) * 1000) / 1000);
  };
  ws.onclose = () => { if (sockets.get(s) === ws) { sockets.delete(s); socketSeen.delete(s); setTimeout(watchSymbols, 3000); } };
  ws.onerror = () => { try { ws.close(); } catch {} };
}
function onPrice(sym, p) {
    const now = Date.now(); lastPx[sym] = p; pxAt[sym] = now;
    if (ticker24[sym]) {
      const o = ticker24[sym].open;
      ticker24[sym].price = p;
      ticker24[sym].pct = o > 0 ? +(((p - o) / o) * 100).toFixed(2) : ticker24[sym].pct;
      ticker24[sym].at = now;
    }
    try { paper.onPrice(sym, p); } catch {}
    if (!mt5Has(sym) && marketOf(sym).hours && now - BOOT < 15000) return; // give MetaTrader a moment to connect: its price can differ from the exchange's by some cents
    alerts.onPrice(sym, p);
}
const BOOT = Date.now(), sentence = t => (t = String(t || '').trim()) && (/[.!?…]$/.test(t) ? t : t + '.');
const alerts = createAlerts({ file: path.join(DATA, 'alerts-seen.json'), list: () => state.alerts, klines, save: saveState, fire(a, p, at) {
  const sym = a.symbol, mk = marketOf(sym), px = lastPx[sym] ?? p;
  a.active = false; a.triggered = at ? at * 1000 : Date.now(); a.triggerPrice = p; saveState();
  fs.appendFile(path.join(DATA, 'alerts.log'), `${new Date().toISOString()} ${sym} ${a.cond} ${a.price} @ ${p}${at ? ' (at ' + new Date(at * 1000).toISOString() + ', found later)' : ''} ${a.note}\n`, () => {});
  broadcast('alertHit', a); broadcast('alerts', state.alerts);
  const when = at ? `It happened at ${new Date(at * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', ...(Date.now() - at * 1000 > 12 * 3600e3 ? { weekday: 'short' } : {}), hour: '2-digit', minute: '2-digit' })}, while Kairo was not getting prices. ` : '';
  hub.notify({ kind: 'alert', level: 'warn', title: `${mk.label} ${REACHED[a.cond]} ${a.price}`, body: `${when}Price now ${rp(px)}. ${sentence(a.note)}${a.watch ? ' Assistant is re-checking the chart.' : ''}`.trim(), key: 'al:' + a.id, data: { symbol: sym, price: a.price } });
  if (a.watch) agent.wake(`⏰ Watch fired: ${mk.label} (${sym}) ${REACHED[a.cond]} ${a.price} — price now ${rp(px)} (${new Date().toISOString()}). ${when}${a.note ? 'Note: ' + sentence(a.note) + ' ' : ''}${a.prompt || 'Look at the chart now and tell me what this means and what to watch next.'}`);
} });
// Live forex board: every pair that moved, up to twenty times a second.
setInterval(() => {
  if (!clients.size || !fxDirty.size) return;
  const board = {}; for (const s of fxDirty) { const q = mt5.quote(s); if (q) board[s] = { bid: q.bid, ask: q.ask, o: q.o, h: q.h, l: q.l }; }
  fxDirty.clear(); broadcast('fx', board);
}, 40);
// Watchdog: reconnect any silent WebSocket and push a live quote snapshot to connected UIs every second.
setInterval(() => {
  if (!clients.size) return;
  const sp = spotCache.v && Date.now() - spotCache.t < 15000 ? spotCache.v : null;
  const broker = {}; for (const s of Object.keys(mt5.status().symbols || {})) { const q = mt5Has(s) && mt5.quote(s); if (q) broker[s] = { bid: q.bid, ask: q.ask }; }
  broadcast('quote', { at: Date.now(), prices: lastPx, tickers: ticker24, spot: sp, basis: basisCache.v, broker });
}, 1000);
setInterval(() => {
  const now = Date.now();
  for (const [s, ws] of sockets) {
    const isClosed = marketOf(s.toUpperCase()).hours && state.priceMode !== 'perp' && closedAt(s.toUpperCase(), now / 1000);
    if (!isClosed && now - (socketSeen.get(s) || 0) > 30000) {
      try { ws.close(); } catch {}
      sockets.delete(s); socketSeen.delete(s);
    }
  }
  watchSymbols();
}, 15000);

// ---------- http ----------
function json(res, code, v) { if (res.headersSent) return res.end(); res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); }

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (!allowed(req.headers, PORT, u.pathname.startsWith('/api'))) return json(res, 403, { error: 'Only Kairo itself may use this.' });
    if (u.pathname === '/api/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(`event: hello\ndata: {}\n\n`);
      clients.add(res);
      const cid = u.searchParams.get('cid');
      if (cid) { byCid.set(cid, res); activeCid = cid; }
      const ka = setInterval(() => res.write(': ka\n\n'), 20000);
      req.on('close', () => { clearInterval(ka); clients.delete(res); if (cid) { byCid.delete(cid); if (activeCid === cid) activeCid = [...byCid.keys()].pop() || null; } });
      return;
    }
    if (u.pathname === '/api/klines') {
      const q = u.searchParams;
      return json(res, 200, await klines(q.get('symbol') || 'XAUUSDT', q.get('interval') || '15m', q.get('limit'), q.get('endTime')));
    }
    if (u.pathname === '/api/spot') return json(res, 200, await spot());
    if (u.pathname === '/api/mt5/open' && req.method === 'POST') { openTerminal(); return json(res, 200, { ok: true }); }
    if (u.pathname === '/api/mt5') return json(res, 200, { ...mt5.status(), used: state.dataSource !== 'exchange' });
    if (u.pathname === '/api/mt5/watch') { const s = resolveSym(u.searchParams.get('symbol') || state.symbol); if (mt5Has(s)) mt5.watch(s, u.searchParams.get('tf') || state.tf); return json(res, 200, { mt5: mt5Has(s) }); }
    if (u.pathname === '/api/tickers') {
      await Promise.allSettled([...new Set([state.symbol, ...(state.watchlist || [])])].filter(Boolean).map(s => ensurePrice(s)));
      return json(res, 200, { prices: lastPx, tickers: ticker24, basis: basisCache.v });
    }
    if (u.pathname === '/api/fx/board') return json(res, 200, await fxBoard());
    if (u.pathname === '/api/fx/setups' && req.method === 'POST') { setupsBusy ||= runSetups().finally(() => { setupsBusy = null; }); return json(res, 200, await setupsBusy); }
    if (u.pathname === '/api/fx/setups') return json(res, 200, setupsCache || {});
    if (u.pathname === '/api/signals') return json(res, 200, signals.summary());
    // try Claude's review on the latest PAST signal: nothing is saved, scored or announced
    if (u.pathname === '/api/signals/rehearse' && req.method === 'POST') {
      const w = signals.summary().watch[0]; if (!w) return json(res, 404, { error: 'No setup is being watched yet' });
      const c = await klines(w.symbol, '15m', 1500), s = signalsFor(c, w.strategy).at(-1), past = c[s.i];
      const f = await signalFacts(w, { dir: s.dir, sl: s.sl, close: past.close });
      return json(res, 200, { replayOf: new Date(past.time * 1000).toISOString(), symbol: w.symbol, review: await agent.review({ ...f, note: 'REHEARSAL on a past signal; current prices may be far from it' }) });
    }
    if (u.pathname === '/api/basis') { const s = resolveSym(u.searchParams.get('symbol') || 'XAUUSDT'); if (isFx(s)) return json(res, 200, { applied: 0, basis: 0, scale: 1, spotOpen: !fxClosedAt(Date.now() / 1000), mode: 'spot', mt5: mt5Has(s) }); return json(res, 200, { ...await basisInfo(s), mt5: mt5Has(s) }); }
    if (u.pathname === '/api/state' && req.method === 'GET') return json(res, 200, state);
    if (u.pathname === '/api/state' && req.method === 'POST') {
      const b = await body(req);
      const wrong = Object.keys(SHAPES).filter(k => k in b && !SHAPES[k](b[k])); if (wrong.length) return json(res, 400, { error: 'Not saved, wrong shape: ' + wrong.join(', ') });
      for (const k of Object.keys(SHAPES)) if (k in b) state[k] = b[k];
      saveState();
      if ('symbol' in b || 'watchlist' in b) { ensurePrice(state.symbol).catch(() => {}); watchSymbols(); }
      if ('drawings' in b) broadcast('drawings', { from: b.cid, drawings: state.drawings });
      return json(res, 200, { ok: true });
    }
    if (u.pathname === '/api/scan') return json(res, 200, await scan(req.method === 'POST' ? await body(req) : {}));
    if (u.pathname === '/api/alerts' && req.method === 'POST') return json(res, 200, await serverCmds.alert({ ...(await body(req)), by: 'you' }));
    if (u.pathname === '/api/alerts' && req.method === 'DELETE') return json(res, 200, await serverCmds.removeAlert({ id: u.searchParams.get('id') }));
    if (u.pathname === '/api/notify' && req.method === 'GET') return json(res, 200, { list: hub.list(), prefs: hub.prefs(), kinds: KINDS });
    if (u.pathname === '/api/notify/read' && req.method === 'POST') return json(res, 200, hub.markRead((await body(req)).id));
    if (u.pathname === '/api/notify/clear' && req.method === 'POST') return json(res, 200, hub.clear());
    if (u.pathname === '/api/notify/prefs' && req.method === 'POST') return json(res, 200, hub.setPrefs(await body(req)));
    if (u.pathname === '/api/version') return json(res, 200, { version: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version });
    if (u.pathname === '/api/flow') return json(res, 200, flow.view(resolveSym(u.searchParams.get('symbol') || state.symbol)));
    if (u.pathname === '/api/board' && req.method === 'GET') return json(res, 200, board.view());
    if (u.pathname === '/api/board' && req.method === 'POST') { const b = await body(req); return json(res, 200, board.record(b.id, b.hash, b.signals)); }
    if (u.pathname === '/api/read') return json(res, 200, await getRead(u.searchParams.get('symbol') || state.symbol));
    if (u.pathname === '/api/notify/snooze' && req.method === 'POST') return json(res, 200, hub.setPrefs({ snooze: Date.now() + Math.min(1440, Math.max(0, +(await body(req)).min || 0)) * 60000 }));
    if (u.pathname === '/api/desk/confluence') return json(res, 200, await getConfluence());
    if (u.pathname === '/api/notify/emit' && req.method === 'POST') { const b = await body(req);
      if (b.kind === 'signal' && b.data?.sl != null && b.data?.tp != null && b.data?.price != null) { recentSignals.push({ name: (b.title || '').replace(/^.*signal:\s*/, ''), dir: b.data.tp > b.data.price ? 1 : -1, pf: b.data.pf ?? null, at: Date.now() }); confCaches.clear(); } return json(res, 200, hub.notify({ kind: b.kind || 'signal', level: b.level || 'info', title: String(b.title || '').slice(0, 140), body: String(b.body || '').slice(0, 400), key: b.key, data: b.data }) || { deduped: true }); }
    if (u.pathname === '/api/notify/test' && req.method === 'POST') return json(res, 200, hub.notify({ kind: 'idea', level: 'good', title: 'Kairo notifications are on', body: 'You will get alerts for trade windows, news, setups, signals and fills.', key: 'test:' + Date.now() }));
    if (u.pathname === '/api/desk/conditions') return json(res, 200, await desk.conditions(state.symbol));
    if (u.pathname === '/api/desk/news') return json(res, 200, await desk.headlines(state.symbol));
    if (u.pathname === '/api/desk/ideas') return json(res, 200, desk.ideas());
    if (u.pathname === '/api/desk/record') return json(res, 200, desk.trackRecord());
    if (u.pathname === '/api/desk/brief' && req.method === 'POST') { if (agent.briefingBusy()) return json(res, 409, { error: 'A briefing is already running' }); runBriefing('Requested now').catch(e => broadcast('briefing', { status: 'idle', error: String(e.message || e) })); return json(res, 200, { ok: true }); }
    if (u.pathname === '/api/desk/auto' && req.method === 'POST') { const b = await body(req); state.desk.auto = !!b.auto; saveState(); return json(res, 200, { auto: state.desk.auto }); }
    if (u.pathname === '/api/desk/state') return json(res, 200, { auto: state.desk.auto, autoPropose: state.desk.autoPropose, eventBriefs: state.desk.eventBriefs, briefing: agent.briefingBusy() });
    if (u.pathname === '/api/desk/opts' && req.method === 'POST') { const b = await body(req); for (const k of ['autoPropose', 'eventBriefs']) if (k in b) state.desk[k] = !!b[k]; saveState(); return json(res, 200, state.desk); }
    if (u.pathname === '/api/desk/playbook' && req.method === 'GET') return json(res, 200, desk.playbook());
    if (u.pathname === '/api/desk/playbook' && req.method === 'POST') return json(res, 200, desk.saveStrategy(await body(req)));
    if (u.pathname === '/api/desk/playbook' && req.method === 'DELETE') return json(res, 200, desk.removeStrategy(u.searchParams.get('id')));
    if (u.pathname === '/api/backtest' && req.method === 'POST') { const b = await body(req); return json(res, 200, await serverCmds.backtest(b)); }
    if (u.pathname === '/api/strategies') return json(res, 200, STRATEGIES);
    if (u.pathname === '/api/paper' && req.method === 'GET') return json(res, 200, paper.summary());
    if (u.pathname.startsWith('/api/paper/') && req.method === 'POST') {
      const b = await body(req); const act = u.pathname.split('/').pop();
      await ensurePrice(b.symbol);
      const r = act === 'open' ? paper.open({ ...b, by: 'you' }) : act === 'close' ? paper.close(b.id) : act === 'modify' ? paper.modify(b.id, b) : act === 'decide' ? paper.decide(b.id, !!b.approve, b.edits || {}) : act === 'reset' ? paper.reset(b.balance) : act === 'settings' ? paper.settings(b) : null;
      if (r == null) return json(res, 404, { error: 'unknown' });
      watchSymbols(); return json(res, 200, r);
    }
    if (u.pathname === '/api/chat' && req.method === 'GET') return json(res, 200, agent.history());
    if (u.pathname === '/api/chat' && req.method === 'POST') {
      const b = await body(req); if (!b.text?.trim()) return json(res, 400, { error: 'empty' });
      agent.send(b.text.trim()).catch(e => broadcast('chat', { type: 'error', error: String(e.message || e) }));
      return json(res, 200, { ok: true });
    }
    if (u.pathname === '/api/chats' && req.method === 'GET') return json(res, 200, agent.list());
    if (u.pathname.startsWith('/api/chats/') && req.method === 'POST') {
      const b = await body(req); const act = u.pathname.split('/').pop();
      if (act === 'open') return json(res, 200, agent.open(b.id));
      if (act === 'rename') return json(res, 200, agent.rename(b.id, b.title));
      if (act === 'pin') return json(res, 200, agent.pin(b.id));
      if (act === 'delete') return json(res, 200, agent.remove(b.id));
      return json(res, 404, { error: 'unknown' });
    }
    if (u.pathname === '/api/chat/stop' && req.method === 'POST') return json(res, 200, agent.stop());
    if (u.pathname === '/api/chat/reset' && req.method === 'POST') return json(res, 200, agent.reset());
    if (u.pathname === '/api/chat/models' && req.method === 'GET') return json(res, 200, agent.models());
    if (u.pathname === '/api/chat/usage' && req.method === 'GET') return json(res, 200, agent.usage());
    if (u.pathname === '/api/chat/status' && req.method === 'GET') return json(res, 200, agent.status());
    if (u.pathname === '/api/chat/model' && req.method === 'POST') return json(res, 200, agent.setModel(...(b => [b.model, b.effort])(await body(req))));
    if (u.pathname === '/api/chat/secrets' && req.method === 'POST') return json(res, 200, agent.setSecrets(await body(req)));
    if (u.pathname === '/api/active' && req.method === 'POST') { const b = await body(req); if (byCid.has(b.cid)) activeCid = b.cid; return json(res, 200, { ok: true }); }
    if (u.pathname === '/api/result' && req.method === 'POST') {
      const b = await body(req);
      const p = pending.get(b.id);
      if (p) { pending.delete(b.id); b.error ? p.reject(new Error(b.error)) : p.resolve(b.result); }
      return json(res, 200, { ok: true });
    }
    if (u.pathname === '/api/cmd' && req.method === 'POST') {
      const { cmd, args = {} } = await body(req);
      let result;
      if (serverCmds[cmd]) result = await serverCmds[cmd](args);
      else result = await sendToPage(cmd, args);
      if (cmd === 'screenshot' && result?.dataUrl) {
        const file = path.join(SHOTS, fileName(args.name, 'chart-' + Date.now()) + '.png');
        fs.writeFileSync(file, Buffer.from(result.dataUrl.split(',')[1], 'base64'));
        result = { file, width: result.width, height: result.height };
      }
      return json(res, 200, { ok: true, result });
    }
    // static
    const publicDir = path.resolve(ROOT, 'public');
    const lwcFile = path.resolve(ROOT, 'node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.mjs');
    let p = u.pathname === '/' ? '/index.html' : u.pathname;
    let file = p === '/vendor/lwc.js'
      ? lwcFile
      : path.resolve(publicDir, path.normalize(p).replace(/^([/\\])+/, ''));
    if (file !== lwcFile && !file.startsWith(publicDir + path.sep)) return json(res, 403, { error: 'no' });
    fs.readFile(file, (err, buf) => {
      if (err) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(buf);
    });
  } catch (e) {
    // plain errors are answers for the person (wrong price, unknown market); the rest is our own fault or a feed that is down
    const status = e?.status || (e?.constructor === Error ? 400 : 500); if (status === 500) console.error('http:', req.method, req.url, e?.stack || e);
    json(res, status, { ok: false, error: /fetch failed|aborted due to timeout/.test(e?.message) ? 'The price service did not answer. Try again in a moment.' : String(e?.message || e) });
  }
});
export const ready = new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', () => { console.log(`Kairo running at http://localhost:${PORT}`); watchSymbols(); seedPrices().catch(() => {}); resolve(PORT); });
});
export { PORT };
