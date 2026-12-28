// Kairo chat panel: talk to Gemini or Claude, who can see and drive the chart.
import { marketOf } from '/lib/analysis.js';
import { symIcon } from '/icons.js';
// Live thinking, a timeline of tool steps, streaming text, fenced code blocks, and provider key setup.
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
// the AI mark: four dots. Still when idle; turning and breathing while the AI works. Same mark as the typing cursor and the chart pointer.
// The delay is taken from the clock, so text that is redrawn while streaming does not restart the motion.
const dots4 = (cls = '') => `<i class="orb ${cls}" style="--d:-${Math.round(performance.now() % 1800)}ms"><b></b><b></b><b></b><b></b></i>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const secs = ms => ms < 1000 ? `${ms}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60000)}m ${Math.round(ms % 60000 / 1000)}s`;

const VERB = {
  market_read: 'Read the market',
  show_plan: 'Made a plan',
  track_record: 'Checked past ideas',
  order_flow: 'Checked who is buying and selling',
  chart_state: 'Looked at the chart',
  multi_timeframe: 'Top-down analysis',
  analyze: 'Analyzed structure',
  smc_details: 'Read smart-money zones',
  get_candles: 'Read candles',
  session_levels: 'Mapped session levels',
  economic_calendar: 'Checked the news calendar',
  backtest: 'Ran a backtest',
  position_size: 'Sized the position',
  trade_plan: 'Drew a trade scenario',
  spotlight: 'Pointed at the chart',
  draw: 'Drew on the chart',
  update_drawing: 'Edited a drawing',
  remove_drawings: 'Removed drawings',
  clear_drawings: 'Cleared drawings',
  set_symbol: 'Changed symbol',
  set_timeframe: 'Changed timeframe',
  indicator: 'Changed indicators',
  smart_money_overlays: 'Changed overlays',
  mark_candles: 'Marked candles',
  view: 'Moved the view',
  alerts: 'Alerts',
  watch: 'Set a price watch',
  replay: 'Bar replay',
  screenshot: 'Looked at a screenshot',
  spot_price: 'Checked spot price',
  confluence_score: 'Scored confluence',
  trading_conditions: 'Checked trade conditions',
  news_headlines: 'Read news headlines',
  research_strategy: 'Backtested a strategy',
  playbook: 'Checked the playbook',
  paper_account: 'Checked paper account',
  propose_order: 'Proposed a paper trade',
  propose_close: 'Proposed closing trade',
  propose_modify: 'Proposed modifying stop/TP',
  create_indicator: 'Wrote custom indicator',
  list_indicators: 'Listed custom indicators',
  toggle_indicator: 'Toggled custom indicator',
};
const ICON = {
  chart_state: '<path d="M3 16V8M8 16V4M13 16v-6M18 16V7"/>',
  multi_timeframe: '<path d="M3 5h14M5 10h10M7 15h6"/>',
  analyze: '<path d="M3 14l4-4 3 3 6-7"/>',
  smc_details: '<rect x="3" y="4" width="14" height="4" rx="1"/><rect x="3" y="12" width="9" height="4" rx="1"/>',
  get_candles: '<path d="M6 3v14M14 3v14"/><rect x="4" y="6" width="4" height="7"/><rect x="12" y="8" width="4" height="5"/>',
  session_levels: '<path d="M2 6h16M2 10h16M2 14h16"/>',
  economic_calendar: '<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8h14M7 2v4M13 2v4"/>',
  backtest: '<path d="M3 17h14M5 13l3-4 3 2 4-6"/>',
  research_strategy: '<path d="M3 17h14M5 13l3-4 3 2 4-6"/><circle cx="15" cy="5" r="1.5"/>',
  position_size: '<path d="M4 16 16 4M5 6h3M6 5v3M12 14h3"/>',
  trade_plan: '<path d="M3 15h14M3 15V5h14v10M6 11l3-3 2 2 3-3"/>',
  spotlight: '<circle cx="10" cy="10" r="3"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3"/>',
  draw: '<path d="M4 16 15 5l1.5 1.5L5.5 17.5H4z"/>',
  screenshot: '<path d="M3 6h3l1.5-2h5L14 6h3v10H3z"/><circle cx="10" cy="11" r="3"/>',
  confluence_score: '<circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/>',
  trading_conditions: '<path d="M10 3l7 4v6l-7 4-7-4V7z"/>',
  news_headlines: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M6 8h8M6 11h5"/>',
  playbook: '<path d="M4 4h9a2 2 0 0 1 2 2v10H6a2 2 0 0 0-2 2zM6 4v12"/>',
  paper_account: '<rect x="3" y="5" width="14" height="10" rx="2"/><circle cx="10" cy="10" r="2"/>',
  propose_order: '<path d="M3 14l4-4 3 3 7-7M13 6h4v4"/>',
  watch: '<circle cx="10" cy="10" r="6"/><circle cx="10" cy="10" r="2"/>',
  create_indicator: '<path d="M7 6l-4 4 4 4M13 6l4 4-4 4"/>',
};
const iconFor = n => `<svg viewBox="0 0 20 20">${ICON[n] || '<circle cx="10" cy="10" r="5"/>'}</svg>`;
function argSummary(t) {
  const i = t.input || {};
  if (t.name === 'draw') return `${i.items?.length || 1} object${(i.items?.length || 1) > 1 ? 's' : ''}: ${(i.items || []).map(x => x.type + (x.text ? ` "${x.text}"` : '')).slice(0, 4).join(', ')}`;
  if (t.name === 'multi_timeframe') return (i.tfs || ['1d', '4h', '1h', '15m', '5m']).join(' · ');
  if (t.name === 'backtest') return `${(i.strategy || '').replace(/_/g, ' ')} · ${i.tf || '15m'}${i.rr ? ' · ' + i.rr + 'R' : ''}`;
  if (t.name === 'research_strategy') return i.name || '';
  if (t.name === 'spotlight') return i.text || (i.price != null ? i.price : i.top != null ? `${i.bottom}–${i.top}` : '');
  if (t.name === 'trade_plan') return `${i.direction} ${i.entry} · SL ${i.sl} · TP ${i.tp}`;
  if (t.name === 'propose_order') return `${i.side} · SL ${i.sl}${i.tp ? ' · TP ' + i.tp : ''}`;
  if (t.name === 'watch') return `${i.cond || 'cross'} ${i.price}`;
  if (t.name === 'create_indicator') return i.name || '';
  if (t.name === 'set_timeframe') return i.tf;
  if (t.name === 'set_symbol') return i.symbol;
  if (t.name === 'analyze') return i.tf || 'open chart';
  if (t.name === 'alerts') return [i.action, i.price].filter(Boolean).join(' ');
  if (t.name === 'economic_calendar') return `${i.minImpact || 'Medium'}+ impact`;
  if (t.name === 'position_size') return `${i.riskPct ?? 1}% of ${i.balance}`;
  if (t.name === 'indicator') return [i.action, i.name].filter(Boolean).join(' ');
  return '';
}

// Prices near the current chart price become clickable: click to spotlight them on the chart.
function linkPrices(html) {
  const cur = window.kairo?.S?.candles?.at(-1)?.close; if (!cur) return html;
  return html.replace(/(^|[^\w.>#-])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{3,6}\.\d{1,3}|\d{4,5})(?![\w%.,]\d|[\w%])/g, (m, pre, num) => {
    const v = parseFloat(num.replace(/,/g, '')); if (!(Math.abs(v - cur) / cur < 0.15)) return m;
    return `${pre}<a class="pxl" data-p="${v}" title="Show on chart">${num}</a>`;
  });
}

// Convert markdown links without double-wrapping URLs already inside <a> tags.
function linkify(escaped) {
  const held = [];
  const stash = html => `\u0000L${held.push(html) - 1}\u0000`;
  let s = escaped.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_m, t, u) =>
    stash(`<a class="mdl" href="${u}" target="_blank" rel="noopener" title="${u}">${t}</a>`)
  );
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre, u) =>
    pre + stash(`<a class="mdl" href="${u}" target="_blank" rel="noopener">${u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 42)}${u.length > 50 ? '…' : ''}</a>`)
  );
  s = linkPrices(s);
  return s.replace(/\u0000L(\d+)\u0000/g, (_m, i) => held[+i]);
}

export function md(src) {
  const inline = s => {
    const codes = [];
    let t = esc(s).replace(/`([^`]+)`/g, (_m, c) => `\u0000C${codes.push(`<code>${c}</code>`) - 1}\u0000`);
    t = linkify(t)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return t.replace(/\u0000C(\d+)\u0000/g, (_m, i) => codes[+i]);
  };
  const out = []; let list = null, table = null, fence = null, quote = null;
  // points inside points, and numbers that carry on after a blank line or a sub-list
  const nest = rows => {
    let html = '', i = 0;
    while (i < rows.length) {
      const { tag, depth, n } = rows[i]; html += tag === 'ol' && n > 1 ? `<ol start="${n}">` : `<${tag}>`;
      while (i < rows.length && rows[i].tag === tag && rows[i].depth <= depth + 1) {
        const text = rows[i++].text, kids = []; while (i < rows.length && rows[i].depth > depth + 1) kids.push(rows[i++]);
        html += `<li>${inline(text)}${kids.length ? nest(kids) : ''}</li>`;
      }
      html += `</${tag}>`;
    }
    return html;
  };
  const flushList = () => { if (list) { out.push(nest(list)); list = null; } if (quote) { out.push(`<blockquote>${quote.map(q => `<p>${inline(q)}</p>`).join('')}</blockquote>`); quote = null; } };
  const flushTable = () => { if (table) { out.push(`<table class="mdt">${table.map((r, i) => `<tr>${r.map(c => i ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`).join('')}</tr>`).join('')}</table>`); table = null; } };
  const flushFence = () => {
    if (!fence) return;
    const lang = esc(fence.lang || 'code');
    const body = esc(fence.lines.join('\n'));
    out.push(`<div class="codeb"><div class="codeh"><span>${lang}</span><button class="codecp" type="button" title="Copy">${ICO.copy}</button></div><pre><code>${body}</code></pre></div>`);
    fence = null;
  };
  for (const raw of String(src || '').split('\n')) {
    const fm = raw.match(/^\s*```([\w+-]*)\s*$/);
    if (fm) {
      flushList(); flushTable();
      if (fence) flushFence(); else fence = { lang: fm[1] || 'code', lines: [] };
      continue;
    }
    if (fence) { fence.lines.push(raw); continue; }
    const line = raw.trimEnd();
    if (/^\s*\|.*\|\s*$/.test(line)) { flushList(); if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; (table ||= []).push(line.trim().slice(1, -1).split('|').map(c => c.trim())); continue; }
    flushTable();
    const b = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)/);
    if (b && !/^\s*([-*])\s*\1\s*\1\s*$/.test(line)) { if (quote) flushList(); (list ||= []).push({ depth: b[1].replace(/\t/g, '    ').length, tag: /\d/.test(b[2]) ? 'ol' : 'ul', n: parseInt(b[2]) || 1, text: b[3] }); continue; }
    if (list && !line.trim()) continue; // a blank line between points
    if (list && /^\s{2,}\S/.test(raw)) { list.at(-1).text += ' ' + line.trim(); continue; }
    const qt = line.match(/^\s*>\s?(.*)/); if (qt) { if (list) flushList(); (quote ||= []); if (qt[1].trim()) quote.push(qt[1]); continue; }
    flushList();
    const h = line.match(/^#{1,6}\s+(.*)/);
    if (h) out.push(`<h4>${inline(h[1])}</h4>`);
    else if (/^\s*(---|\*\*\*)\s*$/.test(line)) out.push('<hr>');
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flushList(); flushTable(); flushFence();
  return out.join('');
}

