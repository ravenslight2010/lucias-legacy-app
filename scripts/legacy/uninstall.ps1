#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Continue"
function Step([string]$m) { Write-Host ""; Write-Host "==> $m" -ForegroundColor Cyan }
function Info([string]$m) { Write-Host "    $m" }
# Find the app's processes before stopping tasks. The API has a relative command
# line, so it is only identifiable as a child of the app launcher.
$startScript = Join-Path $InstallRoot "start-legacy.ps1"
$processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
$appProcesses = @($processes | Where-Object {
  ($_.Name -eq "powershell.exe" -and $_.CommandLine -like "*$startScript*") -or
  ($_.Name -eq "node.exe" -and $_.CommandLine -like "*$InstallRoot*")
} | Sort-Object { $_.Name -ne "powershell.exe" })
for ($i = 0; $i -lt $appProcesses.Count; $i++) {
  $parent = $appProcesses[$i]
  # The creation time check rejects unrelated processes that inherited a reused PID.
  $appProcesses += @($processes | Where-Object {
    $_.ParentProcessId -eq $parent.ProcessId -and $_.CreationDate -ge $parent.CreationDate -and
    @($appProcesses | ForEach-Object { $_.ProcessId }) -notcontains $_.ProcessId
  })
}
Step "Stopping task"
Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "LuciaLegacyApp" -Confirm:$false -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -Confirm:$false -ErrorAction SilentlyContinue
Info "Removed LuciaLegacyApp and LuciaLegacyHostUpdate tasks"
Step "Stopping processes"
foreach ($process in $appProcesses) {
  Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
  Info "Stopped $($process.ProcessId)"
}
# Windows releases folder locks only after the processes have exited.
foreach ($process in $appProcesses) {
  Wait-Process -Id $process.ProcessId -Timeout 15 -ErrorAction SilentlyContinue
}
Step "Removing shortcuts"
@(
  "$env:PUBLIC\Desktop\Lucia Legacy.lnk",
  "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Lucia Legacy.lnk",
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Lucia Legacy.lnk"),
  (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Lucia Legacy.lnk")
) | ForEach-Object { if (Test-Path $_) { Remove-Item $_ -Force; Info "Removed $_" } }
Step "Removing firewall rules"
Remove-NetFirewallRule -DisplayName "Lucia Legacy App 8080" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "Lucia Legacy App 5173" -ErrorAction SilentlyContinue
Info "Removed firewall rules"
Step "Removing install folder"
if (Test-Path $InstallRoot) { Remove-Item $InstallRoot -Recurse -Force -ErrorAction SilentlyContinue; Info "Removed $InstallRoot" }
Info "Node.js, pnpm, and PostgreSQL were left installed."
