// The four forex sessions, each in its own city's hours, so daylight saving moves them by itself.
import { fxClosedAt } from './analysis.js';

export const FX_SESSIONS = [['Sydney', 'Australia/Sydney', 7, 16], ['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
const fmts = {};
function offsetSec(zone, t) { // seconds the city is ahead of UTC at time t
  const f = fmts[zone] ||= new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t * 1000)).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - Math.floor(t);
}
// For every session: is it open now, and the start and end (unix seconds) of the current or next one.
export function fxSessions(now = Date.now() / 1000) {
  return FX_SESSIONS.map(([name, zone, from, to]) => {
    const off = offsetSec(zone, now), day = Math.floor((now + off) / 86400) * 86400;
    for (let i = -1; i < 6; i++) {
      const start = day + i * 86400 + from * 3600 - off, end = start + (to - from) * 3600;
      if (end <= now || fxClosedAt(start + 3600)) continue;
      return { name, start, end, open: now >= start };
    }
    return { name, open: false, start: null, end: null };
  });
}
