// Makes a fresh desktop\Kairo.exe from the installed Electron runtime: Kairo icon, name and the version in package.json.
// Output: desktop\Kairo.new.exe. tools\build-exe.ps1 swaps it in and starts it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rc from 'rcedit';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(ROOT, 'node_modules/electron/dist'), dst = path.join(ROOT, 'desktop'), out = path.join(dst, 'Kairo.new.exe');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')), v = pkg.version;
const same = fs.readFileSync(path.join(src, 'version'), 'utf8').trim() === fs.readFileSync(path.join(dst, 'version'), 'utf8').trim();
if (!same) throw new Error('Electron was upgraded: copy node_modules/electron/dist into desktop/ first (see docs/NOTES.md), then run this again.');
fs.copyFileSync(path.join(src, 'electron.exe'), out);
await (rc.rcedit || rc.default)(out, {
  icon: path.join(ROOT, 'build/icon.ico'), 'file-version': v, 'product-version': v,
  'version-string': { ProductName: 'Kairo', FileDescription: 'Kairo', CompanyName: 'Chethiya', InternalName: 'Kairo', OriginalFilename: 'Kairo.exe', LegalCopyright: 'Chethiya' },
});
const app = path.join(dst, 'resources/app/package.json');
fs.writeFileSync(app, JSON.stringify({ ...JSON.parse(fs.readFileSync(app, 'utf8')), version: v }) + '\n');
console.log('built', out, 'version', v, Math.round(fs.statSync(out).size / 1e6) + ' MB');
