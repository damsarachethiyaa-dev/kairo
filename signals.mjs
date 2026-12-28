// Live alerts for the setups that held up in the test, and an honest score for each one.
// Only real broker data: a signal comes from a closed candle, the entry is the real bid/ask at the moment
// you are told, and the result is what the price really did afterwards. Nothing is filled in later.
import path from 'node:path';
import { signalsFor, marketOf, rp } from './public/lib/analysis.js';
import { saveSoon, loadJson } from './safe-json.mjs';

const BAR = 900, FRESH = 300, RR = 2;
export const NOT_FOR_ALERTS = new Set(['fvg_retest']); // its test can see a little into the future

// The signal on the candle that has just closed, if there is one.
export function freshSignal(candles, strategy, now) {
  const closed = candles.filter(k => k.time + BAR <= now), last = closed.at(-1);
  if (!last || now - (last.time + BAR) > FRESH) return null; // old news is not an alert
  const s = signalsFor(closed, strategy).find(x => x.i === closed.length - 1);
  return s ? { dir: s.dir, sl: s.sl, barTime: last.time, close: last.close, until: s.until ?? last.time + 86400 } : null;
}

// Turn a signal into a trade at the price on offer right now. Returns null if it is too late to take.
export function entryFor(sig, quote) {
  const price = sig.dir === 1 ? quote.ask : quote.bid, plan = Math.abs(sig.close - sig.sl);
  if (!(plan > 0) || (sig.dir === 1 ? price <= sig.sl : price >= sig.sl)) return null;
  if (sig.dir * (price - sig.close) > plan * 0.5) return null; // already ran half the risk away
  const risk = Math.abs(price - sig.sl);
  return { entry: price, stop: sig.sl, target: rp(price + sig.dir * RR * risk), spread: rp(quote.ask - quote.bid) };
}

// Follow one open signal through real 1-minute candles (bid prices). Stop first when both are inside one candle.
export function follow(sig, bars) {
  const short = sig.dir === -1, from = Math.floor(sig.at / 60) * 60 + 60; // the entry minute also holds older prices
  for (const k of bars) {
    if (k.time < from) continue;
    const add = short ? sig.spread : 0, open = k.open + add, high = k.high + add, low = k.low + add; // a short closes at the ask
    if (short ? high >= sig.stop : low <= sig.stop) return close(sig, short ? Math.max(sig.stop, open) : Math.min(sig.stop, open), k.time, 'loss');
    if (short ? low <= sig.target : high >= sig.target) return close(sig, sig.target, k.time, 'win');
    if (k.time >= sig.until) return close(sig, k.close + add, k.time, 'time');
  }
  return null;
}
const close = (sig, exit, exitAt, outcome) => ({ exit: rp(exit), exitAt, outcome, r: +(sig.dir * (exit - sig.entry) / Math.abs(sig.entry - sig.stop)).toFixed(2) });

export function score(list) {
  const done = list.filter(s => Number.isFinite(s.r)), total = done.reduce((a, s) => a + s.r, 0);
  return { closed: done.length, wins: done.filter(s => s.r > 0).length, totalR: +total.toFixed(2), avgR: done.length ? +(total / done.length).toFixed(2) : 0, open: list.filter(s => s.status === 'open').length };
}

