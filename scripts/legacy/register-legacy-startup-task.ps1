function Register-LegacyAppStartupTask([string]$InstallRoot) {
  $startScript = Join-Path $InstallRoot "start-legacy.ps1"
  if (-not (Test-Path -LiteralPath $startScript)) {
    throw "The Lucia Legacy startup script is missing."
  }

  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startScript`" -InstallRoot `"$InstallRoot`""
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName "LuciaLegacyApp" -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings -Force | Out-Null
  Enable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue | Out-Null
}
