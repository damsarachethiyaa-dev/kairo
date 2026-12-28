// Renders the Kairo icon to PNGs and a multi-size Windows .ico (PNG entries).
// Small sizes (<=32px) use a simplified design so they stay crisp in the taskbar and tray.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const BIG = fs.readFileSync(path.join(__dirname, '../public/icon.svg'), 'utf8');
const SMALL = fs.readFileSync(path.join(__dirname, 'icon-small.svg'), 'utf8');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 256, height: 256, show: false, frame: false, transparent: true, useContentSize: true, webPreferences: { offscreen: true } });
  const pngs = {};
  for (const size of SIZES) {
    const svg = (size <= 32 ? SMALL : BIG).replace('<svg ', `<svg width="${size}" height="${size}" `);
    w.setContentSize(Math.max(size, 16), Math.max(size, 16));
    await w.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`));
    await new Promise(r => setTimeout(r, 250));
    const img = await w.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    pngs[size] = img.resize({ width: size, height: size, quality: 'best' }).toPNG();
  }
  fs.writeFileSync(path.join(__dirname, 'icon.png'), pngs[256]);
  fs.writeFileSync(path.join(__dirname, 'tray.png'), pngs[32]);
  fs.writeFileSync(path.join(__dirname, 'icon-64.png'), pngs[64]);
  // ICO: header + directory + PNG payloads
  const entries = SIZES.map(s => ({ s, data: pngs[s] }));
  const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length); let off = 6 + dir.length;
  entries.forEach((e, i) => { const o = i * 16; dir.writeUInt8(e.s >= 256 ? 0 : e.s, o); dir.writeUInt8(e.s >= 256 ? 0 : e.s, o + 1); dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3); dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(e.data.length, o + 8); dir.writeUInt32LE(off, o + 12); off += e.data.length; });
  fs.writeFileSync(path.join(__dirname, 'icon.ico'), Buffer.concat([head, dir, ...entries.map(e => e.data)]));
  console.log('icons written:', SIZES.join(', '));
  app.quit();
});
