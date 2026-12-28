// The model menu: pick the AI and how hard it thinks. Everything shown is real: the models Kairo can use, your keys, your own use.
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LEVEL = { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high' };
const ABOUT = { auto: 'Quick for facts, deep for trades', low: 'Fastest answers', medium: 'Good for most questions', high: 'Thinks longer', xhigh: 'Slowest, most careful' };
const MARK = {
  gemini: '<svg class="mm-ic" viewBox="0 0 24 24"><defs><linearGradient id="mmG" x1="3" y1="20" x2="21" y2="5" gradientUnits="userSpaceOnUse"><stop stop-color="#34a853"/><stop offset=".22" stop-color="#fbbc04"/><stop offset=".42" stop-color="#4285f4"/><stop offset=".72" stop-color="#4285f4"/><stop offset="1" stop-color="#ea4335"/></linearGradient></defs><path fill="url(#mmG)" d="M12 1.5c.9 5.9 4.6 9.6 10.5 10.5C16.600 12.900 12.900 16.600 12 22.500 11.100 16.600 7.400 12.900 1.500 12 7.400 11.100 11.100 7.400 12 1.500z"/></svg>',
  claude: `<svg class="mm-ic" viewBox="0 0 24 24" stroke="#d97757" stroke-width="2.3" stroke-linecap="round">${[...Array(12)].map((_, i) => { const a = i * Math.PI / 6 + .13, r = i % 2 ? 8.6 : 10; return `<path d="M${(12 + 2 * Math.cos(a)).toFixed(1)} ${(12 + 2 * Math.sin(a)).toFixed(1)}L${(12 + r * Math.cos(a)).toFixed(1)} ${(12 + r * Math.sin(a)).toFixed(1)}"/>`; }).join('')}</svg>`,
};
const line = d => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const CHEV = line('<path d="M8 5.500l4.500 4.500L8 14.500"/>'), TICK = line('<path d="M4.500 10.500l3.500 3.500 7.500-8"/>'), REDO = line('<path d="M15.500 10a5.500 5.500 0 1 1-1.700-4M15.500 3.500V7H12"/>'), INFO = line('<circle cx="10" cy="10" r="6.500"/><path d="M10 9.200v4M10 6.700v.1"/>'), GAUGE = line('<path d="M4.300 15a7.500 7.500 0 1 1 11.400 0zM10 11.500l3-4"/>');

let list = [], now = { model: 'opus', effort: {} }, keys = {}, use = null, C = null, changed = () => {};
const spec = id => list.find(m => m.id === id);
const nameOf = m => (m.provider === 'claude' ? 'Claude ' : '') + m.label;
const levelOf = m => now.effort?.[m.id] || (m.provider === 'gemini' ? m.thinkingLevel.toLowerCase() : 'auto');
const needsKey = m => m.provider === 'gemini' && !keys.gemini?.configured;
export const modelName = () => (spec(now.model) ? nameOf(spec(now.model)) : 'Claude');
const get = async u => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch { return null; } };

function paintButton() {
  const b = $('#modelBtn'), m = spec(now.model); if (!b || !m) return;
  b.innerHTML = `${MARK[m.provider]}<span>${esc(nameOf(m))}</span><em>${LEVEL[levelOf(m)] || ''}</em><svg class="mm-c" viewBox="0 0 10 6" width="8"><path d="M1 1l4 4 4-4" stroke="currentColor" fill="none" stroke-width="1.3"/></svg>`;
  b.title = `${nameOf(m)}, thinking: ${LEVEL[levelOf(m)]}`;
}
export function setModelState(model, effort) { now = { model: spec(model) ? model : 'opus', effort: effort || now.effort }; paintButton(); changed(); }
async function choose(model, effort) {
  const before = now;
  setModelState(model, effort ? { ...now.effort, [model]: effort } : now.effort); C.closeMenu();
  try { const r = await fetch('/api/chat/model', { method: 'POST', body: JSON.stringify({ model, effort }) }); if (!r.ok) throw 0; const j = await r.json(); setModelState(j.model, j.effort); }
  catch { setModelState(before.model, before.effort); C.toast('Not changed', 'Kairo could not save that. Try again.'); }
}

