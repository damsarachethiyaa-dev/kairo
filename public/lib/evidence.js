// Kairo evidence engine: what usually happened next in the past, and which prices really held.
// Pure functions, no AI, no guessing: every number comes with how many cases it is based on.
import * as A from './analysis.js';

const med = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// ---------- which came first? (triple barrier) ----------
// From the close of candle i: does price travel `up` or `down` by dist first, within `max` candles? 1, -1 or 0 (neither / both in one candle).
export function firstTouch(c, i, dist, max) {
  const p = c[i].close, hi = p + dist, lo = p - dist, end = Math.min(c.length - 1, i + max);
  for (let j = i + 1; j <= end; j++) { const u = c[j].high >= hi, d = c[j].low <= lo; if (u && d) return 0; if (u) return 1; if (d) return -1; }
  return i + max < c.length ? 0 : null; // null = the future is not known yet
}

// ---------- similar moments ----------
const DIM = 8;
function features(c) {
  const n = c.length, cl = c.map(k => k.close), a = A.atr(c, 14), e50 = A.ema(cl, 50), e200 = A.ema(cl, 200), X = new Float64Array(n * DIM), ok = new Uint8Array(n);
  for (let i = 260; i < n; i++) {
    const v = a[i]; if (!(v > 0)) continue;
    let hi = -Infinity, lo = Infinity, s = 0; for (let j = i - 95; j <= i; j++) { if (c[j].high > hi) hi = c[j].high; if (c[j].low < lo) lo = c[j].low; s += a[j]; }
    const h = A.nyHour(c[i].time) / 24 * 2 * Math.PI, f = [(cl[i] - cl[i - 4]) / v, (cl[i] - cl[i - 16]) / v, (cl[i] - cl[i - 64]) / v, (cl[i] - lo) / (hi - lo || 1), Math.log(v / (s / 96)), (cl[i] - e50[i]) / v, (e50[i] - e200[i]) / v, 0];
    for (let d = 0; d < DIM - 1; d++) X[i * DIM + d] = f[d];
    X[i * DIM + 7] = h; ok[i] = 1;
  }
  // same scale for every feature
  for (let d = 0; d < DIM - 1; d++) { let m = 0, q = 0, k = 0; for (let i = 0; i < n; i++) if (ok[i]) { const x = X[i * DIM + d]; m += x; q += x * x; k++; } m /= k || 1; const sd = Math.sqrt(q / (k || 1) - m * m) || 1; for (let i = 0; i < n; i++) if (ok[i]) X[i * DIM + d] = (X[i * DIM + d] - m) / sd; }
  return { X, ok, a };
}
function nearest(F, at, last, K, gap) { // the K most alike moments before `last`, at least `gap` candles apart so one move is not counted twice
  const { X, ok } = F, all = [], b = at * DIM;
  for (let i = 260; i <= last; i++) {
    if (!ok[i]) continue; const o = i * DIM; let s = 0;
    for (let d = 0; d < DIM - 1; d++) { const x = X[o + d] - X[b + d]; s += x * x; }
    s += 1.5 * (1 - Math.cos(X[o + 7] - X[b + 7])); // same time of the New York day
    all.push([s, i]);
  }
  all.sort((p, q) => p[0] - q[0]);
  const out = []; for (const [, i] of all) { if (out.every(j => Math.abs(j - i) >= gap)) { out.push(i); if (out.length >= K) break; } }
  return out;
}
// odds(c): c = 15m candles, closed ones only
function* oddsSteps(c, o = {}) {
  const K = o.k ?? 120, max = o.max ?? 32, mult = o.mult ?? 2, gap = 8, n = c.length; if (n < 2500) return null;
  const F = features(c), lab = new Array(n).fill(null); for (let i = 260; i < n; i++) if (F.ok[i]) lab[i] = firstTouch(c, i, mult * F.a[i], max);
  const count = l => { let u = 0, d = 0, z = 0; for (const i of l) { if (lab[i] === 1) u++; else if (lab[i] === -1) d++; else if (lab[i] === 0) z++; } return { u, d, z, n: u + d + z, up: u + d ? u / (u + d) : 0.5 }; };
  const at = n - 1, now = count(nearest(F, at, at - max - 1, K, gap)), every = []; for (let i = 260; i < n - max; i += gap) every.push(i); const base = count(every);
  // test itself on the newest 30%: only the past of each moment may be used
  let right = 0, tried = 0; const from = Math.floor(n * 0.7), step = o.step ?? 16;
  for (let i = from; i < n - max; i += step) {
    if (!F.ok[i] || !lab[i]) continue; yield; const p = count(nearest(F, i, i - max - 1, K, gap)); const lean = p.up - 0.5; if (Math.abs(lean) < 0.06) continue;
    tried++; if (Math.sign(lean) === lab[i]) right++;
  }
  const hit = tried ? right / tried : null, z = tried ? (hit - 0.5) / Math.sqrt(0.25 / tried) : 0, lean = now.up - 0.5, sure = Math.abs(lean) / Math.sqrt(0.25 / Math.max(1, now.u + now.d));
  const trust = tried >= 60 && z >= 1.65 && hit >= 0.54 ? 'tested' : 'none';
  return {
    up: Math.round(now.u / now.n * 100), down: Math.round(now.d / now.n * 100), neither: Math.round(now.z / now.n * 100), cases: now.n, normalUp: Math.round(base.up * 100), leanUp: Math.round(now.up * 100),
    distance: A.rp(mult * F.a[at]), hours: max / 4, test: { right: hit == null ? null : Math.round(hit * 100), tried, z: +z.toFixed(2) }, trust,
    side: trust === 'tested' && Math.abs(lean) >= 0.06 && sure >= 1.3 ? (lean > 0 ? 'up' : 'down') : 'none',
  };
}

