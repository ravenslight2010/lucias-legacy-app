#Requires -Version 5.1
$InstallRoot = "C:\runcalc\legacy"
$task = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
if ($task -and $task.State -ne "Running") { Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue }
$open = Join-Path $InstallRoot "open-app.ps1"
if (Test-Path $open) { & $open -Port 5173 } else { Start-Process "http://localhost:5173" }
