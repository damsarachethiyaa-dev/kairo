// Live scoreboard: writes down every signal of a tested strategy as it happens, then how it ended.
// No money, no orders. The rules are exactly those of the backtest (analysis.js simulate): entry at the signal candle's close,
// one trade at a time, stop first if stop and target share a candle, out after 24 hours, spread charged.
// If the strategy's code changes, its scoreboard starts again: old results say nothing about new rules.
import path from 'node:path';
import crypto from 'node:crypto';
import { saveSoon, loadJson } from './safe-json.mjs';
import { TF_SEC, spreadOf } from './public/lib/analysis.js';

export const NEED = 30; // finished signals before any verdict
const DONE = new Set(['win', 'loss', 'time']);
const hashOf = p => crypto.createHash('sha1').update(`${p.code}|${p.tf || '15m'}|${p.rr || 2}`).digest('hex').slice(0, 12);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
export const tracked = p => !!p.code && !!p.small || !!p.code && !/^\[check\]/i.test(p.name) && (p.results?.profitFactor ?? 0) >= 1.15 && (p.results?.trades ?? 0) >= 30;

// Decided before the first result came in, so it cannot be bent afterwards.
// Small setups were NOT proven by their test, so they need more results and a clear profit before "holding up".
export const NEED_SMALL = 100;
export function verdict(live, test, small = false) {
  const need = small ? NEED_SMALL : NEED;
  if (live.length < need) return { key: 'early', text: `Too early to judge: ${live.length} of ${need} finished` };
  const m = mean(live), t = mean(test), sd = Math.sqrt(mean(test.map(v => (v - t) ** 2))), low = t - 1.64 * sd / Math.sqrt(live.length);
  if (m < low) return { key: 'fails', text: 'Clearly worse than the test: stop trusting it' };
  if (m <= 0) return { key: 'unproven', text: 'Losing so far, but still within normal luck: not proven' };
  if (small && m / (Math.sqrt(mean(live.map(v => (v - m) ** 2))) / Math.sqrt(live.length)) < 1.65) return { key: 'unproven', text: 'Small profit so far, could still be luck: not proven' };
  return { key: 'holds', text: 'Holding up: live results fit the test' };
}

