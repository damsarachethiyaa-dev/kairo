#!/usr/bin/env node
// Kairo CLI — how Claude drives the chart.
//   node cli.mjs <command> [json | key=value ...]
// Examples:
//   node cli.mjs state
//   node cli.mjs analyze
//   node cli.mjs draw '{"type":"hline","price":3650,"text":"Support"}'
//   node cli.mjs draw type=rect top=3670 bottom=3660 from=-40 text="Bear OB"
//   node cli.mjs scan '{"tfs":["15m","1h","4h"]}'
//   node cli.mjs screenshot name=setup
const PORT = process.env.KAIRO_PORT || 4380;
const [cmd = 'ping', ...rest] = process.argv.slice(2);
let args = {};
if (rest.length === 1 && /^\s*[[{]/.test(rest[0])) args = JSON.parse(rest[0]);
else for (const kv of rest) {
  const i = kv.indexOf('='); if (i < 0) continue;
  const k = kv.slice(0, i); let v = kv.slice(i + 1);
  try { v = JSON.parse(v); } catch {}
  args[k] = v;
}
try {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd, args }) });
  const j = await r.json();
  if (!j.ok) { console.error('ERROR:', j.error); process.exit(1); }
  console.log(JSON.stringify(j.result, null, process.env.KAIRO_PRETTY ? 2 : 0));
} catch (e) {
  console.error('ERROR: Kairo server not reachable on port ' + PORT + ' (' + e.message + ')');
  process.exit(1);
}
