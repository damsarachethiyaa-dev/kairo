// Kairo notification hub + market monitors.
// Every alert goes through notify(): stored, pushed to the app, and shown as a Windows notification.
import path from 'node:path';
import { atr, sessions, marketOf, dayTimes, midnight, NAS, rp } from './public/lib/analysis.js';
import { saveSoon, loadJson } from './safe-json.mjs';

export const KINDS = {
  window: 'Trade / hold windows',
  news: 'News countdown',
  setup: 'Setup zones & invalidations',
  signal: 'Playbook signals',
  move: 'Big moves & session breaks',
  idea: 'New briefings',
  alert: 'Price alerts & watches',
  trade: 'Paper fills & proposals',
};

export function createNotifier({ dataDir, state, saveState, broadcast }) {
  const FILE = path.join(dataDir, 'notifications.json');
  let list = loadJson(FILE, []);
  state.notify ||= { kinds: Object.fromEntries(Object.keys(KINDS).map(k => [k, true])), sound: true, quiet: { on: false, from: '00:00', to: '07:00' }, native: true };
  const prefs = state.notify;
  let native = null; // set by the Electron main process
  const hooks = [];
  const save = () => { if (list.length > 400) list = list.slice(-300); saveSoon(FILE, () => list.slice(-300)); };
  const inQuiet = () => {
    if (!prefs.quiet?.on) return false;
    const now = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' });
    const { from, to } = prefs.quiet; return from <= to ? now >= from && now < to : now >= from || now < to;
  };
  const recent = new Map(list.filter(x => x.key).map(x => [x.key, x.at])); // dedupe identical alerts for 20 min (also after a restart)
  function notify(n) {
    const key = n.key || n.kind + ':' + n.title;
    if (recent.has(key) && Date.now() - recent.get(key) < (n.dedupeMs ?? 20 * 60000)) return null;
    recent.set(key, Date.now()); if (recent.size > 600) for (const [k, t] of recent) if (Date.now() - t > 24 * 3600e3) recent.delete(k);
    const item = { id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: Date.now(), read: false, level: 'info', ...n };
    delete item.dedupeMs;
    list.push(item); save();
    broadcast('notify', item);
    for (const h of hooks) { try { h(item); } catch {} }
    const enabled = prefs.kinds[item.kind] !== false;
    if (enabled && prefs.native && native && !((inQuiet() || prefs.snooze > Date.now()) && item.level !== 'urgent')) { try { native(item); } catch {} }
    return item;
  }
  return {
    notify, KINDS,
    list: () => list.slice(-100).reverse(), keys: () => list.map(x => x.key).filter(Boolean),
    markRead(id) { let n = 0; for (const x of list) if (!x.read && (!id || x.id === id)) { x.read = true; n++; } if (n) { save(); broadcast('notifyRead', { id: id || null }); } return { ok: true }; }, // nothing new to mark: nothing to tell
    clear() { list = []; save(); broadcast('notifyRead', { id: null, cleared: true }); return { ok: true }; },
    prefs: () => prefs,
    setPrefs(p) { if (p.kinds) Object.assign(prefs.kinds, p.kinds); for (const k of ['sound', 'native']) if (k in p) prefs[k] = !!p[k]; if (p.snooze != null) prefs.snooze = +p.snooze; if (p.quiet) prefs.quiet = { ...prefs.quiet, ...p.quiet }; saveState(); broadcast('notifyPrefs', prefs); return prefs; },
    setNative(fn) { native = fn; },
    onNotify(fn) { hooks.push(fn); },
    enabled: kind => prefs.kinds[kind] !== false,
  };
}

