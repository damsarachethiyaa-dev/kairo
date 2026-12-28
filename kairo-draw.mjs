#!/usr/bin/env node
// Clean institutional Kairo helper CLI for Antigravity.
// Usage:
//   node kairo-draw.mjs status
//   node kairo-draw.mjs clean   [short|long] [entry] [sl] [tp]
//   node kairo-draw.mjs clear
//   node kairo-draw.mjs reload
const PORT = process.env.KAIRO_PORT || 4380;
const BASE = `http://127.0.0.1:${PORT}/api/cmd`;

async function cmd(name, args = {}) {
  const r = await fetch(BASE, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cmd: name, args }),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(`${name}: ${j.error}`);
  return j.result;
}

const r2 = v => +v.toFixed(Math.abs(v) >= 500 ? 2 : Math.abs(v) >= 20 ? 3 : 5);
const [action = 'status', ...rest] = process.argv.slice(2);

if (action === 'reload') {
  console.log(await cmd('reload'));
  process.exit(0);
}

if (action === 'clear') {
  console.log(await cmd('clear', { by: 'claude' }));
  process.exit(0);
}

if (action === 'status') {
  const [st, conf, cond, paper, pb] = await Promise.all([
    cmd('state'),
    cmd('confluence'),
    cmd('conditions'),
    cmd('paper'),
    cmd('playbook'),
  ]);
  const ranked = (pb || [])
    .filter(p => !/^\[check\]/i.test(p.name))
    .sort((a, b) => (b.results?.profitFactor ?? 0) - (a.results?.profitFactor ?? 0))
    .map(p => ({
      name: p.name,
      tf: p.tf,
      trades: p.results?.trades,
      winRate: p.results?.winRate,
      pf: p.results?.profitFactor,
      totalR: p.results?.totalR,
      dd: p.results?.maxDrawdownR,
      probProfit: p.results?.monteCarlo?.probProfit,
    }));
  console.log(JSON.stringify({
    symbol: st.symbol,
    tf: st.tf,
    price: st.price,
    market: st.market,
    confluence: {
      dir: conf.direction,
      long: conf.longScore,
      short: conf.shortScore,
      conviction: conf.conviction,
      verdict: conf.verdict,
    },
    conditions: {
      status: cond.status,
      advice: cond.advice,
      reasons: cond.reasons,
      nextNews: cond.nextHighImpact,
    },
    paper: { equity: paper.equity, open: paper.positions.length, pending: paper.proposals.length },
    playbook: ranked,
  }, null, 2));
  process.exit(0);
}

if (action === 'clean') {
  const [dir, entryArg, slArg, tpArg] = rest;
  const [st, mtf15, smc, levels] = await Promise.all([
    cmd('state'),
    cmd('analyzeTf', { symbol: undefined, tf: '15m' }),
    cmd('smcData', { n: 8 }),
    cmd('sessionLevels'),
  ]);
  const px = st.price;
  const bearOB = mtf15.nearestBearOB || smc.activeOB?.filter(o => o.dir === 'bear').at(-1);
  const bullOB = mtf15.nearestBullOB || smc.activeOB?.filter(o => o.dir === 'bull').at(-1);
  const kl = levels.keyLevels || {};

  // Pick only the cleanest non-overlapping levels within reasonable range of current price
  const items = [];
  const near = p => p != null && Math.abs(p - px) <= 65;

  if (bearOB) {
    items.push({
      id: 'k_clean_bear_ob',
      type: 'rect',
      top: r2(bearOB.top),
      bottom: r2(bearOB.bottom),
      from: -60,
      to: 'last',
      extend: 'right',
      color: '#f7525f',
      fill: 'rgba(242,54,69,0.12)',
      text: `15m Bear OB  ${r2(bearOB.bottom)}–${r2(bearOB.top)}`,
    });
  }
  if (bullOB) {
    items.push({
      id: 'k_clean_bull_ob',
      type: 'rect',
      top: r2(bullOB.top),
      bottom: r2(bullOB.bottom),
      from: -60,
      to: 'last',
      extend: 'right',
      color: '#22ab94',
      fill: 'rgba(8,153,129,0.12)',
      text: `15m Bull OB  ${r2(bullOB.bottom)}–${r2(bullOB.top)}`,
    });
  }
  if (near(kl.pdh)) {
    items.push({ id: 'k_clean_pdh', type: 'hline', price: r2(kl.pdh), color: '#d8b65e', style: 'dashed', width: 1.1, text: 'PDH' });
  }
  if (near(kl.pdl)) {
    items.push({ id: 'k_clean_pdl', type: 'hline', price: r2(kl.pdl), color: '#d8b65e', style: 'dashed', width: 1.1, text: 'PDL' });
  }
  if (near(kl.todayOpen) && Math.abs(kl.todayOpen - px) > 3) {
    items.push({ id: 'k_clean_open', type: 'hline', price: r2(kl.todayOpen), color: '#7a7a7a', style: 'dotted', width: 1, text: 'Open' });
  }
  if (mtf15.lastEvent?.level && near(mtf15.lastEvent.level)) {
    items.push({
      id: 'k_clean_event',
      type: 'hline',
      price: r2(mtf15.lastEvent.level),
      color: mtf15.lastEvent.dir === 'bull' ? '#22ab94' : '#f7525f',
      style: 'dotted',
      width: 1,
      text: `15m ${mtf15.lastEvent.type}`,
    });
  }
  if (dir && entryArg && slArg && tpArg) {
    items.push({
      id: 'k_clean_plan',
      type: dir === 'long' ? 'long' : 'short',
      entry: +entryArg,
      sl: +slArg,
      tp: +tpArg,
      time: 3,
      endTime: 22,
      text: dir === 'short' ? 'Wait trigger' : 'Wait trigger',
    });
  }

  await cmd('clear', { by: 'claude' });
  const drew = await cmd('draw', { items });
  await cmd('zoom', { from: -95, to: 28, pad: 4 });
  await new Promise(r => setTimeout(r, 350));
  const shot = await cmd('screenshot', { name: 'kairo-clean' });
  console.log(JSON.stringify({ drew, shot }));
  process.exit(0);
}

console.error('Unknown action:', action);
process.exit(1);