export function odds(c, o) { const g = oddsSteps(c, o); let r = g.next(); while (!r.done) r = g.next(); return r.value; }
export async function oddsAsync(c, o, pause) { const g = oddsSteps(c, o); let r = g.next(), n = 0; while (!r.done) { if (++n % 4 === 0) await pause(); r = g.next(); } return r.value; }

// ---------- levels that really held ----------
const TFW = { '15m': 1, '1h': 2, '4h': 3, '1d': 4 };
export function levels(data, o = {}) { // data: { '15m': candles, '1h', '4h', '1d' }
  const c = data['15m'], px = c.at(-1).close, unit = A.atr(data['1h'] || c, 14).at(-1) || px * 0.002, tol = unit * 0.35, pts = [];
  for (const [tf, w] of Object.entries(TFW)) { const k = (data[tf] || []).slice(-500); if (k.length < 30) continue; for (const s of A.swings(k, tf === '15m' ? 8 : 4).slice(-60)) pts.push({ p: s.price, w, tf }); }
  const kl = A.keyLevels(data['1h'] || c); for (const [p, name, w] of [[kl.pdh, 'Yesterday high', 5], [kl.pdl, 'Yesterday low', 5], [kl.pwh, 'Last week high', 6], [kl.pwl, 'Last week low', 6]]) if (p != null) pts.push({ p, w, name });
  const as = A.sessions(c.slice(-200), 900).filter(s => s.name === 'Asia').at(-1); if (as) pts.push({ p: as.high, w: 3, name: 'Asia high' }, { p: as.low, w: 3, name: 'Asia low' });
  pts.sort((a, b) => a.p - b.p);
  const groups = []; for (const q of pts) { const g = groups.at(-1); if (g && q.p - g.first <= tol * 1.6) { g.l.push(q); } else groups.push({ first: q.p, l: [q] }); }
  const out = groups.map(g => {
    const w = g.l.reduce((s, q) => s + q.w, 0), price = g.l.reduce((s, q) => s + q.p * q.w, 0) / w;
    // visits: came within reach, then left by 1 unit. Held = left the way it came, broke = went through.
    let held = 0, broke = 0, last = 0, from = 0, inside = false;
    for (let i = 0; i < c.length; i++) { const k = c[i], near = k.low <= price + tol && k.high >= price - tol; if (!inside && near) { inside = true; from = i ? Math.sign(c[i - 1].close - price) || 1 : 1; } else if (inside && Math.abs(k.close - price) >= unit) { if (Math.sign(k.close - price) === from) held++; else broke++; inside = false; last = i; } }
    const tests = held + broke, tfs = [...new Set(g.l.map(q => q.tf).filter(Boolean))], names = g.l.filter(q => q.name).sort((a, b) => b.w - a.w).map(q => q.name);
    return { price: A.rp(price), top: A.rp(price + tol * 0.6), bottom: A.rp(price - tol * 0.6), held, broke, tests, tfs, name: names[0] || null, score: Math.round(Math.min(100, w * 5 + (tests ? held / tests * 30 : 0) + Math.min(tests, 5) * 3)), barsAgo: c.length - last };
  });
  const pick = (l, n) => { const r = []; for (const x of l) { if (x.score < 30) continue; if (r.every(y => Math.abs(y.price - x.price) > unit * 0.8)) r.push(x); if (r.length >= n) break; } return r; };
  const far = unit * 12, gap = tol * 0.7;
  return { unit: A.rp(unit), above: pick(out.filter(x => x.price > px + gap && x.price - px < far).sort((a, b) => a.price - b.price), o.n ?? 3), below: pick(out.filter(x => x.price < px - gap && px - x.price < far).sort((a, b) => b.price - a.price), o.n ?? 3), at: out.filter(x => Math.abs(x.price - px) <= gap && x.score >= 30).sort((a, b) => b.score - a.score)[0] || null };
}

