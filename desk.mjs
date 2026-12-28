// Kairo trading desk: news, trade/no-trade conditions, idea feed and strategy playbook.
import path from 'node:path';
import { closedAt, rp, atr, marketOf, spreadOf, dayTimes, midnight, nyHour, activeSessions } from './public/lib/analysis.js';
import { saveSoon, loadJson } from './safe-json.mjs';

const TZ = 'Asia/Colombo';
const loc = (t, o = {}) => new Date(t * 1000).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', ...o });

export function createDesk({ dataDir, klines, calendar, broadcast }) {
  const IDEAS = path.join(dataDir, 'ideas.json');
  const PLAYBOOK = path.join(dataDir, 'playbook.json');
  let ideas = loadJson(IDEAS, []);
  let playbook = loadJson(PLAYBOOK, []);
  const saveIdeas = () => saveSoon(IDEAS, () => ideas.slice(-200));
  const savePlaybook = () => saveSoon(PLAYBOOK, () => playbook);

  // ---------- headlines (Google News + FXStreet RSS) ----------
  const newsCaches = {};
  const unx = s => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '').trim();
  function parseRss(xml, source) {
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
      const g = tag => (m[1].match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) || [])[1];
      const title = unx(g('title') || ''); const t = Date.parse(unx(g('pubDate') || '')) || Date.now();
      return { title, link: unx(g('link') || ''), time: Math.floor(t / 1000), source: unx(g('source') || '') || source };
    });
  }
  async function headlines(symbol = 'XAUUSDT') {
    const mk0 = marketOf(symbol), nas = mk0.key === 'NAS', slot = mk0.fx ? symbol : String(nas), newsCache = newsCaches[slot] || { t: 0, v: [] };
    const query = mk0.fx ? `(%22${symbol.slice(0, 3)}%2F${symbol.slice(3)}%22+OR+${symbol}+OR+%22forex%22+${symbol.slice(0, 3)}+${symbol.slice(3)})` : nas ? '(%22nasdaq+100%22+OR+%22nasdaq+futures%22+OR+%22stock+futures%22+OR+%22wall+street%22+nasdaq)' : '(gold+price+OR+XAUUSD+OR+%22gold+futures%22)';
    const BANKS = { USD: 'dollar|fed|fomc|powell|payroll|nfp', EUR: 'euro|ecb|lagarde', GBP: 'pound|sterling|boe|bank of england', JPY: 'yen|boj|bank of japan', AUD: 'aussie|rba', NZD: 'kiwi|rbnz', CAD: 'loonie|bank of canada|oil', CHF: 'franc|snb' };
    const want = mk0.fx ? new RegExp([symbol.slice(0, 3), symbol.slice(3)].map(c => `${c}|${BANKS[c]}`).join('|'), 'i') : nas ? /nasdaq|\btech stocks|stock market|stock futures|s&p|equities|wall street|nvidia|apple|microsoft|earnings|fed|fomc|inflation|cpi|pce|payroll|nfp|yield|powell|rate/i : /gold|xau|fed|fomc|inflation|cpi|pce|payroll|nfp|dollar|usd|yield|powell|rate/i;
    if (Date.now() - newsCache.t < 5 * 60000 && newsCache.v.length) return newsCache.v;
    const ua = { headers: { 'user-agent': 'Mozilla/5.0' } };
    const [g, f] = await Promise.allSettled([
      fetch(`https://news.google.com/rss/search?q=${query}+when:2d&hl=en-US&gl=US&ceid=US:en`, { ...ua, signal: AbortSignal.timeout(8000) }).then(r => r.text()),
      fetch('https://www.fxstreet.com/rss/news', { ...ua, signal: AbortSignal.timeout(8000) }).then(r => r.text()),
    ]);
    let items = [];
    if (g.status === 'fulfilled') items.push(...parseRss(g.value, 'Google News').map(x => ({ ...x, title: x.title.replace(/\s+-\s+[^-]+$/, '') })).filter(x => !nas || want.test(x.title)));
    if (f.status === 'fulfilled') items.push(...parseRss(f.value, 'FXStreet').filter(x => want.test(x.title)));
    const seen = new Set();
    items = items.filter(x => x.title && !seen.has(x.title.toLowerCase().slice(0, 60)) && seen.add(x.title.toLowerCase().slice(0, 60)))
      .sort((a, b) => b.time - a.time).slice(0, 40)
      .map(x => ({ ...x, localTime: loc(x.time, { weekday: 'short' }), ageMin: Math.round((Date.now() / 1000 - x.time) / 60) }));
    if (!items.length && newsCache.v.length) { newsCaches[slot] = { ...newsCache, t: Date.now() - 4 * 60000 }; return newsCache.v; } // both feeds failed: keep what is known, ask again in a minute
    newsCaches[slot] = { t: Date.now(), v: items };
    return items;
  }

  // ---------- conditions: is now a good time to trade gold? ----------
  // Session times follow London and New York clocks. Gold is best at the London open and the New York morning; Nasdaq at the US cash open and its last hour.
  function slotStatus(t, events, mk) {
    const reasons = [], D = dayTimes(midnight(t)), ny = nyHour(t);
    if (mk.hours && closedAt(mk.fx ? mk.key : 'XAUUSDT', t)) return { s: 'closed', reasons: ['Market closed'] };
    const h = (t % 86400) / 3600, dow = new Date(t * 1000).getUTCDay();
    let s = 'ok';
    const hi = events.filter(e => e.impact === 'High' && t >= e.time - 30 * 60 && t <= e.time + 30 * 60);
    const md = events.filter(e => e.impact === 'Medium' && t >= e.time - 10 * 60 && t <= e.time + 15 * 60);
    if (hi.length) { s = 'avoid'; reasons.push(`High-impact news: ${hi.map(e => e.title).join(', ')} (±30 min)`); }
    else if (md.length) { s = 'caution'; reasons.push(`News: ${md.map(e => e.title).join(', ')}`); }
    if (ny >= 16 && ny < 19) { if (s === 'ok') s = 'caution'; reasons.push('Thin near the daily close'); }
    if (mk.hours && dow === 5 && ny >= 14) { s = 'avoid'; reasons.push('Friday close: weekend gap risk'); }
    if (dow === 1 && h < 6) { if (s === 'ok') s = 'caution'; reasons.push('Monday open: thin'); }
    const tokyo = mk.fx && mk.key.endsWith('JPY') && h >= 0 && h < 3;
    const best = tokyo ? true : mk.key === 'NAS' ? (t >= D.cash && t < D.cash + 2.5 * 3600) || (t >= D.cashClose - 3600 && t < D.cashClose) : (t >= D.london[0] && t < D.london[0] + 3 * 3600) || (t >= D.ny[0] + 1800 && t < D.ny[0] + 4 * 3600);
    if (s === 'ok' && !best && t < D.london[0]) { s = 'quiet'; reasons.push('Asia: smaller moves'); }
    if (s === 'ok' && best) s = 'good';
    return { s, reasons, best };
  }
  async function conditions(symbol = 'XAUUSDT') {
    const now = Math.floor(Date.now() / 1000);
    let events = [];
    let newsKnown = true; try { events = (await calendar({ hours: 72, minImpact: 'Medium', currency: marketOf(symbol).fx ? [symbol.slice(0, 3), symbol.slice(3)] : 'USD' })); } catch { newsKnown = false; }
    const mk = marketOf(symbol), cur = slotStatus(now, events, mk);
    const sessions = activeSessions(now);
    // volatility now vs normal (15m ATR vs its 30-day median)
    let vol = null;
    try {
      const c = await klines(symbol, '15m', 2900); const a = atr(c, 14).filter(v => v != null);
      if (a.length) {
        const sorted = [...a].sort((x, y) => x - y); const med = sorted[Math.floor(sorted.length / 2)]; const last = a.at(-1);
        const ratio = med > 0 ? last / med : 1;
        vol = { atr15m: rp(last), normal: rp(med), ratio: +ratio.toFixed(2), state: ratio > 1.5 ? 'high' : ratio < 0.6 ? 'low' : 'normal' };
      }
    } catch {}
    const month = new Date().getUTCMonth(), day = new Date().getUTCDate();
    const notes = []; if (!newsKnown) notes.push('News calendar not reachable: check the news yourself.');
    if (month === 11 && day >= 20 || month === 0 && day <= 2) notes.push('Holiday week: thin and jumpy.');
    if (vol?.state === 'high') notes.push(`Fast market: smaller size.`);
    if (vol?.state === 'low') notes.push('Slow market: breakouts often fail.');
    // timeline: next 24h in 15-min slots
    const start = Math.floor(now / 900) * 900; const slots = [];
    for (let i = 0; i < 96; i++) { const t = start + i * 900; const st = slotStatus(t, events, mk); slots.push({ t, s: st.s, local: loc(t), reasons: st.reasons }); }
    // merge into windows
    const windows = []; for (const sl of slots) { const w = windows.at(-1); if (w && w.s === sl.s && w.why === sl.reasons.join('; ')) w.end = sl.t + 900; else windows.push({ s: sl.s, start: sl.t, end: sl.t + 900, why: sl.reasons.join('; ') }); }
    const next = events.filter(e => e.time > now && e.impact === 'High')[0] || null;
    const status = cur.s === 'good' && vol?.state === 'high' ? 'caution' : cur.s;
    return {
      now, local: loc(now, { weekday: 'short' }), status, reasons: cur.reasons, sessions, volatility: vol, notes,
      newsKnown, nextHighImpact: next && { ...next, inMin: Math.round((next.time - now) / 60) },
      upcoming: events.filter(e => e.time > now - 3600).slice(0, 12),
      windows: windows.map(w => ({ ...w, startLocal: loc(w.start, { weekday: 'short' }), endLocal: loc(w.end) })),
      slots: slots.map(x => x.s),
      advice: status === 'closed' ? 'Plan only.' : status === 'avoid' ? 'Wait for this to pass.' : status === 'caution' ? 'Small size, or wait.' : status === 'quiet' ? 'Mark the range; London usually moves it.' : 'Good liquidity. Best setups only.',
    };
  }

  // ---------- ideas feed ----------
  function addIdea(idea) { const x = { id: 'i' + Date.now().toString(36), at: Date.now(), ...idea }; ideas.push(x); saveIdeas(); broadcast('ideas', ideas.slice(-50)); return x; }
  // ---------- track record: how did each idea actually play out? ----------
  // Replayed on real 5m candles from when the idea was made. Entry = price touching the planned entry.
  // Stop assumed first if stop and target share a candle; $0.30 spread charged; no entry within 24h = not triggered.
  const FINAL = new Set(['target', 'stopped', 'not-triggered', 'timed-out']);
  async function evaluateIdeas() {
    const todo = ideas.filter(x => x.entry != null && x.stop != null && (x.targets || []).length && !(FINAL.has(x.outcome?.status) && (x.outcome.v === 2 || Date.now() - x.at > 5 * 86400e3)));
    if (!todo.length) return false;
    const oldest = Math.min(...todo.map(x => x.at)); const need = Math.min(1500, Math.ceil((Date.now() - oldest) / 300000) + 10);
    const bySym = {};
    for (const s of new Set(todo.map(x => x.symbol || 'XAUUSDT'))) { try { bySym[s] = await klines(s, '5m', Math.max(100, need)); } catch {} }
    let changed = false;
    for (const x of todo) {
      const sym = x.symbol || 'XAUUSDT', c = bySym[sym]; if (!c) continue;
      const entry = +x.entry, stop = +x.stop, tp = +x.targets[0], short = stop > entry, risk = Math.abs(entry - stop); if (!(risk > 0)) continue;
      // only candles that start after the idea: earlier prices must not count
      const bars = c.filter(k => k.time * 1000 >= x.at); let trig = null, out = null;
      for (const k of bars) {
        const t = k.time * 1000;
        if (!trig) {
          if (t - x.at > 24 * 3600e3) { out = { status: 'not-triggered', r: 0, at: t }; break; }
          // a breakout idea may trade past its stop level before the entry: that alone does not cancel it
          if (k.low <= entry && k.high >= entry) trig = t; else continue;
        }
        const hitS = short ? k.high >= stop : k.low <= stop, hitT = short ? k.low <= tp : k.high >= tp;
        const cost = spreadOf(sym, entry) / risk;
        if (hitS) { out = { status: 'stopped', r: +(-1 - cost).toFixed(2), at: t }; break; }
        if (hitT && t !== trig) { out = { // in the entry candle nobody knows which came first: wait for the next one
          status: 'target', r: +(Math.abs(tp - entry) / risk - cost).toFixed(2), at: t }; break; }
        if (t - trig > 48 * 3600e3) { out = { status: 'timed-out', r: +(((short ? entry - k.close : k.close - entry) / risk) - cost).toFixed(2), at: t }; break; }
      }
      const last = bars.at(-1);
      const next = out ? { ...out, triggeredAt: trig } : trig ? { status: 'active', triggeredAt: trig, r: last ? +(((short ? entry - last.close : last.close - entry) / risk)).toFixed(2) : 0 } : { status: 'waiting' };
      next.v = 2;
      if (JSON.stringify(next) !== JSON.stringify(x.outcome)) { const prev = x.outcome?.status; x.outcome = next; changed = true; if (FINAL.has(next.status) && prev !== next.status) broadcast('ideaOutcome', { id: x.id, title: x.title, ...next }); }
    }
    if (changed) { saveIdeas(); broadcast('ideas', ideas.slice(-50)); }
    return changed;
  }
  // Several briefings often repeat one trade. The same market, side and entry area within 12 hours counts once (the first one).
  function distinct(list) {
    const kept = [];
    for (const x of [...list].sort((p, q) => p.at - q.at)) {
      const short = x.stop > x.entry, risk = Math.abs(x.entry - x.stop);
      if (!kept.some(k => (k.symbol || 'XAUUSDT') === (x.symbol || 'XAUUSDT') && (k.stop > k.entry) === short && Math.abs(k.entry - x.entry) <= Math.max(risk, Math.abs(k.entry - k.stop)) * 0.5 && x.at - k.at < 12 * 3600e3)) kept.push(x);
    }
    return kept;
  }
  function trackRecord() {
    const all = ideas.filter(x => ['target', 'stopped', 'timed-out'].includes(x.outcome?.status)), done = distinct(all);
    const wins = done.filter(x => x.outcome.r > 0), net = done.reduce((a, x) => a + x.outcome.r, 0);
    const by = f => { const m = {}; for (const x of done) { const k = f(x); (m[k] ||= { n: 0, r: 0 }); m[k].n++; m[k].r += x.outcome.r; } for (const k in m) m[k].r = +m[k].r.toFixed(2); return m; };
    return {
      ideas: ideas.length, triggered: done.length, repeats: all.length - done.length, active: ideas.filter(x => x.outcome?.status === 'active').length, waiting: ideas.filter(x => x.outcome?.status === 'waiting').length,
      notTriggered: ideas.filter(x => x.outcome?.status === 'not-triggered').length,
      winRate: done.length ? +(wins.length / done.length * 100).toFixed(1) : null, netR: +net.toFixed(2), avgR: done.length ? +(net / done.length).toFixed(2) : null,
      byMarket: by(x => marketOf(x.symbol || 'XAUUSDT').label), byVerdict: by(x => x.verdict || '?'), byBias: by(x => x.bias || '?'), byConfidence: by(x => 'conf ' + (x.confidence ?? '?')),
      recent: ideas.filter(x => x.outcome).slice(-8).map(x => ({ at: new Date(x.at).toISOString(), market: marketOf(x.symbol || 'XAUUSDT').label, title: x.title, verdict: x.verdict, bias: x.bias, confidence: x.confidence, entry: x.entry, stop: x.stop, t1: x.targets?.[0], outcome: x.outcome.status, r: x.outcome.r })),
      note: done.length < 20 ? 'Small sample: do not over-read this yet.' : 'Paper outcomes of planned levels, not real trades.',
    };
  }
  // ---------- playbook ----------
  function saveStrategy(s) {
    const i = playbook.findIndex(p => p.name.toLowerCase() === s.name.toLowerCase());
    const x = { id: i >= 0 ? playbook[i].id : 's' + Date.now().toString(36), added: i >= 0 ? playbook[i].added : Date.now(), updated: Date.now(), ...s };
    if (i >= 0) playbook[i] = x; else playbook.push(x);
    savePlaybook(); broadcast('playbook', playbook); return x;
  }
  function removeStrategy(id) { playbook = playbook.filter(p => p.id !== id); savePlaybook(); broadcast('playbook', playbook); return { ok: true }; }

  return { headlines, conditions, addIdea, evaluateIdeas, trackRecord, ideas: () => ideas.slice(-50), saveStrategy, removeStrategy, playbook: () => playbook };
}
