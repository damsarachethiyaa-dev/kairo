# Restart the Kairo desktop app cleanly: stop it, wait until it has really exited, then start it again.
# Waits for "window loaded" in data\startup.log.
$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
Get-Process Kairo, electron | Where-Object { $_.Path -like "$root\*" } | Stop-Process -Force
for ($i = 0; $i -lt 40; $i++) { if (-not (Get-Process Kairo, electron | Where-Object { $_.Path -like "$root\*" })) { break }; Start-Sleep -Milliseconds 250 }
Start-Sleep -Milliseconds 700
Remove-Item "$root\data\startup.log"
Start-Process -FilePath "$root\desktop\Kairo.exe" -WorkingDirectory "$root\desktop"
$ok = $false
for ($i = 0; $i -lt 120; $i++) { Start-Sleep -Milliseconds 250; if ((Test-Path "$root\data\startup.log") -and (Select-String -Path "$root\data\startup.log" -Pattern 'window loaded' -Quiet)) { $ok = $true; break } }
"Kairo restarted: $ok"
Get-Content "$root\data\startup.log" | Select-Object -Last 1
