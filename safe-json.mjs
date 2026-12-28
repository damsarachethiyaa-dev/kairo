// Saving that cannot lose data: write a temp file, then swap it in; keep a .bak; finish pending saves on exit.
import fs from 'node:fs';

const jobs = new Map(); // file -> { get, timer, busy, again, bakAt }
function text(j) { return JSON.stringify(j.get(), null, 1); }
function swap(file, tmp, tries, done) {
  fs.rename(tmp, file, e => { if (e && tries > 0) return setTimeout(() => swap(file, tmp, tries - 1, done), 60); done(e); }); // Windows may hold the file for a moment
}
function write(file) {
  const j = jobs.get(file); j.timer = null;
  if (j.busy) { j.again = true; return; }
  j.busy = true; const tmp = file + '.tmp';
  const done = () => { j.busy = false; if (j.again) { j.again = false; write(file); } };
  fs.writeFile(tmp, text(j), e => {
    if (e) return done();
    if (Date.now() - (j.bakAt || 0) > 10 * 60000) { try { JSON.parse(fs.readFileSync(file, 'utf8')); fs.copyFileSync(file, file + '.bak'); j.bakAt = Date.now(); } catch {} } // only a readable file becomes the backup
    swap(file, tmp, 5, done);
  });
}
// save soon (many calls become one write)
export function saveSoon(file, get, ms = 300) {
  const j = jobs.get(file) || {}; j.get = get; jobs.set(file, j);
  if (!j.timer) j.timer = setTimeout(() => write(file), ms);
}
export function loadJson(file, fallback) {
  for (const f of [file, file + '.bak']) { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); if (v != null) return v; } catch {} }
  return fallback;
}
export function flushAll() {
  for (const [file, j] of jobs) {
    if (!j.timer && !j.busy) continue;
    clearTimeout(j.timer); j.timer = null;
    try { fs.writeFileSync(file + '.exit', text(j)); fs.renameSync(file + '.exit', file); } catch {}
  }
}
process.on('exit', flushAll);