// ---------- plan card: the AI's answer you can act on ----------
const num = (v, sym) => v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: marketOf(sym).key === 'NAS' ? 0 : marketOf(sym).fx ? (sym.endsWith('JPY') ? 3 : 5) : v < 100 ? 3 : 2 });
const RECORD = { works: 'Plans like this worked lately', unproven: 'Plans like this are not proven', loses: 'Plans like this lost lately', few: 'Too few past cases to judge' };
function planCard(t) {
  let r; try { r = JSON.parse(t.result); } catch { return null; } const p = t.input || {}, sym = r.symbol; if (!sym || !r.side) return null; const wait = r.side === 'wait', rec = r.record;
  const c = el('div', 'plan ' + r.side, `<div class="pl-h">${symIcon(sym)}<b>${wait ? 'Wait' : r.side === 'long' ? 'Buy' : 'Sell'}</b><span>${esc(String(p.headline || '').replace(/^wait[:,. ]*(for |until )?/i, (m, w) => wait ? w || '' : m))}</span></div>
    ${wait ? '' : `<div class="pl-n">${[['Entry', num(p.entry, sym)], ['Stop', num(p.stop, sym)], ['Target', num(p.target, sym)], ['Reward', r.rr + 'R']].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`}
    ${p.trigger ? `<p><span>First</span>${esc(p.trigger)}</p>` : ''}${(p.why || []).slice(0, 3).map((w, i) => `<p><span>${i ? '' : 'Why'}</span>${esc(w)}</p>`).join('')}${p.cancel ? `<p><span>Wrong if</span>${esc(p.cancel)}</p>` : ''}
    ${rec?.trades ? `<p class="pl-r"><span>Tested</span>${RECORD[rec.verdict] || ''}: ${rec.avgR > 0 ? '+' : ''}${rec.avgR}R each, ${rec.trades} trades in ${rec.days} days</p>` : ''}
    ${wait ? (p.entry > 0 ? `<div class="pl-a"><button data-a="alert">Alert me at ${num(p.entry, sym)}</button></div>` : '') : `<div class="pl-a"><button data-a="ticket">Paper trade${r.lots >= 0.01 ? ` ${r.lots} lots` : ''}</button><button data-a="alert">Alert at entry</button><button data-a="show">Show</button></div>`}`);
  c.onclick = async e => {
    const k = e.target.closest('[data-a]')?.dataset.a, K = window.kairo.cmds; if (!k) return; const b = e.target.closest('button');
    if (k === 'ticket') K.ticket({ symbol: sym, side: r.side === 'long' ? 'buy' : 'sell', lots: r.lots >= 0.01 ? r.lots : null, sl: p.stop, tp: p.target });
    if (k === 'alert') { const x = await fetch('/api/alerts', { method: 'POST', body: JSON.stringify({ symbol: sym, price: p.entry, cond: 'cross', note: 'Plan entry: ' + (p.trigger || p.headline || '') }) }); b.textContent = x.ok ? 'Alert set' : 'Not set'; b.disabled = x.ok; }
    if (k === 'show') { if (window.kairo.S.symbol !== sym) await K.symbol({ symbol: sym }); K.planDraw({ side: r.side, entry: p.entry, stop: p.stop, target: p.target }); K.spotlight({ price: p.entry, text: 'Entry', ms: 3500 }); }
  };
  return c;
}
const FU = /\n?\s*`?Follow-?ups?:([^\n]*)`?\s*$/i;
const stripFU = t => String(t || '').replace(FU, '').replace(/\n?\s*`?Follow-?ups?:?[^\n]*$/i, m => /follow/i.test(m) ? '' : m);
function followUps(text) { const m = (text || '').match(FU); return m ? m[1].replace(/`/g, '').split('|').map(x => x.trim()).filter(Boolean).slice(0, 3) : []; }
function showFollowUps(list) {
  const box = $('#chatFollow'); box.innerHTML = '';
  if (!list.length && !busy && log().querySelector('.msg')) { for (const [t, q] of SUGS) { const b = el('button', 'quick', esc(t)); b.title = q; b.onclick = () => send(q); box.append(b); } box.classList.add('on'); return; }
  list.forEach((q, i) => { const b = el('button', '', esc(q)); b.style.animationDelay = i * 70 + 'ms'; b.onclick = e => { if (e.shiftKey) { $('#chatInput').value = q; autosize(); $('#chatInput').focus(); } else send(q); }; box.append(b); });
  box.classList.toggle('on', list.length > 0);
}