// ---------- how far does it usually go from here? ----------
export function usualMove(c, hours = 4) { // same time of the New York day, last ~3 months
  const n = hours * 4, h0 = Math.floor(A.nyHour(c.at(-1).time)), v = []; for (let i = 0; i < c.length - n; i++) if (c[i].time % 3600 === 0 && Math.floor(A.nyHour(c[i].time)) === h0) { let hi = -Infinity, lo = Infinity; for (let j = i + 1; j <= i + n; j++) { hi = Math.max(hi, c[j].high); lo = Math.min(lo, c[j].low); } v.push(hi - lo); }
  return v.length >= 15 ? { hours, range: A.rp(med(v.slice(-65))), days: Math.min(65, v.length) } : null;
}

// ---------- the plan: with the trend, from the nearest level, to the next one ----------
const TW = { '1d': 1, '4h': 2, '1h': 2, '15m': 1 };
function trendOf(data) {
  const tf = {}; for (const t of ['1d', '4h', '1h', '15m']) { const a = data[t]?.length >= 60 ? A.analyze(data[t].slice(-400)) : null; tf[t] = a && !a.error ? a.bias : 'neutral'; }
  const sum = Object.entries(tf).reduce((s, [t, b]) => s + (b === 'bullish' ? TW[t] : b === 'bearish' ? -TW[t] : 0), 0);
  return { tf, trend: sum >= 3 ? 'up' : sum <= -3 ? 'down' : 'mixed' };
}
function planFrom(dir, lv) {
  const up = dir === 'up', back = up ? lv.below[0] : lv.above[0], goals = up ? lv.above : lv.below; if (!back || !goals.length) return null; const s = up ? 1 : -1;
  const entry = back.price + s * lv.unit * 0.15, stop = (up ? back.bottom : back.top) - s * lv.unit * 0.45, risk = Math.abs(entry - stop);
  for (const g of goals.slice(0, 2)) { const target = g.price - s * lv.unit * 0.1, rr = Math.abs(target - entry) / risk; if (rr >= 1.5 || g === goals.slice(0, 2).at(-1)) return { dir, entry: A.rp(entry), stop: A.rp(stop), target: A.rp(target), rr: +rr.toFixed(1), level: back.price }; }
}
export function quickPlan(data) { const { trend } = trendOf(data); return trend === 'mixed' ? null : planFrom(trend, levels(data)); }

