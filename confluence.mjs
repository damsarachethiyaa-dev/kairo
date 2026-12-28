// Kairo confluence engine: scores LONG vs SHORT 0–100 from many independent facts,
// then scales by how tradable the moment is (session, news, volatility).
import { analyze } from './public/lib/analysis.js';

const TFW = { '1d': 3, '4h': 3, '1h': 2, '15m': 1.5, '5m': 1 };

export async function confluence({ klines, conditions, symbol, playbookSignals = [] }) {
  const rows = {};
  await Promise.all(Object.keys(TFW).map(async tf => { try { rows[tf] = analyze(await klines(symbol, tf, 600)); } catch {} }));
  const f = []; // factors: { name, side: 'long'|'short', pts, detail }
  const add = (name, side, pts, detail) => { if (pts > 0) f.push({ name, side, pts: +pts.toFixed(2), detail }); };
  // 1) structure / bias on every timeframe (weighted, higher timeframes count more)
  for (const [tf, w] of Object.entries(TFW)) {
    const a = rows[tf]; if (!a || a.error) continue;
    if (a.bias === 'bullish') add(`${tf} bias`, 'long', w * Math.min(1, a.score / 3), `${tf} bullish (score ${a.score}, trend ${a.trend})`);
    if (a.bias === 'bearish') add(`${tf} bias`, 'short', w * Math.min(1, -a.score / 3), `${tf} bearish (score ${a.score}, trend ${a.trend})`);
    if (a.lastEvent?.type === 'CHoCH' && a.lastEvent.barsAgo <= 12) add(`${tf} change of character`, a.lastEvent.dir === 'bull' ? 'long' : 'short', w * 0.6, `fresh ${a.lastEvent.dir} CHoCH @ ${a.lastEvent.level}, ${a.lastEvent.barsAgo} bars ago`);
  }
  // 2) location in the dealing range (buy discount, sell premium)
  for (const tf of ['4h', '1h']) {
    const pd = rows[tf]?.premiumDiscount; if (!pd) continue;
    if (pd.pct <= 35) add(`${tf} discount`, 'long', 1.5 * (1 - pd.pct / 35) + 0.5, `price at ${pd.pct}% of the ${tf} range (discount)`);
    if (pd.pct >= 65) add(`${tf} premium`, 'short', 1.5 * ((pd.pct - 65) / 35) + 0.5, `price at ${pd.pct}% of the ${tf} range (premium)`);
  }
  // 3) liquidity sweeps and points of interest on the lower timeframes
  for (const tf of ['15m', '5m', '1h']) {
    const a = rows[tf]; if (!a) continue;
    if (a.recentSweep) add(`${tf} liquidity sweep`, a.recentSweep.dir === 'bull' ? 'long' : 'short', tf === '1h' ? 2 : 1.5, `${a.recentSweep.dir} sweep of ${a.recentSweep.level}`);
    for (const z of a.inOB || []) add(`${tf} in order block`, z.dir === 'bull' ? 'long' : 'short', 1, `price inside ${tf} ${z.dir} OB ${z.bottom}–${z.top}`);
    for (const z of a.inFVG || []) add(`${tf} in fair value gap`, z.dir === 'bull' ? 'long' : 'short', 0.7, `price inside ${tf} ${z.dir} FVG ${z.bottom}–${z.top}`);
  }
  // 4) momentum stretch (mean-reversion pressure)
  const r15 = rows['15m']?.rsi;
  if (r15 != null && r15 >= 72) add('15m RSI stretched', 'short', 1, `RSI ${r15}`);
  if (r15 != null && r15 <= 28) add('15m RSI stretched', 'long', 1, `RSI ${r15}`);
  // 5) live playbook signals (backtested setups firing now)
  for (const s of playbookSignals) add(`Playbook: ${s.name}`, s.dir > 0 ? 'long' : 'short', 2.5, `fired ${s.ago} min ago (PF ${s.pf})`);

  const L = f.filter(x => x.side === 'long').reduce((a, x) => a + x.pts, 0), S = f.filter(x => x.side === 'short').reduce((a, x) => a + x.pts, 0);
  const tot = L + S || 1;
  const longScore = Math.round(L / tot * 100), shortScore = 100 - longScore;
  const edge = Math.abs(L - S); const strength = Math.min(100, Math.round(edge / 12 * 100)); // 12 pts of net edge = max
  // tradability: session, news, volatility
  let trade = 100; const caveats = [];
  const st = conditions?.status;
  if (st === 'closed') { trade = 0; caveats.push('market closed'); }
  else if (st === 'avoid') { trade = 10; caveats.push('news / no-trade window'); }
  else if (st === 'caution') { trade = 55; caveats.push(...(conditions.reasons || [])); }
  else if (st === 'quiet') { trade = 65; caveats.push('quiet Asia session'); }
  if (conditions?.volatility?.state === 'high') { trade = Math.round(trade * 0.75); caveats.push('volatility high'); }
  if (conditions?.volatility?.state === 'low') { trade = Math.round(trade * 0.85); caveats.push('volatility low'); }
  const direction = edge < 2 ? 'none' : L > S ? 'long' : 'short';
  const conviction = Math.round(strength * trade / 100);
  const verdict = trade === 0 ? 'Market closed: plan only.' : direction === 'none' ? 'No clear side. Stand aside.' : conviction >= 60 ? `Strong ${direction}. Wait for a trigger.` : conviction >= 35 ? `Leaning ${direction}. Wait for a better spot.` : `Weak ${direction}. Not enough to act on.`;
  return { symbol, at: Math.floor(Date.now() / 1000), direction, longScore, shortScore, strength, tradeability: trade, conviction, verdict, caveats,
    factors: f.sort((a, b) => b.pts - a.pts), byTf: Object.fromEntries(Object.entries(rows).map(([tf, a]) => [tf, a && !a.error ? { bias: a.bias, score: a.score, trend: a.trend, zone: a.premiumDiscount?.zone, rsi: a.rsi } : null])) };
}
