import test from 'node:test';
import assert from 'node:assert/strict';
import { fxSessions } from '../public/lib/fxclock.js';
import { judge } from '../setups.mjs';

const at = iso => Object.fromEntries(fxSessions(Date.parse(iso) / 1000).map(s => [s.name, s]));
const utc = t => new Date(t * 1000).toISOString().slice(11, 16);

test('forex sessions follow each city through daylight saving', () => {
  const winter = at('2026-12-22T14:00:00Z'), summer = at('2026-06-23T14:00:00Z'); // both Tuesdays
  assert.equal(winter.London.open, true); assert.equal(winter['New York'].open, true); assert.equal(winter.Tokyo.open, false);
  assert.equal(utc(winter.London.start), '08:00'); assert.equal(utc(summer.London.start), '07:00');
  assert.equal(utc(winter['New York'].start), '13:00'); assert.equal(utc(summer['New York'].start), '12:00');
});
test('at the weekend the next session is after the Sunday open', () => {
  const s = at('2026-12-19T12:00:00Z'); // Saturday
  assert.ok(Object.values(s).every(x => !x.open && x.start > Date.parse('2026-12-20T17:00:00Z') / 1000));
});
test('a setup holds up only when both halves made money', () => {
  const run = (a, b) => judge({ from: 0, to: 100, trades: 80, profitFactor: 1.4, winRate: 45, totalR: 8, avgR: 0.1,
    all: [...Array(40).keys()].map(i => ({ time: i, r: a })).concat([...Array(40).keys()].map(i => ({ time: 60 + i, r: b }))) });
  assert.equal(run(0.2, 0.2).held, true);
  assert.equal(run(0.6, -0.1).held, false);
});
