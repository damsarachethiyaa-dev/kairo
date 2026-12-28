// Talks to mt5_bridge.py: candles and live prices from the MetaTrader 5 terminal that is open on this PC. Read-only.
// If Python, the package or the terminal is missing, everything here says "not available" and Kairo uses its other feeds.
import { spawn } from 'node:child_process';
import path from 'node:path';

export function createMt5({ root, onTick = () => {}, onBar = () => {}, onStatus = () => {} }) {
  // Two copies of the bridge: `live` sends prices and never waits on history; `history` answers candle requests.
  let live = null, hist = null, histReady = false, seq = 0, status = { ok: false, why: 'starting' };
  const waiting = new Map(), quotes = {};
  // Candle requests wait in line here, not inside the bridge. Its clock starts only when a request is sent,
  // charts on screen go ahead of long background history, and nothing already given up on is ever processed.
  const LIMIT = 2, urgent = [], later = [];
  let answered = Date.now();
  function pump() {
    if (status.ok && !histReady) return; // the history copy is still connecting
    while (waiting.size < LIMIT) {
      const job = urgent.shift() || later.shift(); if (!job) return;
      if (!hist || !status.ok) { job.no(new Error('MetaTrader 5 is not connected')); continue; }
      const id = ++seq, sent = Date.now();
      job.t = setTimeout(() => {
        waiting.delete(id); job.no(new Error('MetaTrader 5 timed out'));
        if (answered < sent) hist?.kill(); // nothing at all came back since it was sent: stuck, start a fresh one (prices keep running)
        pump();
      }, job.ms);
      waiting.set(id, job); send(hist, { ...job.req, id });
    }
  }
  const dropAll = why => { for (const j of [...waiting.values(), ...urgent.splice(0), ...later.splice(0)]) { clearTimeout(j.t); j.no(new Error(why)); } waiting.clear(); };
  const setStatus = s => { const was = status.ok; status = s; if (was !== s.ok) { if (!s.ok) for (const k in quotes) delete quotes[k]; onStatus(s); } };
  const send = (to, m) => { try { to?.stdin.write(JSON.stringify(m) + '\n'); } catch {} };
  function line(text, role) {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.id != null) { answered = Date.now(); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); clearTimeout(w.t); m.error ? w.no(new Error(m.error)) : w.yes(m.bars); } pump(); return; }
    if (m.ev === 'status') {
      const { ev, ...s } = m;
      if (role === 'live') { fails.live = 0; setStatus(s); } else { fails.history = 0; histReady = !!s.ok; }
      pump();
    }
    else if (m.ev === 'tick') { const q = { bid: m.bid, ask: m.ask, ts: m.t, seen: Date.now(), o: m.o, h: m.h, l: m.l }; quotes[m.s] = q; onTick(m.s, q); }
    else if (m.ev === 'bar') onBar(m.s, m.tf, m.bars);
    else if (m.ev === 'error') console.error('mt5 bridge:', m.why);
  }
  const fails = { live: 0, history: 0 };
  function start(role) {
    const child = spawn('python', ['-u', path.join(root, 'mt5_bridge.py'), role], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONPATH: path.join(root, 'pylib') } }); // pylib: the MetaTrader5 package lives with Kairo, so every way of starting it finds it
    if (role === 'live') live = child; else hist = child;
    let buf = '', err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i), role); buf = buf.slice(i + 1); } });
    child.stderr.on('data', d => { err = (err + d).slice(-400); });
    child.on('error', e => { err = e.message; });
    child.stdin.on('error', () => {});
    child.on('close', () => {
      if (role === 'live') { live = null; setStatus({ ok: false, why: err.trim().split('\n').at(-1) || 'bridge stopped' }); }
      else { hist = null; histReady = false; dropAll('MetaTrader 5 bridge stopped'); }
      if (++fails[role] <= 3) setTimeout(() => start(role), 5000 * fails[role]); // not installed: give up quietly
    });
  }
  start('live'); start('history');
  process.on('exit', () => { live?.kill(); hist?.kill(); });
  return {
    status: () => status,
    has: sym => !!(status.ok && status.symbols?.[sym]),
    quote: sym => (status.ok ? quotes[sym] || null : null),
    watch: (symbol, tf) => send(live, { op: 'watch', symbol, tf }),
    bars: (symbol, tf, count, end) => new Promise((yes, no) => {
      const job = { req: { op: 'bars', symbol, tf, count, end: end ? +end : undefined }, yes, no, ms: 45000 }; // a first download can take a while
      (count <= 2000 ? urgent : later).push(job); pump();
    }),
  };
}
