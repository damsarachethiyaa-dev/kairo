// Runs the Kairo server in its own process (started by electron-main.cjs), so heavy analysis can never freeze the window.
const port = process.parentPort, say = m => { try { port.postMessage(m); } catch {} };
port.on('message', e => { if (e.data?.type === 'quit') process.exit(0); }); // 'exit' finishes pending saves (safe-json)
try {
  const m = await import('./server.mjs');
  m.setNotifier(n => say({ type: 'notify', n }));
  say({ type: 'ready', port: await m.ready });
} catch (e) { say({ type: 'failed', code: e?.code || null, error: String(e?.stack || e) }); setTimeout(() => process.exit(1), 100); }
