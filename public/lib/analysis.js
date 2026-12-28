// Kairo analysis engine — pure functions over candles.
// Candle: { time (unix sec, UTC), open, high, low, close, volume }
// Shared by the browser (chart overlays) and the server (scanner).

// ---------- time: exchanges follow local clocks, so London and New York move by an hour in summer ----------
const zoneCache = {}, zoneFmt = {};
export function zoneOffset(t, tz) { // seconds to add to UTC to get local time there
  const hk = Math.floor(t / 3600), m = zoneCache[tz] ||= new Map(); let v = m.get(hk);
  if (v === undefined) {
    const f = zoneFmt[tz] ||= new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(new Date(hk * 3600e3)).map(x => [x.type, +x.value]));
    v = Date.UTC(p.year, p.month - 1, p.day, p.hour) / 1000 - hk * 3600;
    if (m.size > 40000) m.clear(); m.set(hk, v);
  }
  return v;
}
const LDN = 'Europe/London', NYC = 'America/New_York';
export const nyHour = t => (((t + zoneOffset(t, NYC)) % 86400) + 86400) % 86400 / 3600;
const localAt = (day0, h, tz) => { const g = day0 + h * 3600; return g - zoneOffset(g, tz); }; // that UTC day, local hour h -> unix time
// All session times of one UTC day (day0 = its midnight)
const dayCache = new Map();
export function dayTimes(day0) {
  let v = dayCache.get(day0);
  if (!v) {
    const lo = localAt(day0, 8, LDN);
    v = { asia: [day0, lo], london: [lo, localAt(day0, 16.5, LDN)], ny: [localAt(day0, 8, NYC), localAt(day0, 17, NYC)], cash: localAt(day0, 9.5, NYC), cashClose: localAt(day0, 16, NYC) };
    if (dayCache.size > 5000) dayCache.clear(); dayCache.set(day0, v);
  }
  return v;
}
export const midnight = t => Math.floor(t / 86400) * 86400;
export function activeSessions(t) { const d = dayTimes(midnight(t)); return [['Asia', d.asia], ['London', d.london], ['New York', d.ny]].filter(([, [f, e]]) => t >= f && t < e).map(x => x[0]); }
// The trading day of a market with closing hours starts at 18:00 New York (Sunday evening belongs to Monday).
const hasBreaks = c => { let step = Infinity; for (let i = Math.max(1, c.length - 50); i < c.length; i++) step = Math.min(step, c[i].time - c[i - 1].time); for (let i = 1; i < c.length; i++) { const g = c[i].time - c[i - 1].time; if (g >= 3600 && g > step * 1.5) return true; } return false; };
export const dayIndex = c => { const br = hasBreaks(c); return t => Math.floor((br ? t + zoneOffset(t, NYC) + 6 * 3600 : t) / 86400); };

// ---------- basic indicators ----------
export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) continue;
    if (prev === null) {
      let s = 0;
      for (let j = i - n + 1; j <= i; j++) s += values[j];
      prev = s / n;
    } else prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  let gain = 0, loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = Math.max(d, 0), l = Math.max(-d, 0);
    if (i <= n) {
      gain += g; loss += l;
      if (i === n) { gain /= n; loss /= n; out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss); }
    } else {
      gain = (gain * (n - 1) + g) / n;
      loss = (loss * (n - 1) + l) / n;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
  }
  return out;
}

export function atr(c, n = 14) {
  const out = new Array(c.length).fill(null);
  let prev = null;
  for (let i = 0; i < c.length; i++) {
    const tr = i === 0 ? c[i].high - c[i].low
      : Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    if (i < n) { prev = (prev ?? 0) + tr; if (i === n - 1) { prev /= n; out[i] = prev; } }
    else { prev = (prev * (n - 1) + tr) / n; out[i] = prev; }
  }
  return out;
}

export function bollinger(closes, n = 20, mult = 2) {
  const mid = sma(closes, n);
  const up = [], lo = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] === null) { up.push(null); lo.push(null); continue; }
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / n);
    up.push(mid[i] + mult * sd); lo.push(mid[i] - mult * sd);
  }
  return { mid, up, lo };
}

export function macd(closes, f = 12, s = 26, sig = 9) {
  const ef = ema(closes, f), es = ema(closes, s);
  const line = closes.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
  const start = line.findIndex(v => v !== null);
  const sigLine = new Array(closes.length).fill(null);
  if (start >= 0) {
    const e = ema(line.slice(start), sig);
    e.forEach((v, i) => (sigLine[start + i] = v));
  }
  const hist = line.map((v, i) => (v !== null && sigLine[i] !== null ? v - sigLine[i] : null));
  return { line, signal: sigLine, hist };
}