// ---------- conversation: one view per answer, revealed smoothly ----------
let chatId = null, asked = '', sending = '', loading = null, heard = 0, busy = false, ctx = {}, live = null, lastUserText = '', queued = '', stick = true, raf = 0, lastFrame = 0, clock = null, painted = 0, watchdog = 0;
const views = new Map();
const streams = new Set(); // text blocks that are still being typed out
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const CHEV = '<svg class="cx-chev" viewBox="0 0 20 20"><path d="M7.5 5l5 5-5 5"/></svg>';
const ICO = {
  copy: '<svg viewBox="0 0 20 20"><rect x="7" y="7" width="9" height="10" rx="2"/><path d="M13 4.5V4a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 4v8a1.5 1.5 0 0 0 1.5 1.5H6"/></svg>',
  retry: '<svg viewBox="0 0 20 20"><path d="M15.5 10a5.5 5.5 0 1 1-1.7-4M15.5 3.5V7H12"/></svg>',
  edit: '<svg viewBox="0 0 20 20"><path d="M4 16l.8-3.2L13 4.6a1.6 1.6 0 0 1 2.3 0 1.6 1.6 0 0 1 0 2.3l-8.2 8.2z"/></svg>',
};

const SUGS = [ // one tap for what a trader asks all day
  ['Analyze', 'Read this market for me now. What matters, and what should I wait for?'],
  ['Plan a trade', 'Is there a trade here? Give me one plan, or tell me to wait.'],
  ['Key levels', 'Which levels matter most right now, and how well did they hold before?'],
  ['News today', 'Which news today or tomorrow can move this market, and when (my time)?'],
  ['Review my trades', 'Look at my paper account and tell me the one thing I should do better.'],
];
// a step reads "Reading the market" while it runs and "Read the market" when done
const DOING = { Read: 'Reading', Made: 'Making', Checked: 'Checking', Looked: 'Looking', Analyzed: 'Analyzing', Mapped: 'Mapping', Ran: 'Running', Sized: 'Sizing', Drew: 'Drawing', Pointed: 'Pointing', Edited: 'Editing', Removed: 'Removing', Cleared: 'Clearing', Changed: 'Changing', Marked: 'Marking', Moved: 'Moving', Set: 'Setting', Scored: 'Scoring', Backtested: 'Backtesting', Proposed: 'Proposing', Wrote: 'Writing', Listed: 'Listing', Toggled: 'Toggling' };
const verbOf = (name, running) => { const v = VERB[name] || String(name).replace(/_/g, ' '); return running ? v.replace(/^\w+/, w => DOING[w] || w) : v; };

