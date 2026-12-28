# Clean install: a brand-new desktop\ folder from the Electron runtime, the current version, fresh shortcuts.
# Your data (data\: drawings, account, chats, alerts) is never touched. If the new one does not start, the old one is put back.
$root = Split-Path $PSScriptRoot -Parent; $src = "$root\node_modules\electron\dist"; $d = "$root\desktop"; $old = "$root\desktop-old"
$ErrorActionPreference = 'Stop'
function Stop-Kairo {
  Get-Process Kairo -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\*" } | Stop-Process -Force
  for ($i = 0; $i -lt 40; $i++) { if (-not (Get-Process Kairo -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\*" })) { break }; Start-Sleep -Milliseconds 250 }
  Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Where-Object { $_.CommandLine -like "*$root\mt5_bridge.py*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # Kairo's own price readers hold the folder open
  Start-Sleep -Milliseconds 700
}
if (-not (Test-Path "$src\electron.exe")) { node "$root\node_modules\electron\install.js" } # npm does not fetch the Electron runtime by itself
if (-not (Test-Path "$src\electron.exe")) { 'Electron runtime is missing: run npm install first'; exit 1 }
Stop-Kairo
if (Test-Path $old) { Remove-Item $old -Recurse -Force }
for ($i = 0; (Test-Path $d) -and $i -lt 20; $i++) { try { Rename-Item $d 'desktop-old' } catch { if ($i -eq 19) { throw }; Start-Sleep -Milliseconds 400 } } # Windows may hold it for a moment
try {
  Copy-Item $src $d -Recurse
  New-Item -ItemType Directory -Force "$d\resources\app" | Out-Null
  Set-Content "$d\resources\app\index.js" "// Kairo.exe entry: the real app lives two folders up.`nrequire(require('path').join(__dirname, '..', '..', '..', 'electron-main.cjs'));" -Encoding ascii
  Set-Content "$d\resources\app\package.json" '{ "name": "Kairo", "productName": "Kairo", "version": "0.0.0", "main": "index.js" }' -Encoding ascii
  node "$root\tools\build-exe.mjs"; if ($LASTEXITCODE -ne 0) { throw 'build failed' }
  Rename-Item "$d\Kairo.new.exe" 'Kairo.exe'; Remove-Item "$d\electron.exe" -Force
  foreach ($p in "$([Environment]::GetFolderPath('Desktop'))\Kairo.lnk", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Kairo.lnk") { if (Test-Path $p) { Remove-Item $p -Force } } # Kairo makes new ones when it starts
  $r = & powershell -NoProfile -ExecutionPolicy Bypass -File "$root\tools\restart.ps1"; $r
  if ("$r" -notmatch 'restarted: True') { throw 'the new version did not start' }
  if (Test-Path $old) { Remove-Item $old -Recurse -Force }
  "INSTALLED Kairo $((Get-Item "$d\Kairo.exe").VersionInfo.ProductVersion)"
} catch {
  "INSTALL FAILED: $_"; Stop-Kairo
  if (Test-Path $old) { if (Test-Path $d) { Remove-Item $d -Recurse -Force }; Rename-Item $old 'desktop'; & powershell -NoProfile -ExecutionPolicy Bypass -File "$root\tools\restart.ps1"; 'The previous version is back.' }
  exit 1
}