// Session VWAP, resets each trading day.
export function vwap(c) {
  const out = [], dk = dayIndex(c);
  let pv = 0, vol = 0, day = null;
  for (const k of c) {
    const d = dk(k.time);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    const tp = (k.high + k.low + k.close) / 3;
    pv += tp * (k.volume || 0); vol += k.volume || 0;
    out.push(vol ? pv / vol : tp);
  }
  return out;
}

// ---------- market structure ----------
// Pivot swings: a high higher than `len` bars on each side.
export function swings(c, len = 5) {
  const out = [];
  for (let i = len; i < c.length - len; i++) {
    let isH = true, isL = true;
    for (let j = i - len; j <= i + len; j++) {
      if (j === i) continue;
      if (c[j].high > c[i].high || (j > i && c[j].high === c[i].high)) isH = false;
      if (c[j].low < c[i].low || (j > i && c[j].low === c[i].low)) isL = false;
    }
    if (isH) out.push({ type: 'high', index: i, time: c[i].time, price: c[i].high });
    if (isL) out.push({ type: 'low', index: i, time: c[i].time, price: c[i].low });
  }
  // label HH/LH/HL/LL
  let lastH = null, lastL = null;
  for (const s of out) {
    if (s.type === 'high') { s.label = lastH === null ? 'H' : s.price > lastH ? 'HH' : 'LH'; lastH = s.price; }
    else { s.label = lastL === null ? 'L' : s.price > lastL ? 'HL' : 'LL'; lastL = s.price; }
  }
  return out;
}

// Break of structure / change of character + order blocks.
export function structure(c, len = 5) {
  const sw = swings(c, len);
  const events = [];
  const obs = [];
  let trend = 0; // 1 bull, -1 bear
  let hiSwing = null, loSwing = null;
  let si = 0;
  for (let i = 0; i < c.length; i++) {
    // a swing becomes "known" len bars after its pivot
    while (si < sw.length && sw[si].index + len <= i) {
      if (sw[si].type === 'high') hiSwing = { ...sw[si], broken: false };
      else loSwing = { ...sw[si], broken: false };
      si++;
    }
    const k = c[i];
    if (hiSwing && !hiSwing.broken && k.close > hiSwing.price) {
      hiSwing.broken = true;
      const type = trend === -1 ? 'CHoCH' : 'BOS';
      trend = 1;
      events.push({ type, dir: 'bull', level: hiSwing.price, fromTime: hiSwing.time, fromIndex: hiSwing.index, time: k.time, index: i });
      // bullish OB: lowest down-candle between the swing and the break
      let best = -1;
      for (let j = i - 1; j >= hiSwing.index - len && j >= 0; j--) {
        if (c[j].close < c[j].open && (best < 0 || c[j].low < c[best].low)) best = j;
      }
      if (best >= 0) obs.push({ dir: 'bull', top: c[best].high, bottom: c[best].low, time: c[best].time, index: best, formedIndex: i, mitigated: false, touched: false });
    }
    if (loSwing && !loSwing.broken && k.close < loSwing.price) {
      loSwing.broken = true;
      const type = trend === 1 ? 'CHoCH' : 'BOS';
      trend = -1;
      events.push({ type, dir: 'bear', level: loSwing.price, fromTime: loSwing.time, fromIndex: loSwing.index, time: k.time, index: i });
      let best = -1;
      for (let j = i - 1; j >= loSwing.index - len && j >= 0; j--) {
        if (c[j].close > c[j].open && (best < 0 || c[j].high > c[best].high)) best = j;
      }
      if (best >= 0) obs.push({ dir: 'bear', top: c[best].high, bottom: c[best].low, time: c[best].time, index: best, formedIndex: i, mitigated: false, touched: false });
    }
    // OB mitigation
    for (const ob of obs) {
      if (ob.mitigated || i <= ob.formedIndex) continue;
      if (ob.dir === 'bull') {
        if (k.low <= ob.top) ob.touched = true;
        if (k.close < ob.bottom) { ob.mitigated = true; ob.endTime = k.time; ob.endIndex = i; }
      } else {
        if (k.high >= ob.bottom) ob.touched = true;
        if (k.close > ob.top) { ob.mitigated = true; ob.endTime = k.time; ob.endIndex = i; }
      }
    }
  }
  return { swings: sw, events, obs, trend: trend === 1 ? 'bull' : trend === -1 ? 'bear' : 'none' };
}