// Copy that also works where the browser way is blocked. Says honestly if it could not.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const t = el('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return ok;
}
const TICK = '<svg viewBox="0 0 20 20"><path d="M4.500 10.500l3.500 3.500 7.500-8"/></svg>';
async function copyFrom(b, text) {
  const ok = await copyText(text); if (!ok) { ctx.toast?.('Not copied', 'Select the text and press Ctrl+C.'); return; }
  b.classList.add('ok'); b.innerHTML = TICK; clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove('ok'); b.innerHTML = ICO.copy; }, 1300);
}
const agoText = t => { const m = (Date.now() - t) / 60000; return m < 1 ? 'now' : m < 60 ? `${Math.floor(m)}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : m < 43200 ? `${Math.floor(m / 1440)}d ago` : new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }); };
function updateComposerPlaceholder() {
  $('#chatInput').placeholder = busy ? 'Type the next question, it is sent after this answer' : 'Ask anything about the chart';
}

const log = () => $('#chatLog');
const atBottom = () => { const l = log(); return l.scrollHeight - l.scrollTop - l.clientHeight < 60; };
function follow() { const l = log(); if (stick) l.scrollTop = l.querySelector('.welcome') ? 0 : l.scrollHeight; updateJump(); } // a new chat starts at its greeting
function scrollDown(force) { if (force) stick = true; follow(); }
function updateJump() { $('#chatJump')?.classList.toggle('on', !stick && !atBottom()); }
// open and close with a real height animation
const fold = inner => `<div class="cx-fold"><div>${inner}</div></div>`;

function welcome() {
  const h = new Date().getHours(), hello = h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const w = el('div', 'welcome cx-hello');
  w.innerHTML = `<div class="wl-logo">${dots4('big')}</div><h3>${hello}, Chethiya</h3><p>I see your chart and test what I say on real history.</p><div class="sugs"></div>`;
  SUGS.forEach(([t, prompt], i) => { const b = el('button', '', `<b>${esc(t)}</b><span>${esc(prompt)}</span>`); b.style.animationDelay = (i * 55 + 100) + 'ms'; b.onclick = () => send(prompt); w.querySelector('.sugs').append(b); });
  return w;
}

// ---------- your messages ----------
function act(icon, title, fn) {
  const b = el('button', 'cx-act', ICO[icon]); b.type = 'button'; b.title = title;
  b.onclick = () => (icon === 'copy' ? copyFrom(b, fn()) : fn());
  return b;
}
function addUser(m) {
  log().querySelector('.welcome')?.remove();
  const text = m.text || '';
  // messages Kairo sends by itself (a price watch fired) are a small event, not something you typed
  const fired = text.match(/^⏰\s*Watch fired:\s*(.+?)(?:\s*\((\d{4}-\d\d-\d\dT[^)]+)\))?\.\s*(?:Note:\s*)?([\s\S]*)$/);
  if (fired) {
    asked = ''; const [, what, when, rest] = fired;
    const d = el('div', 'cx-ev', `<button type="button" class="cx-ev-h"><span class="cx-ev-ic">⏰</span><span class="cx-ev-t"><b>Price alert</b>${esc(what.replace(/\s*\([A-Z]+\)/, '').replace(/(XAU|XAG)USDT/, '$1USD'))}</span>${CHEV}</button>${fold(`<p>${when ? `Fired ${esc(new Date(when).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}. ` : ''}${esc(rest)}</p>`)}`);
    d.querySelector('.cx-ev-h').onclick = () => d.classList.toggle('open');
    log().append(d); return;
  }
  lastUserText = asked = text || lastUserText;
  const d = el('div', 'cx-u'), bubble = el('div', 'cx-bubble'); bubble.textContent = text; d.append(bubble);
  if (text.length > 420) {
    bubble.classList.add('clamp');
    const more = el('button', 'cx-more', 'Show more'); more.type = 'button';
    more.onclick = () => { more.textContent = bubble.classList.toggle('clamp') ? 'Show more' : 'Show less'; };
    d.append(more);
  }
  const acts = el('div', 'cx-uacts');
  acts.append(act('copy', 'Copy', () => text), act('edit', 'Edit and send again', () => { $('#chatInput').value = text; autosize(); $('#chatInput').focus(); }));
  d.append(acts); log().append(d);
}

// ---------- the answer ----------
function newView(m) {
  log().querySelector('.welcome')?.remove();
  const gemini = m.provider === 'gemini' || /^gemini/i.test(m.model || '') || /^gemini/i.test(m.modelLabel || '');
  const root = el('div', 'cx-a', `<div class="cx-segs"></div><div class="cx-live">${dots4(gemini ? 'gemini' : '')}<span class="cx-say shimmer">Starting</span><span class="cx-secs"></span></div><div class="cx-foot"></div>`);
  const v = { root, segs: root.querySelector('.cx-segs'), say: root.querySelector('.cx-say'), secs: root.querySelector('.cx-secs'), foot: root.querySelector('.cx-foot'), last: null, tools: new Map(), start: m.at || Date.now(), msg: m, asked, who: m.modelLabel || (gemini ? 'Gemini' : 'Claude') };
  views.set(m.id, v); log().append(root);
  return v;
}
const phase = (v, text) => { if (v.say.textContent !== text) { v.say.textContent = text; v.say.classList.remove('in'); void v.say.offsetWidth; v.say.classList.add('in'); } };
function seg(v, kind) {
  if (v.last?.kind === kind) return v.last;
  if (v.last?.kind === 'text') v.last.fast = true; // something new starts below: finish typing quickly
  const s = { kind, v, node: el('div', 'cx-seg cx-' + kind) };
  if (kind === 'text') Object.assign(s, { text: '', shown: 0, keys: [], marks: [], len: 0 }), s.node.classList.add('cx-md');
  v.segs.append(s.node); v.last = s; return s;
}

// thinking: a few lines you can watch while it happens, then one quiet line you can open
function thinkSeg(v) {
  const s = seg(v, 'think');
  if (!s.built) {
    s.built = true; s.text = ''; s.t0 = Date.now();
    s.node.innerHTML = `<button type="button" class="cx-head"><span class="cx-l shimmer">Thinking</span>${CHEV}</button>${fold('<div class="cx-thought cx-md"></div>')}`;
    s.node.querySelector('.cx-head').onclick = () => { s.node.classList.remove('peek'); s.node.classList.toggle('open'); };
  }
  return s;
}
function renderThink(s, done, ms) {
  const box = s.node.querySelector('.cx-thought'), label = s.node.querySelector('.cx-l');
  box.innerHTML = md(s.text || '');
  if (done) {
    s.node.classList.remove('peek'); label.classList.remove('shimmer'); label.textContent = `Thought for ${secs(ms ?? Date.now() - s.t0)}`;
    s.node.classList.toggle('empty', !s.text.trim());
  } else if (s.text && !s.node.classList.contains('open')) { s.node.classList.add('peek'); box.scrollTop = box.scrollHeight; }
}

// steps: a line per thing it did, with a spinner that turns into a tick
function upsertTool(v, t) {
  let row = v.tools.get(t.id);
  if (!row) {
    const s = seg(v, 'steps');
    if (!s.list) { s.node.innerHTML = fold('<div class="cx-list"></div>'); s.list = s.node.querySelector('.cx-list'); }
    row = el('div', 'cx-step', `<button type="button" class="cx-st"><span class="cx-mk"><span class="cx-ic">${iconFor(t.name)}</span></span><span class="cx-v"></span><span class="cx-args"></span><span class="cx-ms"></span></button>${fold('<div class="cx-io"></div>')}`);
    row.querySelector('.cx-st').onclick = () => row.classList.toggle('open');
    s.list.append(row); v.tools.set(t.id, row);
  }
  if (t.name === 'show_plan' && t.status === 'done' && !v.plans?.has(t.id)) { const card = planCard(t); if (card) { (v.plans ||= new Set()).add(t.id); const w = el('div', 'cx-seg cx-card'); w.append(card); v.segs.append(w); v.last = null; } }
  const running = t.status === 'running';
  row.classList.toggle('running', running); row.classList.toggle('error', t.status === 'error');
  row.dataset.ms = t.ms != null ? String(t.ms) : '0';
  row.querySelector('.cx-v').textContent = verbOf(t.name, running);
  row.querySelector('.cx-args').textContent = argSummary(t);
  row.querySelector('.cx-ms').textContent = t.ms != null && t.ms >= 100 ? secs(t.ms) : '';
  row.querySelector('.cx-io').innerHTML = `<span>Asked</span><pre>${esc(JSON.stringify(t.input || {}, null, 1))}</pre>${t.result ? `<span>Got</span><pre>${esc(t.result)}</pre>` : ''}`;
}
// after the answer, long step lists fold into one line
function foldSteps(v) {
  v.segs.querySelectorAll('.cx-steps').forEach(g => {
    const rows = [...g.querySelectorAll('.cx-step')]; if (rows.length < 2 || g.querySelector(':scope > .cx-head')) return;
    const ms = rows.reduce((a, x) => a + (+x.dataset.ms || 0), 0);
    const f = el('button', 'cx-head', `<span class="cx-l">Checked ${rows.length} things</span>${ms >= 100 ? `<span class="cx-ms">${secs(Math.round(ms))}</span>` : ''}${CHEV}`);
    f.type = 'button'; f.onclick = () => g.classList.toggle('shut'); g.prepend(f); g.classList.add('shut');
  });
}

// ---------- the typing effect ----------
// Half-finished markdown would flash its symbols: close it until the rest arrives.
function tidy(t) {
  const lines = t.split('\n'); let last = lines.pop();
  if (/^\s*([-*•]|\d{1,2}[.)]?|#{1,6}|>|\|.*[^|\s]|\|)\s*$/.test(last) && !(t.match(/```/g)?.length % 2)) last = ''; // a point, title or table row that is only half here
  if ((t.match(/```/g) || []).length % 2) return t;
  if (((last.match(/\*\*/g) || []).length) % 2) last = last.replace(/\*+$/, '') + '**';
  if (((last.match(/`/g) || []).length) % 2) last += '`';
  last = last.replace(/\[([^\]]*)\]\([^)]*$/, '$1').replace(/\[([^\]]*)$/, '$1');
  return [...lines, last].join('\n');
}
// New words fade in. Only the blocks that changed are redrawn, so nothing above them flickers.
function paint(s, visible, fading) {
  const box = document.createElement('template'); box.innerHTML = md(visible);
  const next = [...box.content.children], now = performance.now();
  const total = next.reduce((a, n) => a + n.textContent.length, 0);
  if (fading && total > s.len) s.marks.push([s.len, now]);
  s.len = total; s.marks = s.marks.filter(m => now - m[1] < 420);
  let offset = 0;
  next.forEach((node, i) => {
    const key = node.outerHTML, size = node.textContent.length;
    if (s.keys[i] !== key) {
      s.keys[i] = key;
      if (fading && s.marks.length) fadeIn(node, offset, s.marks, now);
      if (s.node.children[i]) s.node.children[i].replaceWith(node); else s.node.append(node);
    }
    offset += size;
  });
  while (s.node.children.length > next.length) s.node.lastElementChild.remove();
  s.keys.length = next.length;
}
function fadeIn(root, offset, marks, now) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
  while (walk.nextNode()) texts.push(walk.currentNode);
  let at = offset;
  for (const node of texts) {
    const start = at, end = at + node.length; at = end;
    let rest = node, restStart = start;
    for (let i = 0; i < marks.length; i++) {
      const from = Math.max(marks[i][0], restStart), to = Math.min(marks[i + 1]?.[0] ?? Infinity, end);
      if (to <= from) continue;
      if (from > restStart) { rest = rest.splitText(from - restStart); restStart = from; }
      const tail = to < end ? rest.splitText(to - restStart) : null;
      const chip = rest.parentNode; // a number in its grey box fades in as one piece
      if (!tail && restStart === start && chip.tagName === 'CODE' && chip.parentNode?.tagName !== 'PRE' && chip.childNodes.length === 1) { chip.classList.add('cx-nw'); chip.style.animationDelay = -Math.round(now - marks[i][1]) + 'ms'; break; }
      const span = el('span', 'cx-nw'); span.style.animationDelay = -Math.round(now - marks[i][1]) + 'ms';
      rest.replaceWith(span); span.append(rest);
      if (!tail) break;
      rest = tail; restStart = to;
    }
  }
}
function frame(t) {
  raf = 0;
  const dt = Math.min(250, t - (lastFrame || t - 16)); lastFrame = t; painted = performance.now();
  for (const s of streams) {
    const left = s.text.length - s.shown;
    // steady pace that speeds up when it falls behind
    s.shown = left <= 0 ? s.text.length : Math.min(s.text.length, s.shown + Math.max(dt * 0.045, left * dt / (s.fast ? 90 : 320)));
    paint(s, tidy(stripFU(s.text.slice(0, Math.floor(s.shown)))), true);
    if (s.shown >= s.text.length) { streams.delete(s); s.fast = false; }
  }
  follow();
  if (streams.size) raf = requestAnimationFrame(frame); else { lastFrame = 0; for (const v of views.values()) v.after?.(); }
}
function flush() { // hidden window or reduced motion: no animation, just the text
  cancelAnimationFrame(raf); raf = 0; lastFrame = 0;
  for (const s of streams) { s.shown = s.text.length; paint(s, stripFU(s.text), false); }
  streams.clear(); follow(); for (const v of views.values()) v.after?.();
}
function type(s) {
  streams.add(s);
  if (document.hidden || REDUCED.matches) return flush();
  raf ||= requestAnimationFrame(frame);
  // a covered window may stop giving frames: never leave an answer half written
  watchdog ||= setTimeout(function check() { watchdog = 0; if (!streams.size) return; if (performance.now() - painted > 700) return flush(); watchdog = setTimeout(check, 700); }, 700);
}
function setText(v, text) { const s = seg(v, 'text'); (v.texts ||= []).push(s); s.text = text; s.shown = text.length; paint(s, stripFU(text), false); }

