// Kairo self-test: exercises every feature in the live page and restores the user's setup after.
// Run from the console or the CLI: node cli.mjs selftest
export async function selfTest() {
  const k = window.kairo, S = k.S, C = k.cmds;
  const out = [], errs = []; const onErr = e => errs.push(String(e.message || e.reason?.message || e.reason || e));
  addEventListener('error', onErr); addEventListener('unhandledrejection', onErr);
  window.__selftest = out; // progress, for whoever is watching
  const t = async (name, fn) => { const t0 = performance.now(), ms = () => Math.round(performance.now() - t0); try { const r = await fn(); if (r === false) throw new Error('returned false'); out.push(['ok', name, ms()]); } catch (e) { out.push(['FAIL', name, String(e.message || e).slice(0, 160), ms()]); } };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // remember the user's setup so nothing is left changed
  let keepSide = null; try { keepSide = JSON.parse(localStorage.kairoSide); } catch {}
  const keep = { symbol: S.symbol, tf: S.tf, type: S.chartType, ind: JSON.stringify(S.indicators), smc: { ...S.smc }, drawings: JSON.stringify(S.drawings), scripts: JSON.stringify(S.scripts || []), panel: S.panel };
  const j = async (u, o) => { const r = await fetch(u, o); const b = await r.json(); if (!r.ok) throw new Error(b.error || r.status); return b; };

  // --- chart ---
  for (const type of ['hollow', 'heikin', 'bars', 'line', 'area', 'candles']) await t('chart type: ' + type, () => { C.chartType({ type }); return S.chartType === type; });
  for (const tf of ['1m', '5m', '15m', '1h', '4h', '1d']) await t('timeframe: ' + tf, async () => { await C.tf({ tf }); return S.candles.length > 100 && S.candles.at(-1).close > 0; });
  await t('timeframe back: ' + keep.tf, async () => { await C.tf({ tf: keep.tf }); return S.tf === keep.tf; });
  await t('candles are sorted and unique', () => { for (let i = 1; i < S.candles.length; i++) if (S.candles[i].time <= S.candles[i - 1].time) throw new Error('bad order at ' + i); return true; });
  await t('no broken candles', () => { const bad = S.candles.find(c => ![c.open, c.high, c.low, c.close].every(Number.isFinite) || c.high < c.low); if (bad) throw new Error('bad candle ' + bad.time); return true; });
  await t('replay', () => { C.replay({ time: -150 }); C.replay({ action: 'step', n: 5 }); const on = S.replay != null; C.replay({ action: 'exit' }); return on && S.replay == null; });
  await t('zoom / goto / fit', () => { C.zoom({ bars: 80 }); C.goto({ time: -40 }); C.fit(); C.zoom({ bars: 160 }); return true; });
  await t('screenshot', () => { const r = C.screenshot(); return r.width > 100 && r.dataUrl.length > 1000; });

  // --- drawings ---
  await t('all drawing types', () => C.draw({ items: [
    { type: 'hline', price: S.candles.at(-1).close, text: 't' }, { type: 'vline', time: -10 }, { type: 'trend', points: [[-30, S.candles.at(-30).low], [-3, S.candles.at(-3).low]] },
    { type: 'ray', points: [[-30, S.candles.at(-30).low], [-3, S.candles.at(-3).low]] }, { type: 'extended', points: [[-20, S.candles.at(-20).low], [-5, S.candles.at(-5).low]] },
    { type: 'rect', top: S.candles.at(-1).close + 3, bottom: S.candles.at(-1).close - 3, from: -20 }, { type: 'fib', points: [[-40, S.candles.at(-40).low], [-2, S.candles.at(-2).high]] },
    { type: 'arrow', points: [[-10, S.candles.at(-10).low], [-2, S.candles.at(-2).high]] }, { type: 'path', points: [[-1, S.candles.at(-1).close], [5, S.candles.at(-1).close - 5], [10, S.candles.at(-1).close + 5]] },
    { type: 'text', points: [[-15, S.candles.at(-15).high]], text: 'x' }, { type: 'marker', points: [[-8, S.candles.at(-8).low]], dir: 'up' }, { type: 'circle', points: [[-12, S.candles.at(-12).high], [-6, S.candles.at(-6).low]] },
    { type: 'measure', points: [[-25, S.candles.at(-25).low], [-5, S.candles.at(-5).high]] },
    { type: 'long', entry: S.candles.at(-1).close, sl: S.candles.at(-1).close - 5, tp: S.candles.at(-1).close + 10 }, { type: 'short', entry: S.candles.at(-1).close, sl: S.candles.at(-1).close + 5, tp: S.candles.at(-1).close - 10 },
  ] }).ids.length === 15);
  await t('undo / redo', () => { const n = S.drawings.length; document.querySelector('#undoBtn').click(); const u = S.drawings.length; document.querySelector('#redoBtn').click(); return u < n && S.drawings.length === n; });
  await t('candle markers', () => { C.mark({ items: [{ time: -4, dir: 'up', text: 'm' }] }); C.clearMarks(); return true; });
  await t('spotlight', () => C.spotlight({ price: S.candles.at(-1).close, ms: 300 }).ok);
  await t('drawings restored', () => { S.drawings.splice(0, S.drawings.length, ...JSON.parse(keep.drawings)); return S.drawings.length === JSON.parse(keep.drawings).length; });

  // --- indicators, smart money, scripts ---
  await t('all indicators', () => { for (const n of ['ema', 'sma', 'vwap', 'bb', 'volume', 'rsi', 'macd', 'atr']) C.indicator({ action: 'add', name: n }); return S.indicators.length >= 8; });
  await t('smart-money overlays', () => { const r = { ...C.smc({ all: true }) }; C.smc({ all: false, ...keep.smc }); return r.ob && r.fvg && r.sessions; });
  await t('custom script + sandbox', async () => { const good = await C.script({ name: '__selftest', code: 'plot("ema", ta.ema(close, 21)); mark(10, "up", "t");' }); const bad = await C.script({ name: '__selftest_bad', code: 'fetch("http://127.0.0.1")' }); S.scripts = (S.scripts || []).filter(x => !x.name.startsWith('__selftest')); if (!good.ok) throw new Error('good script failed: ' + good.error); if (bad.ok) throw new Error('sandbox let a network call through!'); return true; });
  await t('indicators restored', () => { S.indicators = JSON.parse(keep.ind); S.scripts = JSON.parse(keep.scripts); C.indicator({ action: 'none' }); return S.indicators.length === JSON.parse(keep.ind).length; });

  // --- analysis, scanner, backtest, playbook ---
  await t('analysis', () => ['bullish', 'bearish', 'neutral'].includes(C.analyze().bias));
  await t('scanner', async () => (await j('/api/scan', { method: 'POST', body: JSON.stringify({ tfs: ['15m', '1h'] }) })).rows.every(r => !r.error));
  await t('backtest', async () => (await j('/api/backtest', { method: 'POST', body: JSON.stringify({ strategy: 'london_orb', tf: '15m', bars: 3000 }) })).trades >= 0);
  await t('decision engine', async () => { const c = await j('/api/desk/confluence'); return c.longScore + c.shortScore === 100; });
  await t('conditions + timeline', async () => (await j('/api/desk/conditions')).slots.length === 96);
  await t('news headlines', async () => (await j('/api/desk/news')).length > 0);
  await t('playbook', async () => Array.isArray(await j('/api/desk/playbook')));
  await t('ideas feed', async () => Array.isArray(await j('/api/desk/ideas')));

  // --- alerts, paper account, chat ---
  await t('price alert add/remove', async () => { const a = await j('/api/alerts', { method: 'POST', body: JSON.stringify({ symbol: S.symbol, price: S.candles.at(-1).close + 500, cond: 'above' }) }); await j('/api/alerts?id=' + a.id, { method: 'DELETE' }); return !!a.id; });
  await t('paper account', async () => { const p = await j('/api/paper'); return p.equity > 0 && Array.isArray(p.positions); });
  await t('paper rejects a bad stop', async () => { try { await j('/api/paper/open', { method: 'POST', body: JSON.stringify({ symbol: S.symbol, side: 'buy', lots: 0.01, sl: S.candles.at(-1).close + 50 }) }); return false; } catch (e) { return /wrong side|closed/i.test(e.message); } });
  await t('notifications', async () => Array.isArray((await j('/api/notify')).list));
  await t('chat history', async () => Array.isArray(await j('/api/chats')));
  for (const p of ['chat', 'trade', 'backtest', 'analysis', 'scan', 'alerts', 'objects']) await t('panel: ' + p, async () => { C.panel({ panel: p }); await wait(60); return document.querySelector('#p-' + p)?.classList.contains('on'); });
  if (document.body.classList.contains('vsc')) await t('VS Code look: menus, tabs, explorer, status bar', async () => {
    const q = s => document.querySelector(s); C.panel({ panel: 'trade' }); C.panel({ panel: 'chat' });
    const both = q('#p-trade').classList.contains('on') && q('#p-chat').classList.contains('on'); // desk left + chat right together
    q('.vm button').click(); const menu = q('#menu').classList.contains('on'); q('.vm button').click();
    q('#rail [data-p=explorer]').click(); const tree = document.querySelectorAll('.vr[data-t=m]').length === S.watchlist.length;
    return both && menu && tree && document.querySelectorAll('.vt.on').length === 1 && q('#vstatus').textContent.includes('Paper');
  });
  if (document.body.classList.contains('agy')) await t('Antigravity look: sidebar slides smoothly', async () => {
    const seen = new Set(), b = document.querySelector('.at-l > .vlay'), slide = () => new Promise(done => {
      const g = []; let last = performance.now(), t0 = last; b.click();
      const f = n => { seen.add(Math.round(document.querySelector('#panel').getBoundingClientRect().left)); g.push(n - last); last = n; n - t0 < 520 ? requestAnimationFrame(f) : done(g.slice(1).sort((x, y) => x - y)); }; requestAnimationFrame(f);
    });
    const a = await slide(), c = await slide(), mid = Math.max(a[a.length >> 1], c[c.length >> 1]), slow = Math.max(a.at(-1), c.at(-1));
    window.__slide = { frames: a.length, mid: +mid.toFixed(1), slow: +slow.toFixed(1) };
    if (seen.size < 6) throw new Error('the sidebar jumped instead of sliding');
    if (mid > 34) throw new Error(`median frame ${mid.toFixed(0)}ms, slowest ${slow.toFixed(0)}ms`);
    return true;
  });
  await t('divider: moves, and always lets go', async () => {
    const r = document.querySelector('#resizer'), p = document.querySelector('#panel'), old = localStorage.kairoPanelW, css = document.documentElement.style.getPropertyValue('--panelW');
    const ev = (n, x, buttons) => r.dispatchEvent(new PointerEvent(n, { pointerId: 77, button: 0, buttons, clientX: x, bubbles: true })), w0 = p.getBoundingClientRect().width;
    const dir = document.body.classList.contains('agy') ? 1 : -1; ev('pointerdown', 500, 1); ev('pointermove', 500 + 40 * dir, 1); await wait(80); const w1 = p.getBoundingClientRect().width;
    ev('pointercancel', 540, 0); const free = !document.body.classList.contains('sizing');
    if (css) document.documentElement.style.setProperty('--panelW', css); if (old) localStorage.kairoPanelW = old; else delete localStorage.kairoPanelW;
    return free && Math.abs(w1 - w0 - 40) < 3;
  });
  if (document.body.classList.contains('agy')) await t('divider with the sidebar closed: no gap, marks stay on the candles', async () => {
    const q = s => document.querySelector(s), app = q('#app'), was = app.classList.contains('noside'), css = document.documentElement.style.getPropertyValue('--panelW'), old = localStorage.kairoPanelW;
    if (!was) { q('.at-l > .vlay').click(); await wait(600); }
    const r = q('#resizer'), ev = (n, x, buttons) => r.dispatchEvent(new PointerEvent(n, { pointerId: 78, button: 0, buttons, clientX: x, bubbles: true })), L = () => Math.round(q('#panel').getBoundingClientRect().left), l0 = L();
    ev('pointerdown', 500, 1); ev('pointermove', 440, 1); await wait(250);
    const l1 = L(), a = q('#chart').getBoundingClientRect(), b = q('#overlay').getBoundingClientRect(), same = Math.abs(a.left - b.left) < 2 && Math.abs(a.width - b.width) < 2;
    ev('pointerup', 440, 0); await wait(200); const c = q('#chart').getBoundingClientRect(), w = q('#chartWrap').getBoundingClientRect(), fits = Math.abs(c.width - w.width) < 2;
    if (css) document.documentElement.style.setProperty('--panelW', css); if (old) localStorage.kairoPanelW = old; else delete localStorage.kairoPanelW;
    if (!was) { q('.at-l > .vlay').click(); await wait(600); }
    if (l0 !== l1) throw new Error('the sidebar space opened while dragging'); if (!same) throw new Error('marks and candles use different sizes'); return fits;
  });
  if (document.body.classList.contains('toolhide')) await t('drawing tools: hidden, slide in at the edge, hide again', async () => {
    const o = () => +getComputedStyle(document.querySelector('#tools')).opacity, w = document.querySelector('#chartWrap'), r = w.getBoundingClientRect(), mv = x => w.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + x, clientY: r.top + 200, bubbles: true }));
    mv(400); await wait(700); const a = o(); mv(6); await wait(500); const b = o(); mv(400); await wait(800); return a === 0 && b === 1 && o() === 0;
  });
  await t('chat: new words stay inside their sentence', async () => {
    const box = document.createElement('div'); box.className = 'cx-md'; box.innerHTML = '<p>one <span class="cx-nw">two</span> <code><span class="cx-nw">3,584</span></code> <span class="cx-nw">three</span></p>'; document.querySelector('#chatLog').append(box);
    const ok = [...box.querySelectorAll('.cx-nw')].every(n => getComputedStyle(n).display === 'inline' && getComputedStyle(n).borderBottomWidth === '0px'); box.remove(); return ok;
  });
  await t('chat: lists keep their numbers and sub-points', async () => {
    const { md } = await import('/chat.js'), d = document.createElement('div'); d.innerHTML = md('1. one\n   - sub\n\n2. two\n\n3. three\n\n> note');
    return d.querySelectorAll(':scope > ol').length === 1 && d.querySelector('ol').children.length === 3 && !!d.querySelector('ol ul li') && !!d.querySelector('blockquote');
  });
  await t('chat: a lost piece is repaired, another chat stays out', async () => {
    const c = await import('/chat.js'), q = s => document.querySelectorAll('#chatLog ' + s), busy = () => document.querySelector('#chatBox').classList.contains('busy');
    if (busy()) return true; // never disturb a real answer
    const id = 'selftest' + Date.now(), m = { id, role: 'assistant', model: 'opus', modelLabel: 'Opus 5.6', at: Date.now(), tools: [], blocks: [] }, n = q('.cx-a').length;
    try {
      c.chatEvent({ type: 'start', chat: 'not-this-one', user: { role: 'user', text: 'x' }, msg: { ...m, id: id + 'b' } }); const alone = q('.cx-a').length === n && !busy();
      c.chatEvent({ type: 'start', user: { role: 'user', text: 'test' }, msg: m }); const on = busy();
      c.chatEvent({ type: 'delta', id, text: 'Hello ' }); c.chatEvent({ type: 'end', msg: { ...m, ms: 5, text: 'Hello big world', blocks: [{ type: 'text', text: 'Hello big world' }] } });
      await wait(900); const v = [...q('.cx-a')].at(-1); return alone && on && !busy() && /Hello big world/.test(v.innerText) && v.classList.contains('done');
    } finally { await c.loadChat(); }
  });
  await t('model menu opens and closes', async () => {
    const b = document.querySelector('#modelBtn'), m = document.querySelector('#menu'); if (!b.offsetParent) return true; b.click(); await wait(350); const ok = m.classList.contains('mm') && m.querySelectorAll('[data-m]').length >= 5 && !!m.querySelector('[data-u]');
    b.click(); await wait(300); return ok && !m.classList.contains('on');
  });
  if (keepSide && keepSide !== 'explorer') C.panel({ panel: keepSide });
  C.panel({ panel: keep.panel || null });
  await t('symbol switch and back', async () => { await C.symbol({ symbol: 'XAGUSDT' }); const ok = S.symbol === 'XAGUSDT' && S.candles.length > 50; await C.symbol({ symbol: keep.symbol }); return ok && S.symbol === keep.symbol; });
  await t('Nasdaq: live, in index points', async () => { await C.symbol({ symbol: 'nasdaq' }); const p = S.candles.at(-1)?.close; const ok = S.symbol === 'QQQUSDT' && S.candles.length > 50 && p > 5000 && S.scale > 30; await C.symbol({ symbol: keep.symbol }); return ok && S.symbol === keep.symbol; });
  await t('question box: OK, Cancel, Escape', async () => {
    const go = async f => { const p = C.askText({ title: 'Test', value: 'abc' }); await wait(40); f(document.querySelector('dialog.ask:not(.out)')); return p; }; // .out = one that is fading away
    const ok = await go(d => { d.querySelector('input').value = ' hi '; d.querySelector('[data-a=ok]').click(); }), no = await go(d => d.querySelector('[data-a=no]').click()), esc = await go(d => d.dispatchEvent(new Event('cancel')));
    return ok === 'hi' && no === null && esc === null && !document.querySelector('dialog.ask:not(.out)');
  });
  await t('ticket: lots from risk', async () => {
    const q = s => document.querySelector(s), keepV = ['#tkLots', '#tkSl', '#tkTp'].map(s => q(s).value); C.panel({ panel: 'trade' }); q('.tk-side .buy').click();
    const px = S.candles.at(-1).close; q('#tkSl').value = (px * 0.997).toFixed(2); q('#tkSl').dispatchEvent(new Event('input')); q('#tkRisk [data-r="1"]').click();
    const pct = +(/([\d.]+)%/.exec(q('#tkInfo').textContent) || [])[1], lots = +q('#tkLots').value;
    ['#tkLots', '#tkSl', '#tkTp'].forEach((s, i) => { q(s).value = keepV[i]; }); q('#tkSl').dispatchEvent(new Event('input')); C.panel({ panel: keep.panel || null });
    return lots >= 0.01 && pct <= 1 && pct > 0.6 || (() => { throw new Error('lots ' + lots + ' risk ' + pct); })();
  });
  await t('previous day is a full trading day', async () => { const r = await j('/api/cmd', { method: 'POST', body: JSON.stringify({ cmd: 'sessionLevels', args: { symbol: 'XAUUSDT' } }) }); const k = r.result.keyLevels; return k.pdh > k.pdl && r.result.todaySriLankaTime.usCashOpen.length === 5; });
  await t('market read: one answer with evidence', async () => { const r = await j('/api/read?symbol=' + S.symbol); return r.headline.length < 60 && r.why.length >= 3 && r.odds.cases > 50 && document.querySelector('.rb b')?.textContent.length > 3; });
  await t('candle values keep their letters while hovering', async () => {
    const c = S.candles, seen = []; const { morph } = await import('/lib/smooth.js'), box = document.createElement('div'), row = (past, k) => `<div>${past ? '<span data-key="past">Mon</span>' : ''}${['O', 'H', 'L', 'C'].map((l, i) => `<span data-key="k${l}">${l}</span><span data-key="v${l}">${[k.open, k.high, k.low, k.close][i].toFixed(2)}</span>`).join('')}</div>`;
    for (let i = 0; i < 12; i++) { morph(box, row(i % 2, c[c.length - 1 - i * 3])); await wait(35); } await wait(600);
    const s = [...box.firstElementChild.children].filter(x => /^k/.test(x.dataset.key)).map(x => x.textContent).join(''), v = box.querySelector('[data-key=vC]').textContent, real = [...document.querySelectorAll('.lg-ohlc .lg-k')].map(x => x.textContent).join('');
    return s === 'OHLC' && v === c[c.length - 34].close.toFixed(2) && /^OHLCV?$/.test(real) || (() => { throw new Error(s + ' ' + v + ' ' + real); })();
  });
  await t('chart bar hides and comes back', async () => { const was = C.hud({}), q = document.querySelector('#legend'); C.hud({ off: true }); const gone = getComputedStyle(q).display === 'none'; C.hud({ off: false }); const back = getComputedStyle(q).display !== 'none'; C.hud(was); return gone && back; });
  await t('one plan at a time, others untouched', () => { const n = S.drawings.length, p = S.candles.at(-1).close, a = { side: 'long', entry: p, stop: p * .99, target: p * 1.02 }; C.planDraw({ side: 'wait' }); const base = S.drawings.length; C.planDraw(a); C.planDraw(a); const one = S.drawings.length === base + 1; document.querySelector('#undoBtn').click(); document.querySelector('#undoBtn').click(); document.querySelector('#undoBtn').click(); return one && S.drawings.length === n; });
  await t('fast switching never mixes markets', async () => {
    const L = [['QQQUSDT', 5000, 1e6], ['XAGUSDT', 5, 1000], ['XAUUSDT', 1500, 9000]]; // each market's possible price range
    for (let i = 0; i < 6; i++) { C.symbol({ symbol: L[i % 3][0] }); await wait(i * 40); }
    for (const [sym, lo, hi] of L) { await C.symbol({ symbol: sym }); await wait(250); if (S.symbol !== sym || S.candles.length < 100 || S.candles.some((k, i) => k.low < lo || k.high > hi || (i && k.time <= S.candles[i - 1].time))) throw new Error('wrong candles on ' + sym); }
    await C.symbol({ symbol: keep.symbol }); return S.symbol === keep.symbol;
  });
  await t('a market that does not exist changes nothing', async () => { const was = S.symbol; let said = ''; try { await C.symbol({ symbol: 'QWXYZ' }); } catch (e) { said = e.message; } return said.length > 5 && S.symbol === was && S.candles.length > 100; });
  await t('forex without MetaTrader: says so, never shows another price', async () => {
    const real = window.fetch, no = (b, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }));
    window.fetch = (u, o) => (/\/api\/klines\?symbol=USDCHF/.test(u) ? no({ ok: false, error: 'closed' }, 400) : /\/api\/mt5$/.test(u) ? no({ ok: false, why: 'MetaTrader 5 is not open' }) : real(u, o));
    try {
      await C.symbol({ symbol: 'USDCHF' }); await C.tf({ tf: S.tf === '2h' ? '6h' : '2h' }); // a timeframe nobody has loaded yet
      const q = x => document.querySelector(x).textContent, card = document.body.classList.contains('nofeed') && /closed/.test(q('#noFeed b')) && !document.querySelector('#noFeed button').hidden, px = q('#px');
      if (!card || !/USDCHF/.test(q('#legend')) || !(px === '—' || +px < 5)) throw new Error('card ' + card + ' name ' + q('#legend').slice(0, 20) + ' price ' + px);
    } finally { window.fetch = real; delete S.charts.USDCHF; await C.symbol({ symbol: keep.symbol }); await C.tf({ tf: keep.tf }); }
    return !document.body.classList.contains('nofeed') && S.candles.length > 100;
  });
  await t('today\'s change means the same everywhere', async () => { const o = (await j('/api/tickers')).tickers[S.symbol]?.open; return !o || S.tickers[S.symbol].open === o; });
  await t('market search: opens, Escape closes it', async () => { const m = document.querySelector('#menu'); document.querySelector('#symBtn').click(); await wait(120); const on = m.classList.contains('on'); (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(260); return on && !m.classList.contains('on'); });
  await t('a closed panel does no work', async () => { const was = S.panel; C.panel({ panel: null }); await wait(300); let n = 0; const o = new MutationObserver(l => { n += l.length; }); for (const e of document.querySelectorAll('#wlList, #posList, #histList, #scanOut, #alertList, #objList')) o.observe(e, { subtree: true, childList: true, characterData: true, attributes: true }); await wait(1500); o.disconnect(); C.panel({ panel: was || null }); return n === 0; });
  const visible = await Promise.race([new Promise(r => requestAnimationFrame(() => r(true))), wait(1200).then(() => false)]);
  if (visible) await t('each chart keeps its own setup', async () => { // needs a window that is being drawn
    const other = keep.symbol === 'XAGUSDT' ? 'ETHUSDT' : 'XAGUSDT', had = structuredClone(S.charts[other]); const X = window.kairo.chart;
    const pic = () => JSON.stringify([S.tf, S.chartType, S.indicators.map(i => i.name + JSON.stringify(i.params)), S.smc, S.drawings.length]);
    const zoom = () => { const r = X.timeScale().getVisibleLogicalRange(); return Math.round(r.to - r.from); };
    const drawn = async () => { for (let i = 0; i < 4; i++) await Promise.race([new Promise(r => requestAnimationFrame(r)), wait(400)]); }; // the zoom is only real once drawn
    await drawn(); const r0 = X.timeScale().getVisibleLogicalRange(), n0 = S.candles.length;
    X.timeScale().setVisibleLogicalRange({ from: n0 - 90, to: n0 + 10 }); await drawn();
    const mine = pic(), z = zoom();
    await C.symbol({ symbol: other }); const orig = S.drawings.length;
    await C.tf({ tf: S.tf === '1h' ? '30m' : '1h' }); C.chartType({ type: 'line' }); C.indicator({ action: 'add', name: 'rsi' }); C.smc({ sweeps: !S.smc.sweeps });
    C.draw({ items: [{ type: 'hline', price: S.candles.at(-1).close }] }); await wait(100); const theirs = pic();
    await C.symbol({ symbol: keep.symbol }); await drawn(); const same = pic() === mine && Math.abs(zoom() - z) <= 2;
    await C.symbol({ symbol: other }); const kept = pic() === theirs;
    S.drawings.splice(orig); await C.symbol({ symbol: keep.symbol });
    await drawn(); X.timeScale().setVisibleLogicalRange({ from: r0.from - n0 + S.candles.length, to: r0.to - n0 + S.candles.length }); await drawn(); // your own zoom back
    if (had) S.charts[other] = had; else delete S.charts[other];
    return same && kept ? true : (() => { throw new Error('same=' + same + ' kept=' + kept + ' zoom ' + z + '->' + zoom()); })();
  });
  await C.tf({ tf: keep.tf }); C.chartType({ type: keep.type });
  if (!keepSide || keepSide === 'explorer') { if (localStorage.kairoSide && localStorage.kairoSide !== '"explorer"') document.querySelector('.aback')?.click(); } else C.panel({ panel: keepSide }); // your side panel, as it was
  await wait(1500);
  removeEventListener('error', onErr); removeEventListener('unhandledrejection', onErr);
  const fails = out.filter(x => x[0] === 'FAIL');
  return { passed: out.length - fails.length, failed: fails.length, fails, pageErrors: errs };
}