// Fair value gaps (3-candle imbalance). minSize as fraction of ATR.
export function fvgs(c, minAtr = 0.15) {
  const a = atr(c, 14);
  const out = [];
  for (let i = 2; i < c.length; i++) {
    const th = (a[i] ?? (c[i].high - c[i].low)) * minAtr;
    if (c[i].low > c[i - 2].high && c[i].low - c[i - 2].high >= th)
      out.push({ dir: 'bull', top: c[i].low, bottom: c[i - 2].high, time: c[i - 1].time, index: i - 1, filled: false, fill: 0 });
    if (c[i].high < c[i - 2].low && c[i - 2].low - c[i].high >= th)
      out.push({ dir: 'bear', top: c[i - 2].low, bottom: c[i].high, time: c[i - 1].time, index: i - 1, filled: false, fill: 0 });
  }
  for (const g of out) {
    const size = g.top - g.bottom;
    for (let j = g.index + 2; j < c.length; j++) {
      if (g.dir === 'bull') {
        if (c[j].low < g.top) g.fill = Math.max(g.fill, Math.min(1, (g.top - c[j].low) / size));
      } else if (c[j].high > g.bottom) g.fill = Math.max(g.fill, Math.min(1, (c[j].high - g.bottom) / size));
      if (g.fill >= 1) { g.filled = true; g.endTime = c[j].time; g.endIndex = j; break; }
    }
  }
  return out;
}

// Liquidity sweeps: wick through a prior swing, close back inside.
export function sweeps(c, sw, lookback = 60) {
  const out = [], n = c.length;
  for (const s of sw) { // follow each swing until it is swept, closed through, or too old
    const up = s.type === 'high';
    for (let i = s.index + 1; i <= Math.min(n - 1, s.index + lookback); i++) {
      const k = c[i];
      if (up ? k.close > s.price : k.close < s.price) break;
      if (i > s.index + 1 && (up ? k.high > s.price && k.close < s.price : k.low < s.price && k.close > s.price)) { out.push({ dir: up ? 'bear' : 'bull', level: s.price, fromTime: s.time, time: k.time, index: i }); break; }
    }
  }
  return out.sort((p, q) => p.index - q.index);
}

// Equal highs / lows (resting liquidity).
export function equalLevels(c, sw, tolAtr = 0.1) {
  const a = atr(c, 14);
  const out = [];
  for (const type of ['high', 'low']) {
    const list = sw.filter(s => s.type === type);
    for (let i = 1; i < list.length; i++) {
      const p = list[i - 1], q = list[i];
      const tol = (a[q.index] ?? 1) * tolAtr;
      if (Math.abs(p.price - q.price) <= tol) {
        let taken = false;
        for (let j = q.index + 1; j < c.length; j++) {
          if (type === 'high' ? c[j].high > Math.max(p.price, q.price) : c[j].low < Math.min(p.price, q.price)) { taken = true; break; }
        }
        out.push({ type: type === 'high' ? 'EQH' : 'EQL', price: (p.price + q.price) / 2, fromTime: p.time, time: q.time, taken });
      }
    }
  }
  return out;
}

// Premium / discount from the current dealing range (last swing high & low).
export function premiumDiscount(c, sw) {
  const hs = sw.filter(s => s.type === 'high'), ls = sw.filter(s => s.type === 'low');
  if (!hs.length || !ls.length) return null;
  const from = Math.min(hs[hs.length - 1].index, ls[ls.length - 1].index);
  let top = -Infinity, bottom = Infinity;
  for (let i = from; i < c.length; i++) { top = Math.max(top, c[i].high); bottom = Math.min(bottom, c[i].low); }
  const eq = (top + bottom) / 2;
  const price = c[c.length - 1].close;
  return { top, bottom, eq, fromTime: c[from].time, zone: price > eq ? 'premium' : 'discount', pct: (price - bottom) / (top - bottom || 1) };
}

