// Kairo desktop app: runs the local server in-process, opens it in its own window,
// keeps running in the system tray, and shows market alerts as Windows notifications.
const { app, BrowserWindow, shell, Tray, Menu, Notification, nativeImage, utilityProcess } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.setName('Kairo');
// A copy put there by the setup program keeps your data in AppData, so an update or uninstall never takes it away.
const INSTALLED = app.isPackaged && path.resolve(app.getAppPath()) === __dirname;
if (INSTALLED) { process.env.KAIRO_INSTALLED = '1'; process.env.KAIRO_DATA = path.join(app.getPath('userData'), 'data'); }
const DATA = process.env.KAIRO_DATA || path.join(__dirname, 'data');
try { fs.mkdirSync(DATA, { recursive: true }); } catch {}

// startup timing (data/startup.log)
const T0 = Date.now(); const T_PROC = Math.round(process.uptime() * 1000);
const mark = m => { try { fs.appendFileSync(path.join(DATA, 'startup.log'), `${new Date().toISOString()} ${m} +${Date.now() - T0}ms (process age at load ${T_PROC}ms)\n`); } catch {} };
mark('main loaded');
const AUMID = 'Chethiya.Kairo.Desktop';
app.setAppUserModelId(AUMID);
const PRIMARY = app.requestSingleInstanceLock();
if (!PRIMARY) app.exit(0); // another Kairo is open: it shows its window, this copy must not start a server
let win, tray, quitting = false, hintShown = false;
const ICON = path.join(__dirname, 'build', 'icon.ico');
const NOTE_ICON = path.join(__dirname, 'build', 'icon-64.png');
const TRAY_ICON = path.join(__dirname, 'build', 'tray.png');

// Windows shows notification names/icons from a Start Menu shortcut carrying our app id,
// and the taskbar groups by it. Keep both shortcuts pointing at the branded Kairo.exe.
function registerShortcuts() {
  if (process.platform !== 'win32' || INSTALLED) return; // the setup program makes (and removes) its own
  const exe = process.execPath; // Kairo.exe when launched from desktop\, electron.exe in dev
  if (!/kairo\.exe$/i.test(exe)) return;
  const opts = { target: exe, cwd: path.dirname(exe), icon: ICON, iconIndex: 0, appUserModelId: AUMID, description: 'Kairo: gold and Nasdaq charts with Gemini & Claude' };
  const places = [path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Kairo.lnk'), path.join(app.getPath('desktop'), 'Kairo.lnk')];
  for (const p of places) { try { shell.writeShortcutLink(p, fs.existsSync(p) ? 'replace' : 'create', opts); } catch {} }
}

function showWin() { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); }

const clog = m => { try { fs.appendFileSync(path.join(DATA, 'crash.log'), `${new Date().toISOString()} ${m}\n`); } catch {} };
// The server (prices, analysis, AI, alerts) runs in its own process: when it calculates, the window and the mouse stay free.
let brain = null, brainStarts = [];
function showNote(n) {
  if (!Notification.isSupported()) return;
  if (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && win.isFocused()) return; // Kairo shows its own pop-up while you are using it
  const urgent = n.level === 'urgent';
  const note = new Notification({ title: n.title, body: n.body || '', icon: NOTE_ICON, silent: false, urgency: urgent ? 'critical' : 'normal', timeoutType: urgent ? 'never' : 'default' });
  note.on('click', () => { showWin(); win?.webContents.executeJavaScript(`window.kairoOpenNotif && window.kairoOpenNotif(${JSON.stringify(n.id)})`).catch(() => {}); });
  note.show();
}
function startServer() {
  return new Promise((resolve, reject) => {
    brain = utilityProcess.fork(path.join(__dirname, 'server-host.mjs'), [], { serviceName: 'Kairo brain', cwd: __dirname, stdio: 'ignore' });
    const me = brain;
    me.on('message', m => {
      if (m.type === 'ready') { mark('server ready'); resolve(m.port); }
      if (m.type === 'notify') showNote(m.n);
      if (m.type === 'failed') { if (m.code === 'EADDRINUSE') resolve(4380); /* already running (dev preview): just connect */ else { clog(`server failed: ${m.error}`); reject(new Error(m.error)); } }
    });
    me.on('exit', code => {
      if (brain !== me) return; brain = null; if (quitting || code === 1) return;
      clog(`server stopped (${code}): starting it again`); const now = Date.now(); brainStarts = brainStarts.filter(t => now - t < 60000); brainStarts.push(now);
      if (brainStarts.length <= 5) setTimeout(() => startServer().catch(() => {}), 800); // the page reconnects by itself
    });
  });
}

