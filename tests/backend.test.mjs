// Alerts, the paper account's checks, live setups and who may use the server. No network, no real account.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { step, replay, createAlerts } from '../alerts.mjs';
import { allowed, readBody, SHAPES, fileName, whole } from '../guard.mjs';
import { createPaper } from '../paper.mjs';
import { createSignals } from '../signals.mjs';
import { createNotifier } from '../notify.mjs';
import { flushAll } from '../safe-json.mjs';
import { dayIndex } from '../public/lib/analysis.js';

test.after(flushAll); // saves still waiting would keep the test open

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kairo-b-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const al = (cond, price, side) => ({ id: cond + price, symbol: 'XAUUSDT', cond, price, side, active: true, created: 0 });

test('an alert fires once in the right direction, also on an exact touch', () => {
  const a = al('cross', 100); assert.equal(step(a, 99), false); assert.equal(a.side, -1); assert.equal(step(a, 99.9), false); assert.equal(step(a, 100), true);
  const up = al('above', 100); step(up, 101); assert.equal(step(up, 99), false); assert.equal(up.side, -1); assert.equal(step(up, 100.2), true); // falls through first, then rises above
  const dn = al('below', 100); step(dn, 99); assert.equal(step(dn, 101), false); assert.equal(step(dn, 99.5), true);
});
test('candles from the time away show when the price was reached', () => {
  const bars = [[60, 98, 97], [120, 101, 97], [180, 99, 98]].map(([time, high, low]) => ({ time, high, low }));
  assert.equal(replay(al('cross', 100, -1), bars), 120); assert.equal(replay(al('below', 100, -1), bars), 180); // up at 120, back under at 180
  assert.equal(replay(al('cross', 100, -1), bars, 180), null); assert.equal(replay(al('cross', 102, -1), bars), null); assert.equal(replay(al('cross', 100), bars), null);
});
test('an alert reached while Kairo was closed is reported after the restart, with its time', async () => {
  const file = path.join(tmp(), 'seen.json'), fired = [], list = [{ ...al('cross', 100), created: 1 }]; let clock = 1e12, saves = 0;
  const bars = () => { const m = Math.floor(clock / 60000) * 60; return [{ time: m - 1200, high: 99, low: 98 }, { time: m - 600, high: 100.5, low: 99 }, { time: m, high: 99.2, low: 98.8 }]; };
  const mk = () => createAlerts({ file, list: () => list, klines: async () => bars(), fire: (a, p, at) => { a.active = false; fired.push([a.id, p, at]); }, save: () => saves++, now: () => clock });
  mk().onPrice('XAUUSDT', 99); assert.equal(list[0].side, -1); assert.equal(saves, 1); fs.writeFileSync(file, JSON.stringify({ XAUUSDT: clock })); // closed here
  clock += 3600e3; const again = mk(); await again.onPrice('XAUUSDT', 99.1); // it went to 100.5 and came back
  assert.deepEqual(fired, [['cross100', 100, Math.floor(clock / 60000) * 60 - 600]]); again.onPrice('XAUUSDT', 101); assert.equal(fired.length, 1);
});
test('without candles the first live price on the other side still fires', async () => {
  const file = path.join(tmp(), 'seen.json'), fired = [], list = [al('above', 100, -1)]; let clock = 1e12; fs.writeFileSync(file, JSON.stringify({ XAUUSDT: clock - 3600e3 }));
  const a = createAlerts({ file, list: () => list, klines: async () => { throw new Error('no feed'); }, fire: (x, p, at) => { x.active = false; fired.push([p, at]); }, save() {}, now: () => clock });
  await a.onPrice('XAUUSDT', 104); assert.equal(fired.length, 0); a.onPrice('XAUUSDT', 104.1); assert.deepEqual(fired, [[104.1, null]]);
});