// ---------- end of an answer ----------
function finish(v, m) {
  v.after = null; v.root.classList.add('done');
  if (m.error) {
    const e = el('div', 'cx-seg');
    if (m.authError) { e.innerHTML = authCard(m.authProvider || m.provider || 'claude'); bindAuth(e, m.authProvider || m.provider || 'claude'); }
    else if (m.error === 'Stopped') e.innerHTML = '<div class="cx-note">You stopped this answer.</div>';
    else {
      e.innerHTML = `<div class="err"><span>${esc(m.error)}</span>${v.asked ? '<button class="retry" type="button">Try again</button>' : ''}</div>`;
      e.querySelector('.retry')?.addEventListener('click', () => send(v.asked));
    }
    v.segs.append(e);
  }
  v.segs.querySelectorAll('.cx-think.peek').forEach(n => n.classList.remove('peek'));
  if (!m.error && !m.text?.trim()) v.segs.append(el('div', 'cx-seg', '<div class="cx-note">No answer came back. Ask again.</div>'));
  foldSteps(v);
  const steps = (m.tools || []).length;
  v.foot.innerHTML = '';
  if (m.text) v.foot.append(act('copy', 'Copy answer', () => stripFU(m.text).trim()));
  if (v.asked && (m.text || m.error === 'Stopped')) v.foot.append(act('retry', 'Ask again', () => send(v.asked)));
  if (m.at) { const a = el('span', 'cx-ago', agoText(m.at)); a.dataset.at = m.at; v.foot.append(a); }
  v.foot.append(el('span', 'cx-meta', esc([v.who, m.ms ? secs(m.ms) : '', steps ? `${steps} step${steps > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · '))));
}
// draw an answer from what was saved: used for old answers, one still being written, and to repair a view that missed something
function fill(v, m, writing) {
  if (m.blocks?.length) {
    for (const b of m.blocks) {
      if (b.type === 'thinking') { v.last = null; const s = thinkSeg(v), on = writing && b === m.blocks.at(-1); s.text = b.text; if (on) renderThink(s); else renderThink(s, true, b.ms || 0); }
      if (b.type === 'tool') { const t = (m.tools || []).find(x => x.id === b.id); if (t) upsertTool(v, t); }
      if (b.type === 'text') { if (v.last?.kind === 'text') v.last = null; setText(v, b.text); }
    }
  } else {
    if (m.thinking) { const s = thinkSeg(v); s.text = m.thinking; renderThink(s, true, m.thinkMs || 0); }
    for (const t of m.tools || []) upsertTool(v, t);
    if (m.text) setText(v, m.text);
  }
}
function renderHistory(m) { const v = newView(m); fill(v, m); finish(v, m); }
const bare = t => String(t || '').replace(/\s+/g, '');
let installedCopy = false; // the setup program's version: Claude by API key only
const aiStatusInstalled = () => installedCopy;
function authCard(provider = 'claude') {
  if (provider === 'gemini') {
    return `<div class="auth"><b>Add a Gemini API key</b>Get a key from <a class="mdl" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> and paste it here (saved only on this computer in <code>data/secrets.json</code>):<input type="password" placeholder="Paste Gemini API key (AIza…)"><button class="btn">Save Gemini key</button></div>`;
  }
  if (aiStatusInstalled()) return `<div class="auth"><b>Add your Anthropic API key</b>Get one from <a class="mdl" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener">Claude Console</a> and paste it here (saved only on this computer). Claude also needs <a class="mdl" href="https://claude.com/claude-code" target="_blank" rel="noopener">Claude Code</a> installed.<input type="password" placeholder="Paste API key (sk-ant-…)"><button class="btn">Save key</button></div>`;
  return `<div class="auth"><b>Claude needs you to sign in</b>Open a terminal and run <code>claude auth login</code>, sign in, then send your message again.<br>Or run <code>claude setup-token</code> and paste the token here (stored only on this computer):<input type="password" placeholder="Paste token"><button class="btn">Save token</button></div>`;
}
function bindAuth(node, provider = 'claude') {
  const inp = node.querySelector('.auth input'); if (!inp) return;
  node.querySelector('.auth button').onclick = async () => {
    const val = inp.value.trim(); if (!val) return;
    const payload = provider === 'gemini'
      ? { geminiApiKey: val }
      : (val.startsWith('sk-ant-api') ? { apiKey: val } : { oauthToken: val });
    if (payload.oauthToken && installedCopy) { inp.value = ''; inp.placeholder = 'That is not an API key: it starts with sk-ant-api'; return; }
    await fetch('/api/chat/secrets', { method: 'POST', body: JSON.stringify(payload) });
    node.querySelector('.auth').innerHTML = '<b>Saved.</b>Send your message again.';
    ctx.onStatus?.();
  };
}
// ---------- composer ----------
function sendButton() {
  const s = $('#chatSend'), typed = !!$('#chatInput').value.trim(), stop = busy && !typed;
  s.classList.toggle('stop', stop); s.title = stop ? 'Stop (Esc)' : busy ? 'Send after this answer (Enter)' : 'Send (Enter)';
  const icon = stop ? '<svg viewBox="0 0 20 20" width="11"><rect x="4" y="4" width="12" height="12" rx="2.5" fill="currentColor"/></svg>' : '<svg viewBox="0 0 20 20" width="15"><path d="M10 16V4m0 0-5 5m5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  if (s.dataset.icon !== String(stop)) { s.innerHTML = icon; s.dataset.icon = String(stop); }
  s.disabled = !busy && !typed;
}
function setQueued(text) {
  queued = text; const q = $('#chatQueue'); if (!q) return;
  q.classList.toggle('on', !!text); q.querySelector('span').textContent = text;
}
function setBusy(b) {
  busy = b; sendButton(); updateComposerPlaceholder();
  $('#chatDot')?.classList.toggle('on', b);
  $('#chatBox').classList.toggle('busy', b);
  clearInterval(clock);
  if (b) clock = setInterval(() => { if (live) { const n = Math.floor((Date.now() - live.start) / 1000); live.secs.textContent = n >= 2 ? `${n < 60 ? n + 's' : secs(n * 1000)} · Esc to stop` : ''; } }, 250);
}
const stopAnswer = () => { if (live) phase(live, 'Stopping'); return fetch('/api/chat/stop', { method: 'POST' }).catch(() => {}); };
async function send(text) {
  text = (text ?? $('#chatInput').value).trim(); if (!text) return;
  const mine = $('#chatInput').value.trim() === text || arguments.length === 0; // a button must not wipe what you are typing
  const clear = () => { if (mine) { $('#chatInput').value = ''; autosize(); } };
  if (busy) { setQueued(queued ? queued + '\n' + text : text); clear(); return; }
  clear(); ctx.showPanel?.(); setBusy(true); showFollowUps([]); sending = text;
  try { const r = await fetch('/api/chat', { method: 'POST', body: JSON.stringify({ text }) }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Kairo did not take the message.'); }
  catch (e) { notSent(/fetch/i.test(e.message) ? 'Kairo is restarting. Send it again in a few seconds.' : e.message); }
}
// the message never started: give the words back and say why
function notSent(why) {
  const text = sending; sending = ''; setBusy(false);
  if (text && !$('#chatInput').value) { $('#chatInput').value = text; autosize(); }
  ctx.toast?.('Message not sent', why);
}
// Approval card for AI paper-trade proposals (same card in chat and in the Trading panel).
const f2 = v => v == null ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function proposalCard(pr) {
  const c = el('div', 'prop ' + pr.status); c.dataset.id = pr.id;
  const title = pr.kind === 'open' ? `${pr.side === 'buy' ? 'Buy' : 'Sell'} ${pr.lots} lots` : pr.kind === 'close' ? 'Close position' : 'Move stop / target';
  const px = v => (v != null && marketOf(pr.symbol || 'XAUUSDT').fx ? num(v, pr.symbol) : f2(v));
  const rows = pr.kind === 'open'
    ? [['Price now', px(pr.priceAtProposal)], ['Stop', px(pr.sl)], ['Target', px(pr.tp)], ['Risk', pr.risk ? `$${f2(pr.risk.usd)} · ${pr.risk.pct}%` : '—'], ['R:R', pr.rr ?? '—']]
    : pr.kind === 'modify' ? [['Position', pr.positionId], ['New stop', px(pr.sl)], ['New target', px(pr.tp)]] : [['Position', pr.positionId]];
  const state = pr.status === 'pending' ? `<div class="pc-act"><button class="pc-no">Reject</button><button class="pc-yes ${pr.side || ''}">Approve</button></div>`
    : `<div class="pc-res">${pr.status === 'approved' ? '✓ Approved' + (pr.result?.entry ? ` · filled @ ${px(pr.result.entry)}` : pr.result?.exit ? ` · closed @ ${px(pr.result.exit)}` : '') : pr.status === 'rejected' ? 'Rejected' : 'Failed: ' + esc(pr.error || '')}</div>`;
  c.innerHTML = `<div class="pc-h"><span class="pc-tag">Paper</span><b>${esc(title)}</b><span class="pc-sym">${symIcon(pr.symbol || 'XAUUSDT')}${esc(marketOf(pr.symbol || 'XAUUSDT').label)}</span></div>${pr.note ? `<div class="pc-note">${esc(pr.note)}</div>` : ''}<div class="pc-grid">${rows.map(([k, v]) => `<span>${k}</span><b>${esc(v)}</b>`).join('')}</div>${state}`;
  const act = async approve => { c.classList.add('deciding'); await fetch('/api/paper/decide', { method: 'POST', body: JSON.stringify({ id: pr.id, approve }) }); };
  c.querySelector('.pc-yes')?.addEventListener('click', () => act(true));
  c.querySelector('.pc-no')?.addEventListener('click', () => act(false));
  return c;
}
function proposalEvent(pr) {
  const existing = document.querySelectorAll(`#chatLog .prop[data-id="${pr.id}"]`);
  if (existing.length) { existing.forEach(n => n.replaceWith(proposalCard(pr))); return; }
  if (pr.status !== 'pending') return;
  const card = proposalCard(pr);
  if (live) { const w = el('div', 'cx-seg cx-card'); w.append(card); live.segs.append(w); live.last = null; } else log().append(card);
  follow();
}
export function chatEvent(e) {
  heard = Date.now();
  if (loading) { loading.missed++; if (e.type !== 'reset' && e.type !== 'switch') return; } // the chat being drawn is read again, with this in it
  if (e.type === 'proposal') { proposalEvent(e.proposal); return; }
  if (e.chat && chatId && e.chat !== chatId && e.type !== 'reset') return; // another chat, answering by itself
  if (e.type === 'start') { sending = ''; if (e.title) ctx.onTitle?.(e.title); addUser(e.user); live = newView(e.msg); showFollowUps([]); setBusy(true); scrollDown(true); return; }
  if (e.type === 'reset') { chatId = e.chat || null; lastUserText = asked = ''; loadRun++; loading = null; views.clear(); streams.clear(); live = null; setQueued(''); log().innerHTML = ''; log().append(welcome()); showFollowUps([]); setBusy(false); ctx.onTitle?.('New chat'); return; }
  if (e.type === 'switch') { setQueued(''); loadChat(); return; }
  if (e.type === 'error') { if (sending) notSent(e.error || 'Something went wrong.'); return; }
  const v = views.get(e.id || e.msg?.id); if (!v) return;
  if (e.type === 'thinking') {
    if (e.start && v.last?.kind === 'think') v.last = null; // each thinking block gets its own row
    const s = thinkSeg(v); phase(v, 'Thinking');
    if (e.text) { s.text += e.text; renderThink(s); }
    if (e.done) renderThink(s, true, e.ms);
  }
  if (e.type === 'tool') { upsertTool(v, e.tool); phase(v, e.tool.status === 'running' ? verbOf(e.tool.name, true) : 'Working'); }
  if (e.type === 'delta') { const s = seg(v, 'text'); if (!v.texts?.includes(s)) (v.texts ||= []).push(s); s.text += e.text; phase(v, 'Writing'); type(s); }
  if (e.type === 'end') {
    live = null; setBusy(false);
    v.after = () => {
      if (e.msg.blocks && bare((v.texts || []).map(s => s.text).join('')) !== bare(e.msg.text)) { // a piece got lost on the way: draw the full answer
        const cards = [...v.segs.querySelectorAll('.prop')].map(n => n.parentNode); v.segs.innerHTML = ''; v.tools.clear(); v.texts = []; v.plans = null; v.last = null; fill(v, e.msg); v.segs.append(...cards);
      } else for (const s of v.texts || []) paint(s, stripFU(s.text), false);
      finish(v, e.msg); showFollowUps(followUps(e.msg.text)); settle();
      const next = queued; setQueued('');
      if (next) { if (e.msg.error) { const t = $('#chatInput'); t.value = t.value.trim() ? next + '\n' + t.value : next; autosize(); } else send(next); }
    };
    if (e.msg.error === 'Stopped') flush(); // stop means stop: no more typing
    else if (!streams.size) v.after(); else for (const s of streams) s.fast = true;
  }
  follow();
}
function autosize() { const t = $('#chatInput'); if (t.offsetParent) { t.style.height = 'auto'; t.style.height = Math.max(21, Math.min(180, t.scrollHeight)) + 'px'; } sendButton(); }

export async function initChat(c) {
  fetch('/api/chat/status').then(r => r.json()).then(s => { installedCopy = !!s.installed; }).catch(() => {});
  ctx = c; window.kairoSend = text => send(text);
  const t = $('#chatInput');
  const q = el('div', '', '<em>Next</em><span></span><button type="button" title="Remove">×</button>'); q.id = 'chatQueue';
  q.querySelector('button').onclick = () => setQueued('');
  $('#chatInputWrap').prepend(q);
  t.addEventListener('input', autosize);
  t.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    if (e.key === 'ArrowUp' && !t.value && lastUserText) { e.preventDefault(); t.value = lastUserText; autosize(); }
  });
  $('#chatSend').onclick = () => busy && !t.value.trim() ? stopAnswer() : send();
  // Esc stops the answer from the chat, or from anywhere when Esc has nothing else to close
  addEventListener('keydown', e => { if (e.key === 'Escape' && busy && !e.defaultPrevented && $('#p-chat').offsetParent && (document.activeElement?.closest('#p-chat') || ctx.idle?.())) stopAnswer(); }, true);
  setInterval(() => document.querySelectorAll('#chatLog .cx-ago').forEach(n => { const x = agoText(+n.dataset.at); if (n.textContent !== x) n.textContent = x; }), 60000);
  // nothing heard for a while during an answer: ask the server if it is really still working
  setInterval(async () => { if (!busy || loading || Date.now() - heard < 12000) return; heard = Date.now(); try { const h = await (await fetch('/api/chat')).json(); if (busy && !streams.size && (!h.busy || h.id !== chatId)) loadChat(); } catch {} }, 4000);
  log().addEventListener('click', e => {
    const a = e.target.closest('.pxl'); if (a) { window.kairo.cmds.spotlight({ price: +a.dataset.p, ms: 5000 }); return; }
    const cp = e.target.closest('.codecp');
    if (cp) {
      const code = cp.closest('.codeb')?.querySelector('pre code')?.textContent || '';
      copyFrom(cp, code.replace(/\n$/, ''));
    }
  });
  // follow the answer only while you are at the bottom; scrolling up leaves you where you are
  log().addEventListener('wheel', e => { if (e.deltaY < 0 && log().scrollTop > 0) { stick = false; updateJump(); } }, { passive: true });
  log().addEventListener('scroll', () => { if (atBottom()) stick = true; updateJump(); }, { passive: true });
  log().addEventListener('pointerdown', () => { if (!atBottom()) stick = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && streams.size) flush(); });
  const jump = el('button', '', '<svg viewBox="0 0 20 20" width="14"><path d="M10 4v12m0 0-5-5m5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  jump.id = 'chatJump'; jump.title = 'Jump to latest'; jump.onclick = () => scrollDown(true); $('#chatInputWrap').append(jump);
  new ResizeObserver(() => { $('#chatInputWrap').style.setProperty('--fh', $('#chatFollow').offsetHeight + 'px'); follow(); }).observe($('#chatFollow')); // the arrow sits above the suggestions, however many rows they take

  new ResizeObserver(() => {
    if (document.body.classList.contains('sizing')) { follow(); return; } // dragging the edge: one measure per frame, the box itself is measured at the end
    autosize(); follow();
  }).observe($('#chatBox'));
  addEventListener('kairo:sized', () => { autosize(); follow(); });
  await loadChat();
}
let loadRun = 0;
// stay at the end while real heights replace the estimates and the suggestions take their place
function settle(n = 0, run = loadRun) { if (run !== loadRun) return; follow(); if (n < 14) requestAnimationFrame(() => settle(n + 1, run)); }
// after a lost connection: draw the chat again only if something changed meanwhile
export async function resumeChat() {
  try { const h = await (await fetch('/api/chat')).json(); if (busy || h.busy || h.id !== chatId || h.messages.at(-1)?.id !== [...views.keys()].at(-1)) await loadChat(!stick); } catch { setTimeout(resumeChat, 2000); }
}
export async function loadChat(keepPlace = false) {
  const run = ++loadRun, place = log().scrollTop; let h = null;
  for (let i = 0; i < 40 && !h; i++) { // read until nothing arrived while reading; wait if Kairo is still starting
    loading = { missed: 0 };
    try { const r = await fetch('/api/chat'); if (!r.ok) throw 0; const x = await r.json(); if (run !== loadRun) return; if (!loading.missed || i > 5) h = x; }
    catch { if (run !== loadRun) return; await new Promise(r => setTimeout(r, 700)); if (run !== loadRun) return; }
  }
  loading = null; if (!h) return;
  views.clear(); streams.clear(); live = null; lastUserText = asked = ''; if (chatId !== h.id) setQueued(''); chatId = h.id; showFollowUps([]);
  ctx.onTitle?.(h.messages.length ? h.title : 'New chat');
  log().innerHTML = '';
  if (!h.messages.length) log().append(welcome());
  log().classList.add('loading'); // old messages appear at once, without entry animations
  const lastAi = [...h.messages].reverse().find(m => m.role === 'assistant');
  for (const m of h.messages) {
    if (m.role === 'user') addUser(m);
    else if (h.busy && h.live && m.id === h.live.id) { live = newView(m); fill(live, m, true); }
    else renderHistory(m);
  }
  for (const n of log().children) if (n !== live?.root) n.classList.add('cx-old'); // saved messages never replay their entrance
  setBusy(!!h.busy); autosize(); if (lastAi && !h.busy) showFollowUps(followUps(lastAi.text));
  fetch('/api/paper').then(r => r.json()).then(p => { if (run === loadRun) for (const pr of p.proposals || []) if (pr.status === 'pending') proposalEvent(pr); }).catch(() => {}); // trades still waiting for your yes
  if (keepPlace) { stick = false; log().scrollTop = place; } else scrollDown(true);
  settle();
  setTimeout(() => { log().classList.remove('loading'); follow(); }, 60);
}
