// VS Code look for Kairo (default). Moves the existing controls into a VS Code layout, so every button keeps working:
// menu bar + command center, activity bar, side bar (Explorer or a panel), market tabs, breadcrumbs, chat on the right, status bar.
// Two frames share this file: 'agy' (default: the Antigravity layout, agy.css) and 'vscode' (vscode.css).
// Switch looks: Settings, or localStorage.kairoLook = 'classic' | 'vscode' (unset = agy).
import * as A from '/lib/analysis.js';
import { morph, dragEdge, slide, liveColumn, glide } from '/lib/smooth.js';
import { symIcon as badge } from '/icons.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ico = d => `<svg viewBox="0 0 20 20">${d}</svg>`;
const CHEV = '<svg class="chev" viewBox="0 0 10 10"><path d="M3 1.5 6.8 5 3 8.5"/></svg>';
const load = k => { try { return JSON.parse(localStorage[k]); } catch { return null; } };
const store = (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch {} };
const FOLDER = '<svg class="fo" viewBox="0 0 20 20"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4H8l2 2h6.5A1.5 1.5 0 0 1 18 7.5v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 14.5z"/></svg>';
const NONE = '<span></span>', DOT = '<span>•</span>';

export const isVsc = () => localStorage.kairoLook !== 'classic';
export const isAgy = () => !localStorage.kairoLook;
export function setLook(v) { if (v === 'agy') localStorage.removeItem('kairoLook'); else localStorage.kairoLook = v; location.reload(); }

