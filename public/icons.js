// Market icons (round, 32x32, drawn inline so they work offline). symIcon('XAUUSDT') -> svg markup.
const coin = (bg, inner) => `<svg class="mico" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="${bg}"/>${inner}</svg>`;
const bars = (top, side) => `<g fill="${top}"><path d="M12.6 8.5h6.8l2.1 6h-11z"/><path d="M6.9 16.6h6.8l2.1 6h-11z"/><path d="M18.3 16.6h6.8l2.1 6h-11z"/></g><g fill="${side}"><path d="M10.5 14.5h11v1.3h-11z"/><path d="M4.8 22.6h11v1.3h-11z"/><path d="M16.2 22.6h11v1.3h-11z"/></g>`;
const word = (t, size) => `<text x="16" y="${16 + size * 0.36}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="${size}" fill="#fff">${t}</text>`;

const ICONS = {
  XAU: coin('#c8951a', bars('#ffe9a3', '#8f6508')),
  XAG: coin('#7d8790', bars('#f3f6f8', '#525b63')),
  QQQ: coin('#0090ba', word('100', 14)),
  BTC: coin('#f7931a', '<path fill="#fff" d="M23.189 14.02c.314-2.096-1.283-3.223-3.465-3.975l.708-2.84-1.728-.43-.69 2.765c-.454-.114-.92-.22-1.385-.326l.695-2.783L15.596 6l-.708 2.839c-.376-.086-.746-.17-1.104-.26l.002-.009-2.384-.595-.46 1.846s1.283.294 1.256.312c.7.175.826.638.805 1.006l-.806 3.235c.048.012.11.03.18.057l-.183-.045-1.13 4.532c-.086.212-.303.531-.793.41.018.025-1.256-.313-1.256-.313l-.858 1.978 2.25.561c.418.105.828.215 1.231.318l-.715 2.872 1.727.43.708-2.84c.472.127.93.245 1.378.357l-.706 2.828 1.728.43.715-2.866c2.948.558 5.164.333 6.097-2.333.752-2.146-.037-3.385-1.588-4.192 1.13-.26 1.98-1.003 2.207-2.538zm-3.95 5.538c-.533 2.147-4.148.986-5.32.695l.95-3.805c1.172.293 4.929.872 4.37 3.11zm.535-5.569c-.487 1.953-3.495.96-4.47.717l.86-3.45c.975.243 4.118.696 3.61 2.733z"/>'),
  ETH: coin('#627eea', '<g fill="#fff"><path fill-opacity=".6" d="M16.498 4v8.87l7.497 3.35z"/><path d="M16.498 4 9 16.22l7.498-3.35z"/><path fill-opacity=".6" d="M16.498 21.968v6.027L24 17.616z"/><path d="M16.498 27.995v-6.028L9 17.616z"/><path fill-opacity=".2" d="m16.498 20.573 7.497-4.353-7.497-3.348z"/><path fill-opacity=".6" d="m9 16.22 7.498 4.353v-7.701z"/></g>'),
  SOL: coin('#111', '<path fill="#19fb9b" d="M10.6 9h14l-3.2 3.4h-14z"/><path fill="#5bb8d8" d="M7.4 14.3h14l3.2 3.4h-14z"/><path fill="#9945ff" d="M10.6 19.6h14L21.4 23h-14z"/>'),
};
// Forex pairs: two small round flags, the first currency on top.
const star = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`;
const FLAGS = {
  USD: '<circle r="10" fill="#f0f0f0"/><path d="M-9.5-3h19M-9.5 3h19M-7 8h14M-7-8h14" stroke="#d80027" stroke-width="2.6"/><path d="M-10 0A10 10 0 0 1 0-10V0z" fill="#0052b4"/>',
  EUR: `<circle r="10" fill="#0052b4"/>${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<circle cx="${(Math.cos(a * Math.PI / 180) * 5.4).toFixed(2)}" cy="${(Math.sin(a * Math.PI / 180) * 5.4).toFixed(2)}" r="1.2" fill="#ffda44"/>`).join('')}`,
  GBP: '<circle r="10" fill="#0052b4"/><path d="M-7-7 7 7M7-7-7 7" stroke="#f0f0f0" stroke-width="3.4"/><path d="M-7-7 7 7M7-7-7 7" stroke="#d80027" stroke-width="1.2"/><path d="M0-10v20M-10 0h20" stroke="#f0f0f0" stroke-width="5"/><path d="M0-10v20M-10 0h20" stroke="#d80027" stroke-width="2.6"/>',
  JPY: '<circle r="10" fill="#f0f0f0"/><circle r="4.6" fill="#d80027"/>',
  CHF: '<circle r="10" fill="#d80027"/><path d="M0-5.5v11M-5.5 0h11" stroke="#f0f0f0" stroke-width="3.4"/>',
  CAD: '<circle r="10" fill="#f0f0f0"/><path d="M-3.8-9.2A10 10 0 0 0-3.8 9.2zM3.8-9.2A10 10 0 0 1 3.8 9.2z" fill="#d80027"/><path d="M0-4.5 1.3-1.6 3.6-2.2 2.6 1.2 3.8 2.4.6 2.8V5H-.6V2.8L-3.8 2.4-2.6 1.2-3.6-2.2-1.3-1.6z" fill="#d80027"/>',
  AUD: `<circle r="10" fill="#0a3d91"/><path d="M-7-7-1-1M-1-7-7-1M-4-9v9M-9-4h9" stroke="#f0f0f0" stroke-width="1.5"/>${star(-3.5, 5, 2)}${star(5, -3, 1.3)}${star(4, 4.5, 1.3)}`,
  NZD: `<circle r="10" fill="#0a3d91"/><path d="M-7-7-1-1M-1-7-7-1M-4-9v9M-9-4h9" stroke="#f0f0f0" stroke-width="1.5"/>${[[4.5, -4], [7, 1], [2.5, 1], [4.5, 6]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="#d80027" stroke="#fff" stroke-width=".6"/>`).join('')}`,
};
const flagAt = (c, x, y) => `<g transform="translate(${x} ${y})">${FLAGS[c]}</g>`;
export function symIcon(sym = '') {
  const pair = String(sym).toUpperCase();
  if (pair.length === 6 && FLAGS[pair.slice(0, 3)] && FLAGS[pair.slice(3)]) return `<svg class="mico" viewBox="0 0 32 32" aria-hidden="true">${flagAt(pair.slice(3), 21.5, 21.5)}<circle cx="11" cy="11" r="11.6" fill="#000"/>${flagAt(pair.slice(0, 3), 11, 11)}</svg>`;
  const base = String(sym).toUpperCase().replace(/(USDT|USDC|USD)$/, '').replace(/[^A-Z0-9]/g, '');
  return ICONS[base] || coin('#3a3a3a', word(base.slice(0, 2) || '?', 14)); // no logo drawn for this market: its initials
}
