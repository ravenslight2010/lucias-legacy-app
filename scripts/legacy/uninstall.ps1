#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Continue"
function Step([string]$m) { Write-Host ""; Write-Host "==> $m" -ForegroundColor Cyan }
function Info([string]$m) { Write-Host "    $m" }
Step "Stopping task"
Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "LuciaLegacyApp" -Confirm:$false -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -Confirm:$false -ErrorAction SilentlyContinue
Info "Removed LuciaLegacyApp and LuciaLegacyHostUpdate tasks"
Step "Stopping processes"
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*$InstallRoot*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Info "Stopped $($_.ProcessId)" }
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
