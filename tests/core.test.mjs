// node --test tests/   (no network, no real account)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as A from '../public/lib/analysis.js';
import { createPaper } from '../paper.mjs';
import { createDesk } from '../desk.mjs';
import { saveSoon, loadJson, flushAll } from '../safe-json.mjs';
import { createBoard, verdict } from '../scoreboard.mjs';
import { createFlow } from '../flow.mjs';

const T = s => Date.parse(s) / 1000, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kairo-t-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const bar = (time, o, h, l, c) => ({ time, open: o, high: h, low: l, close: c, volume: 1 });

test('session times follow summer and winter clocks', () => {
  const w = A.dayTimes(T('2026-12-21T00:00Z')), s = A.dayTimes(T('2026-07-15T00:00Z')), gap = A.dayTimes(T('2026-03-18T00:00Z'));
  assert.equal(w.london[0], T('2026-12-21T08:00Z')); assert.equal(s.london[0], T('2026-07-15T07:00Z'));
  assert.equal(w.cash, T('2026-12-21T14:30Z')); assert.equal(s.cash, T('2026-07-15T13:30Z'));
  assert.equal(gap.cash, T('2026-03-18T13:30Z')); assert.equal(gap.london[0], T('2026-03-18T08:00Z')); // US already on summer time, UK not yet
});
test('previous day on a Monday is Friday, not the Sunday hour', () => {
  const c = []; for (let t = T('2026-12-17T00:00Z'); t < T('2026-12-21T12:00Z'); t += 3600) if (!A.spotClosedAt(t)) { const fri = t >= T('2026-12-17T23:00Z') && t < T('2026-12-18T22:00Z'), sun = t >= T('2026-12-20T00:00Z'); const p = fri ? 200 : sun ? 100 : 50; c.push(bar(t, p, p + 5, p - 5, p)); }
  const k = A.keyLevels(c); assert.equal(k.pdh, 205); assert.equal(k.pdl, 195);
  const crypto = []; for (let t = T('2026-12-18T00:00Z'); t < T('2026-12-21T12:00Z'); t += 3600) { const p = t >= T('2026-12-20T00:00Z') && t < T('2026-12-21T00:00Z') ? 300 : 100; crypto.push(bar(t, p, p + 5, p - 5, p)); }
  assert.equal(A.keyLevels(crypto).pdh, 305); // 24/7 markets keep the UTC day
});
test('New York opening range uses 09:30 New York in winter', () => {
  const c = []; for (let t = T('2026-12-21T12:00Z'); t < T('2026-12-22T00:00Z'); t += 900) { const orb = t >= T('2026-12-21T14:30Z') && t < T('2026-12-21T15:00Z'), after = t >= T('2026-12-21T15:00Z'); const p = orb ? 100 : after ? 110 : 90; c.push(bar(t, p, p + 1, p - 1, p)); }
  const r = A.backtest(c, { strategy: 'ny_orb', rr: 50, spread: 0, all: true }); assert.equal(r.all.length, 1); assert.equal(r.all[0].time, T('2026-12-21T15:00Z')); assert.equal(r.all[0].sl, 99);
});
test('a gap through the stop costs more than 1R', () => {
  const c = [bar(0, 100, 100, 100, 100), bar(60, 80, 81, 79, 80), bar(120, 80, 80, 80, 80)]; const r = A.simulate(c, [{ i: 0, dir: 1, sl: 90 }], { spread: 0, all: true });
  assert.equal(r.all[0].r, -2);
});
test('paper account: spread, limits, stops, targets, separate markets', () => {
  const lastPx = { XAUUSDT: 3600, QQQUSDT: 28000, XAGUSDT: 42 }, state = { symbol: 'XAUUSDT', priceMode: 'perp' };
  const p = createPaper({ state, saveState() {}, broadcast() {}, lastPx, spreadFor: s => ({ XAUUSDT: 0.4, QQQUSDT: 2, XAGUSDT: 0.02 })[s] });
  assert.throws(() => p.open({ side: 'buy', lots: 1, sl: 3590 }), /too high/); // about 10% risk, limit 2%
  const g = p.open({ side: 'buy', lots: 0.1, sl: 3590, tp: 3620 }); assert.equal(g.entry, 3600.2);
  assert.equal(p.summary().openPnl, -4); // the spread, right away: 0.40 x 100 oz x 0.1
  p.onPrice('QQQUSDT', 1); assert.equal(p.summary().positions.length, 1); // another market's price cannot close it
  p.onPrice('XAUUSDT', 3620.1); assert.equal(p.summary().positions.length, 1); // bid is 3619.90: not there yet
  p.onPrice('XAUUSDT', 3620.3); assert.equal(p.summary().history[0].exit, 3620); assert.equal(p.summary().history[0].pnl, 198);
  const n = p.open({ symbol: 'QQQUSDT', side: 'sell', lots: 1, sl: 28050 }); assert.equal(n.entry, 27999);
  p.onPrice('QQQUSDT', 28049.5); assert.equal(p.summary().history[0].reason, 'stop'); assert.equal(p.summary().history[0].exit, 28050.5);
  assert.throws(() => p.open({ symbol: 'XAGUSDT', side: 'buy', lots: 1, sl: 41 }), /too high/); // silver: 1 lot = 5,000 oz, so $5,000
});
test('ideas: no credit for prices before the idea, repeats count once', async () => {
  const at = Math.floor(Date.now() / 300e3) * 300e3 - 3600e3 + 60e3, t0 = Math.floor(at / 300e3) * 300; const dir = tmp();
  const c = [bar(t0, 105, 111, 89, 105)]; // the candle running when the idea was made touches everything: must be ignored
  for (let i = 1; i < 11; i++) c.push(bar(t0 + i * 300, 105, 106, 104, 105)); c[3] = bar(t0 + 900, 105, 105, 99, 101); c[5] = bar(t0 + 1500, 105, 111, 104, 110);
  const idea = x => ({ id: x, at: at + (x === 'b' ? 30e3 : 0), symbol: 'QQQUSDT', entry: 100, stop: 90, targets: [110], verdict: 'wait', bias: 'bullish' });
  fs.writeFileSync(path.join(dir, 'ideas.json'), JSON.stringify([idea('a'), idea('b')]));
  const d = createDesk({ dataDir: dir, klines: async () => c, calendar: async () => [], broadcast() {} }); await d.evaluateIdeas();
  assert.equal(d.ideas()[0].outcome.status, 'target'); assert.equal(d.ideas()[0].outcome.triggeredAt, (t0 + 900) * 1000);
  const r = d.trackRecord(); assert.equal(r.triggered, 1); assert.equal(r.repeats, 1);
});
test('saving survives a damaged file and keeps the last change on exit', async () => {
  const f = path.join(tmp(), 's.json'); let v = { n: 1 }; saveSoon(f, () => v, 5); await sleep(80); v = { n: 2 }; saveSoon(f, () => v, 5); await sleep(80);
  assert.deepEqual(loadJson(f, null), { n: 2 }); fs.writeFileSync(f, '{"n":'); assert.ok([1, 2].includes(loadJson(f, null).n)); // from the backup
  v = { n: 3 }; saveSoon(f, () => v, 60000); flushAll(); assert.deepEqual(loadJson(f, null), { n: 3 });
});
test('every market has a sane contract and spread', () => {
  assert.equal(A.marketOf('BTCUSDT').lot, 1); assert.equal(A.marketOf('XAGUSDT').lot, 5000); assert.equal(A.spreadOf('SOLUSDT', 200), 0.1); assert.equal(A.resolveSym('nasdaq'), 'QQQUSDT');
});
test('countdown to the next open skips the weekend', () => {
  assert.match(A.nextOpen('XAUUSDT', T('2026-12-21T12:30Z')).text, /^US opens in 2h 0m$/);
  assert.equal(A.nextOpen('XAUUSDT', T('2026-12-19T12:00Z')).at, T('2026-12-21T08:00Z'));
});