export function createBoard({ dataDir, klines, playbook, broadcast, now = Date.now }) {
  const FILE = path.join(dataDir, 'scoreboard.json');
  const S = { runs: {}, old: [], ...loadJson(FILE, {}) };
  const save = () => saveSoon(FILE, () => S);
  const symOf = p => p.symbol || 'XAUUSDT';

  function sync() {
    let ch = false;
    for (const p of playbook()) {
      const h = hashOf(p), run = S.runs[p.id];
      if (run && run.hash !== h) { if (run.rows.length) S.old.push({ ...run, ended: now() }); delete S.runs[p.id]; ch = true; }
      if (!S.runs[p.id] && tracked(p)) { S.runs[p.id] = { hash: h, name: p.name, tf: p.tf || '15m', rr: p.rr || 2, symbol: symOf(p), small: !!p.small, hold: p.hold || 86400, spread: p.spread ?? null, since: now(), checked: now(), rows: [] }; ch = true; }
    }
    if (ch) save();
    return ch;
  }

  // signals: [{ time, dir, entry, sl, tp?, flow? }] with time = the candle's opening time. `hash` proves which rules made them.
  function record(id, hash, signals) {
    sync(); const run = S.runs[id]; if (!run || run.hash !== hash) return { added: 0 };
    const span = TF_SEC[run.tf], t = now() / 1000; let added = 0;
    for (const s of signals || []) {
      const dir = s.dir === -1 ? -1 : 1, close = +s.time + span;
      if (![s.time, s.entry, s.sl].every(v => Number.isFinite(+v)) || close * 1000 < run.since || close > t + 5 || run.rows.some(r => r.t === +s.time)) continue;
      const entry = +s.entry, sl = +s.sl, risk = Math.abs(entry - sl); if (!(risk > 0) || (dir === 1 ? sl >= entry : sl <= entry)) continue;
      const tp = Number.isFinite(s.tp) && (dir === 1 ? s.tp > entry : s.tp < entry) ? s.tp : entry + dir * run.rr * risk;
      run.rows.push({ t: +s.time, at: now(), late: t - close > 300, dir, entry, sl, tp, flow: Number.isFinite(s.flow) ? +s.flow.toFixed(3) : null, status: 'open', r: null }); added++;
    }
    run.checked = now(); run.rows.sort((a, b) => a.t - b.t); save();
    if (added) broadcast('board', view());
    return { added };
  }

  async function evaluate() {
    let ch = sync();
    for (const run of Object.values(S.runs)) {
      const open = run.rows.filter(r => r.status === 'open'); if (!open.length) continue;
      const span = TF_SEC[run.tf], t = now() / 1000, need = Math.min(5000, Math.ceil((t - open[0].t) / span) + 10);
      let c; try { c = (await klines(run.symbol, run.tf, Math.max(50, need))).filter(k => k.time + span <= t); } catch { continue; } // closed candles only, as in the test
      for (const row of open) {
        const prev = run.rows.filter(r => r.t < row.t && r.status !== 'skipped').at(-1);
        if (prev && (prev.status === 'open' || prev.exitT >= row.t)) { if (prev.status !== 'open') { row.status = 'skipped'; ch = true; } continue; } // the test holds one trade at a time
        const i = c.findIndex(k => k.time === row.t); if (i < 0) continue;
        const adj = c[i].close - row.entry, sl = row.sl + adj, tp = row.tp + adj, entry = c[i].close; // history moves a little with the spot match: compare on one scale
        const risk = Math.abs(entry - sl), cost = run.spread ?? spreadOf(run.symbol, entry), end = row.t + (run.hold || 86400); let exit = null;
        for (let j = i + 1; j < c.length; j++) {
          const k = c[j];
          if (row.dir === 1 ? k.low <= sl : k.high >= sl) { exit = row.dir === 1 ? Math.min(sl, k.open) : Math.max(sl, k.open); row.status = 'loss'; }
          else if (row.dir === 1 ? k.high >= tp : k.low <= tp) { exit = tp; row.status = 'win'; }
          else if (k.time >= end) { exit = k.close; row.status = 'time'; }
          if (exit != null) { row.exitT = k.time; break; }
        }
        const r = +((row.dir * ((exit ?? c.at(-1).close) - entry) - cost) / risk).toFixed(2);
        if (exit != null || r !== row.r) { row.r = r; ch = true; }
      }
    }
    if (ch) { save(); broadcast('board', view()); }
    return ch;
  }

  function view() {
    const book = new Map(playbook().map(p => [p.id, p]));
    return Object.entries(S.runs).filter(([id]) => book.has(id)).map(([id, run]) => {
      const res = book.get(id).results || {}, done = run.rows.filter(r => DONE.has(r.status)), rs = done.map(r => r.r);
      const part = f => { const a = done.filter(f).map(r => r.r); return { n: a.length, avgR: a.length ? +mean(a).toFixed(2) : null }; };
      const weeks = (res.to - res.from) / (7 * 86400);
      return {
        id, hash: run.hash, name: run.name, tf: run.tf, rr: run.rr, symbol: run.symbol, small: !!run.small, hold: run.hold || 86400, since: run.since, checked: run.checked, need: run.small ? NEED_SMALL : NEED,
        live: { n: done.length, winRate: rs.length ? +(rs.filter(r => r > 0).length / rs.length * 100).toFixed(0) : null, avgR: rs.length ? +mean(rs).toFixed(2) : null, totalR: +rs.reduce((a, b) => a + b, 0).toFixed(2) },
        test: { n: res.trades ?? 0, winRate: res.winRate != null ? Math.round(res.winRate) : null, avgR: res.avgR != null ? +(+res.avgR).toFixed(2) : null, perWeek: weeks > 0 ? +(res.trades / weeks).toFixed(1) : null },
        verdict: verdict(rs, res.curve?.length ? res.curve : [res.avgR || 0], !!run.small),
        // does order flow help? Same trades, split by whether buyers or sellers led the signal candle
        flow: { withIt: part(r => r.flow != null && r.flow * r.dir > 0), against: part(r => r.flow != null && r.flow * r.dir < 0) },
        rows: run.rows.slice(-30),
      };
    });
  }
  sync();
  return { record, evaluate, view, sync };
}