// Previous trading day / week highs and lows.
export function keyLevels(c) {
  const dk = dayIndex(c), days = new Map(), weeks = new Map();
  for (const k of c) {
    const d = dk(k.time), w = Math.floor((d + 3) / 7); // weeks start Monday
    for (const [m, key] of [[days, d], [weeks, w]]) {
      let x = m.get(key); if (!x) m.set(key, x = { high: -Infinity, low: Infinity, open: k.open, start: k.time });
      x.high = Math.max(x.high, k.high); x.low = Math.min(x.low, k.low);
    }
  }
  const ds = [...days.values()], ws = [...weeks.values()], out = {};
  if (ds.length >= 2) { const p = ds[ds.length - 2]; out.pdh = p.high; out.pdl = p.low; out.pdStart = p.start; out.todayOpen = ds[ds.length - 1].open; }
  if (ws.length >= 2) { const p = ws[ws.length - 2]; out.pwh = p.high; out.pwl = p.low; out.pwStart = p.start; }
  return out;
}

// Trading sessions, on London and New York clocks.
export function sessions(c, intervalSec) {
  if (intervalSec >= 4 * 3600) return [];
  const out = [], byKey = new Map();
  for (const k of c) {
    const day = midnight(k.time), d = dayTimes(day);
    for (const [name, [start, end]] of [['Asia', d.asia], ['London', d.london], ['New York', d.ny]]) {
      if (k.time < start || k.time >= end) continue;
      const key = day + name; let x = byKey.get(key);
      if (!x) { x = { name, start, end, high: -Infinity, low: Infinity }; byKey.set(key, x); out.push(x); }
      x.high = Math.max(x.high, k.high); x.low = Math.min(x.low, k.low);
    }
  }
  return out;
}

// ---------- one-call summary (used by scanner and "analyze") ----------
export function analyze(c, opts = {}) {
  const len = opts.swingLen ?? 5;
  if (c.length < 60) return { error: 'not enough candles' };
  const closes = c.map(k => k.close);
  const st = structure(c, len);
  const gaps = fvgs(c, opts.fvgMin ?? 0.15);
  const sw = sweeps(c, st.swings);
  const eq = equalLevels(c, st.swings);
  const pd = premiumDiscount(c, st.swings);
  const r = rsi(closes, 14);
  const a = atr(c, 14);
  const e50 = ema(closes, 50), e200 = ema(closes, 200);
  const last = c[c.length - 1];
  const price = last.close;
  const n = c.length - 1;
  const activeOB = st.obs.filter(o => !o.mitigated).slice(-6);
  const activeFVG = gaps.filter(g => !g.filled).slice(-8);
  const inside = z => price <= z.top && price >= z.bottom;
  const nearest = (list, dir) => {
    const f = list.filter(z => z.dir === dir).sort((p, q) => Math.abs(mid(p) - price) - Math.abs(mid(q) - price));
    return f[0] || null;
  };
  const mid = z => (z.top + z.bottom) / 2;
  const lastEvent = st.events[st.events.length - 1] || null;
  const recentSweep = sw.filter(s => n - s.index <= 10).slice(-1)[0] || null;

  // simple bias score: structure, EMAs, premium/discount, RSI
  let score = 0;
  if (st.trend === 'bull') score += 2; else if (st.trend === 'bear') score -= 2;
  if (lastEvent && lastEvent.type === 'CHoCH' && n - lastEvent.index <= 20) score += lastEvent.dir === 'bull' ? 1 : -1;
  if (e50[n] && e200[n]) score += price > e50[n] && e50[n] > e200[n] ? 1 : price < e50[n] && e50[n] < e200[n] ? -1 : 0;
  if (recentSweep) score += recentSweep.dir === 'bull' ? 1 : -1;
  const bias = score >= 2 ? 'bullish' : score <= -2 ? 'bearish' : 'neutral';

  const round = v => (v == null ? null : rp(v));
  const zone = z => z && { dir: z.dir, top: round(z.top), bottom: round(z.bottom), time: z.time };
  return {
    time: last.time, price: round(price), bias, score,
    trend: st.trend,
    lastEvent: lastEvent && { type: lastEvent.type, dir: lastEvent.dir, level: round(lastEvent.level), time: lastEvent.time, barsAgo: n - lastEvent.index },
    rsi: round(r[n]), atr: round(a[n]),
    ema50: round(e50[n]), ema200: round(e200[n]),
    premiumDiscount: pd && { zone: pd.zone, pct: Math.round(pd.pct * 100), top: round(pd.top), bottom: round(pd.bottom), eq: round(pd.eq) },
    inOB: activeOB.filter(inside).map(zone),
    inFVG: activeFVG.filter(inside).map(zone),
    nearestBullOB: zone(nearest(activeOB, 'bull')), nearestBearOB: zone(nearest(activeOB, 'bear')),
    nearestBullFVG: zone(nearest(activeFVG, 'bull')), nearestBearFVG: zone(nearest(activeFVG, 'bear')),
    recentSweep: recentSweep && { dir: recentSweep.dir, level: round(recentSweep.level), time: recentSweep.time },
    equalLevels: eq.filter(e => !e.taken).slice(-4).map(e => ({ type: e.type, price: round(e.price) })),
    swings: st.swings.slice(-6).map(s => ({ label: s.label, price: round(s.price), time: s.time })),
    keyLevels: Object.fromEntries(Object.entries(keyLevels(c)).map(([k, v]) => [k, k.endsWith('Start') ? v : round(v)])),
  };
}

