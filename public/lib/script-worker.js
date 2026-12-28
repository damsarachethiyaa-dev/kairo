// Sandbox for custom indicators written by Claude (or by hand).
// Runs in a Web Worker: no DOM, and network/import APIs are removed before user code runs.
const BLOCK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'WebTransport', 'navigator', 'Request', 'Response'];
// remove from the global object and every prototype it inherits from
for (let o = self; o; o = Object.getPrototypeOf(o)) for (const k of BLOCK) { try { if (Object.prototype.hasOwnProperty.call(o, k)) delete o[k]; } catch {} }
for (const k of BLOCK) { try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch {} }

const fmtC = {}, offC = new Map();
function clock(t, tz) {
  const hk = Math.floor(t / 3600), key = tz + hk; let h = offC.get(key);
  if (h === undefined) { fmtC[tz] ||= new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }); h = +fmtC[tz].format(new Date(hk * 3600e3)); offC.set(key, h); }
  return h + (t % 3600) / 3600;
}
// Helper library exposed as `ta` (all return arrays aligned to candles; null where not ready)
const ta = {
  sma(src, n) { const o = Array(src.length).fill(null); let s = 0; for (let i = 0; i < src.length; i++) { s += src[i]; if (i >= n) s -= src[i - n]; if (i >= n - 1) o[i] = s / n; } return o; },
  ema(src, n) { const o = Array(src.length).fill(null); const k = 2 / (n + 1); let p = null; for (let i = 0; i < src.length; i++) { if (i < n - 1) continue; if (p == null) { let s = 0; for (let j = i - n + 1; j <= i; j++) s += src[j]; p = s / n; } else p = src[i] * k + p * (1 - k); o[i] = p; } return o; },
  rsi(src, n = 14) { const o = Array(src.length).fill(null); let g = 0, l = 0; for (let i = 1; i < src.length; i++) { const d = src[i] - src[i - 1]; if (i <= n) { g += Math.max(d, 0); l += Math.max(-d, 0); if (i === n) { g /= n; l /= n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } else { g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n; o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } return o; },
  atr(c, n = 14) { const o = Array(c.length).fill(null); let p = null; for (let i = 0; i < c.length; i++) { const tr = i ? Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)) : c[i].high - c[i].low; if (i < n) { p = (p || 0) + tr; if (i === n - 1) { p /= n; o[i] = p; } } else { p = (p * (n - 1) + tr) / n; o[i] = p; } } return o; },
  stdev(src, n) { const m = ta.sma(src, n); return src.map((_, i) => { if (m[i] == null) return null; let v = 0; for (let j = i - n + 1; j <= i; j++) v += (src[j] - m[i]) ** 2; return Math.sqrt(v / n); }); },
  highest(src, n) { return src.map((_, i) => i < n - 1 ? null : Math.max(...src.slice(i - n + 1, i + 1))); },
  lowest(src, n) { return src.map((_, i) => i < n - 1 ? null : Math.min(...src.slice(i - n + 1, i + 1))); },
  crossover(a, b, i) { const bv = j => Array.isArray(b) ? b[j] : b; return i > 0 && a[i - 1] != null && a[i] != null && a[i - 1] <= bv(i - 1) && a[i] > bv(i); },
  crossunder(a, b, i) { const bv = j => Array.isArray(b) ? b[j] : b; return i > 0 && a[i - 1] != null && a[i] != null && a[i - 1] >= bv(i - 1) && a[i] < bv(i); },
  change(src, n = 1) { return src.map((v, i) => i < n ? null : v - src[i - n]); },
  hour(t) { return new Date(t * 1000).getUTCHours(); },
  // local clock hour with minutes (9.5 = 09:30); follows summer and winter time
  nyHour(t) { return clock(t, 'America/New_York'); },
  londonHour(t) { return clock(t, 'Europe/London'); },
};

self.onmessage = e => {
  const { code, candles } = e.data;
  try {
    const out = { plots: [], markers: [], signals: [] };
    const plot = (name, values, opts = {}) => out.plots.push({ name: String(name), values: Array.from(values, v => (v == null || !isFinite(v) ? null : +v)), color: opts.color || null, pane: opts.pane === 'below' ? 'below' : 'main', style: opts.style === 'histogram' ? 'histogram' : 'line', width: opts.width || 1.5 });
    const mark = (i, dir, text = '', color) => out.markers.push({ i: +i, dir: dir === 'down' ? 'down' : 'up', text: String(text).slice(0, 20), color });
    // strategy entries: signal(index, 'long'|'short', stopPrice, targetPrice?) — entry at that candle's close
    const signal = (i, dir, sl, tp) => { if (out.signals.length < 5000) out.signals.push({ i: +i, dir: dir === 'short' || dir === -1 ? -1 : 1, sl: +sl, tp: tp == null ? undefined : +tp }); };
    const series = k => candles.map(c => c[k]);
    const api = { candles, open: series('open'), high: series('high'), low: series('low'), close: series('close'), volume: series('volume'), time: series('time'), ta, plot, mark, signal };
    // eslint-disable-next-line no-new-func -- intentional: user/Claude indicator code, isolated in this worker
    new Function(...Object.keys(api), '"use strict";\n' + code)(...Object.values(api));
    if (out.plots.length > 8) out.plots.length = 8;
    if (out.markers.length > 500) out.markers = out.markers.slice(-500);
    self.postMessage({ ok: true, ...out });
  } catch (err) { self.postMessage({ ok: false, error: String(err && err.message || err) }); }
};