async function create() {
  registerShortcuts();
  const port = await startServer();
  win = new BrowserWindow({
    width: 1500, height: 900, minWidth: 900, minHeight: 560, backgroundColor: '#111114', show: false,
    title: 'Kairo', icon: ICON,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0c0c0c', symbolColor: '#bdbdbd', height: 44 },
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // window buttons match the look chosen in the page (VS Code look by default)
  win.webContents.on('did-finish-load', async () => {
    try { const look = await win.webContents.executeJavaScript("localStorage.kairoLook || 'agy'"); win.setTitleBarOverlay(look === 'agy' ? { color: '#111114', symbolColor: '#bcbdc6', height: 46 } : look === 'classic' ? { color: '#0c0c0c', symbolColor: '#bdbdbd', height: 44 } : { color: '#0c0c0c', symbolColor: '#bdbdbd', height: 34 }); } catch {}
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'notifications' || perm === 'clipboard-sanitized-write'));
  // closing hides to the tray so alerts keep coming; quit from the tray menu
  win.on('close', e => {
    if (quitting) return;
    e.preventDefault(); win.hide();
    if (!hintShown && Notification.isSupported()) { hintShown = true; new Notification({ title: 'Kairo is still watching gold', body: 'It keeps running in the tray and will alert you. Right-click the tray icon to quit.', icon: NOTE_ICON }).show(); }
  });

  tray = new Tray(nativeImage.createFromPath(TRAY_ICON).resize({ width: 16, height: 16, quality: 'best' }));
  tray.setToolTip('Kairo — watching gold');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Kairo', click: showWin },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: i => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Kairo', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWin);
  // last, so the tray exists even if the page is slow; a failed first load is retried
  await loadPage(`http://localhost:${port}`);
}
async function loadPage(url) {
  for (let i = 1; !quitting && !win.isDestroyed(); i++) {
    try { await win.loadURL(url); return; }
    catch (e) { clog(`page load failed (try ${i}): ${e.message}`); if (i >= 20) throw e; await new Promise(r => setTimeout(r, Math.min(500 * i, 3000))); }
  }
}
app.on('second-instance', showWin);
// self-healing: log and reload if the window's renderer dies or hangs
app.on('render-process-gone', (_e, wc, d) => { clog(`renderer gone: ${d.reason} (${d.exitCode})`); if (!quitting && d.reason !== 'clean-exit') setTimeout(() => { try { wc.reload(); } catch {} }, 1500); });
app.on('child-process-gone', (_e, d) => clog(`child gone: ${d.type} ${d.reason} (${d.exitCode})`));
app.on('quit', (_e, code) => clog(`quit (code ${code})`));
// let the server finish saving before the app goes
app.on('before-quit', ev => {
  quitting = true; if (!brain) return; ev.preventDefault(); const b = brain; brain = null; let done = false; const go = () => { if (!done) { done = true; app.quit(); } };
  b.once('exit', go); try { b.postMessage({ type: 'quit' }); } catch {} setTimeout(() => { try { b.kill(); } catch {} go(); }, 1500);
});
if (PRIMARY) app.whenReady().then(() => { mark('app ready'); return create(); }).then(() => mark('window loaded')).catch(e => clog(`startup failed: ${e.message}`));
app.on('window-all-closed', () => { if (quitting) app.quit(); });