export const TF_SEC = { '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800, '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '8h': 28800, '12h': 43200, '1d': 86400, '3d': 259200, '1w': 604800 };

// ---------- markets ----------
// Everything that differs per market lives here (shared by the page, the server, paper trading and the AI tools).
// lot = $ per 1.00 price move for one lot. hours = follows the spot gold / Nasdaq futures week (same closing hours).
// Nasdaq: Binance QQQUSDT trades x a live factor, so prices read as Nasdaq-100 futures points.
export const NAS = 'QQQUSDT';
// Forex pairs: plain six-letter symbols priced by the broker (MetaTrader 5). Number = usual spread in pips.
export const FX = { EURUSD: 0.8, GBPUSD: 1.1, USDJPY: 0.9, AUDUSD: 1, USDCAD: 1.4, USDCHF: 1.4, NZDUSD: 1.5, EURJPY: 1.6, GBPJPY: 2.4, EURGBP: 1.2, AUDJPY: 1.8, EURAUD: 2.4 };
const CCY = { EUR: 'Euro', USD: 'US Dollar', GBP: 'Pound', JPY: 'Yen', AUD: 'Aussie', CAD: 'Loonie', CHF: 'Franc', NZD: 'Kiwi' };
export const isFx = s => Object.hasOwn(FX, s);
export const pipOf = s => (s.endsWith('JPY') ? 0.01 : 0.0001);
// Round a price or a price distance with enough decimals for its size: 3594.21, 41.305, 1.17452.
export const rp = v => (v == null || !Number.isFinite(+v) ? v : +(+v).toFixed(Math.abs(v) >= 500 ? 2 : Math.abs(v) >= 20 ? 3 : 5));
// Dollars for a 1.00 price move on one standard lot. Pairs not quoted in dollars are converted with a live price.
export function fxLotUsd(sym, price, prices = {}) {
  const base = sym.slice(0, 3), quote = sym.slice(3);
  if (quote === 'USD') return 100000;
  if (base === 'USD' && price > 0) return 100000 / price;
  const direct = prices[quote + 'USD'], inverse = prices['USD' + quote];
  if (direct > 0) return 100000 * direct;
  if (inverse > 0) return 100000 / inverse;
  return 100000 / ({ JPY: 155, CHF: 0.88, CAD: 1.39 }[quote] || ({ GBP: 0.77, AUD: 1.5 }[quote] || 1)); // until the first live price arrives
}
export function marketOf(sym = '') {
  if (isFx(sym)) return { key: sym, fx: true, name: `${CCY[sym.slice(0, 3)]} / ${CCY[sym.slice(3)]}`, label: sym, lot: 100000, spread: +(FX[sym] * pipOf(sym)).toFixed(5), pip: pipOf(sym), hours: true };
  if (sym.startsWith('XAU')) return { key: 'XAU', name: 'Gold', label: 'XAUUSD', lot: 100, spread: 0.3, hours: true };
  if (sym === NAS) return { key: 'NAS', name: 'Nasdaq 100', label: 'NAS100', lot: 1, spread: 1.5, hours: true };
  const o = { XAG: [5000, 0.03, 'Silver'], BTC: [1, 10, 'Bitcoin'], ETH: [1, 1, 'Ethereum'] }[sym.slice(0, 3)] || [1, null, null]; // lot size, usual spread
  return { key: sym, name: o[2] || sym.replace(/USDT$/, ''), label: sym.replace(/USDT$/, 'USD'), lot: o[0], spread: o[1], hours: false };
}
export const spreadOf = (sym, price) => marketOf(sym).spread ?? +(Math.abs(price || 0) * 0.0005).toPrecision(2); // unknown markets: 0.05%
const SYM_ALIAS = { XAUUSD: 'XAUUSDT', GOLD: 'XAUUSDT', XAU: 'XAUUSDT', XAGUSD: 'XAGUSDT', SILVER: 'XAGUSDT', BTC: 'BTCUSDT', BTCUSD: 'BTCUSDT', ETH: 'ETHUSDT', ETHUSD: 'ETHUSDT',
  ...Object.fromEntries(['NAS100', 'NASDAQ', 'NASDAQ100', 'NAS', 'NDX', 'NQ', 'US100', 'USTEC', 'USTECH100', 'QQQ', 'NAS100USD', 'NAS100USDT', 'NASDAQUSDT'].map(k => [k, NAS])) };
