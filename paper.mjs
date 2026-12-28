// Kairo paper trading: a simulated account that fills at the live (spot-matched) price.
// No real money, no broker. Gold: 1 lot = 100 oz ($1 move = $100). Nasdaq: 1 lot = $1 per point.
import { closedAt, fxLotUsd, rp, marketOf } from './public/lib/analysis.js';

const STALE = 12 * 3600e3; // an order idea older than this is about another market

// live(sym) = prices are arriving right now; without that nothing is opened or closed by hand
export function createPaper({ state, saveState, broadcast, lastPx, log, spreadFor = () => 0, live = () => true }) {
  state.paper ||= { balance: 10000, start: 10000, positions: [], history: [], proposals: [], settings: { maxRiskPct: 2, maxPositions: 3, ozPerLot: 100 } };
  const P = state.paper;
  const lotUsd = sym => (marketOf(sym).fx ? fxLotUsd(sym, lastPx[sym], lastPx) : marketOf(sym).key === 'XAU' ? P.settings.ozPerLot || 100 : marketOf(sym).lot); // $ per 1.00 move per lot
  // Like a broker: buy at the ask, sell at the bid. Prices here are mid prices, so each side pays half the spread.
  const fillPx = (sym, side, px) => px + side * (spreadFor(sym) || 0) / 2; // side 1 = buying, -1 = selling
  const outPx = (pos, px) => fillPx(pos.symbol, -dir(pos.side), px);
  const r2 = v => Math.round(v * 100) / 100, r4 = v => rp(v);
  const id = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const isClosed = sym => marketOf(sym).hours && state.priceMode !== 'perp' && closedAt(sym, Date.now() / 1000);
  const dir = s => (s === 'buy' || s === 'long' ? 1 : -1);
  const pnl = (pos, px) => (px - pos.entry) * dir(pos.side) * pos.lots * lotUsd(pos.symbol);

  const num = (v, what) => { const n = +v; if (!(Number.isFinite(n) && n > 0)) throw new Error(`${what} must be a number above 0`); return n; };
  const waiting = () => P.proposals.filter(x => x.status === 'pending' && Date.now() - x.created < STALE);

  function summary() {
    let open = 0;
    const positions = P.positions.map(p => { const mid = lastPx[p.symbol], px = mid != null ? outPx(p, mid) : null; const u = px != null ? pnl(p, px) : 0; open += u; return { ...p, price: px != null ? r4(px) : null, pnl: r2(u), r: p.sl ? r2(((px ?? p.entry) - p.entry) * dir(p.side) / Math.abs(p.entry - p.sl)) : null }; });
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const dayPnl = P.history.filter(h => h.closedAt >= today.getTime()).reduce((a, h) => a + h.pnl, 0);
    const wins = P.history.filter(h => h.pnl > 0).length;
    return { balance: r2(P.balance), equity: r2(P.balance + open), openPnl: r2(open), dayPnl: r2(dayPnl), start: P.start, positions, proposals: waiting(),
      history: P.history.slice(-50).reverse(), stats: { trades: P.history.length, winRate: P.history.length ? r2(wins / P.history.length * 100) : 0, net: r2(P.balance - P.start) }, settings: P.settings };
  }
  const push = () => broadcast('paper', summary());
  let lastPush = 0;

  function validate(o, px) {
    const d = dir(o.side);
    if (!(o.lots > 0)) throw new Error('Lots must be above 0');
    if (o.sl != null && !(Number.isFinite(o.sl) && o.sl > 0)) throw new Error('Stop price must be a positive number');
    if (o.tp != null && !(Number.isFinite(o.tp) && o.tp > 0)) throw new Error('Target price must be a positive number');
    if (o.sl != null && (d === 1 ? o.sl >= px : o.sl <= px)) throw new Error(`Stop ${o.sl} is on the wrong side of price ${rp(px)}`);
    if (o.tp != null && (d === 1 ? o.tp <= px : o.tp >= px)) throw new Error(`Target ${o.tp} is on the wrong side of price ${rp(px)}`);
    if (P.positions.length >= P.settings.maxPositions) throw new Error(`Max ${P.settings.maxPositions} open positions`);
  }
  function risk(o, px, sym) {
    if (o.sl == null || !(P.balance > 0)) return null;
    const usd = Math.abs(px - o.sl) * o.lots * lotUsd(sym);
    return { usd: r2(usd), pct: r2(usd / P.balance * 100) };
  }

  function open(o) {
    const sym = (o.symbol || state.symbol).toUpperCase();
    if (isClosed(sym)) throw new Error(marketOf(sym).name + ' is closed right now. Orders fill when the market reopens.');
    const mid = lastPx[sym]; if (mid == null || !live(sym)) throw new Error(`No live price for ${marketOf(sym).label} right now, so nothing was opened. Try again when prices move.`);
    const ord = { side: o.side === 'sell' || o.side === 'short' ? 'sell' : 'buy', lots: +o.lots, sl: o.sl != null ? +o.sl : null, tp: o.tp != null ? +o.tp : null };
    const px = fillPx(sym, dir(ord.side), mid);
    validate(ord, px);
    const rk = risk(ord, px, sym);
    if (rk && rk.pct > P.settings.maxRiskPct * 1.02) throw new Error(`Risk ${rk.pct}% of the account is too high (limit ${P.settings.maxRiskPct}%). Use fewer lots or a closer stop.`);
    const pos = { id: id('p'), symbol: sym, ...ord, entry: r4(px), openedAt: Date.now(), by: o.by || 'you', note: o.note || '', risk: rk };
    P.positions.push(pos); saveState(); push();
    log?.(`OPEN ${pos.side} ${pos.lots} ${sym} @ ${pos.entry} SL ${pos.sl} TP ${pos.tp} by ${pos.by}`);
    return pos;
  }
  function close(pid, reason = 'manual', atPx) {
    const i = P.positions.findIndex(p => p.id === pid); if (i < 0) throw new Error('No open position ' + pid);
    const pos = P.positions[i]; const mid = lastPx[pos.symbol], px = atPx ?? (mid != null ? outPx(pos, mid) : null);
    if (atPx == null && isClosed(pos.symbol)) throw new Error(marketOf(pos.symbol).name + ' is closed; you can close when it reopens.');
    if (px == null || (atPx == null && !live(pos.symbol))) throw new Error(`No live price for ${marketOf(pos.symbol).label} right now, so it stays open. Try again when prices move.`);
    const v = pnl(pos, px);
    P.positions.splice(i, 1);
    const h = { ...pos, exit: r4(px), closedAt: Date.now(), pnl: r2(v), reason, r: pos.sl ? r2((px - pos.entry) * dir(pos.side) / Math.abs(pos.entry - pos.sl)) : null };
    P.history.push(h); P.balance += v; saveState(); push();
    broadcast('paperFill', h);
    log?.(`CLOSE ${pos.side} ${pos.lots} ${pos.symbol} @ ${h.exit} (${reason}) P&L ${h.pnl}`);
    return h;
  }
  function modify(pid, ch) {
    const pos = P.positions.find(p => p.id === pid); if (!pos) throw new Error('No open position ' + pid);
    const mid = lastPx[pos.symbol], px = mid != null ? outPx(pos, mid) : pos.entry, d = dir(pos.side), next = {}; // measured from the price it would close at
    if (ch.sl !== undefined) { next.sl = ch.sl == null ? null : num(ch.sl, 'The stop'); if (next.sl != null && (d === 1 ? next.sl >= px : next.sl <= px)) throw new Error(`The stop must be ${d === 1 ? 'below' : 'above'} ${rp(px)}, or it closes at once`); }
    if (ch.tp !== undefined) { next.tp = ch.tp == null ? null : num(ch.tp, 'The target'); if (next.tp != null && (d === 1 ? next.tp <= px : next.tp >= px)) throw new Error(`The target must be ${d === 1 ? 'above' : 'below'} ${rp(px)}`); }
    Object.assign(pos, next); saveState(); push(); return pos;
  }

  // Claude's actions arrive as proposals; nothing happens until the user approves.
  function propose(p) {
    const pr = { id: id('q'), status: 'pending', created: Date.now(), ...p };
    if (pr.kind === 'open') {
      const px = lastPx[(p.symbol || state.symbol).toUpperCase()];
      pr.priceAtProposal = px != null ? rp(px) : null;
      if (px != null && p.sl != null) pr.risk = risk({ lots: +p.lots, sl: +p.sl }, px, (p.symbol || state.symbol).toUpperCase());
      pr.rr = p.sl != null && p.tp != null && px != null ? r2(Math.abs(p.tp - px) / Math.abs(px - p.sl)) : null;
    }
    P.proposals.push(pr); P.proposals = P.proposals.slice(-40); saveState(); push(); broadcast('proposal', pr);
    return pr;
  }
  function decide(qid, approve, edits = {}) {
    const pr = P.proposals.find(x => x.id === qid); if (!pr) throw new Error('No proposal ' + qid);
    if (pr.status !== 'pending') throw new Error('Already ' + pr.status);
    if (approve && Date.now() - pr.created >= STALE) { pr.status = 'expired'; saveState(); push(); throw new Error('This idea is out of date. Ask for a new one.'); }
    if (!approve) { pr.status = 'rejected'; saveState(); push(); broadcast('proposal', pr); return pr; }
    const p = { ...pr, ...edits };
    try {
      if (p.kind === 'open') pr.result = open({ symbol: p.symbol, side: p.side, lots: +p.lots, sl: p.sl, tp: p.tp, note: p.note, by: 'claude (approved)' });
      if (p.kind === 'close') pr.result = close(p.positionId, 'claude (approved)');
      if (p.kind === 'modify') pr.result = modify(p.positionId, { sl: p.sl, tp: p.tp });
      pr.status = 'approved';
    } catch (e) { pr.status = 'failed'; pr.error = String(e.message || e); }
    saveState(); push(); broadcast('proposal', pr);
    return pr;
  }

  // live price tick: stops/targets, then a throttled P&L push
  function onPrice(sym, mid) {
    if (isClosed(sym)) return;
    for (const pos of [...P.positions]) {
      if (pos.symbol !== sym) continue;
      const d = dir(pos.side), px = outPx(pos, mid);
      if (pos.sl != null && (d === 1 ? px <= pos.sl : px >= pos.sl)) close(pos.id, 'stop', px);
      else if (pos.tp != null && (d === 1 ? px >= pos.tp : px <= pos.tp)) close(pos.id, 'target', pos.tp); // a limit order fills at its price
    }
    if (P.positions.length && Date.now() - lastPush > 300) { lastPush = Date.now(); push(); }
  }
  function reset(balance = 10000) {
    const b = +balance;
    if (!(Number.isFinite(b) && b > 0)) throw new Error('Balance must be above 0');
    P.balance = P.start = b; P.positions = []; P.history = []; P.proposals = []; saveState(); push(); return summary();
  }
  function settings(s) {
    const next = {}; for (const [k, what, max] of [['maxRiskPct', 'The risk limit', 100], ['maxPositions', 'The number of positions', 50], ['ozPerLot', 'The lot size', 1e6]]) if (s[k] != null) next[k] = Math.min(max, num(s[k], what));
    if (next.maxPositions) next.maxPositions = Math.max(1, Math.round(next.maxPositions)); Object.assign(P.settings, next); saveState(); push(); return P.settings;
  }
  return { summary, open, close, modify, propose, decide, onPrice, reset, settings, symbols: () => P.positions.map(p => p.symbol) };
}