// ---------- the read: one plain answer ----------
export function read({ data, conditions, symbol, record = null, oddsNow }) {
  const c15 = data['15m'], px = c15.at(-1).close, mk = A.marketOf(symbol), { tf, trend } = trendOf(data);
  const lv = levels(data), od = oddsNow === undefined ? odds(c15) : oddsNow, mv = usualMove(c15), R = lv.above[0], S = lv.below[0], closed = conditions?.status === 'closed', avoid = conditions?.status === 'avoid';
  const p = trend === 'mixed' ? null : planFrom(trend, lv), against = od && od.side !== 'none' && trend !== 'mixed' && od.side !== trend, near = p && Math.abs(px - p.entry) <= lv.unit * 0.6;
  const state = closed ? 'closed' : avoid ? 'avoid' : !p || p.rr < 1.5 || against || record?.verdict === 'loses' ? 'wait' : near ? 'ready' : 'plan';
  const f = v => v.toLocaleString('en-US', mk.fx ? { minimumFractionDigits: mk.pip > 0.001 ? 3 : 5, maximumFractionDigits: mk.pip > 0.001 ? 3 : 5 } : { maximumFractionDigits: mk.key === 'NAS' ? 0 : px < 100 ? 2 : 1 });
  const text = { closed: 'Market closed', avoid: 'Stay out: news', ready: trend === 'up' ? 'Price is at the buy zone' : 'Price is at the sell zone', plan: p ? `Wait for ${f(p.entry)}` : 'Wait', wait: trend === 'mixed' ? 'No clear trend. Wait' : against ? 'Trend and odds disagree. Wait' : p && p.rr >= 1.5 ? `Trend ${trend}, but no tested plan. Wait` : 'Not enough room. Wait' }[state];
  const why = [`Trend: ${Object.entries(tf).filter(([, b]) => b === 'bullish').length} of 4 timeframes up, ${Object.entries(tf).filter(([, b]) => b === 'bearish').length} down`];
  if (S) why.push(`Support ${f(S.price)}: ${S.tests ? `held ${S.held} of ${S.tests} tests` : 'not tested yet'}`); if (R) why.push(`Resistance ${f(R.price)}: ${R.tests ? `held ${R.held} of ${R.tests} tests` : 'not tested yet'}`);
  why.push(!od ? 'Odds: not enough history' : od.side === 'none' ? `Odds: about even (${od.cases} similar moments)` : `Odds: ${od.side} first in ${od.side === 'up' ? od.leanUp : 100 - od.leanUp}% of ${od.cases} similar moments`);
  if (record && record.trades) why.push(`Plans like this: ${{ works: 'worked', unproven: 'not proven', loses: 'lost', few: 'too few to judge' }[record.verdict]}, ${record.avgR > 0 ? '+' : ''}${record.avgR}R each over ${record.trades} trades in ${record.days} days`);
  return { symbol, record, at: Math.floor(Date.now() / 1000), candle: c15.at(-1).time, price: px, trend, timeframes: tf, state, headline: text, why, plan: state === 'wait' && !p ? null : p, levels: lv, odds: od, move: mv };
}

// ---------- would these plans have worked? ----------
// Replays read()-style plans over history. At every step only finished candles of that moment are used.
export async function planTest({ data, symbol, spread, step = 24, days = 90, pause = async () => {} }) {
  const c = data['15m'], span = { '1h': 3600, '4h': 14400, '1d': 86400 }, res = [], from = Math.max(3000, c.length - days * 92); let free = 0, n = 0;
  for (let i = from; i < c.length - 1; i += step) {
    if (i < free) continue; if (++n % 2 === 0) await pause();
    const t = c[i].time + 900, d = { '15m': c.slice(i - 2900, i + 1) }; for (const k of Object.keys(span)) d[k] = data[k].filter(x => x.time + span[k] <= t).slice(-500);
    const p = quickPlan(d); if (!p || p.rr < 1.5) continue; const s = p.dir === 'up' ? 1 : -1, risk = Math.abs(p.entry - p.stop); let inAt = null;
    for (let j = i + 1; j < c.length; j++) {
      const k = c[j]; if (inAt == null) { if (j - i > 32) break; if (k.low <= p.entry && k.high >= p.entry) inAt = j; else continue; }
      const stop = s === 1 ? k.low <= p.stop : k.high >= p.stop, hit = j > inAt && (s === 1 ? k.high >= p.target : k.low <= p.target);
      if (stop || hit || j - inAt >= 96) { const out = stop ? (s === 1 ? Math.min(p.stop, j > inAt ? k.open : p.stop) : Math.max(p.stop, j > inAt ? k.open : p.stop)) : hit ? p.target : k.close; res.push((s * (out - p.entry) - spread) / risk); free = j + 1; break; }
    }
  }
  const N = res.length, sum = res.reduce((a, b) => a + b, 0), avg = N ? sum / N : 0, sd = Math.sqrt(res.reduce((a, r) => a + (r - avg) ** 2, 0) / Math.max(1, N - 1)), z = N > 1 ? avg / (sd / Math.sqrt(N)) : 0;
  const h = Math.floor(N / 2), half = l => l.reduce((a, b) => a + b, 0), steady = half(res.slice(0, h)) > 0 && half(res.slice(h)) > 0; // good in both halves, not one lucky run
  return { trades: N, wins: res.filter(r => r > 0).length, winRate: N ? Math.round(res.filter(r => r > 0).length / N * 100) : 0, avgR: +avg.toFixed(2), totalR: +sum.toFixed(1), z: +z.toFixed(2), days, verdict: N < 20 ? 'few' : z >= 1.65 && steady ? 'works' : avg > 0 ? 'unproven' : 'loses' };
}