export function resolveSym(s) {
  s = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  s = SYM_ALIAS[s] || s;
  if (isFx(s)) return s;
  if (isFx(s.replace(/USDT$/, ''))) return s.replace(/USDT$/, '');
  return s.endsWith('USDT') || s.endsWith('USDC') ? s : s + 'USDT';
}

// ---------- spot gold market hours ----------
// Spot XAU/USD trades Sun 18:00 → Fri 17:00 New York time, with a daily
// 17:00–18:00 break. Outside that, only crypto-exchange perps trade (thin, flat).
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
const nyCache = new Map();
export function spotClosedAt(t) {
  const hourKey = Math.floor(t / 3600);
  let v = nyCache.get(hourKey);
  if (v === undefined) {
    const parts = nyFmt.formatToParts(new Date(hourKey * 3600 * 1000));
    const wd = parts.find(p => p.type === 'weekday').value, h = +parts.find(p => p.type === 'hour').value;
    v = wd === 'Sat' || (wd === 'Fri' && h >= 17) || (wd === 'Sun' && h < 18) || h === 17;
    nyCache.set(hourKey, v);
    if (nyCache.size > 20000) nyCache.clear();
  }
  return v;
}
// Forex trades Sun 17:00 to Fri 17:00 New York time, with no daily break.
const nyDay = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
export function fxClosedAt(t) {
  const parts = nyDay.formatToParts(new Date(Math.floor(t / 3600) * 3600 * 1000));
  const wd = parts.find(p => p.type === 'weekday').value, h = +parts.find(p => p.type === 'hour').value;
  return wd === 'Sat' || (wd === 'Fri' && h >= 17) || (wd === 'Sun' && h < 17);
}
export const closedAt = (sym, t) => (isFx(sym) ? fxClosedAt(t) : spotClosedAt(t));
// A candle is hidden when most of its span falls in closed hours.
export function spotClosedBar(t, spanSec) {
  if (spanSec >= 604800) return false;
  let closed = 0;
  for (let k = 0; k < 4; k++) if (spotClosedAt(t + (k * spanSec) / 4)) closed++;
  return closed >= 3;
}

