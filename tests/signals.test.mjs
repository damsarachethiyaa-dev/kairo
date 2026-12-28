import test from 'node:test';
import assert from 'node:assert/strict';
import { freshSignal, entryFor, follow, score } from '../signals.mjs';
import { signalsFor } from '../public/lib/analysis.js';

// A quiet Asia session, then one London candle closing above its high.
const day = Date.parse('2026-12-21T00:00:00Z') / 1000;
const bar = (i, close, high = close + 1, low = close - 1) => ({ time: day + i * 900, open: close, high, low, close });
const candles = [...Array(32).keys()].map(i => bar(i, 100)).concat(bar(32, 103));
const closeAt = day + 33 * 900;

test('an alert is raised only for the candle that has just closed', () => {
  assert.equal(signalsFor(candles, 'asia_breakout').length, 1);
  const s = freshSignal(candles, 'asia_breakout', closeAt + 20);
  assert.equal(s.dir, 1); assert.equal(s.sl, 99);
  assert.equal(freshSignal(candles, 'asia_breakout', closeAt - 60), null); // still forming
  assert.equal(freshSignal(candles, 'asia_breakout', closeAt + 1200), null); // too old
});
test('entry uses the real ask and refuses a price that has run away', () => {
  const sig = { dir: 1, sl: 99, close: 103 };
  assert.deepEqual(entryFor(sig, { bid: 103, ask: 103.2 }), { entry: 103.2, stop: 99, target: 111.6, spread: 0.2 });
  assert.equal(entryFor(sig, { bid: 106, ask: 106.2 }), null);
  assert.equal(entryFor(sig, { bid: 98, ask: 98.2 }), null);
});
test('the result follows real candles, stop first, shorts closing at the ask', () => {
  const long = { dir: 1, at: 1000, entry: 100, stop: 99, target: 102, spread: 0.2, until: 99999 };
  const m = (time, low, high, close = low) => ({ time, open: (low + high) / 2, high, low, close });
  assert.equal(follow(long, [m(960, 90, 110)]), null); // the entry minute is not counted
  assert.equal(follow(long, [m(1020, 98.5, 103)]).r, -1);
  assert.equal(follow(long, [m(1020, 99.5, 102.5)]).r, 2);
  const short = { dir: -1, at: 1000, entry: 100, stop: 101, target: 98, spread: 0.2, until: 99999 };
  assert.equal(follow(short, [m(1020, 97.9, 100)]), null); // bid touched the target, the ask did not
  assert.equal(follow(short, [m(1020, 99, 100.9)]).outcome, 'loss'); // ask reached the stop
  assert.equal(score([{ r: 2 }, { r: -1 }, { status: 'open' }]).totalR, 1);
});