export function initVsc(c) {
  const { S, chart, PANELS, NAMES, NICE, tick, fmt, disp, dec, openMenu, closeMenu, menuAnchor, mi, setSymbol, setTf, chatHeader, drawPane, post, said, moved, pctText, pctCls, goTo, cmds, notif, indLabel, tfs } = c;
  const app = $('#app'); document.body.classList.add('vsc');
  const AGY = isAgy(); if (AGY) document.body.classList.add('agy');
  const openM = s => said('Could not open ' + disp(s), setSymbol(s)), newChat = () => { setChat(true); return said('No new chat', post('/api/chat/reset')); };
  const click = q => { closeMenu(); setTimeout(() => $(q)?.click(), 0); };

  // ---------- title bar: menus, command center, layout buttons ----------
  const top = $('#top'), bits = [...top.children];
  const menus = el('div', 'vm nodrag'), mid = el('div', 'vcmd'), right = el('div', 'vright nodrag'), actions = el('div', 'vacts');
  const quote = $('.quote'), sym = $('#symBtn'), bell = $('#bellBtn'), mkt = $('#mkt'), conn = $('#conn'), tfBox = $('#tfs');
  for (const id of ['typeBtn', 'indBtn', 'smcBtn', 'alertBtn', 'replayBtn', 'undoBtn', 'redoBtn', 'shotBtn']) actions.append($('#' + id));
  const nav = (d, t, step) => { const b = el('button', 'vnav nodrag', ico(d)); b.title = t; b.onclick = () => { const s = hist[at + step]; if (s) { at += step; openM(s); } }; return b; };
  let hist = [S.symbol], at = 0;
  const back = nav('<path d="M16 10H4M9 5l-5 5 5 5"/>', 'Back to the last market', -1), fwd = nav('<path d="M4 10h12M11 5l5 5-5 5"/>', 'Forward', 1);
  mid.append(back, fwd, sym); right.append(quote);
  for (const b of bits) if (!b.classList.contains('brand') && b.parentElement === top) b.remove();
  top.append(menus, mid, right);
  const lay = (title, d, fn) => { const b = el('button', 'vlay', ico(d)); b.title = title; b.onclick = fn; right.append(b); return b; };
  const layL = lay('Toggle side bar (Ctrl+B)', '<rect x="2.5" y="3.5" width="15" height="13" rx="1.5"/><path d="M7.5 3.5v13"/>', () => toggleSide());
  const layR = lay('Toggle chat (Ctrl+Alt+B)', '<rect x="2.5" y="3.5" width="15" height="13" rx="1.5"/><path d="M12.5 3.5v13"/>', () => toggleChat());
  const tfItems = m => { for (const tf of tfs) mi(m, tf, false, () => { closeMenu(); setTf(tf); }, tf === S.tf ? DOT : NONE); };
  const sep = m => m.append(el('div', 'vsep'));
  const go = (m, label, fn, extra = NONE) => mi(m, label, false, () => { closeMenu(); fn(); }, extra);
  const MENUS = {
    File: m => {
      go(m, 'Open market…', () => click('#symBtn'), '<kbd>Ctrl+P</kbd>');
      go(m, 'New chat', newChat);
      go(m, 'Save chart picture', () => click('#shotBtn'));
      sep(m); go(m, localStorage.kairoChart === 'dark' ? 'Use the TradingView look' : 'Use the dark chart', () => { localStorage.kairoChart = localStorage.kairoChart === 'dark' ? 'tv' : 'dark'; location.reload(); });
      go(m, 'Switch to the classic look', () => setLook('classic'));
    },
    Edit: m => {
      go(m, 'Undo', () => click('#undoBtn'), '<kbd>Ctrl+Z</kbd>'); go(m, 'Redo', () => click('#redoBtn'), '<kbd>Ctrl+Y</kbd>');
      sep(m); go(m, 'Clear my drawings', () => click('#clrMine')); go(m, "Clear the AI's drawings", () => click('#clrClaude'));
    },
    View: m => {
      go(m, 'Explorer', () => showSide('explorer'));
      for (const [id, t] of PANELS) if (id !== 'watch') go(m, esc(t.split(':')[0]), () => show(id));
      sep(m);
      mi(m, 'Side bar', sideOpen, () => { closeMenu(); toggleSide(); }); mi(m, 'Chat', chatOpen, () => { closeMenu(); toggleChat(); });
      go(m, 'Chart only', () => show(null));
    },
    Chart: m => {
      tfItems(m); sep(m);
      go(m, 'Chart type…', () => click('#typeBtn')); go(m, 'Indicators…', () => click('#indBtn')); go(m, 'Smart money…', () => click('#smcBtn')); go(m, 'Replay', () => click('#replayBtn'));
    },
    Go: m => { go(m, 'Go to date…', () => click('#gotoBtn')); go(m, 'Fit all candles', () => click('#fitBtn')); },
    Trade: m => {
      go(m, 'Paper ticket', () => show('trade')); go(m, 'Brief me now', () => { show('chat'); said('Briefing not started', post('/api/desk/brief')); });
      go(m, 'Backtest a setup', () => show('backtest')); go(m, 'Add price alert…', () => click('#alertBtn'));
    },
  };
  if (AGY) { // one logo menu instead of a menu bar
    const b = el('button', 'alogo', `<svg viewBox="0 0 32 32"><path d="M5 23 13 13l5 5 9-12"/></svg>${CHEV}`); b.title = 'Kairo menu';
    b.onclick = () => (menuAnchor() === b ? closeMenu() : openMenu(b, m => { 
      go(m, 'Open market…', () => click('#symBtn'), '<kbd>Ctrl+P</kbd>'); go(m, 'New chat', newChat); go(m, 'Save chart picture', () => click('#shotBtn'));
      sep(m); MENUS.Edit(m); sep(m); MENUS.Go(m); sep(m); MENUS.Trade(m);
      sep(m); go(m, 'Chart only', () => show(null)); go(m, 'Settings', () => setTimeout(() => settings(b), 0));
    }));
    menus.append(b);
  } else for (const [name, build] of Object.entries(MENUS)) {
    const b = el('button', '', name);
    b.onclick = () => (menuAnchor() === b ? closeMenu() : openMenu(b, build));
    b.onpointerenter = () => { const a = menuAnchor(); if (a && a !== b && menus.contains(a)) openMenu(b, build); };
    menus.append(b);
  }

  // ---------- side bar: Explorer + every panel except chat ----------
  const side = el('section', '', '<div class="vsh"><span id="sideTitle">Explorer</span></div><div id="sideRz"></div>'); side.id = 'side';
  const more = el('button', 'vlay', ico('<path d="M5 10h.01M10 10h.01M15 10h.01" stroke-width="2.2"/>')); more.title = 'More'; side.querySelector('.vsh').append(more);
  more.onclick = () => openMenu(more, m => { go(m, 'Edit watchlist…', () => showSide('watch')); go(m, 'Fold everything', () => { for (const k of ['mk', 'ind', 'dr', 'al', 'ps', 'outline', 'timeline']) folds[k] = true; store('kairoFolds', folds); showSide('explorer'); }); go(m, 'Unfold everything', () => { for (const k in folds) folds[k] = false; store('kairoFolds', folds); showSide('explorer'); }); });
  const tree = el('div', 'pane vtree'); tree.id = 'p-explorer'; side.append(tree);
  for (const p of document.querySelectorAll('#panel .pane')) if (p.id !== 'p-chat') side.append(p);
  $('#p-chat').classList.add('on');
  const tabs = el('div'), tabList = el('div', 'vtl'); tabs.id = 'vtabs'; tabs.append(tabList, actions);
  const crumbs = el('div'), path = el('div', 'vpath'); crumbs.id = 'vcrumbs'; const news = el('button', 'news'); news.id = 'newsChip'; news.onclick = () => show('chat'); const cl = el('div', 'vcl'); cl.append(path, news); crumbs.append(cl, tfBox);
  const status = el('div'), sl = el('div', 'vsl'), sr = el('div', 'vsr'), stL = el('div', 'vsi'), stR = el('div', 'vsi'); status.id = 'vstatus';
  const ver = el('span', 'ver'); sl.append(mkt, conn, stL); sr.append(stR, $('#clock'), ver, bell); status.append(sl, sr);
  app.append(side, tabs, crumbs, status);
  if (AGY) {
    // one title row over three columns: sidebar | chat | chart, each with its own controls
    const L = el('div', 'at-l'), M = el('div', 'at-m'), R = el('div', 'at-r'), acts = el('div', 'acr'), pill = el('div', 'apill');
    layL.classList.add('nodrag'); layR.classList.add('nodrag'); sym.title = 'Search markets (Ctrl+P)';
    L.append(menus, layL, back, fwd, sym); M.append($('#panel .ph'), layR);
    const plus = el('button', 'vlay nodrag', ico('<path d="M10 4.5v11M4.5 10h11"/>')); plus.title = 'Open another market'; plus.onclick = () => click('#symBtn');
    const tabWrap = el('div', 'atabs'); tabWrap.append(tabList, plus); R.append(tabWrap, quote);
    top.replaceChildren(L, M, R);
    const act = id => actions.querySelector(id), shot = act('#shotBtn'); acts.append(act('#undoBtn'), act('#redoBtn')); pill.append(tfBox, el('i', 'tvsepv'), actions, news); crumbs.replaceChildren(acts, pill, shot); tabs.remove();
    const bk = el('button', 'vlay aback', ico('<path d="M16 10H4M9 5l-5 5 5 5"/>')); bk.title = 'Back to the sidebar'; bk.onclick = () => showSide('explorer'); side.querySelector('.vsh').prepend(bk);
    app.append(el('i', 'asheet'));
  }

  // The chart always keeps room to work in. In a small window the chat gets narrower first, then the sidebar; when that is
  // not enough only one of the two stays, and the other comes back by itself once there is room again.
  const CHART = 560, LEAST = { side: 220, chat: 340 }, wish = { side: load('kairoSideW') || 280, chat: +localStorage.kairoPanelW || 360 };
  let sideId = load('kairoSide') || 'explorer', wantSide = load('kairoSideOpen') ?? true, wantChat = load('kairoChatOpen') ?? true, last = 'chat';
  if (sideId === 'desk') wantSide = false; // it was showing the removed Desk: give the chart that room
  let sideOpen = wantSide, chatOpen = wantChat; // what fits right now
  const space = () => innerWidth - (AGY ? 16 + (document.body.classList.contains('toolhide') ? 0 : 44) : 100);
  function widths() {
    const W = space(); let s = wantSide ? wish.side : 0, c = wantChat ? wish.chat : 0;
    if (s && c && W - Math.min(s, LEAST.side) - Math.min(c, LEAST.chat) < CHART) last === 'side' ? c = 0 : s = 0;
    if (c) c = Math.max(Math.min(c, LEAST.chat), Math.min(c, W - s - CHART));
    if (s) s = Math.max(Math.min(s, LEAST.side), Math.min(s, W - c - CHART));
    return { s: Math.round(s), c: Math.round(c) };
  }
  if (sideId !== 'explorer' && !PANELS.some(p => p[0] === sideId && sideId !== 'chat')) sideId = 'explorer';
  // The drawing tools stay out of the way: they slide in when the pointer rests on the left edge of the chart.
  const setTools = hide => {
    localStorage.kairoTools = hide ? 'hide' : 'show';
    slide(['#chartWrap', '#bottom', '#tools'].map($), () => { document.body.classList.toggle('toolhide', hide); document.body.classList.remove('toolpeek', 'toolin'); }, 380);
  };
  if (AGY) {
    const B = document.body.classList, wrap = $('#chartWrap'), tools = $('#tools'); let inT = 0, outT = 0;
    B.toggle('toolhide', localStorage.kairoTools !== 'show'); wrap.append(el('i', 'toolgrip'));
    const show = () => { inT = 0; if (B.contains('sizing') || !B.contains('toolhide')) return; B.add('toolpeek', 'toolin'); setTimeout(() => B.remove('toolin'), 520); };
    const hide = () => { outT = 0; if (tools.contains(menuAnchor()) && $('#menu').classList.contains('on')) { outT = setTimeout(hide, 300); return; } B.remove('toolpeek', 'toolin'); };
    addEventListener('pointermove', e => {
      if (!B.contains('toolhide')) return; const r = wrap.getBoundingClientRect(), x = e.clientX - r.left, inside = e.clientY > r.top && e.clientY < r.bottom + 40, on = B.contains('toolpeek');
      const near = inside && x >= 0 && x < (on ? 60 : 14) && !e.buttons;
      if (on) { if (near || tools.contains(e.target)) { clearTimeout(outT); outT = 0; } else outT ||= setTimeout(hide, 280); }
      else if (near) inT ||= setTimeout(show, 90); else { clearTimeout(inT); inT = 0; }
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { clearTimeout(inT); inT = 0; if (B.contains('toolpeek')) outT ||= setTimeout(hide, 280); });
  }

  let painted = false, fits = '';
  function paint(quick) {
    const { s, c } = widths(); sideOpen = s > 0; chatOpen = c > 0; fits = s + '/' + c;
    const flip = () => {
      if (s) document.body.style.setProperty('--sideW', s + 'px'); if (c) document.documentElement.style.setProperty('--panelW', c + 'px');
      app.classList.toggle('noside', !sideOpen); app.classList.toggle('nopanel', !chatOpen);
    };
    if (AGY && painted && !quick && (app.classList.contains('noside') === sideOpen || app.classList.contains('nopanel') === chatOpen)) slide(['.at-m', '.at-r', '#panel', '#vcrumbs', '#tools', '#chartWrap', '#bottom', '#vstatus', '.asheet'].map($).filter(Boolean), flip); else flip();
    painted = true;
    for (const p of side.querySelectorAll('.pane')) p.classList.toggle('on', p.id === 'p-' + sideId);
    $('#sideTitle').textContent = sideId === 'explorer' ? 'Explorer' : (PANELS.find(p => p[0] === sideId)?.[1] || '').split(':')[0];
    for (const b of document.querySelectorAll('#rail button[data-p]')) b.classList.toggle('on', b.dataset.p === 'chat' ? chatOpen : sideOpen && b.dataset.p === sideId);
    side.classList.toggle('sub', sideId !== 'explorer');
    layL.classList.toggle('on', sideOpen); layR.classList.toggle('on', chatOpen);
    $('#expandBtn')?.classList.toggle('on', !sideOpen && !chatOpen);
    store('kairoSide', sideId); store('kairoSideOpen', wantSide); store('kairoChatOpen', wantChat);
    if (sideOpen && sideId !== 'explorer') drawPane(sideId);
  }
  addEventListener('resize', () => { const { s, c } = widths(); if (s + '/' + c !== fits) paint(true); sync(); });
  function showSide(id) { sideId = id; wantSide = true; last = 'side'; paint(); sync(); }
  function toggleSide() { wantSide = !sideOpen; if (wantSide) last = 'side'; paint(); sync(); }
  function setChat(v) { wantChat = v; if (v) last = 'chat'; paint(); if (v) setTimeout(() => $('#chatInput').focus(), 50); }
  function toggleChat() { setChat(!chatOpen); }
  // showPanel() lands here: chat = right side, everything else = side bar, null = chart only
  function show(id) {
    if (id === 'desk') return; // no Desk panel any more
    S.panel = id; localStorage.kairoPanel = id || '';
    if (!id) { wantSide = wantChat = false; paint(); return; }
    if (id === 'chat') { chatHeader(); setChat(true); } else showSide(id);
  }
  $('#expandBtn').onclick = null;

  // ---------- activity bar ----------
  const rail = $('#rail');
  const ex = el('button', '', ico('<path d="M7 3h6l4 4v8H7z"/><path d="M13 3v4h4M7 6H3v11h10v-2"/>')); ex.title = 'Explorer: markets, drawings, alerts'; ex.dataset.p = 'explorer';
  rail.prepend(ex); rail.querySelector('[data-p=watch]')?.remove(); // the Explorer lists the markets
  rail.append(el('div', 'grow'));
  const gear = el('button', '', ico('<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M15.3 4.7l-1.6 1.6M6.3 13.7l-1.6 1.6"/>')); gear.title = 'Look and settings';
  const settings = at => openMenu(at, m => {
    m.append(el('div', 'mh', 'Look')); mi(m, 'Antigravity', AGY, () => (AGY ? closeMenu() : setLook('agy'))); mi(m, 'VS Code', !AGY, () => (AGY ? setLook('vscode') : closeMenu())); mi(m, 'Classic Kairo', false, () => setLook('classic'));
    if (AGY) { const white = localStorage.kairoChart === 'tv', to = v => () => { localStorage.kairoChart = v; location.reload(); }; m.append(el('div', 'mh', 'Chart')); mi(m, 'Dark', !white, white ? to('agy') : closeMenu); mi(m, 'White, like TradingView', white, white ? closeMenu : to('tv'));
      const hid = document.body.classList.contains('toolhide'); m.append(el('div', 'mh', 'Drawing tools')); mi(m, 'Hide until I point at the edge', hid, () => { closeMenu(); setTools(true); }); mi(m, 'Always show', !hid, () => { closeMenu(); setTools(false); }); }
    m.append(el('div', 'mh', 'Markets')); go(m, 'Edit watchlist…', () => showSide('watch'));
  }, 'up');
  gear.onclick = () => settings(gear);
  rail.append(gear);
  for (const b of rail.querySelectorAll('button[data-p]')) b.onclick = () => {
    const id = b.dataset.p;
    if (id === 'chat') return chatOpen ? setChat(false) : show('chat');
    if (sideOpen && sideId === id) return toggleSide();
    id === 'explorer' ? showSide(id) : show(id);
  };

  // side bar width
  const setW = w => document.body.style.setProperty('--sideW', w + 'px');
  const most = k => Math.max(LEAST[k], Math.min(k === 'chat' ? innerWidth * .55 : 560, space() - CHART - (k === 'chat' ? sideOpen && side.offsetWidth : chatOpen && $('#panel').offsetWidth)));
  const sized = (k, w) => { wish[k] = w; if (k === 'side') store('kairoSideW', w); else localStorage.kairoPanelW = w; paint(true); };
  dragEdge($('#sideRz'), { width: () => side.getBoundingClientRect().width, set: w => (AGY ? liveColumn('side', w) : setW(Math.round(w))), done: w => { if (AGY) liveColumn('side', null); sized('side', w); }, min: 210, max: () => most('side') });

  // ---------- open markets as editor tabs ----------
  let open = (load('kairoTabs') || []).filter(s => typeof s === 'string');
  if (!localStorage.kairoFx) { localStorage.kairoFx = '1'; open = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSDT', ...open.filter(s => !/^(BTC|ETH|SOL|XAU)/.test(s))].filter((s, i, a) => a.indexOf(s) === i).slice(0, 6); store('kairoTabs', open); } // forex first, once
  if (!open.length) open = S.watchlist.slice(0, 2);
  tabList.onclick = e => {
    const t = e.target.closest('.vt'); if (!t) return; const s = t.dataset.s;
    if (e.target.closest('.vx')) {
      if (open.length < 2) return;
      const i = open.indexOf(s); open = open.filter(x => x !== s); store('kairoTabs', open);
      if (s === S.symbol) openM(open[Math.min(i, open.length - 1)]); else sync();
      return;
    }
    if (s !== S.symbol) openM(s);
  };
  path.onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; if (b.dataset.c === 'm') showSide('explorer'); if (b.dataset.c === 's') sym.click(); if (b.dataset.c === 'a') openMenu(b, tfItems); };

  // ---------- explorer tree ----------
  const folds = load('kairoFolds') || { ind: false, outline: false, timeline: true }; // true = folded
  const fold = (id, title, n, rows, cls = '') => `<div class="vf ${folds[id] ? '' : 'open'} ${cls}" data-key="f-${id}" data-f="${id}">${CHEV}${cls === 'cap' || cls === 'root' ? '' : FOLDER}<span>${title}</span>${n ? `<em>${n}</em>` : ''}</div>${folds[id] ? '' : rows || `<div class="vr none" data-key="n-${id}">Nothing here yet</div>`}`;
  let chats = [], chatNow = null, chatAll = false;
  const age = t => { const s = (Date.now() - t) / 1000; return s < 60 ? 'now' : s < 3600 ? Math.floor(s / 60) + 'm' : s < 86400 ? Math.floor(s / 3600) + 'h' : s < 2592000 ? Math.floor(s / 86400) + 'd' : Math.floor(s / 2592000) + 'mo'; };
  async function loadChats() { try { const r = await (await fetch('/api/chats')).json(); chats = r; chatNow = r.find(c => c.current)?.id ?? null; if (sideOpen && sideId === 'explorer') sync(); } catch {} }
  if (AGY) { loadChats(); setInterval(() => { if (!document.hidden && sideOpen) loadChats(); }, 5000); }
  if (AGY) tree.addEventListener('click', async e => {
    const b = e.target.closest('[data-g]'); if (!b) return; e.stopImmediatePropagation(); const { g, v } = b.dataset;
    if (g === 'new') { await newChat(); loadChats(); }
    if (g === 'tool') show(v);
    if (g === 'edit') showSide('watch');
    if (g === 'set') menuAnchor() === b ? closeMenu() : settings(b);
    if (g === 'more') { chatAll = !chatAll; sync(); }
    if (g === 'chat') { setChat(true); if (v !== chatNow) { chatNow = v; sync(); await said('Could not open this chat', post('/api/chats/open', { id: v })); loadChats(); } }
  }, true);
  tree.onclick = e => {
    const f = e.target.closest('.vf'); if (f) { folds[f.dataset.f] = !folds[f.dataset.f]; store('kairoFolds', folds); sync(); return; }
    const r = e.target.closest('.vr'); if (!r) return; const { t, v } = r.dataset;
    if (t === 'm' && v !== S.symbol) openM(v);
    if (t === 'i') click('#indBtn');
    if (t === 'd') { const d = S.drawings.find(x => x.id === v), p = d?.points?.[0]; if (d) { S.selected = d.id; if (p?.time) goTo(p.time); if (p?.price != null) cmds.spotlight({ price: p.price, ms: 2500 }); sync(); } }
    if (t === 'a') show('alerts'); if (t === 'p') show('trade'); if (t === 'n') click('#bellBtn'); if (t === 'o') show('analysis');
  };
  let ana = null, anaT = 0, anaKey = '';
  function analysis() {
    const k = S.symbol + S.tf + S.candles[0]?.time + S.candles[0]?.open; if (ana && k === anaKey && Date.now() - anaT < 5000) return ana;
    if (S.candles.length < 60) return null;
    try { ana = A.analyze(S.candles.slice(-600), { swingLen: S.smc.swingLen }); anaT = Date.now(); anaKey = k; } catch { ana = null; }
    return ana;
  }
  const row = (t, v, icon, name, extra = '', cls = '') => `<div class="vr ${cls}" data-key="${t}-${esc(v)}" data-t="${t}" data-v="${esc(v)}">${icon}<span class="vn">${name}</span>${extra}</div>`;
  const swatch = col => `<i class="sw" style="background:${esc(col)}"></i>`;
  const cash = v => `${v >= 0 ? '+' : '-'}$${fmt(Math.abs(v), 2)}`;
  function renderTree() {
    const mk = S.watchlist.map(s => {
      const q = tick[s], p = moved(q), cl = pctCls(p, 'up', 'dn');
      return row('m', s, badge(s), esc(disp(s)), `<b class="vp">${q ? fmt(q.c, dec(s, q.c)) : '—'}</b><small class="${cl}">${pctText(p)}</small>`, (s === S.symbol ? 'sel ' : '') + cl);
    }).join('');
    const ind = S.indicators.map(i => row('i', i.id, swatch(i.color || '#7a7a7a'), esc(indLabel(i)))).join('');
    const dr = [...S.drawings].reverse().slice(0, 40).map(d => row('d', d.id, swatch(d.color || (d.by === 'claude' ? '#d8b65e' : '#e6e6e6')), esc(d.text || NAMES[d.type] || d.type), `<small>${d.by === 'claude' ? 'AI' : 'you'}</small>`, S.selected === d.id ? 'sel' : '')).join('');
    const act = S.alerts.filter(a => a.active);
    const al = act.map(a => row('a', a.id, ico('<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 1.5h-13z"/>'), `${esc(disp(a.symbol))} ${esc(a.cond)} ${fmt(a.price, dec(a.symbol, a.price))}`)).join('');
    const pos = S.paper?.positions || [];
    const ps = pos.map(p => row('p', p.id, swatch(p.side === 'buy' ? '#22ab94' : '#f7525f'), `${p.side === 'buy' ? 'Buy' : 'Sell'} ${p.lots} ${esc(disp(p.symbol))}`, `<small class="${p.pnl >= 0 ? 'up' : 'dn'}">${cash(p.pnl)}</small>`)).join('');
    let ol = '';
    const a = folds.outline ? null : analysis();
    if (a) ol = [['Bias', a.bias], ['Trend', a.trend], ['Last break', a.lastEvent ? `${a.lastEvent.type} ${a.lastEvent.dir} ${fmt(a.lastEvent.level)}` : '—'], ['Zone', a.premiumDiscount ? `${a.premiumDiscount.zone} ${a.premiumDiscount.pct}%` : '—'], ['RSI', fmt(a.rsi, 1)], ['ATR', a.atr != null && A.isFx(S.symbol) ? `${(a.atr / A.pipOf(S.symbol)).toFixed(1)} pips` : a.atr != null ? fmt(a.atr) : '—']]
      .map(([k, v]) => row('o', k, '', k, `<small class="${/bull/.test(v) ? 'up' : /bear/.test(v) ? 'dn' : ''}">${esc(v)}</small>`)).join('');
    const tl = folds.timeline ? '' : (notif().list || []).slice(0, 15).map(n => row('n', n.id, '<i class="dotl"></i>', esc(n.title), `<small>${new Date(n.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</small>`)).join('');
    if (AGY) {
      const sec = (t, x = '') => `<div class="as-h" data-key="h-${t}"><span>${t}</span>${x}</div>`;
      const tools = PANELS.filter(p => !['chat', 'watch'].includes(p[0])).map(([id, t, ic]) => `<div class="as-n" data-key="t-${id}" data-g="tool" data-v="${id}">${ico(ic)}<span>${esc(t.split(':')[0])}</span></div>`).join('');
      const shown = chatAll ? chats : chats.slice(0, 6);
      const cl = shown.map(c => `<div class="as-c ${c.id === chatNow ? 'sel' : ''}" data-key="c-${esc(c.id)}" data-g="chat" data-v="${esc(c.id)}" title="${esc(c.title || 'Chat')}"><span>${esc(c.title || 'Chat')}</span><small>${age(c.updated)}</small></div>`).join('');
      morph(tree, `<div class="as-top" data-key="at"><div class="as-new" data-g="new" data-key="new">${ico('<path d="M10 4.5v11M4.5 10h11"/>')}<span>New chat</span></div>${tools}</div><div class="vtop" data-key="top">${sec('Markets', `<button data-g="edit" title="Edit the list">${ico('<path d="M3 6h8M15 6h2M3 14h2M9 14h8"/><circle cx="13" cy="6" r="2"/><circle cx="7" cy="14" r="2"/>')}</button>`)}${mk}${sec('Chats')}${cl}${chats.length > 6 ? `<div class="as-c more" data-key="more" data-g="more"><span>${chatAll ? 'Show less' : 'Show more'}</span></div>` : ''}${sec('On this chart')}${fold('dr', 'Drawings', S.drawings.length, dr)}${fold('ind', 'Indicators', S.indicators.length, ind)}${fold('al', 'Alerts', act.length, al)}${fold('ps', 'Positions', pos.length, ps)}</div><div class="as-foot" data-key="foot"><div class="as-n" data-g="set" data-key="set">${ico('<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M15.3 4.7l-1.6 1.6M6.3 13.7l-1.6 1.6"/>')}<span>Settings</span></div></div>`);
      return;
    }
    morph(tree, `<div class="vtop" data-key="top">${fold('root', 'Kairo', 0, `${fold('mk', 'markets', S.watchlist.length, mk)}${fold('ind', 'indicators', S.indicators.length, ind)}${fold('dr', 'drawings', S.drawings.length, dr)}${fold('al', 'alerts', act.length, al)}${fold('ps', 'positions', pos.length, ps)}`, 'root')}</div><div class="vbot" data-key="bot">${fold('outline', 'Outline', 0, ol, 'cap')}${fold('timeline', 'Timeline', 0, tl, 'cap')}</div>`);
  }

  // ---------- keep everything in step with the app ----------
  let glided = null, tabKey = '';
  function sync() {
    if (hist[at] !== S.symbol) { hist = [...hist.slice(0, at + 1), S.symbol].slice(-30); at = hist.length - 1; }
    back.disabled = at < 1; fwd.disabled = at >= hist.length - 1;
    if (!open.includes(S.symbol)) { open.push(S.symbol); if (open.length > 8) open.shift(); store('kairoTabs', open); }
    const drawTabs = () => morph(tabList, open.map(s => `<div class="vt ${s === S.symbol ? 'on' : ''}" data-key="${esc(s)}" data-s="${esc(s)}" title="${esc(NICE[s] || disp(s))}">${badge(s)}<span>${esc(disp(s))}</span>${(p => (p == null ? '' : `<small>${pctText(p)}</small>`))(moved(tick[s]))}<button class="vx" title="Close tab" aria-label="Close ${esc(disp(s))}"><svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6"/></svg></button></div>`).join(''));
    if (glided === S.symbol) drawTabs(); else glide(tabList, '.vt.on', drawTabs);
    // too many tabs: first the numbers go, then the names of the others, then the last one fades instead of being cut
    const key = open.join() + S.symbol + tabList.parentElement.clientWidth;
    if (key !== tabKey) { tabKey = key; const C = tabList.classList; C.remove('tight', 'names', 'fade'); for (const c of ['tight', 'names', 'fade']) if (tabList.scrollWidth > tabList.clientWidth + 1) C.add(c); }
    morph(path, `<button data-c="m" title="All markets">Markets</button>${CHEV}<button data-c="s">${badge(S.symbol)}<span>${esc(NICE[S.symbol] || disp(S.symbol))}</span></button>${CHEV}<button data-c="a">${esc(S.tf)}</button>`);
    if (sideOpen && sideId === 'explorer') { if (glided === S.symbol) renderTree(); else glide(tree, '.vr.sel[data-t=m]', renderTree); } glided = S.symbol;
    const P = S.paper, wait = P?.proposals?.length || 0, n = S.alerts.filter(a => a.active).length;
    morph(stL, `<button data-s="alerts" title="Active price alerts">${ico('<path d="M5 14V9a5 5 0 0 1 10 0v5l1.5 1.5h-13z"/>')}<span>${n}</span></button><button data-s="trade" title="Trades waiting for your approval">${ico('<path d="M10 3 18 17H2z"/><path d="M10 8v4M10 14.4v.2"/>')}<span>${wait}</span></button>${P ? `<button data-s="trade" title="Paper account equity"><span>Paper $${fmt(P.equity, 2)}</span>${P.positions.length ? `<span class="${P.openPnl >= 0 ? 'up' : 'dn'}">${cash(P.openPnl)}</span>` : ''}</button>` : ''}`);
    const nx = A.nextOpen(S.symbol);
    morph(stR, `${nx ? `<button data-s="chat" title="${esc(nx.title)}"><span>${esc(nx.text)}</span></button>` : ''}<button data-s="sym">${esc(disp(S.symbol))}</button><button data-s="tf">${esc(S.tf)}</button><button data-s="chat" title="AI model">${esc($('#modelBtn span')?.textContent || 'AI')}</button>`);
  }
  status.addEventListener('click', e => {
    const b = e.target.closest('[data-s]'); if (!b) return; const k = b.dataset.s;
    if (k === 'sym') sym.click(); else if (k === 'tf') openMenu(b, tfItems, 'up'); else show(k);
  });
  addEventListener('keydown', e => {
    if (!e.ctrlKey || e.shiftKey) return; const k = e.key.toLowerCase();
    if (k === 'b') { e.preventDefault(); e.altKey ? toggleChat() : toggleSide(); }
    if (k === 'p' && !e.altKey) { e.preventDefault(); sym.click(); }
  });
  chatHeader(); paint(); sync();
  setInterval(() => { if (!document.hidden) sync(); }, 1000);
  return { show, sync, sized, most, expand: () => { const v = !(sideOpen || chatOpen); wantSide = wantChat = v; paint(); sync(); } };
}