// The next thing a day trader waits for: London open, US cash open, US cash close.
export function nextOpen(sym, now = Date.now() / 1000) {
  const d0 = midnight(now);
  for (let i = 0; i < 5; i++) {
    const d = dayTimes(d0 + i * 86400), wd = new Date((d0 + i * 86400) * 1000).getUTCDay(); if (wd === 0 || wd === 6) continue;
    for (const [name, t] of [['London opens', d.london[0]], ['US opens', d.cash], ['US closes', d.cashClose]]) if (t > now) {
      const m = Math.ceil((t - now) / 60), left = m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor(m % 1440 / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
      return { text: `${name} in ${left}`, at: t, title: new Date(t * 1000).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ' your time' + (marketOf(sym).hours ? '' : ' (this market trades 24/7)') };
    }
  }
  return null;
}

// ---------- backtesting (intraday gold setups) ----------
// Honest, simple rules. Entry on the close of the signal bar, fixed stop, fixed R target,
// exit at session end if neither is hit. If stop and target are inside the same bar, the
// stop is assumed first. Spread is charged on every trade.
export const STRATEGIES = {
  asia_breakout: 'Asia range (00:00 UTC to the London open) breakout in the first 5 hours of London. Stop at the other side of the range.',
  london_orb: 'London opening range (first 30 min from 08:00 London) breakout in the next 3.5 hours. Stop at the other side.',
  ny_orb: 'US cash opening range (09:30–10:00 New York) breakout until 13:00 New York. Stop at the other side.',
  ema_pullback: 'Trend (EMA50 above/below EMA200), pullback touches EMA20 and closes back with the trend. Stop beyond the last 10 bars.',
  sweep_reversal: 'Liquidity sweep of a swing high/low (wick through, close back inside). Stop beyond the sweep wick.',
  fvg_retest: 'With-trend retest into an open fair value gap. Stop beyond the gap.',
};
function rangeBreakSignals(c, times) { // times(day) -> [range start, range end, last entry]
  const out = []; let day = null, w = null, hi = -Infinity, lo = Infinity, done = false;
  for (let i = 0; i < c.length; i++) {
    const k = c[i], d = midnight(k.time);
    if (d !== day) { day = d; w = times(dayTimes(d)); hi = -Infinity; lo = Infinity; done = false; }
    if (k.time >= w[0] && k.time < w[1]) { hi = Math.max(hi, k.high); lo = Math.min(lo, k.low); continue; }
    if (done || k.time < w[1] || k.time >= w[2] || !isFinite(hi)) continue;
    const dir = k.close > hi ? 1 : k.close < lo ? -1 : 0;
    if (dir) { out.push({ i, dir, sl: dir === 1 ? lo : hi, until: w[2] + 3 * 3600 }); done = true; }
  }
  return out;
}
// When no spread is given: gold's usual $0.30, or one pip-sized cost for cheap markets like forex (never gold's on EURUSD).
const costOf = c => { const p = c.at(-1)?.close || 0; return p >= 500 ? 0.3 : p >= 20 ? p * 0.0001 : p * 0.0001; };
export function backtest(c, opts = {}) {
  const strat = opts.strategy || 'asia_breakout';
  if (!STRATEGIES[strat]) throw new Error('Strategies: ' + Object.keys(STRATEGIES).join(', '));
  return { strategy: strat, rules: STRATEGIES[strat], ...simulate(c, signalsFor(c, strat, opts), opts) };
}
// The entry signals of one setup. The backtest and the live alerts both use this, so they can never disagree.
export function signalsFor(c, strat, opts = {}) {
  if (!STRATEGIES[strat]) throw new Error('Strategies: ' + Object.keys(STRATEGIES).join(', '));
  const closes = c.map(k => k.close);
  let sig = [];
  if (strat === 'asia_breakout') sig = rangeBreakSignals(c, d => [d.asia[0], d.london[0], d.london[0] + 5 * 3600]);
  if (strat === 'london_orb') sig = rangeBreakSignals(c, d => [d.london[0], d.london[0] + 1800, d.london[0] + 4 * 3600]);
  if (strat === 'ny_orb') sig = rangeBreakSignals(c, d => [d.cash, d.cash + 1800, d.cash + 3.5 * 3600]);
  if (strat === 'ema_pullback') {
    const e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200);
    for (let i = 201; i < c.length; i++) {
      const up = e50[i] > e200[i], dn = e50[i] < e200[i], k = c[i];
      const lows = c.slice(i - 10, i + 1).map(x => x.low), highs = c.slice(i - 10, i + 1).map(x => x.high);
      if (up && k.low <= e20[i] && k.close > e20[i] && k.close > k.open) sig.push({ i, dir: 1, sl: Math.min(...lows) });
      if (dn && k.high >= e20[i] && k.close < e20[i] && k.close < k.open) sig.push({ i, dir: -1, sl: Math.max(...highs) });
    }
  }
  if (strat === 'sweep_reversal') {
    const st = structure(c, opts.swingLen ?? 5);
    for (const s of sweeps(c, st.swings)) sig.push({ i: s.index, dir: s.dir === 'bull' ? 1 : -1, sl: s.dir === 'bull' ? c[s.index].low : c[s.index].high });
  }
  if (strat === 'fvg_retest') {
    const st = structure(c, opts.swingLen ?? 5); const gaps = fvgs(c, 0.25);
    const trendAt = new Array(c.length).fill(0); let tr = 0, ei = 0;
    for (let i = 0; i < c.length; i++) { while (ei < st.events.length && st.events[ei].index <= i) { tr = st.events[ei].dir === 'bull' ? 1 : -1; ei++; } trendAt[i] = tr; }
    for (const g of gaps) {
      const dir = g.dir === 'bull' ? 1 : -1;
      for (let j = g.index + 2; j < Math.min(c.length, g.index + 60); j++) {
        const k = c[j];
        const touched = dir === 1 ? k.low <= g.top && k.close > g.bottom : k.high >= g.bottom && k.close < g.top;
        if (touched) { if (trendAt[j] === dir) sig.push({ i: j, dir, sl: dir === 1 ? g.bottom : g.top }); break; }
      }
    }
  }
  return sig;
}
// Turn entry signals [{i, dir:1|-1, sl, tp?, until?}] into trades and honest stats.
export function simulate(c, sig, opts = {}) {
  const rr = opts.rr ?? 2, spread = opts.spread ?? costOf(c);
  sig = sig.filter(s => s && Number.isFinite(s.i) && (s.dir === 1 || s.dir === -1) && Number.isFinite(s.sl)).sort((a, b) => a.i - b.i);
  const trades = []; let busyUntil = -1;
  for (const s of sig) {
    if (s.i <= busyUntil || s.i >= c.length - 1) continue;
    const entry = c[s.i].close; const risk = Math.abs(entry - s.sl);
    if (!(risk > 0) || (s.dir === 1 ? s.sl >= entry : s.sl <= entry)) continue;
    const tp = Number.isFinite(s.tp) && (s.dir === 1 ? s.tp > entry : s.tp < entry) ? s.tp : entry + s.dir * rr * risk; const until = s.until ?? c[s.i].time + 24 * 3600;
    let exit = null, exitI = null, outcome = null;
    for (let j = s.i + 1; j < c.length; j++) {
      const k = c[j];
      const hitSL = s.dir === 1 ? k.low <= s.sl : k.high >= s.sl;
      const hitTP = s.dir === 1 ? k.high >= tp : k.low <= tp;
      if (hitSL) { exit = s.dir === 1 ? Math.min(s.sl, k.open) : Math.max(s.sl, k.open); /* a gap fills worse than the stop */ outcome = 'loss'; exitI = j; break; }
      if (hitTP) { exit = tp; outcome = 'win'; exitI = j; break; }
      if (k.time >= until) { exit = k.close; outcome = 'time'; exitI = j; break; }
    }
    if (exitI == null) break; // still open at the end of data
    const r = (s.dir * (exit - entry) - spread) / risk;
    trades.push({ dir: s.dir === 1 ? 'long' : 'short', time: c[s.i].time, entry: rp(entry), sl: rp(s.sl), tp: rp(tp), exitTime: c[exitI].time, exit: rp(exit), outcome, r: +r.toFixed(2) });
    busyUntil = exitI;
  }
  const n = trades.length; const wins = trades.filter(t => t.r > 0);
  const gp = wins.reduce((a, t) => a + t.r, 0), gl = -trades.filter(t => t.r <= 0).reduce((a, t) => a + t.r, 0);
  let eq = 0, peak = 0, maxDD = 0, streak = 0, worst = 0;
  for (const t of trades) { eq += t.r; peak = Math.max(peak, eq); maxDD = Math.max(maxDD, peak - eq); streak = t.r <= 0 ? streak + 1 : 0; worst = Math.max(worst, streak); }
  return {
    rr, spread, bars: c.length, from: c[0]?.time, to: c[c.length - 1]?.time,
    trades: n, winRate: n ? +(wins.length / n * 100).toFixed(1) : 0, totalR: +eq.toFixed(2), avgR: n ? +(eq / n).toFixed(3) : 0,
    profitFactor: gl ? +(gp / gl).toFixed(2) : null, maxDrawdownR: +maxDD.toFixed(2), worstLosingStreak: worst,
    note: n < 30 ? 'Fewer than 30 trades: too few to trust.' : 'Past results on this sample only; not a prediction.',
    recent: trades.slice(-12),
    ...(opts.all ? { all: trades } : {}),
  };
}

// Stress test: resample the trade results 1000× (bootstrap) to see the spread of outcomes.
export function monteCarlo(rs, runs = 1000) {
  if (!rs.length) return null;
  const finals = [], dds = []; let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let k = 0; k < runs; k++) {
    let eq = 0, peak = 0, dd = 0;
    for (let i = 0; i < rs.length; i++) { eq += rs[Math.floor(rnd() * rs.length)]; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); }
    finals.push(eq); dds.push(dd);
  }
  finals.sort((a, b) => a - b); dds.sort((a, b) => a - b);
  const q = (arr, p) => +arr[Math.min(arr.length - 1, Math.floor(p * arr.length))].toFixed(2);
  return { runs, finalR: { p5: q(finals, .05), p50: q(finals, .5), p95: q(finals, .95) }, maxDD: { p50: q(dds, .5), p95: q(dds, .95) }, probProfit: +(finals.filter(f => f > 0).length / runs * 100).toFixed(1) };
}
