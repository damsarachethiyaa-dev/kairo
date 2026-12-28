# Build a fresh Kairo.exe, swap it in and start it. If the new one does not start, the old one is put back.
$root = Split-Path $PSScriptRoot -Parent; $d = "$root\desktop"
node "$root\tools\build-exe.mjs"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path "$d\Kairo.new.exe")) { 'BUILD FAILED: nothing was changed'; exit 1 }
function Stop-Kairo {
  Get-Process Kairo -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\*" } | Stop-Process -Force
  for ($i = 0; $i -lt 40; $i++) { if (-not (Get-Process Kairo -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\*" })) { break }; Start-Sleep -Milliseconds 250 }
  Start-Sleep -Milliseconds 700
}
Stop-Kairo
if (Test-Path "$d\Kairo.old.exe") { Remove-Item "$d\Kairo.old.exe" -Force }
Rename-Item "$d\Kairo.exe" 'Kairo.old.exe'; Rename-Item "$d\Kairo.new.exe" 'Kairo.exe'
$r = & powershell -NoProfile -ExecutionPolicy Bypass -File "$root\tools\restart.ps1"
$r
if ("$r" -match 'restarted: True') { Start-Sleep 1; Remove-Item "$d\Kairo.old.exe" -Force; 'NEW EXE RUNNING' }
else { Stop-Kairo; Remove-Item "$d\Kairo.exe" -Force; Rename-Item "$d\Kairo.old.exe" 'Kairo.exe'; & powershell -NoProfile -ExecutionPolicy Bypass -File "$root\tools\restart.ps1"; 'NEW EXE DID NOT START: the old one is back'; exit 1 }
