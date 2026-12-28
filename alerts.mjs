// Price alerts. Each alert remembers on which side of its price the market was last seen, so a crossing is caught
// even when Kairo was closed, or no prices were arriving, while it happened.
import { saveSoon, loadJson } from './safe-json.mjs';

export const REACHED = { cross: 'reached', above: 'rose above', below: 'fell below' };
const wants = (a, up) => a.cond === 'cross' || (a.cond === 'above') === up;

// One live price. true = the alert fires now; otherwise the side is noted in a.side (1 above, -1 below).
export function step(a, price) {
  const s = Math.sign(price - a.price);
  if (!a.side) { if (s) a.side = s; return false; } // the first look only says where the price is
  if (s === a.side) return false;
  if (wants(a, a.side < 0)) return true;
  if (s) a.side = s;
  return false;
}

// The minutes nobody was watching, from real 1-minute candles. Returns when the price was reached, or null.
export function replay(a, bars, from = 0) {
  if (!a.side) return null;
  for (const k of bars) {
    if (k.time < from || !(a.side < 0 ? k.high >= a.price : k.low <= a.price)) continue;
    if (wants(a, a.side < 0)) return k.time;
    if (a.side < 0 ? k.high > a.price : k.low < a.price) a.side = -a.side;
  }
  return null;
}

// list() = every alert; fire(alert, price, reachedAt|null) tells the user; save() keeps the alerts themselves.
export function createAlerts({ file, list, klines, fire, save, now = Date.now, gap = 120000, wait = 20000 }) {
  const seen = loadJson(file, {}), busy = new Set(); // symbol -> when its price was last looked at
  const active = sym => list().filter(a => a.active && a.symbol === sym);

  async function catchUp(sym, from) {
    let bars = [], t;
    try {
      const count = Math.min(20000, Math.ceil((now() - from) / 60000) + 2);
      bars = await Promise.race([klines(sym, '1m', count), new Promise((_, no) => { t = setTimeout(no, wait, new Error('too slow')); })]);
    } catch {} finally { clearTimeout(t); } // without candles the next live price still shows if it is on the other side
    for (const a of active(sym)) {
      const was = a.side, at = replay(a, bars, Math.ceil(Math.max(from, a.created || 0) / 60000) * 60);
      if (at) fire(a, a.price, at); else if (a.side !== was) save();
    }
  }
  function onPrice(sym, price) {
    if (busy.has(sym)) return; const mine = active(sym), t = now(), last = seen[sym];
    if (!mine.length) { delete seen[sym]; return; }
    if (last && t - last > gap && mine.some(a => a.side)) { busy.add(sym); return catchUp(sym, last).finally(() => { seen[sym] = now(); busy.delete(sym); }); }
    seen[sym] = t; saveSoon(file, () => seen, 30000);
    for (const a of mine) { const was = a.side; if (step(a, price)) fire(a, price, null); else if (a.side !== was) save(); }
  }
  return { onPrice };
}
