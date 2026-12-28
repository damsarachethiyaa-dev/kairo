// Who may talk to Kairo's server: this app's own page and tools on this PC, never another website you have open.

// h = request headers, port = our port, api = the path is under /api
export function allowed(h, port, api = true) {
  const home = [`localhost:${port}`, `127.0.0.1:${port}`];
  if (!home.includes(String(h.host || '').toLowerCase())) return false; // another name that points here (DNS rebinding)
  if (h.origin && !home.some(x => h.origin === 'http://' + x)) return false;
  const site = h['sec-fetch-site']; // browsers send this themselves; a page cannot fake it
  if (!site || site === 'same-origin' || site === 'none') return true;
  return !api && h['sec-fetch-mode'] === 'navigate'; // a link to the app itself is fine
}

// Reads a JSON body. Whole pieces are joined first, so letters outside English never break at a piece edge.
export function readBody(req, max = 40e6) {
  return new Promise((yes, no) => {
    const parts = []; let size = 0; const bad = (status, m) => no(Object.assign(new Error(m), { status }));
    req.on('data', x => { size += x.length; if (size > max) { bad(413, 'That is too large to send.'); parts.length = 0; req.pause(); } else parts.push(x); });
    req.on('end', () => {
      if (!size) return yes({});
      let v; try { v = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return bad(400, 'The request was not readable.'); }
      v && typeof v === 'object' ? yes(v) : bad(400, 'The request was not readable.');
    });
    req.on('error', () => bad(400, 'The request was cut off.')); req.on('close', () => bad(400, 'The request was cut off.'));
  });
}

// Saved settings must have the right shape, or a small bug in the page could damage them for good.
const obj = v => !!v && typeof v === 'object' && !Array.isArray(v), sym = v => typeof v === 'string' && /^[A-Z0-9_]{3,24}$/.test(v);
export const SHAPES = {
  symbol: sym, tf: v => typeof v === 'string' && /^\d{1,2}[mhdw]$/.test(v), chartType: v => typeof v === 'string' && v.length < 40,
  drawings: v => obj(v) && Object.values(v).every(Array.isArray), indicators: Array.isArray, smc: obj, charts: obj,
  watchlist: v => Array.isArray(v) && v.every(sym), notes: Array.isArray, scripts: Array.isArray,
};
export const fileName = (s, other) => String(s || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || other;
export const whole = (v, other, min, max) => { const n = Math.floor(+v); return v !== null && v !== '' && Number.isFinite(n) && n >= min ? Math.min(n, max) : other; };
