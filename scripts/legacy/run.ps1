#Requires -Version 5.1
$InstallRoot = "C:\runcalc\legacy"
$task = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
if ($task -and $task.State -ne "Running") {
  $restartTask = Get-ScheduledTask -TaskName "LuciaLegacyRestart" -ErrorAction SilentlyContinue
  if ($restartTask) {
    Start-ScheduledTask -TaskName "LuciaLegacyRestart" -ErrorAction SilentlyContinue
  } else {
    Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
  }
}
$open = Join-Path $InstallRoot "open-app.ps1"
if (Test-Path $open) { & $open } else { Start-Process "http://localhost:5173" }
