// Order flow from Binance's public trades: who started each trade (buyer or seller), how much, at which price.
// This is Binance only, never the whole gold or Nasdaq market. Prices are kept raw; whoever shows them applies the spot match.
// Every trade has a number, so each is counted exactly once: holes (restart, lost connection) are listed and filled from history.
import path from 'node:path';
import { saveSoon, loadJson } from './safe-json.mjs';

const SAVE = 180000; // a quarter of a megabyte per market: written every 3 minutes and on closing, a sudden stop is filled in from history
const KEEP = 24 * 3600, FILL = 6 * 3600, PER_DAY = 100, JOIN = 20; // hours kept, hours fetched at first start, "big" = the 100 largest of 24 h, ms
const nice = v => { const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return +(p * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10)).toPrecision(1); };
const r4 = v => +v.toPrecision(6);

export function createFlow({ dataDir, fetchTrades, wanted, now = Date.now }) {
  const M = new Map(), dirty = new Map(); // symbol -> data / symbol -> { mins:Set, big:[] }
  const file = sym => path.join(dataDir, `flow-${sym}.json`);

  function get(sym) {
    let d = M.get(sym); if (d) return d;
    const f = loadJson(file(sym), null);
    d = { sym, step: f?.step || null, last: f?.last || null, lastT: f?.lastT || 0, since: f?.since || null, gaps: f?.gaps || [], big: f?.big || [], floor: f?.floor || 5000, mins: new Map(), cur: null };
    for (const [t, s] of Object.entries(f?.mins || {})) d.mins.set(+t, unpack(s));
    M.set(sym, d); return d;
  }
  const pack = m => [...m].sort((a, b) => a[0] - b[0]).map(([b, v]) => `${b},${r4(v[0])},${r4(v[1])}`).join(';');
  const unpack = s => new Map(s.split(';').filter(Boolean).map(x => { const [b, p, q] = x.split(',').map(Number); return [b, [p, q]]; }));
  const out = d => ({ step: d.step, last: d.last, lastT: d.lastT, since: d.since, gaps: d.gaps, floor: d.floor, big: d.big, mins: Object.fromEntries([...d.mins].map(([t, m]) => [t, pack(m)])) });
  const mark = sym => { let x = dirty.get(sym); if (!x) dirty.set(sym, x = { mins: new Set(), big: false }); return x; };

  function put(d, t, ctx) { // ctx.cur = the order being put together: one order often fills in many small pieces
    const q = +t.q, p = +t.p, T = t.T, sell = !!t.m; if (!(q > 0 && p > 0)) return;
    d.step ||= nice(p * 0.00012);
    const min = Math.floor(T / 60000) * 60, bin = Math.floor(p / d.step + 1e-6); let m = d.mins.get(min); if (!m) d.mins.set(min, m = new Map());
    let v = m.get(bin); if (!v) m.set(bin, v = [0, 0]); v[sell ? 1 : 0] += q; mark(d.sym).mins.add(min);
    const o = ctx.cur; if (o && o.sell === sell && T - o.T <= JOIN && T >= o.T) { o.T = T; o.q += q; o.usd += q * p; } else { close(d, o); ctx.cur = { sell, T, t0: T, q, usd: q * p }; }
  }
  function close(d, o) {
    if (!o || o.usd < d.floor) return;
    d.big.push([o.t0, +(o.usd / o.q).toFixed(5), r4(o.q), Math.round(o.usd), o.sell ? -1 : 1]); mark(d.sym).big = true;
    if (d.big.length > 3000) { const s = d.big.map(b => b[3]).sort((a, b) => a - b); d.floor = Math.max(d.floor, s[1500]); d.big = d.big.filter(b => b[3] >= d.floor); }
  }

  // live trade from the stream: { a: number, p, q, T, m }
  function onTrade(sym, t) {
    if (!wanted().has(sym)) return; const d = get(sym);
    if (d.last == null || t.T - d.lastT > KEEP * 1000) { // first start, or away for more than a day
      d.mins.clear(); d.big = []; d.floor = 5000; d.since = Math.ceil((t.T / 1000 - FILL) / 60) * 60; d.gaps = [{ from: null, to: t.a, t1: d.since, t2: t.T / 1000 }];
    } else if (t.a <= d.last) return;
    else if (t.a > d.last + 1) { close(d, d.cur); d.cur = null; d.gaps.push({ from: d.last + 1, to: t.a, t1: Math.floor(d.lastT / 1000), t2: t.T / 1000 }); }
    d.last = t.a; d.lastT = t.T; put(d, t, d);
  }
  // one small request at a time, so Binance's limits are never near
  let busy = false;
  async function fill() {
    if (busy) return false; let d = null, g = null;
    for (const sym of wanted()) { const x = M.get(sym); if (x?.gaps.length) { d = x; g = x.gaps.at(-1); break; } } if (!g) return false;
    busy = true;
    try { // newest first, so the candles you look at are complete soonest
      const from = Math.max(g.from ?? 0, g.to - 1000), page = await fetchTrades(d.sym, { fromId: from }), list = page.filter(t => t.a >= from && t.a < g.to && t.T >= g.t1 * 1000);
      if (!d.gaps.includes(g)) return true;
      const done = !list.length || (g.from != null && from <= g.from) || page[0].T < g.t1 * 1000; let skip = 0;
      if (!done) { while (skip < list.length - 1 && list[skip + 1].m === list[0].m && list[skip + 1].T - list[skip].T <= JOIN) skip++; skip = skip + 1 < list.length ? skip + 1 : 0; } // an order cut in half by the page edge goes to the next page whole
      const ctx = { cur: null }; for (const t of list.slice(skip)) put(d, t, ctx); close(d, ctx.cur);
      if (done) d.gaps.splice(d.gaps.indexOf(g), 1); else { g.to = list[skip].a; g.t2 = list[skip].T / 1000; }
      d.big.sort((a, b) => a[0] - b[0]);
      return true;
    } catch { return false; } finally { busy = false; }
  }

  // "big" = among the largest 100 orders of the last 24 hours (fewer while less time is known)
  function limit(d) {
    const from = now() - KEEP * 1000, u = d.big.filter(b => b[0] >= from).map(b => b[3]).sort((a, b) => b - a);
    const hours = Math.min(24, Math.max(1, (now() / 1000 - (d.since || now() / 1000)) / 3600)), n = Math.max(4, Math.round(PER_DAY * hours / 24));
    return u.length ? u[Math.min(n, u.length) - 1] : Infinity;
  }
  function tidy() {
    const cut = now() / 1000 - KEEP;
    for (const d of M.values()) {
      settle(d);
      for (const t of d.mins.keys()) if (t < cut) d.mins.delete(t);
      d.big = d.big.filter(b => b[0] / 1000 >= cut); if (d.since) d.since = Math.max(d.since, Math.ceil(cut / 60) * 60);
      d.gaps = d.gaps.filter(g => g.t2 > cut); const th = limit(d); if (Number.isFinite(th)) d.floor = Math.max(5000, Math.min(d.floor, th * 0.5)); // quieter day: look at smaller orders again
      saveSoon(file(d.sym), () => out(d), SAVE);
    }
  }
  const settle = d => { if (d.cur && now() - d.cur.T > 300) { close(d, d.cur); d.cur = null; } }; // the newest order is finished once nothing was added for a moment
  const bigOf = d => { const th = limit(d); return { th, big: d.big.filter(b => b[3] >= th) }; };
  const head = d => ({ symbol: d.sym, step: d.step, since: d.since, gaps: d.gaps.map(g => [g.t1, g.t2]) });
  function view(sym) { const d = get(sym); settle(d); return { ...head(d), ...bigOf(d), mins: [...d.mins].map(([t, m]) => [t, pack(m)]) }; }
  // what changed since the last call, for the open chart
  function changes(sym) {
    if (M.has(sym)) settle(M.get(sym)); const x = dirty.get(sym); if (!x) return null; dirty.delete(sym); const d = get(sym);
    return { ...head(d), ...(x.big ? bigOf(d) : {}), mins: [...x.mins].filter(t => d.mins.has(t)).map(t => [t, pack(d.mins.get(t))]) };
  }
  // totals between two times: { buy, sell, delta share -1..1 }
  function totals(sym, from, to) { const d = get(sym); let b = 0, s = 0; for (const [t, m] of d.mins) if (t >= from && t < to) for (const v of m.values()) { b += v[0]; s += v[1]; } return { buy: r4(b), sell: r4(s), share: b + s ? +((b - s) / (b + s)).toFixed(3) : 0 }; }
  return { onTrade, fill, tidy, view, changes, totals, start(sym) { get(sym); } };
}