test('only this app and tools on this PC may use the server', () => {
  const ok = (h, api) => allowed({ host: 'localhost:4380', ...h }, 4380, api);
  assert.ok(ok({})); assert.ok(ok({ origin: 'http://localhost:4380', 'sec-fetch-site': 'same-origin' })); assert.ok(allowed({ host: '127.0.0.1:4380' }, 4380)); assert.ok(ok({ 'sec-fetch-site': 'none' }));
  assert.ok(!allowed({ host: 'evil.com' }, 4380)); assert.ok(!allowed({ host: 'evil.com:4380' }, 4380)); assert.ok(!ok({ origin: 'https://evil.com' })); assert.ok(!ok({ origin: 'http://localhost:3000' })); assert.ok(!ok({ origin: 'null' }));
  assert.ok(!ok({ 'sec-fetch-site': 'cross-site' })); assert.ok(!ok({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })); assert.ok(ok({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }, false));
});
test('request bodies: letters split between pieces, nonsense and too much', async () => {
  const send = (parts, max) => { const s = new PassThrough(), r = readBody(s, max); for (const p of parts) s.write(p); s.end(); return r; };
  const b = Buffer.from(JSON.stringify({ text: 'රන් — €' })); assert.deepEqual(await send([b.subarray(0, 11), b.subarray(11)]), { text: 'රන් — €' });
  assert.deepEqual(await send([]), {}); await assert.rejects(send(['{oops']), { status: 400 }); await assert.rejects(send(['5']), { status: 400 }); await assert.rejects(send(['x'.repeat(50)], 20), { status: 413 });
});
test('saved settings keep their shape and names stay inside their folder', () => {
  assert.ok(SHAPES.symbol('XAUUSDT')); assert.ok(!SHAPES.symbol(5)); assert.ok(!SHAPES.symbol('../x')); assert.ok(SHAPES.tf('15m')); assert.ok(!SHAPES.tf('')); assert.ok(!SHAPES.drawings({ EURUSD: 5 })); assert.ok(!SHAPES.watchlist(['EURUSD', null]));
  assert.equal(fileName('../../state', 'x'), 'state'); assert.equal(fileName('', 'chart'), 'chart'); assert.equal(whole('abc', 1000, 1, 20000), 1000); assert.equal(whole('99999', 1000, 1, 20000), 20000); assert.equal(whole(null, undefined, 1, 5), undefined);
});

const account = (over = {}) => {
  const state = { symbol: 'EURUSD', priceMode: 'perp' }, lastPx = { EURUSD: 1.1 }, sent = [];
  return { state, lastPx, sent, p: createPaper({ state, saveState() {}, broadcast: (e, d) => sent.push([e, d]), lastPx, spreadFor: () => 0.0002, ...over }) };
};
test('paper account refuses wrong numbers instead of keeping them', () => {
  const { p } = account(), pos = p.open({ side: 'buy', lots: 0.1, sl: 1.095, tp: 1.11 }); // in at 1.1001, out at 1.0999
  for (const bad of [{ sl: 'abc' }, { sl: NaN }, { tp: -1 }, { sl: 1.1 }]) assert.throws(() => p.modify(pos.id, bad)); // 1.1 is above the price a buy closes at: it would stop out at once
  assert.equal(p.summary().positions[0].sl, 1.095); assert.equal(p.modify(pos.id, { sl: '1.099' }).sl, 1.099);
  for (const bad of [{ maxRiskPct: 'x' }, { maxRiskPct: -1 }, { maxPositions: 0 }]) assert.throws(() => p.settings(bad)); assert.equal(p.settings({ maxRiskPct: '1.5' }).maxRiskPct, 1.5);
});
test('paper account never fills at an old price', () => {
  let live = true; const { p } = account({ live: () => live }), pos = p.open({ side: 'buy', lots: 0.1, sl: 1.095 }); live = false;
  assert.throws(() => p.open({ side: 'buy', lots: 0.1, sl: 1.095 }), /No live price/); assert.throws(() => p.close(pos.id), /No live price/);
  const q = p.propose({ kind: 'close', positionId: pos.id }); assert.equal(p.decide(q.id, true).status, 'failed'); assert.equal(p.summary().positions.length, 1); live = true; p.close(pos.id); assert.equal(p.summary().positions.length, 0);
});
test('a proposal keeps the pair\'s own decimals and goes out of date', () => {
  const { p, state } = account(), q = p.propose({ kind: 'open', side: 'buy', lots: 0.1, sl: 1.095, tp: 1.11 }); assert.equal(q.priceAtProposal, 1.1);
  const r = account({}); r.lastPx.EURUSD = 1.07123; assert.equal(r.p.propose({ kind: 'open', side: 'buy', lots: 0.1, sl: 1.06 }).priceAtProposal, 1.07123);
  state.paper.proposals[0].created -= 13 * 3600e3; assert.equal(p.summary().proposals.length, 0); assert.throws(() => p.decide(q.id, true), /out of date/);
});

