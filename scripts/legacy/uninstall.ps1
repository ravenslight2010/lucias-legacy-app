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
$InstallRootFull = [IO.Path]::GetFullPath($InstallRoot).TrimEnd("\")
$processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
$listenerProcessIds = @(
  Get-NetTCPConnection -LocalPort 5173,8080 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
)
$appProcesses = @(
  $processes |
    Where-Object {
      if ($_.ProcessId -eq $PID -or -not $_.CommandLine) { return $false }
      if ($_.Name -ieq "node.exe") {
        if ($_.CommandLine.IndexOf($InstallRootFull, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
          return $true
        }
        # The API starts with a relative entry path, so identify it by its port as well.
        return ($listenerProcessIds -contains $_.ProcessId) -and ($_.CommandLine -match 'dist[\\/]index\.mjs')
      }
      if ($_.Name -in @("powershell.exe", "pwsh.exe")) {
        return $_.CommandLine -match ([regex]::Escape($InstallRootFull) + "\\(start-legacy|update-host)\.ps1")
      }
      return $false
    } |
    Sort-Object { $_.Name -notin @("powershell.exe", "pwsh.exe") }
)
for ($i = 0; $i -lt $appProcesses.Count; $i++) {
  $parent = $appProcesses[$i]
  # Include app children without selecting unrelated processes that reused a PID.
  $appProcesses += @($processes | Where-Object {
    $_.ParentProcessId -eq $parent.ProcessId -and $_.CreationDate -ge $parent.CreationDate -and
    @($appProcesses | ForEach-Object { $_.ProcessId }) -notcontains $_.ProcessId
  })
}
foreach ($process in $appProcesses) {
  Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
  Info "Stopped $($process.ProcessId)"
}
foreach ($process in $appProcesses) {
  Wait-Process -Id $process.ProcessId -Timeout 15 -ErrorAction SilentlyContinue
}
Start-Sleep -Seconds 2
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
if (Test-Path $InstallRoot) {
  for ($attempt = 0; $attempt -lt 5 -and (Test-Path $InstallRoot); $attempt++) {
    Remove-Item -LiteralPath $InstallRoot -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $InstallRoot) { Start-Sleep -Seconds 1 }
  }
  if (Test-Path $InstallRoot) { throw "Could not remove the installation directory." }
  Info "Removed $InstallRoot"
}
Info "Node.js, pnpm, and PostgreSQL were left installed."