export function createSignals({ dataDir, klines, mt5, review, notify, broadcast, testSetups, facts, name }) {
  const FILE = path.join(dataDir, 'signals.json');
  const db = { watch: [], testedAt: 0, list: [], ...loadJson(FILE, {}) };
  const save = () => saveSoon(FILE, () => ({ ...db, list: db.list.slice(-500) }));
  const state = { checkedAt: 0, problem: '' };
  let busy = false, testing = false;

  async function retest() {
    if (testing || Date.now() / 1000 - db.testedAt < 20 * 3600 || !mt5.status().ok) return;
    testing = true;
    try {
      const r = await testSetups();
      if (r.tested) { // a failed test keeps yesterday's list
        db.watch = r.held.filter(h => !NOT_FOR_ALERTS.has(h.strategy)).slice(0, 6).map(h => ({ symbol: h.symbol, strategy: h.strategy, test: { trades: h.trades, avgR: h.avgR, winRate: h.winRate } }));
        db.testedAt = r.at; save(); broadcast('signals', {});
      }
    } finally { testing = false; }
  }

  async function raise(w, sig) {
    const id = `${w.symbol}|${w.strategy}|${sig.barTime}`;
    if (db.list.some(s => s.id === id)) return;
    const rec = { id, symbol: w.symbol, strategy: w.strategy, dir: sig.dir, barTime: sig.barTime, until: sig.until, stop: sig.sl, status: 'reviewing', at: Math.floor(Date.now() / 1000) };
    db.list.push(rec); save(); broadcast('signals', {});
    let verdict = { verdict: 'not reviewed', reason: 'Claude could not be reached.' };
    try { verdict = await review(await facts(w, sig)); } catch (e) { verdict.reason = String(e.message || e).split('\n')[0].slice(0, 160); }
    if (rec.status !== 'reviewing') return; // the answer came too late, it already counts as missed
    const q = mt5.quote(w.symbol), e = q && Date.now() - q.seen < 120000 ? entryFor(sig, q) : null; // the price you can get now, after the review
    Object.assign(rec, { review: verdict, at: Math.floor(Date.now() / 1000) }, e ? { ...e, status: 'open' } : { status: 'missed' });
    save(); broadcast('signals', {});
    if (e) notify(rec);
  }

  async function watchOne(w, now) {
    if (db.list.some(s => s.symbol === w.symbol && s.strategy === w.strategy && (s.status === 'open' || s.status === 'reviewing'))) return; // the test holds one at a time too
    const q = mt5.quote(w.symbol); if (!q) return;
    const sig = freshSignal(await klines(w.symbol, '15m', 1500), w.strategy, now);
    if (sig && q.ts >= (sig.barTime + BAR) * 1000) raise(w, sig).catch(e => { state.problem = e.message; }); // a newer tick proves the candle is finished. Not waited for: other markets keep being watched
  }

  async function track(s, now) {
    const need = Math.min(20000, Math.ceil((now - (s.seenTo || s.at)) / 60) + 5);
    const bars = await klines(s.symbol, '1m', Math.max(30, need));
    const end = follow(s, bars);
    if (end) { Object.assign(s, end, { status: 'closed' }); save(); broadcast('signals', {}); notify(s); }
    else if (bars.length) s.seenTo = bars.at(-1).time;
  }

  async function tick() {
    if (busy) return; busy = true;
    const wrong = [], each = async (sym, job) => { try { await job(); } catch (e) { wrong.push(`${marketOf(sym).label}: ${e.message}`); } }; // one market's trouble stays its own
    try {
      if (!mt5.status().ok) { state.problem = 'MetaTrader 5 is not connected, so nothing is being watched.'; return; }
      retest().catch(e => { state.problem = 'Setup test failed: ' + e.message; });
      const now = Date.now() / 1000;
      for (const s of db.list.filter(x => x.status === 'open')) await each(s.symbol, () => track(s, now));
      for (const s of db.list.filter(x => x.status === 'reviewing' && now - x.at > 300)) { s.status = 'missed'; save(); } // Kairo was closed mid-review, or the review took too long
      for (const w of db.watch) if (mt5.has(w.symbol)) await each(w.symbol, () => watchOne(w, now));
      state.checkedAt = Math.floor(now); state.problem = wrong[0] || '';
    } catch (e) { state.problem = e.message; } finally { busy = false; }
  }
  setTimeout(tick, 8000).unref(); setInterval(tick, 10000).unref();

  const summary = () => {
    const taken = db.list.filter(s => s.status === 'open' || s.status === 'closed');
    return {
      ...state, testedAt: db.testedAt,
      watch: db.watch.map(w => ({ ...w, live: score(taken.filter(s => s.symbol === w.symbol && s.strategy === w.strategy)) })),
      score: { all: score(taken), agreed: score(taken.filter(s => s.review?.verdict === 'take')), doubted: score(taken.filter(s => ['caution', 'skip'].includes(s.review?.verdict))) },
      recent: db.list.slice(-20).reverse(),
    };
  };
  return { summary, tick, label: s => `${marketOf(s.symbol).name} ${s.dir === 1 ? 'BUY' : 'SELL'} (${name(s.strategy)})` };
}
