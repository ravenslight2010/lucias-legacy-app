#Requires -Version 5.1
param(
  [string]$InstallRoot = "C:\runcalc\legacy",
  [switch]$KeepBackups
)
$ErrorActionPreference = "Continue"
function Step([string]$m) { Write-Host ""; Write-Host "==> $m" -ForegroundColor Cyan }
function Info([string]$m) { Write-Host "    $m" }
Step "Stopping task"
$taskNames = @(
  "LuciaLegacyApp",
  "LuciaLegacyHostUpdate",
  "LuciaLegacyDailyBackup",
  "LuciaLegacyCertificateRenewal",
  "LuciaLegacyRestart"
)
foreach ($taskName in $taskNames) {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
}
Info "Removed the Lucia Legacy startup, update, backup, certificate, and restart tasks"
$programDataRoot = Join-Path $env:ProgramData "LuciasLegacy"
$backupRoot = Join-Path $programDataRoot "backups"
# Private host state is deliberately protected during normal operation. The
# confirmed uninstall must be able to read it before removing certificate trust.
if (Test-Path -LiteralPath $programDataRoot -PathType Container) {
  & icacls.exe $programDataRoot /reset /T /C 1>$null
}
$backupFiles = @(Get-ChildItem -LiteralPath $backupRoot -File -ErrorAction SilentlyContinue)
$backupArchives = @($backupFiles | Where-Object { $_.Name -like "*.pgdump.enc" })
$deleteBackups = $false
if ($backupArchives.Count -gt 0 -and -not $KeepBackups) {
  $answer = Read-Host "Delete $($backupArchives.Count) encrypted backup archives and their metadata outside the install folder? Type YES to delete, or press Enter to keep them"
  $deleteBackups = $answer -ceq "YES"
} elseif (-not $KeepBackups) {
  $answer = Read-Host "Delete the backup folder outside the install folder? Type YES to delete, or press Enter to keep it"
  $deleteBackups = $answer -ceq "YES"
}
$thumbprintPath = Join-Path $programDataRoot "public\root-thumbprint.txt"
$thumbprint = ""
if (Test-Path -LiteralPath $thumbprintPath -PathType Leaf) {
  $thumbprint = (Get-Content -LiteralPath $thumbprintPath -Raw).Trim()
} else {
  $hostStatePath = Join-Path $programDataRoot "private\host.json"
  if (Test-Path -LiteralPath $hostStatePath -PathType Leaf) {
    try {
      $hostState = Get-Content -LiteralPath $hostStatePath -Raw | ConvertFrom-Json
      $thumbprint = [string]$hostState.rootThumbprint
    } catch {
      Info "Could not read the recorded local certificate thumbprint; no unrecorded certificate was removed."
    }
  }
}
if ($thumbprint -match "^[A-Fa-f0-9]{40}$") {
  Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$thumbprint" -Force -ErrorAction SilentlyContinue
  Info "Removed the local certificate authority trust added to this host."
}
Step "Stopping processes"
$InstallRootFull = [IO.Path]::GetFullPath($InstallRoot).TrimEnd("\")
$processes = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
$listenerProcessIds = @(
  Get-NetTCPConnection -LocalPort 443,5173,8080 -State Listen -ErrorAction SilentlyContinue |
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
      if ($_.Name -ieq "caddy.exe") {
        return $_.CommandLine.IndexOf((Join-Path $env:ProgramData "LuciasLegacy\Caddyfile"), [System.StringComparison]::OrdinalIgnoreCase) -ge 0
      }
      if ($_.Name -in @("powershell.exe", "pwsh.exe")) {
        return $_.CommandLine -match ([regex]::Escape($InstallRootFull) + "\\(start-legacy|update-host|restart-host|run-host-backup|renew-host-certificate|tray)\.ps1")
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
  "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Startup\Lucia Legacy Tray.lnk",
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Lucia Legacy.lnk"),
  (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Lucia Legacy.lnk")
) | ForEach-Object { if (Test-Path $_) { Remove-Item $_ -Force; Info "Removed $_" } }
Step "Removing firewall rules"
Remove-NetFirewallRule -DisplayName "Lucia Legacy App 8080" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "Lucia Legacy App 5173" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" -ErrorAction SilentlyContinue
Remove-NetFirewallRule -DisplayName "Lucia Legacy mDNS 5353" -ErrorAction SilentlyContinue
Info "Removed firewall rules"
Step "Removing host data and asking about backups"
if (Test-Path -LiteralPath $programDataRoot -PathType Container) {
  if ($deleteBackups) {
    Remove-Item -LiteralPath $backupRoot -Recurse -Force -ErrorAction SilentlyContinue
    Info "Deleted encrypted backups by request."
  } elseif (Test-Path -LiteralPath $backupRoot -PathType Container) {
    Get-ChildItem -LiteralPath $programDataRoot -Force -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -ne $backupRoot } |
      Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
    Info "Kept encrypted backups at $backupRoot."
  }
  if ($deleteBackups -or -not (Test-Path -LiteralPath $backupRoot -PathType Container)) {
    Remove-Item -LiteralPath $programDataRoot -Recurse -Force -ErrorAction SilentlyContinue
    Info "Removed the remaining Lucia Legacy host configuration, certificates, and tray support files."
  }
}
Step "Removing install folder"
if (Test-Path $InstallRoot) {
  # The installer deliberately protects host files and secrets. Once the user
  # confirms uninstall, restore inherited ACLs long enough to remove this tree;
  # do not relax the running application's permissions beforehand.
  & icacls.exe $InstallRoot /reset /T /C 1>$null
  for ($attempt = 0; $attempt -lt 5 -and (Test-Path $InstallRoot); $attempt++) {
    Remove-Item -LiteralPath $InstallRoot -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path $InstallRoot) { Start-Sleep -Seconds 1 }
  }
  if (Test-Path $InstallRoot) { throw "Could not remove the installation directory." }
  Info "Removed $InstallRoot"
}
Info "Node.js, pnpm, and PostgreSQL were left installed."