// ---------- evidence engine ----------
const E = await import('../public/lib/evidence.js');
const walk = (n, seed, drift = 0) => { let s = seed, p = 1000; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; return Array.from({ length: n }, (_, i) => { const o = p; let h = o, l = o; for (let k = 0; k < 6; k++) { p += (r() - 0.5) * 2 + drift; h = Math.max(h, p); l = Math.min(l, p); } return bar(1750000500 + i * 900, o, h, l, p); }); };
const up = (c, k) => { const o = []; for (let i = 0; i + k <= c.length; i += k) { const s = c.slice(i, i + k); o.push(bar(s[0].time, s[0].open, Math.max(...s.map(x => x.high)), Math.min(...s.map(x => x.low)), s.at(-1).close)); } return o; };
test('which came first: up, down, or not known yet', () => {
  const c = [bar(0, 10, 10, 10, 10), bar(1, 10, 11, 10, 11), bar(2, 11, 13, 11, 13), bar(3, 13, 13, 5, 6)];
  assert.equal(E.firstTouch(c, 0, 2, 3), 1); assert.equal(E.firstTouch(c, 2, 2, 1), -1); assert.equal(E.firstTouch(c, 3, 2, 5), null);
});
test('random prices give no edge: the engine must say so', () => { let claims = 0; for (const s of [1, 22, 333, 4444, 55555]) { const o = E.odds(walk(5000, s)); assert.ok(o.cases >= 100 && o.up + o.down + o.neither >= 99); if (o.side !== 'none') claims++; } assert.ok(claims <= 1, claims + ' of 5 random charts were called an edge'); });
test('plan test never looks ahead: changing the future cannot change a finished read', async () => {
  const c = walk(5200, 7, 0.02), d = x => ({ '15m': x, '1h': up(x, 4), '4h': up(x, 16), '1d': up(x, 96) }), a = c.slice(0, 5000), b = [...a, ...walk(200, 99).map((k, i) => ({ ...k, time: a.at(-1).time + (i + 1) * 900 }))];
  assert.deepEqual(E.quickPlan(d(a)), E.quickPlan(Object.fromEntries(Object.entries(d(b)).map(([k, v]) => [k, v.filter(x => x.time + { '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }[k] <= a.at(-1).time + 900)]))));
  const r = await E.planTest({ data: d(c), symbol: 'TEST', spread: 0, days: 20 }); assert.ok(['few', 'works', 'unproven', 'loses'].includes(r.verdict));
});
test('a losing kind of plan is never shown as ready', () => { const c = walk(4000, 5, 0.05), r = E.read({ data: { '15m': c, '1h': up(c, 4), '4h': up(c, 16), '1d': up(c, 96) }, symbol: 'XAUUSDT', conditions: { status: 'ok' }, record: { verdict: 'loses', trades: 50, avgR: -0.2, days: 90 }, oddsNow: null }); assert.equal(r.state, 'wait'); assert.ok(r.headline.length < 60 && r.why.length <= 5); });
test('scoreboard: same results as the backtest, nothing before the start, no doubles, new rules start again', async () => {
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, t0 = T('2026-12-01T00:00Z'), c = []; let p = 3600;
  for (let i = 0; i < 1200; i++) { const o = p, cl = o + (rnd() - 0.5) * 8; c.push(bar(t0 + i * 900, o, Math.max(o, cl) + rnd() * 3, Math.min(o, cl) - rnd() * 3, cl)); p = cl; }
  const sig = []; for (let i = 100; i < 1100; i += 13) { const dir = i % 2 ? 1 : -1; sig.push({ i, dir, sl: c[i].close - dir * (4 + rnd() * 8) }); }
  const book = [{ id: 's', name: 'X', code: 'a', tf: '15m', rr: 2.5, results: { profitFactor: 1.3, trades: 40, avgR: 0.1, curve: [1, -1] } }];
  let clock = (c[99].time + 900) * 1000; const b = createBoard({ dataDir: tmp(), klines: async (s, tf, n) => c.filter(k => k.time * 1000 < clock).slice(-n), playbook: () => book, broadcast() {}, now: () => clock });
  const h = b.view()[0].hash, asSent = x => ({ time: c[x.i].time, dir: x.dir, entry: c[x.i].close, sl: x.sl, flow: 0.2 });
  assert.equal(b.record('s', h, [{ ...asSent(sig[0]), time: c[50].time }]).added, 0); // before it started
  assert.equal(b.record('s', h, [asSent(sig[5])]).added, 0); // from the future
  for (let i = 100; i < 1200; i++) { clock = (c[i].time + 900) * 1000; const s = sig.find(x => x.i === i); if (s) { assert.equal(b.record('s', h, [asSent(s)]).added, 1); assert.equal(b.record('s', h, [asSent(s)]).added, 0); } if (i % 3 === 0 || i > 1195) await b.evaluate(); }
  const test = A.simulate(c, sig, { rr: 2.5, spread: 0.3, all: true }), v = b.view()[0]; assert.ok(test.trades >= 15);
  assert.equal(v.live.n, test.trades); assert.ok(Math.abs(v.live.totalR - test.totalR) < 0.02 * test.trades); assert.equal(v.live.winRate, Math.round(test.winRate));
  book[0] = { ...book[0], code: 'b' }; assert.equal(b.view().length, 1); b.sync(); assert.equal(b.view()[0].live.n, 0); assert.equal(b.record('s', h, [asSent(sig[9])]).added, 0);
});
test('scoreboard verdict needs 30 and is not kind to losers', () => {
  const t = [...Array(60).fill(2.5), ...Array(96).fill(-1)], n = (w, l) => [...Array(w).fill(2.4), ...Array(l).fill(-1.05)];
  assert.equal(verdict(n(20, 9), t).key, 'early'); assert.equal(verdict(n(13, 20), t).key, 'holds'); assert.equal(verdict(n(8, 22), t).key, 'unproven'); assert.equal(verdict(n(3, 30), t).key, 'fails');
});
test('order flow counts every trade once, through a restart and a lost connection', async () => {
  const dir = tmp(), start = Math.floor(Date.now() / 1000) - 1800, all = []; // one trade every 0.5 s for 30 minutes
  for (let i = 0; i < 3600; i++) all.push({ a: 1000 + i, p: String(3600 + (i % 7) * 0.1), q: i % 600 === 599 ? '100' : '1', T: (start + i * 0.5) * 1000, m: i % 3 === 0 });
  const mk = () => createFlow({ dataDir: dir, wanted: () => new Set(['XAUUSDT']), fetchTrades: async (s, q) => all.filter(t => q.fromId != null ? t.a >= q.fromId : t.T >= q.startTime && t.T <= q.endTime).slice(0, 1000) });
  let f = mk(); const fillAll = async () => { for (let i = 0; i < 40; i++) await f.fill(); };
  for (const t of all.slice(1200, 1800)) f.onTrade('XAUUSDT', t); await f.fill(); f.tidy(); flushAll(); // saved in the middle of filling
  f = mk(); f.start('XAUUSDT'); for (const t of all.slice(2000, 2500)) f.onTrade('XAUUSDT', t); for (const t of all.slice(2400, 2500)) f.onTrade('XAUUSDT', t); for (const t of all.slice(2600)) f.onTrade('XAUUSDT', t); await fillAll();
  const sum = m => all.filter(t => t.m === m).reduce((a, t) => a + +t.q, 0), r = f.totals('XAUUSDT', 0, 1e12); assert.equal(f.view('XAUUSDT').gaps.length, 0);
  assert.equal(r.buy, sum(false)); assert.equal(r.sell, sum(true)); assert.equal(f.view('XAUUSDT').big.filter(b => b[3] > 3e5).length, 6);
});
test('small setups need 100 results and a clear profit; time exit after their own limit', async () => {
  const t = [2, -1, -1], n = (w, l) => [...Array(w).fill(1.9), ...Array(l).fill(-1.1)];
  assert.equal(verdict(n(60, 30), t, true).key, 'early'); assert.equal(verdict(n(40, 64), t, true).key, 'unproven'); assert.equal(verdict(n(60, 50), t, true).key, 'holds');
  const t0 = T('2026-12-01T08:00Z'), c = Array.from({ length: 60 }, (_, i) => bar(t0 + i * 300, 100, 101, 99, 100.5)); let clock = (t0 + 300) * 1000;
  const b = createBoard({ dataDir: tmp(), klines: async () => c, playbook: () => [{ id: 'q', name: 'Small', code: 'x', tf: '5m', rr: 2, small: true, hold: 7200, spread: 0.5, symbol: 'QQQUSDT', results: {} }], broadcast() {}, now: () => clock });
  b.record('q', b.view()[0].hash, [{ time: t0, dir: 1, entry: 100.5, sl: 90.5 }]); clock = (t0 + 5 * 3600) * 1000; await b.evaluate(); const r = b.view()[0].rows[0];
  assert.equal(r.status, 'time'); assert.equal(r.exitT, t0 + 7200); assert.equal(r.r, -0.05);
});

test('forex pairs: names, pips, lot value and weekend hours', () => {
  assert.equal(A.resolveSym('eurusd'), 'EURUSD'); assert.equal(A.resolveSym('gbp/jpy'), 'GBPJPY'); assert.equal(A.resolveSym('gold'), 'XAUUSDT');
  assert.equal(A.marketOf('EURUSD').lot, 100000); assert.equal(A.pipOf('USDJPY'), 0.01); assert.equal(A.rp(1.174523), 1.17452);
  assert.equal(Math.round(A.fxLotUsd('USDJPY', 155)), 645); assert.equal(Math.round(A.fxLotUsd('EURGBP', 0.86, { GBPUSD: 1.3 })), 130000);
  const t = s => Date.parse(s) / 1000;
  assert.equal(A.fxClosedAt(t('2026-12-19T12:00:00Z')), true); assert.equal(A.fxClosedAt(t('2026-12-22T22:30:00Z')), false);
});
