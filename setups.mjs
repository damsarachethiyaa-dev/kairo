// Which simple setups held up on each market: every strategy on real history, judged on both halves separately.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { backtest, STRATEGIES } from './public/lib/analysis.js';

const half = list => ({ trades: list.length, avgR: list.length ? +(list.reduce((s, t) => s + t.r, 0) / list.length).toFixed(3) : 0 });

// A setup "held up" only if it made money, costs included, in the older half AND the newer half.
export function judge(r) {
  const mid = (r.from + r.to) / 2, older = half(r.all.filter(t => t.time < mid)), newer = half(r.all.filter(t => t.time >= mid));
  const held = r.trades >= 60 && (r.profitFactor ?? 0) >= 1.15 && Math.min(older.trades, newer.trades) >= 20 && older.avgR > 0.03 && newer.avgR > 0.03;
  return { trades: r.trades, winRate: r.winRate, totalR: r.totalR, avgR: r.avgR, profitFactor: r.profitFactor, older, newer, held };
}
export function testMarket(symbol, candles, spread) {
  return Object.keys(STRATEGIES).map(strategy => ({ symbol, strategy, from: candles[0]?.time, to: candles.at(-1)?.time, ...judge(backtest(candles, { strategy, rr: 2, spread, all: true })) }));
}
// Heavy sums run on their own thread so live prices never pause.
export function testInWorker(symbol, candles, spread) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { symbol, candles, spread } });
    w.once('message', resolve); w.once('error', reject);
    w.once('exit', code => { if (code) reject(new Error('the test thread stopped')); });
  });
}
if (!isMainThread && workerData?.candles) parentPort.postMessage(testMarket(workerData.symbol, workerData.candles, workerData.spread));