test('live setups: one broken market or a slow review never holds up the others', async () => {
  const now = Math.floor(Date.now() / 900e3) * 900, bars = Array.from({ length: 400 }, (_, i) => ({ time: now - (400 - i) * 900, open: 1, high: 1, low: 1, close: 1, volume: 1 })), dir = tmp(), asked = [], told = [];
  fs.writeFileSync(path.join(dir, 'signals.json'), JSON.stringify({ watch: [], testedAt: 4e9, list: [{ id: 'a', symbol: 'EURUSD', strategy: 'x', dir: 1, entry: 1, stop: 0.9, target: 1.2, at: now, status: 'open' }, { id: 'b', symbol: 'GBPUSD', strategy: 'x', dir: 1, entry: 1, stop: 0.9, target: 0.99, at: now - 7200, until: now + 9e5, spread: 0, status: 'open' }] }));
  const s = createSignals({ dataDir: dir, mt5: { status: () => ({ ok: true }), has: () => true, quote: () => null }, klines: async sym => { asked.push(sym); if (sym === 'EURUSD') throw new Error('no candles'); return bars.map((k, i) => ({ ...k, time: now - 7200 + i * 60 })); }, review: () => new Promise(() => {}), facts: async () => ({}), notify: x => told.push(x.id), broadcast() {}, testSetups: async () => ({}), name: k => k });
  await s.tick(); assert.deepEqual(asked, ['EURUSD', 'GBPUSD']); assert.deepEqual(told, ['b']); assert.match(s.summary().problem, /EURUSD.*no candles/);
});
test('reading the alert list again changes nothing and tells nobody', () => {
  const sent = [], h = createNotifier({ dataDir: tmp(), state: {}, saveState() {}, broadcast: (e, d) => sent.push(e) }); h.notify({ kind: 'alert', title: 'x', key: 'k1' }); assert.deepEqual(h.keys(), ['k1']);
  sent.length = 0; h.markRead(); h.markRead(); h.markRead(); assert.deepEqual(sent, ['notifyRead']); assert.equal(h.notify({ kind: 'alert', title: 'x', key: 'k1' }), null);
});
test('today starts when the market really opens again', () => {
  const at = s => Date.parse(s) / 1000, bar = s => ({ time: at(s), open: 1, high: 1, low: 1, close: 1, volume: 1 }); // gold rests from 22:00 to 23:00 UTC in winter
  const gold = ['19:00', '20:00', '21:00', '23:00'].map(h => bar('2026-12-22T' + h + ':00Z')).concat(bar('2026-12-23T00:00:00Z')), d = dayIndex(gold);
  assert.notEqual(d(at('2026-12-22T21:59:00Z')), d(at('2026-12-22T23:00:00Z'))); assert.equal(d(at('2026-12-22T23:00:00Z')), d(at('2026-12-23T12:00:00Z')));
  const coin = Array.from({ length: 30 }, (_, i) => ({ ...bar('2026-12-22T00:00:00Z'), time: at('2026-12-22T00:00:00Z') + i * 3600 })), c = dayIndex(coin); assert.notEqual(c(at('2026-12-22T23:59:00Z')), c(at('2026-12-23T00:00:00Z')));
});