// ---------- monitors: run every minute on real data, no AI cost ----------
export function startMonitors({ hub, desk, klines, calendar, lastPx, state }) {
  const N = (n) => hub.enabled(n.kind) && hub.notify(n);
  const LABEL = { good: 'Prime window open', ok: 'Tradable window', quiet: 'Quiet session', caution: 'Caution window', avoid: 'HOLD: stay out', closed: 'Market closed' };
  let lastStatus = null;
  const fired = new Set(hub.keys()); // remember across restarts what was already announced
  async function tick() {
    const now = Math.floor(Date.now() / 1000);
    // 1) trade / hold windows
    try {
      const c = await desk.conditions(state.symbol);
      if (lastStatus && c.status !== lastStatus) {
        const next = c.windows.find(w => w.s !== c.status && w.start > now);
        const until = next ? ` until ${next.startLocal}` : '';
        const urgent = c.status === 'avoid';
        N({ kind: 'window', level: urgent ? 'urgent' : c.status === 'good' ? 'good' : 'info', title: LABEL[c.status] + until,
          body: `${c.advice}${c.reasons.length ? ' · ' + c.reasons.join('; ') : ''}`, key: 'win:' + c.status + ':' + now });
      }
      if (c.status === 'closed' && lastStatus && lastStatus !== 'closed') {/* covered above */}
      lastStatus = c.status;
    } catch {}
    // 2) news countdown (60 and 15 min before high-impact USD)
    try {
      for (const e of await calendar({ hours: 2, minImpact: 'High' })) {
        const mins = Math.round((e.time - now) / 60);
        for (const at of [60, 15]) {
          const k = `news:${e.time}:${e.title}:${at}`;
          if (mins <= at && mins > at - 2 && !fired.has(k)) { fired.add(k); N({ kind: 'news', level: at === 15 ? 'urgent' : 'warn', title: `${e.title} in ${at} min`, body: `${at === 15 ? 'No new entries until it settles.' : 'Spreads widen and price can spike both ways.'} Forecast ${e.forecast || '—'}, previous ${e.previous || '—'}.`, key: k }); }
        }
        const k0 = `news:${e.time}:${e.title}:now`;
        if (mins <= 0 && mins > -3 && !fired.has(k0)) { fired.add(k0); N({ kind: 'news', level: 'urgent', title: `${e.title} is out now`, body: 'Let the first spike settle: 15–30 minutes.', key: k0 }); }
      }
    } catch {}
    // 3) price vs latest ideas: zone reached / invalidated / target hit
    try {
      const seen = new Set();
      for (const x of [...desk.ideas()].reverse().slice(0, 8)) {
        const same = (x.symbol || 'XAUUSDT') + (x.stop > x.entry ? 's' : 'l'); if (seen.has(same)) continue; seen.add(same); // only the newest plan per market and side
        const px = lastPx[x.symbol || 'XAUUSDT']; if (px == null) continue; // each idea is checked against its own market
        if (Date.now() - x.at > 24 * 3600e3 || x.entry == null) continue;
        const bearish = x.stop != null ? x.stop > x.entry : x.bias === 'bearish';
        const near = Math.abs(px - x.entry) <= Math.max(x.entry * 0.0003, Math.abs((x.stop ?? x.entry) - x.entry) * 0.25);
        const k1 = 'zone:' + x.id, k2 = 'inval:' + x.id, k3 = 'tp:' + x.id;
        if (near && !fired.has(k1)) { fired.add(k1); N({ kind: 'setup', level: 'good', title: `${marketOf(x.symbol || 'XAUUSDT').name} at ${x.entry}: check the setup`, body: x.title || 'Wait for your trigger.', key: k1, data: { ideaId: x.id, symbol: x.symbol || 'XAUUSDT', price: x.entry } }); }
        const entered = fired.has(k1) || x.outcome?.status === 'active'; // the stop only matters once the entry was reached
        if (entered && x.stop != null && (bearish ? px >= x.stop : px <= x.stop) && !fired.has(k2)) { fired.add(k2); N({ kind: 'setup', level: 'warn', title: `${marketOf(x.symbol || 'XAUUSDT').name}: idea stopped at ${x.stop}`, body: x.title || '', key: k2, data: { symbol: x.symbol || 'XAUUSDT', price: x.stop } }); }
        const t1 = (x.targets || [])[0];
        if (t1 != null && fired.has(k1) && (bearish ? px <= t1 : px >= t1) && !fired.has(k3)) { fired.add(k3); N({ kind: 'setup', level: 'good', title: `${marketOf(x.symbol || 'XAUUSDT').name}: idea reached ${t1}`, body: x.title || '', key: k3, data: { symbol: x.symbol || 'XAUUSDT', price: t1 } }); }
      }
    } catch {}
    // 4) big moves (15m range > 2x normal ATR) and London breaking the Asia range: gold, Nasdaq and the open chart
    for (const sym of new Set([...['XAUUSDT', NAS].filter(s => (state.watchlist || []).includes(s)), state.symbol])) try {
      const c = await klines(sym, '15m', 400), valid = atr(c, 14).filter(v => v != null), last = c.at(-1), mk = marketOf(sym); if (!last || now - last.time > 1800) continue;
      const med = valid.length ? [...valid].sort((p, q) => p - q)[Math.floor(valid.length / 2)] : null, range = last.high - last.low, up = last.close >= last.open;
      const kb = 'move:' + sym + last.time;
      if (med && range > med * 2 && !fired.has(kb)) { fired.add(kb); N({ kind: 'move', level: 'warn', title: `${mk.name} ${up ? 'up' : 'down'} ${rp(Math.abs(last.close - last.open))} in 15 min`, body: `${(range / med).toFixed(1)}× a normal candle. Don't chase it.`, key: kb, data: { symbol: sym, price: last.close } }); }
      const today = midnight(now), D = dayTimes(today), asia = sessions(c, 900).find(s => s.name === 'Asia' && s.start === today), done = c.filter(k => k.time + 900 <= now).at(-1); // closed candles only
      if (asia && done && done.time >= D.london[0] && now < D.london[1]) for (const [side, lvl, cond] of [['above', asia.high, done.close > asia.high], ['below', asia.low, done.close < asia.low]]) {
        const k = `asia:${sym}:${today / 86400}:${side}`;
        if (cond && !fired.has(k)) { fired.add(k); N({ kind: 'move', level: 'info', title: `${mk.name}: London broke ${side} the Asia range`, body: `15m closed at ${rp(done.close)}, past ${rp(lvl)}. Watch for a fake-out.`, key: k, data: { symbol: sym, price: lvl } }); }
      }
    } catch {}
    if (fired.size > 2000) for (const k of [...fired].slice(0, 1000)) fired.delete(k);
  }
  setTimeout(tick, 15000); setInterval(tick, 60000);
  return { tick };
}