// ---------- the small panel beside the menu ----------
let hideT = 0;
const fly = () => { let f = $('#modelFly'); if (!f) { f = document.createElement('div'); f.id = 'modelFly'; f.className = 'menu mm'; document.body.append(f); f.addEventListener('pointerdown', e => e.stopPropagation()); f.onmouseenter = () => clearTimeout(hideT); f.onmouseleave = later; } return f; };
const hide = () => { clearTimeout(hideT); $('#modelFly')?.classList.remove('on'); document.querySelectorAll('#menu .mm-r.open').forEach(x => x.classList.remove('open')); };
function later() { clearTimeout(hideT); hideT = setTimeout(hide, 220); }
function beside(row, html, onclick) {
  clearTimeout(hideT); hide(); const f = fly(); f.innerHTML = html; f.onclick = onclick || null; row.classList.add('open');
  const r = $('#menu').getBoundingClientRect(), y = row.getBoundingClientRect();
  const right = r.right + 6 + f.offsetWidth < innerWidth - 8;
  f.style.left = (right ? r.right + 6 : Math.max(8, r.left - f.offsetWidth - 6)) + 'px';
  f.style.top = Math.max(8, Math.min(y.top - 6, innerHeight - f.offsetHeight - 10)) + 'px'; f.classList.add('on');
}
const levels = (row, m) => beside(row, `<div class="mm-h"><span>Thinking</span></div>${['auto', ...m.levels].filter(l => l !== 'auto' || m.provider === 'claude').map(l => `<button type="button" class="mm-r two" data-l="${l}"><span class="mm-n">${LEVEL[l]}<small>${ABOUT[l]}</small></span><i>${levelOf(m) === l ? TICK : ''}</i></button>`).join('')}`,
  e => { const l = e.target.closest('[data-l]')?.dataset.l; if (l) choose(m.id, l); });
function usage(row) {
  if (!use) return; const n = (v, w) => `${v} ${w}${v === 1 ? '' : 's'}`;
  beside(row, `<div class="mm-h"><span>Your use in Kairo</span></div><div class="mm-u"><p><span>Today</span><b>${n(use.today, 'answer')}</b></p><p><span>Last 7 days</span><b>${n(use.week, 'answer')}</b></p><p><span>Things checked</span><b>${use.stepsWeek}</b></p>${use.week ? `<p><span>Average time</span><b>${Math.round(use.msWeek / use.week / 1000)}s</b></p>` : ''}${use.models.slice(0, 4).map(x => `<p><span>${esc(x.name)}</span><b>${x.n}</b></p>`).join('')}</div>`);
}

function build(m) {
  m.classList.add('mm'); hide();
  const okG = keys.gemini?.configured;
  m.innerHTML = `<div class="mm-h"><span>Model</span><button type="button" class="mm-re" title="Refresh">${REDO}</button></div>
    ${list.map(x => `<button type="button" class="mm-r" data-m="${x.id}">${MARK[x.provider]}<span class="mm-n">${esc(nameOf(x))}<em>${needsKey(x) ? 'Needs a key' : LEVEL[levelOf(x)]}</em></span><i class="mm-i" title="${esc(x.desc)}">${INFO}</i><i class="mm-e">${x.id === now.model ? TICK : CHEV}</i></button>`).join('')}
    <hr><button type="button" class="mm-r" data-u="1"><span class="mm-g">${GAUGE}</span><span class="mm-n">View usage</span><i class="mm-e">${CHEV}</i></button>
    <hr><div class="mm-k"><span><b>Keys</b><small>${okG ? 'Gemini is ready' : 'Gemini needs a key'}</small></span><button type="button" data-k="1">${okG ? 'Manage keys' : 'Add Gemini key'}</button></div>`;
  m.querySelectorAll('.mm-r').forEach(r => {
    const x = spec(r.dataset.m);
    r.onmouseenter = () => { clearTimeout(hideT); if (r.dataset.u) usage(r); else if (needsKey(x)) hide(); else levels(r, x); };
    r.onmouseleave = later;
    r.onclick = () => { if (r.dataset.u) usage(r); else if (needsKey(x)) C.openKeys($('#modelBtn')); else choose(x.id); };
  });
  m.querySelector('[data-k]').onclick = () => C.openKeys($('#modelBtn'));
  m.querySelector('.mm-re').onclick = async e => { const b = e.currentTarget; b.classList.add('spin'); await Promise.all([refresh(), new Promise(r => setTimeout(r, 500))]); if (m.classList.contains('mm') && m.classList.contains('on')) build(m); };
}
export async function refresh() {
  const [a, b, c] = await Promise.all([get('/api/chat/models'), get('/api/chat/status'), get('/api/chat/usage')]);
  if (a) list = a; if (b) { keys = b.providers; now = { model: spec(b.model) ? b.model : 'opus', effort: b.effort || {} }; } if (c) use = c;
  paintButton(); changed();
}
export async function initModels(c, onChange) {
  C = c; changed = onChange || changed;
  $('#modelBtn').onclick = e => { const b = e.currentTarget; if (C.menuAnchor() === b) return C.closeMenu(); C.openMenu(b, build, 'up'); refresh().then(() => { if (C.menuAnchor() === b && $('#menu').classList.contains('mm') && !$('#modelFly')?.classList.contains('on')) build($('#menu')); }); };
  new MutationObserver(() => { if (!$('#menu').classList.contains('on')) hide(); }).observe($('#menu'), { attributes: true, attributeFilter: ['class'] });
  await refresh();
}
