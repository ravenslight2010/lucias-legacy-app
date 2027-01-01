#Requires -Version 5.1
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if ($env:GITHUB_ACTIONS -ne "true") {
  throw "Real installer acceptance is restricted to an ephemeral GitHub Actions runner."
}
$env:CI = "1"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Real installer acceptance requires the elevated Windows Actions runner."
}
$defaultRoute = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" |
  Sort-Object RouteMetric, InterfaceMetric | Select-Object -First 1
if (-not $defaultRoute) { throw "Could not identify the Windows Actions runner's private test interface." }
$runnerProfile = Get-NetConnectionProfile -InterfaceIndex $defaultRoute.InterfaceIndex -ErrorAction Stop
if ($runnerProfile.NetworkCategory -eq "Public") {
  Set-NetConnectionProfile -InterfaceIndex $defaultRoute.InterfaceIndex -NetworkCategory Private
  $runnerProfile = Get-NetConnectionProfile -InterfaceIndex $defaultRoute.InterfaceIndex -ErrorAction Stop
}
if ($runnerProfile.NetworkCategory -ne "Private") {
  throw "The Windows Actions runner's test interface could not be set to the Private profile."
}
$script:preexistingPort80Listeners = @(Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue |
  ForEach-Object {
    $ownerId = $_.OwningProcess
    $owner = Get-Process -Id $ownerId -ErrorAction SilentlyContinue
    $ownerName = if ($owner) { $owner.ProcessName } else { "unknown" }
    Write-Host "Pre-existing TCP 80 listener: $($_.LocalAddress), PID $ownerId ($ownerName)."
    "$($_.LocalAddress)|$ownerId"
  })

$repository = [string]$env:GITHUB_REPOSITORY
$headSha = ([string]$env:GITHUB_SHA).ToLowerInvariant()
if ($repository -notmatch "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$" -or $headSha -notmatch "^[0-9a-f]{40}$") {
  throw "The GitHub Actions repository or revision is invalid."
}

$installRoot = "C:\runcalc\legacy"
$workspace = [IO.Path]::GetFullPath($env:GITHUB_WORKSPACE)
$windowsPowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$runId = [Guid]::NewGuid().ToString("N")
$testRoot = Join-Path $env:TEMP "lucia-real-installer-$runId"
$logRoot = Join-Path $env:TEMP "lucia-real-installer-logs-$runId"
$sourceRoot = Join-Path $installRoot "source"
$sourcePath = Join-Path $sourceRoot "main"
$configRoot = Join-Path $installRoot "config"
$pendingRevisionPath = Join-Path $configRoot "source-sha.pending.txt"
$installedRevisionPath = Join-Path $configRoot "source-sha.txt"
$uninstallScript = Join-Path $workspace "scripts\legacy\uninstall.ps1"
$setupLog = Join-Path $logRoot "setup.log"
$hostUpdaterScript = Join-Path $installRoot "update-host.ps1"
$hostUpdateLog = Join-Path $installRoot "logs\host-update.log"
$acceptanceUpdaterWrapper = Join-Path $testRoot "scheduled-host-update.ps1"
$failedUpdateLog = Join-Path $logRoot "failed-update.log"
$schemaFailureLog = Join-Path $logRoot "schema-failure-update.log"
$rollbackFailureLog = Join-Path $logRoot "rollback-failure-update.log"
$appRemovalFailureLog = Join-Path $logRoot "app-removal-failure-update.log"
$uninstallLog = Join-Path $logRoot "uninstall.log"
$reinstallLog = Join-Path $logRoot "reinstall.log"
$reinstallConfigBackup = Join-Path $testRoot "reinstall-config"
$cleanupRequired = $false
$failure = $null
$cleanupFailure = $null
$sharedToolPaths = $null
$databaseMarkerKey = "windows-acceptance-$runId"
$databaseMarker = $runId
$databaseMarkerSeeded = $false
$databasePassword = $null
$restoreDatabaseName = $null
$restoreDatabaseAdminPassword = $null
$restoreDatabaseCreated = $false
$backupArchive = $null
$hostRootThumbprint = $null
$operationalBrandsSnapshotTaken = $false
$operationalBrandsExisted = $false
$operationalBrandsOriginalValue = $null
$operationalBrandsOriginalUpdatedAt = $null
$acceptanceToken = $null
$acceptanceUserId = $null
$stage = "runner preflight"

function Assert($Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

function Write-SanitizedInstallerLogTail([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    Write-Output "Installer setup did not create its log file."
    return
  }
  Write-Output "Installer setup log tail (sensitive values redacted):"
  $redactions = @(
    $databasePassword,
    $acceptancePassword,
    $acceptanceToken,
    $restoreDatabaseAdminPassword,
    $env:GITHUB_TOKEN
  ) | Where-Object { -not [string]::IsNullOrEmpty([string]$_) } | Select-Object -Unique
  foreach ($line in (Get-Content -LiteralPath $Path -Tail 80)) {
    $safeLine = [string]$line
    foreach ($secret in $redactions) {
      $safeLine = $safeLine.Replace([string]$secret, "[REDACTED]")
    }
    $safeLine = $safeLine -replace '(?i)(\b(?:password|token|secret|cookie)\b\s*[:=]\s*)("[^"]*"|''[^'']*''|[^\s,;]+)', '$1[REDACTED]'
    $safeLine = $safeLine -replace '(?i)(postgres(?:ql)?://[^:/\s]+:)[^@\s/]+@', '$1[REDACTED]@'
    $safeLine = $safeLine -replace '(?i)(authorization\s*:\s*(?:bearer|basic)\s+)[^\s]+', '$1[REDACTED]'
    Write-Output $safeLine
  }
}

function Assert-NoStandardUserAccess([string]$Path) {
  Assert (Test-Path -LiteralPath $Path -PathType Leaf) "A required protected file is missing."
  $acl = Get-Acl -LiteralPath $Path
  foreach ($entry in $acl.Access) {
    if ($entry.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow) { continue }
    try {
      $sid = $entry.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
    } catch {
      continue
    }
    if ($sid -in @("S-1-5-32-545", "S-1-5-11", "S-1-1-0")) {
      throw "A standard-user group can access a protected host file."
    }
  }
}

function Get-LanClientUrl {
  $addressesPath = Join-Path $env:ProgramData "LuciasLegacy\public\host-addresses.json"
  if (-not (Test-Path -LiteralPath $addressesPath -PathType Leaf)) {
    throw "The installer did not publish HTTPS client addresses."
  }
  $savedAddresses = Get-Content -LiteralPath $addressesPath -Raw | ConvertFrom-Json
  $addresses = @($savedAddresses)
  foreach ($candidate in $addresses) {
    $uri = $null
    $ip = $null
    if ([Uri]::TryCreate([string]$candidate, [UriKind]::Absolute, [ref]$uri) -and
        $uri.Scheme -eq "https" -and
        [Net.IPAddress]::TryParse($uri.Host, [ref]$ip) -and
        $ip.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetwork) {
      return $uri.GetLeftPart([UriPartial]::Authority)
    }
  }
  throw "The installer did not publish a direct IPv4 HTTPS client address."
}

function Invoke-InstallerPowerShell([string]$ScriptPath, [string[]]$Arguments, [string]$LogPath) {
  $previousErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $windowsPowerShell -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass `
      -File $ScriptPath @Arguments *> $LogPath
    return $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
}

function Invoke-InstallerUpdatePowerShell([string]$ScriptPath, [string[]]$Arguments, [string]$LogPath) {
  $previousUpdateMode = $env:LUCIA_LEGACY_UPDATE_MODE
  try {
    $env:LUCIA_LEGACY_UPDATE_MODE = "1"
    Invoke-InstallerPowerShell $ScriptPath (@($Arguments) + @("-UpdateMode")) $LogPath
  } finally {
    if ($null -eq $previousUpdateMode) { Remove-Item Env:LUCIA_LEGACY_UPDATE_MODE -ErrorAction SilentlyContinue }
    else { $env:LUCIA_LEGACY_UPDATE_MODE = $previousUpdateMode }
  }
}

function Get-SafeSetupFailureSummary {
  $setupLogPath = Join-Path $installRoot "logs\setup.log"
  if (Test-Path -LiteralPath $setupLogPath -PathType Leaf) {
    $failureLine = Get-Content -LiteralPath $setupLogPath -ErrorAction SilentlyContinue |
      Where-Object { $_ -match "FAIL:" } |
      Select-Object -Last 1
    if ($failureLine) {
      return ($failureLine -replace "^\[[0-9:]+\]\s*", "")
    }
  }
  return "no safe failure summary was recorded; detailed logs stay private to the disposable runner"
}

function Refresh-ProcessPath {
  $machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machinePath;$userPath;$env:ProgramFiles\nodejs"
}

function Get-PostgresPsqlPath {
  $postgresRoot = "C:\Program Files\PostgreSQL"
  if (-not (Test-Path -LiteralPath $postgresRoot)) { return $null }
  foreach ($directory in Get-ChildItem -LiteralPath $postgresRoot -Directory -ErrorAction SilentlyContinue) {
    $candidate = Join-Path $directory.FullName "bin\psql.exe"
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  return $null
}

function Get-OllamaPath {
  $command = Get-Command ollama.exe -ErrorAction SilentlyContinue
  if ($command -and (Test-Path -LiteralPath $command.Source)) { return $command.Source }
  foreach ($candidate in @(
    (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"),
    (Join-Path $env:ProgramFiles "Ollama\ollama.exe")
  )) {
    if (Test-Path -LiteralPath $candidate) { return $candidate }
  }
  return $null
}

function Get-SharedToolPaths {
  Refresh-ProcessPath
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
  $postgres = Get-PostgresPsqlPath
  $ollama = Get-OllamaPath
  Assert ($node -and (Test-Path -LiteralPath $node.Source)) "Node.js is not available after setup."
  Assert ($pnpm -and (Test-Path -LiteralPath $pnpm.Source)) "pnpm is not available after setup."
  Assert $postgres "PostgreSQL psql.exe is not installed after setup."
  Assert $ollama "Ollama is not installed after setup."
  $postgresService = Get-Service -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match "^postgresql" } |
    Select-Object -First 1
  Assert $postgresService "The PostgreSQL service is not installed after setup."
  return @{
    Node = $node.Source
    Pnpm = $pnpm.Source
    Postgres = $postgres
    PostgresService = $postgresService.Name
    Ollama = $ollama
  }
}

function Invoke-InstallationDatabaseScalar([string]$Query, [string]$Password = $null) {
  $psql = Get-PostgresPsqlPath
  Assert $psql "PostgreSQL psql.exe is not available for the database preservation check."
  if ([string]::IsNullOrWhiteSpace($Password)) {
    $passwordPath = Join-Path $configRoot "postgres-password.txt"
    Assert (Test-Path -LiteralPath $passwordPath -PathType Leaf) "The installation database password file is missing."
    $Password = (Get-Content -LiteralPath $passwordPath -Raw).Trim()
  }
  Assert (-not [string]::IsNullOrWhiteSpace($Password)) "The installation database password file is empty."
  $previousPassword = $env:PGPASSWORD
  try {
    $env:PGPASSWORD = $Password
    $output = & $psql -X -q -w -v ON_ERROR_STOP=1 -U legacy -h 127.0.0.1 -d legacy -t -A -c $Query 2>$null
    $exitCode = $LASTEXITCODE
    Assert ($exitCode -eq 0) "The disposable installation database query failed."
    return [string]::Join("`n", @($output)).Trim()
  } finally {
    if ($null -eq $previousPassword) {
      Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    } else {
      $env:PGPASSWORD = $previousPassword
    }
  }
}

function Assert-ApplicationCanReadMarker([string]$Token, [string]$ExpectedMarker) {
  Assert $Token "The disposable application session is missing."
  $response = Invoke-RestMethod -Uri "https://localhost/api/factory-data/operational" `
    -Headers @{ Authorization = "Bearer $Token" } -TimeoutSec 15
  $brandsProperty = $response.data.PSObject.Properties["run-calc-brands"]
  Assert $brandsProperty "The installed application did not return its saved brand records."
  Assert (@($brandsProperty.Value.value) -contains $ExpectedMarker) `
    "The installed application could not read the synthetic database record."
}

function Get-ConfigHashes {
  $paths = @(
    (Join-Path $configRoot ".env"),
    (Join-Path $configRoot "auth-token-secret.txt"),
    (Join-Path $configRoot "postgres-password.txt")
  )
  foreach ($path in $paths) {
    Assert (Test-Path -LiteralPath $path -PathType Leaf) "Required configuration file is missing."
    [pscustomobject]@{ Path = $path; Hash = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash }
  }
}

function Assert-ConfigHashesUnchanged($Snapshot) {
  foreach ($item in $Snapshot) {
    Assert (Test-Path -LiteralPath $item.Path -PathType Leaf) "A configuration file disappeared during update."
    $actual = (Get-FileHash -LiteralPath $item.Path -Algorithm SHA256).Hash
    Assert ($actual -eq $item.Hash) "A configuration hash changed during update."
  }
}

function Assert-Revision([string]$Path, [string]$Expected) {
  Assert (Test-Path -LiteralPath $Path -PathType Leaf) "The installed source revision file is missing."
  $actual = (Get-Content -LiteralPath $Path -Raw).Trim()
  Assert ($actual -match "^[0-9a-f]{40}$") "The installed source revision is not a valid Git revision."
  Assert ($actual -eq $Expected) "The installed source revision does not match the expected revision."
}

function Get-DirectorySnapshot([string]$Path) {
  Assert (Test-Path -LiteralPath $Path -PathType Container) "The app payload directory is missing."
  $root = [IO.Path]::GetFullPath($Path).TrimEnd('\') + '\'
  $entries = @(Get-ChildItem -LiteralPath $Path -Force -Recurse | Sort-Object FullName | ForEach-Object {
    $relativePath = $_.FullName.Substring($root.Length)
    if ($_.PSIsContainer) {
      "D`t$relativePath"
    } else {
      $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
      "F`t$relativePath`t$($_.Length)`t$hash"
    }
  })
  $bytes = [Text.Encoding]::UTF8.GetBytes(($entries -join "`n"))
  $sha256 = [Security.Cryptography.SHA256]::Create()
  try {
    $hash = ([BitConverter]::ToString($sha256.ComputeHash($bytes))).Replace("-", "")
  } finally {
    $sha256.Dispose()
  }
  return [pscustomobject]@{ EntryCount = $entries.Count; Hash = $hash }
}

function Assert-DirectorySnapshotUnchanged([string]$Path, $Expected) {
  $actual = Get-DirectorySnapshot $Path
  Assert ($actual.EntryCount -eq $Expected.EntryCount -and $actual.Hash -eq $Expected.Hash) `
    "The restored app payload changed during the failed update."
}

function Assert-NoAppBackupArtifacts {
  $backups = @(Get-ChildItem -LiteralPath $installRoot -Directory -Filter "app.bak-*" -ErrorAction SilentlyContinue)
  Assert ($backups.Count -eq 0) "A temporary application backup remained after the failed update."
  $sourceBackups = @(Get-ChildItem -LiteralPath $sourceRoot -Directory -Filter "main.previous-*" -ErrorAction SilentlyContinue)
  Assert ($sourceBackups.Count -eq 0) "A temporary source backup remained after the failed update."
}

function Get-ShortcutPaths {
  return @(
    (Join-Path $env:PUBLIC "Desktop\Lucia Legacy.lnk"),
    (Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\Lucia Legacy.lnk"),
    (Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\Startup\Lucia Legacy Tray.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Lucia Legacy.lnk")
  ) | Select-Object -Unique
}

function Assert-NoInstalledAppResources {
  foreach ($taskName in @(
    "LuciaLegacyApp", "LuciaLegacyHostUpdate", "LuciaLegacyDailyBackup",
    "LuciaLegacyCertificateRenewal", "LuciaLegacyRestart"
  )) {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Assert (-not $task) "A Lucia Legacy scheduled task remains after uninstall."
  }
  foreach ($ruleName in @(
    "Lucia Legacy App 8080", "Lucia Legacy App 5173", "Lucia Legacy HTTPS 443",
    "Lucia Legacy mDNS 5353"
  )) {
    $rule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    Assert (-not $rule) "A Lucia Legacy firewall rule remains after uninstall."
  }
  foreach ($shortcut in Get-ShortcutPaths) {
    Assert (-not (Test-Path -LiteralPath $shortcut)) "A Lucia Legacy shortcut remains after uninstall."
  }
  if ($hostRootThumbprint -match "^[A-Fa-f0-9]{40}$") {
    Assert (-not (Test-Path -LiteralPath "Cert:\LocalMachine\Root\$hostRootThumbprint")) `
      "The local host certificate authority remains trusted after uninstall."
  }
  $hostDataRoot = Join-Path $env:ProgramData "LuciasLegacy"
  if (Test-Path -LiteralPath $hostDataRoot -PathType Container) {
    $remainingHostItems = @(Get-ChildItem -LiteralPath $hostDataRoot -Force)
    Assert ($remainingHostItems.Count -eq 1 -and $remainingHostItems[0].Name -eq "backups") `
      "Uninstall left host support files or removed the encrypted backups."
    Assert (@(Get-ChildItem -LiteralPath (Join-Path $hostDataRoot "backups") -File -Filter "*.pgdump.enc").Count -gt 0) `
      "Uninstall did not keep the encrypted backup archive."
  }
  Assert (-not (Test-Path -LiteralPath $installRoot)) "The installation folder remains after uninstall."
}

function Stop-InstalledAppProcesses {
  Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName "LuciaLegacyDailyBackup" -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName "LuciaLegacyCertificateRenewal" -ErrorAction SilentlyContinue
  Stop-ScheduledTask -TaskName "LuciaLegacyRestart" -ErrorAction SilentlyContinue
  $deadline = (Get-Date).AddSeconds(30)
  do {
    $processes = @(Get-CimInstance -ClassName Win32_Process -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($installRoot) })
    $portOwners = @(Get-NetTCPConnection -LocalPort 443,5173,8080 -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($processId in $portOwners) {
      Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
    }
    foreach ($process in $processes) {
      Stop-Process -Id $process.ProcessId -Force -ErrorAction SilentlyContinue
    }
    if ($processes.Count -eq 0 -and $portOwners.Count -eq 0) { return }
    Start-Sleep -Seconds 1
  } while ((Get-Date) -lt $deadline)
  throw "Processes using the disposable installation did not stop before cleanup."
}

function Assert-InstalledAppResources {
  foreach ($taskName in @(
    "LuciaLegacyApp", "LuciaLegacyHostUpdate", "LuciaLegacyDailyBackup",
    "LuciaLegacyRestart"
  )) {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Assert $task "The installed app is missing a required scheduled task."
    $taskPrincipal = ([string]$task.Principal.UserId).ToUpperInvariant()
    Assert (@("SYSTEM", "NT AUTHORITY\SYSTEM", "S-1-5-18") -contains $taskPrincipal) `
      "The installed host task $taskName does not run as SYSTEM."
  }
  $httpsRule = Get-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" -ErrorAction SilentlyContinue
  Assert $httpsRule "The installed app is missing its HTTPS firewall rule."
  Assert ($httpsRule.Profile.ToString() -match "Private" -and $httpsRule.Profile.ToString() -match "Domain" -and
    $httpsRule.Profile.ToString() -notmatch "Public|Any") "The HTTPS firewall rule must cover only private and domain profiles."
  foreach ($ruleName in @("Lucia Legacy App 8080", "Lucia Legacy App 5173")) {
    Assert (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) `
      "An old HTTP/API firewall rule remains."
  }
  $mdnsRule = Get-NetFirewallRule -DisplayName "Lucia Legacy mDNS 5353" -ErrorAction SilentlyContinue
  Assert $mdnsRule "Local certificate mode is missing its mDNS firewall rule."
  Assert ($mdnsRule.Profile.ToString() -match "Private" -and $mdnsRule.Profile.ToString() -match "Domain" -and
    $mdnsRule.Profile.ToString() -notmatch "Public|Any") "The mDNS firewall rule must cover only private and domain profiles."
  $mdnsAddress = Get-NetFirewallAddressFilter -AssociatedNetFirewallRule $mdnsRule
  Assert ($mdnsAddress.RemoteAddress -contains "LocalSubnet") "The mDNS rule is not limited to the local subnet."
  foreach ($shortcut in Get-ShortcutPaths) {
    Assert (Test-Path -LiteralPath $shortcut) "The installed app is missing a required shortcut."
  }
  Assert (Test-Path -LiteralPath (Join-Path $installRoot "app\package.json")) "The installed app payload is missing."
  Assert (Test-Path -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\public\local-root-ca.crt")) `
    "The local client certificate file is missing."
  $savedHostAddresses = Get-Content -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\public\host-addresses.json") -Raw |
    ConvertFrom-Json
  $hostAddresses = @($savedHostAddresses)
  Assert ($hostAddresses -contains "https://lucia.local") "The optional local HTTPS name is missing."
  Assert (Get-LanClientUrl) "The direct private HTTPS address is missing."
  Assert (Test-Path -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\backups")) `
    "The encrypted backup directory is missing."
  Assert-NoStandardUserAccess (Join-Path $configRoot ".env")
  Assert-NoStandardUserAccess (Join-Path $configRoot "postgres-password.txt")
  Assert-NoStandardUserAccess (Join-Path $configRoot "auth-token-secret.txt")
  Assert-NoStandardUserAccess (Join-Path $env:ProgramData "LuciasLegacy\private\backup-passphrase.dpapi")
  Assert (Test-Path -LiteralPath (Join-Path $env:ProgramData "Microsoft\Windows\Start Menu\Programs\Startup\Lucia Legacy Tray.lnk")) `
    "The all-users tray startup shortcut is missing."
  Assert (-not (Get-ScheduledTask -TaskName "LuciaLegacyCertificateRenewal" -ErrorAction SilentlyContinue)) `
    "Local certificate mode should not install a domain renewal task."
  foreach ($port in @(8080, 5432)) {
    $listeners = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
    Assert ($listeners.Count -gt 0) "Expected the local service on TCP $port to be listening."
    Assert (@($listeners | Where-Object { $_.LocalAddress -notin @("127.0.0.1", "::1") }).Count -eq 0) `
      "The local service on TCP $port is reachable beyond loopback."
  }
  Assert (@(Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue).Count -eq 0) `
    "An unexpected public web listener is active on TCP 5173."
  $unexpectedPort80 = @(Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue |
    Where-Object { "$($_.LocalAddress)|$($_.OwningProcess)" -notin $script:preexistingPort80Listeners })
  Assert ($unexpectedPort80.Count -eq 0) "The installer added a public web listener on TCP 80."
}

function Start-ExistingPostgresService {
  $services = @(Get-Service -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match "^postgresql" })
  foreach ($service in $services) {
    $serviceDetails = Get-CimInstance -ClassName Win32_Service -Filter "Name='$($service.Name)'"
    if ($serviceDetails.StartMode -eq "Disabled") {
      Set-Service -Name $service.Name -StartupType Manual
    }
    if ($service.Status -ne "Running") {
      Start-Service -Name $service.Name
    }
  }
  $psql = Get-PostgresPsqlPath
  if ($psql) {
    $env:Path = "$(Split-Path -Parent $psql);$env:Path"
    $pgIsReady = Join-Path (Split-Path -Parent $psql) "pg_isready.exe"
    if (Test-Path -LiteralPath $pgIsReady) {
      $deadline = (Get-Date).AddMinutes(2)
      do {
        & $pgIsReady -h 127.0.0.1 -p 5432 1>$null 2>$null
        if ($LASTEXITCODE -eq 0) { return }
        Start-Sleep -Seconds 2
      } while ((Get-Date) -lt $deadline)
      throw "The existing PostgreSQL service did not become ready."
    }
  }
}

function Wait-ForApplicationProbes {
  $script:lanClientUrl = Get-LanClientUrl
  $deadline = (Get-Date).AddSeconds(60)
  do {
    try {
      $web = Invoke-WebRequest -Uri "https://localhost/" -UseBasicParsing -TimeoutSec 5
      $api = Invoke-WebRequest -Uri "https://localhost/api/livez" -UseBasicParsing -TimeoutSec 5
      $ready = Invoke-WebRequest -Uri "https://localhost/api/readyz" -UseBasicParsing -TimeoutSec 5
      $lanReady = Invoke-WebRequest -Uri "$script:lanClientUrl/api/readyz" -UseBasicParsing -TimeoutSec 5
      if ($web.StatusCode -eq 200 -and $api.StatusCode -eq 200 -and $ready.StatusCode -eq 200 -and
          $lanReady.StatusCode -eq 200) {
        return
      }
    } catch {}
    Start-Sleep -Seconds 3
  } while ((Get-Date) -lt $deadline)
  throw "The updated web, API liveness, and API readiness probes did not all return HTTP 200."
}

function Invoke-HostBackupRestoreAcceptance {
  $task = Get-ScheduledTask -TaskName "LuciaLegacyDailyBackup" -ErrorAction Stop
  $taskPrincipal = ([string]$task.Principal.UserId).ToUpperInvariant()
  Assert (@("SYSTEM", "NT AUTHORITY\SYSTEM", "S-1-5-18") -contains $taskPrincipal) `
    "The nightly backup task does not run as SYSTEM."
  $backupRoot = Join-Path $env:ProgramData "LuciasLegacy\backups"
  $backupStarted = Get-Date
  Start-ScheduledTask -TaskName "LuciaLegacyDailyBackup" -ErrorAction Stop
  $deadline = (Get-Date).AddMinutes(10)
  do {
    $backupFiles = @(Get-ChildItem -LiteralPath $backupRoot -File -Filter "lucia-*.pgdump.enc" `
      -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -ge $backupStarted.AddSeconds(-2) })
    $currentTask = Get-ScheduledTask -TaskName "LuciaLegacyDailyBackup" -ErrorAction SilentlyContinue
    if ($backupFiles.Count -gt 0 -and $currentTask.State -ne "Running") { break }
    Start-Sleep -Seconds 2
  } while ((Get-Date) -lt $deadline)
  Assert ($backupFiles.Count -gt 0) "The SYSTEM backup task did not produce an encrypted archive."
  $backupInfo = Get-ScheduledTaskInfo -TaskName "LuciaLegacyDailyBackup"
  Assert ($backupInfo.LastTaskResult -eq 0) "The SYSTEM encrypted backup task failed."
  $script:backupArchive = $backupFiles | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  Assert (Test-Path -LiteralPath ($script:backupArchive.FullName + ".meta.json")) "The encrypted archive metadata is missing."
  Assert ($script:backupArchive.Length -gt 32) "The encrypted archive is unexpectedly small."
  $unexpectedPlaintext = @(Get-ChildItem -LiteralPath $backupRoot -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Extension -in @(".sql", ".dump", ".pgdump") })
  Assert ($unexpectedPlaintext.Count -eq 0) "The scheduled backup left an unencrypted database dump."

  Add-Type -AssemblyName System.Security
  $protectedPassphrasePath = Join-Path $env:ProgramData "LuciasLegacy\private\backup-passphrase.dpapi"
  Assert (Test-Path -LiteralPath $protectedPassphrasePath -PathType Leaf) "The machine-protected backup key is missing."
  $protectedBytes = [Convert]::FromBase64String((Get-Content -LiteralPath $protectedPassphrasePath -Raw).Trim())
  $plainBytes = [Security.Cryptography.ProtectedData]::Unprotect(
    $protectedBytes, $null, [Security.Cryptography.DataProtectionScope]::LocalMachine
  )
  $passphraseFile = Join-Path $testRoot "restore-passphrase.txt"
  try {
    $passphrase = [Text.Encoding]::UTF8.GetString($plainBytes)
    [IO.File]::WriteAllText($passphraseFile, $passphrase, (New-Object System.Text.UTF8Encoding($false)))
  } finally {
    [Array]::Clear($protectedBytes, 0, $protectedBytes.Length)
    [Array]::Clear($plainBytes, 0, $plainBytes.Length)
    $passphrase = $null
  }

  $envFileContent = Get-Content -LiteralPath (Join-Path $configRoot ".env")
  $databaseUrlSetting = $envFileContent | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
  Assert $databaseUrlSetting "The protected app database URL is missing for restore verification."
  $sourceDatabaseUrl = $databaseUrlSetting.Substring("DATABASE_URL=".Length).Trim()
  $script:restoreDatabaseName = "lucia_restore_" + $runId.Substring(0, 16)
  $createdb = Join-Path (Split-Path -Parent (Get-PostgresPsqlPath)) "createdb.exe"
  Assert (Test-Path -LiteralPath $createdb) "PostgreSQL createdb.exe is missing."

  $databasePassword = (Get-Content -LiteralPath (Join-Path $configRoot "postgres-password.txt") -Raw).Trim()
  $superPasswordPath = Join-Path $configRoot "postgres-superuser.txt"
  $adminPasswordCandidates = @()
  if ($env:PGPASSWORD) { $adminPasswordCandidates += $env:PGPASSWORD }
  if (Test-Path -LiteralPath $superPasswordPath -PathType Leaf) {
    $adminPasswordCandidates += (Get-Content -LiteralPath $superPasswordPath -Raw).Trim()
  }
  $adminPasswordCandidates += @("postgres", $databasePassword)
  $createdTarget = $false
  foreach ($candidatePassword in ($adminPasswordCandidates | Where-Object { $_ } | Select-Object -Unique)) {
    $previousPgPassword = $env:PGPASSWORD
    try {
      $env:PGPASSWORD = $candidatePassword
      & $createdb -h 127.0.0.1 -p 5432 -U postgres -T template0 $script:restoreDatabaseName 1>$null 2>$null
      if ($LASTEXITCODE -eq 0) {
        $script:restoreDatabaseAdminPassword = $candidatePassword
        $createdTarget = $true
        break
      }
    } finally {
      if ($null -eq $previousPgPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
      else { $env:PGPASSWORD = $previousPgPassword }
    }
  }
  Assert $createdTarget "Could not create a separate empty database for the backup restore rehearsal."
  $script:restoreDatabaseCreated = $true
  $restoreDatabaseUrl = "postgresql://postgres:$([Uri]::EscapeDataString($script:restoreDatabaseAdminPassword))@127.0.0.1:5432/$script:restoreDatabaseName"

  $backupTool = Join-Path $installRoot "app\scripts\src\postgres-backup.mjs"
  $node = (Get-Command node.exe -ErrorAction Stop).Source
  $previousDatabaseUrl = $env:DATABASE_URL
  $previousTargetUrl = $env:RESTORE_TARGET_DATABASE_URL
  $previousPassphraseFile = $env:BACKUP_ENCRYPTION_PASSPHRASE_FILE
  $previousInlinePassphrase = $env:BACKUP_ENCRYPTION_PASSPHRASE
  $previousPath = $env:Path
  try {
    $env:Path = "$(Split-Path -Parent $createdb);$env:Path"
    $env:DATABASE_URL = $sourceDatabaseUrl
    $env:RESTORE_TARGET_DATABASE_URL = $restoreDatabaseUrl
    $env:BACKUP_ENCRYPTION_PASSPHRASE_FILE = $passphraseFile
    Remove-Item Env:BACKUP_ENCRYPTION_PASSPHRASE -ErrorAction SilentlyContinue

    $verifyLog = Join-Path $logRoot "backup-verify.log"
    & $node $backupTool "verify" "--input" $script:backupArchive.FullName *> $verifyLog
    Assert ($LASTEXITCODE -eq 0) "The encrypted backup archive failed authentication and verification."

    $restoreLog = Join-Path $logRoot "backup-restore.log"
    & $node $backupTool "restore" "--input" $script:backupArchive.FullName `
      "--confirm-target-db" $script:restoreDatabaseName "--no-owner" "--provision-maintenance-role" *> $restoreLog
    Assert ($LASTEXITCODE -eq 0) "The encrypted archive could not be restored into the isolated database."

    $restoreCheckLog = Join-Path $logRoot "backup-verify-restore.log"
    & $node $backupTool "verify-restore" "--confirm-target-db" $script:restoreDatabaseName *> $restoreCheckLog
    Assert ($LASTEXITCODE -eq 0) "The restored database did not pass the application's restore checks."
    $previousPgPassword = $env:PGPASSWORD
    try {
      $env:PGPASSWORD = $script:restoreDatabaseAdminPassword
      $psql = Get-PostgresPsqlPath
      $restoredMarker = & $psql -X -q -w -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 `
        -d $script:restoreDatabaseName -t -A -c `
        "SELECT value->>'marker' FROM factory_kv WHERE scope = 'live' AND key = '$databaseMarkerKey';" 2>$null
      Assert ($LASTEXITCODE -eq 0 -and [string]::Join("`n", @($restoredMarker)).Trim() -eq $databaseMarker) `
        "The synthetic application record was not present in the restored database."
    } finally {
      if ($null -eq $previousPgPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
      else { $env:PGPASSWORD = $previousPgPassword }
    }
  } finally {
    if ($null -eq $previousDatabaseUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
    else { $env:DATABASE_URL = $previousDatabaseUrl }
    if ($null -eq $previousTargetUrl) { Remove-Item Env:RESTORE_TARGET_DATABASE_URL -ErrorAction SilentlyContinue }
    else { $env:RESTORE_TARGET_DATABASE_URL = $previousTargetUrl }
    if ($null -eq $previousPassphraseFile) { Remove-Item Env:BACKUP_ENCRYPTION_PASSPHRASE_FILE -ErrorAction SilentlyContinue }
    else { $env:BACKUP_ENCRYPTION_PASSPHRASE_FILE = $previousPassphraseFile }
    if ($null -eq $previousInlinePassphrase) { Remove-Item Env:BACKUP_ENCRYPTION_PASSPHRASE -ErrorAction SilentlyContinue }
    else { $env:BACKUP_ENCRYPTION_PASSPHRASE = $previousInlinePassphrase }
    $env:Path = $previousPath
    Remove-Item -LiteralPath $passphraseFile -Force -ErrorAction SilentlyContinue
  }
  Write-Output "The SYSTEM encrypted backup verified and restored into a separate database."
}

function Start-ScheduledHostUpdate {
  $task = Get-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -ErrorAction SilentlyContinue
  Assert $task "The scheduled host updater task was not installed."
  $principal = ([string]$task.Principal.UserId).ToUpperInvariant()
  Assert (@("SYSTEM", "NT AUTHORITY\SYSTEM", "S-1-5-18") -contains $principal) `
    "The scheduled host updater is not configured to run as SYSTEM."
  $action = @($task.Actions) | Select-Object -First 1
  Assert ($action.Arguments -match [regex]::Escape($hostUpdaterScript)) `
    "The scheduled host updater does not launch the installed update-host.ps1."

  $wrapperBody = @"
`$env:GITHUB_ACTIONS = "true"
`$env:RUNNER_OS = "Windows"
& "$hostUpdaterScript" -AcceptanceRevision "$updateRevision"
"@
  [IO.File]::WriteAllText(
    $acceptanceUpdaterWrapper,
    $wrapperBody,
    (New-Object System.Text.UTF8Encoding($false))
  )
  $simulationAction = New-ScheduledTaskAction -Execute $windowsPowerShell `
    -Argument "-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$acceptanceUpdaterWrapper`""
  Set-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -Action $simulationAction | Out-Null
  $task = Get-ScheduledTask -TaskName "LuciaLegacyHostUpdate"
  $action = @($task.Actions) | Select-Object -First 1
  Assert ($action.Arguments -match [regex]::Escape($acceptanceUpdaterWrapper)) `
    "The scheduled updater simulation action was not installed."

  $previousLastRun = [datetime](Get-ScheduledTaskInfo -TaskName "LuciaLegacyHostUpdate").LastRunTime
  Start-ScheduledTask -TaskName "LuciaLegacyHostUpdate"
  $deadline = (Get-Date).AddMinutes(150)
  do {
    $info = Get-ScheduledTaskInfo -TaskName "LuciaLegacyHostUpdate"
    $currentTask = Get-ScheduledTask -TaskName "LuciaLegacyHostUpdate"
    if ($info.LastRunTime -gt $previousLastRun -and $currentTask.State -ne "Running" -and `
      $currentTask.State -ne "Queued") {
      Assert ($info.LastTaskResult -eq 0) "The scheduled host updater task failed with result $($info.LastTaskResult)."
      return
    }
    Start-Sleep -Seconds 5
  } while ((Get-Date) -lt $deadline)
  throw "The scheduled host updater did not finish within 150 minutes."
}

function New-FailureRevision([string]$BaseRevision, [string]$FailureKind = "build") {
  $bytes = [Text.Encoding]::UTF8.GetBytes("controlled-failed-$FailureKind-$BaseRevision")
  $sha1 = [Security.Cryptography.SHA1]::Create()
  try {
    return ([BitConverter]::ToString($sha1.ComputeHash($bytes))).Replace("-", "").ToLowerInvariant()
  } finally {
    $sha1.Dispose()
  }
}

function Expand-SourceRevision([string]$Revision, [string]$Label) {
  $archivePath = Join-Path $testRoot "$Label.zip"
  $destination = Join-Path $testRoot $Label
  New-Item -ItemType Directory -Path $destination -Force | Out-Null
  Invoke-WebRequest -Uri "https://codeload.github.com/$repository/zip/$Revision" `
    -OutFile $archivePath -UseBasicParsing
  Expand-Archive -LiteralPath $archivePath -DestinationPath $destination -Force
  $source = Get-ChildItem -LiteralPath $destination -Directory |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "package.json") } |
    Select-Object -First 1
  Assert $source "The $Label source archive did not contain package.json."
  return $source.FullName
}

# Refuse to touch a runner that already has the machine-wide installation.
Assert (-not (Test-Path -LiteralPath $installRoot)) "The Windows runner already has C:\runcalc\legacy."
foreach ($taskName in @(
  "LuciaLegacyApp", "LuciaLegacyHostUpdate", "LuciaLegacyDailyBackup",
  "LuciaLegacyCertificateRenewal", "LuciaLegacyRestart"
)) {
  Assert (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) "A Lucia Legacy task already exists."
}
foreach ($ruleName in @(
  "Lucia Legacy App 8080", "Lucia Legacy App 5173", "Lucia Legacy HTTPS 443",
  "Lucia Legacy mDNS 5353"
)) {
  Assert (-not (Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue)) "A Lucia Legacy firewall rule already exists."
}
foreach ($shortcut in Get-ShortcutPaths) {
  Assert (-not (Test-Path -LiteralPath $shortcut)) "A Lucia Legacy shortcut already exists."
}

New-Item -ItemType Directory -Path $logRoot -Force | Out-Null
$cleanupRequired = $true

try {
  $stage = "starting PostgreSQL"
  Write-Output "Acceptance stage: $stage"
  Start-ExistingPostgresService

  $stage = "reading dispatched source revision"
  Write-Output "Acceptance stage: $stage"
  $githubHeaders = @{ "User-Agent" = "lucia-legacy-windows-acceptance" }
  if ($env:GITHUB_TOKEN) { $githubHeaders.Authorization = "Bearer $env:GITHUB_TOKEN" }
  $headCommit = Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/commits/$headSha" `
    -Headers $githubHeaders
  Assert (([string]$headCommit.sha).ToLowerInvariant() -eq $headSha) "GitHub returned a different test revision."
  Assert ($headCommit.parents.Count -ge 1) "GitHub did not provide a previous source revision."
  $baselineSha = ([string]$headCommit.parents[0].sha).ToLowerInvariant()
  Assert ($baselineSha -match "^[0-9a-f]{40}$") "GitHub returned an invalid baseline revision."

  $stage = "downloading previous source revision"
  Write-Output "Acceptance stage: $stage"
  $baselineSource = Expand-SourceRevision $baselineSha "baseline"

  New-Item -ItemType Directory -Path $sourceRoot -Force | Out-Null
  New-Item -ItemType Directory -Path $configRoot -Force | Out-Null
  Move-Item -LiteralPath $baselineSource -Destination $sourcePath
  Set-Content -LiteralPath $pendingRevisionPath -Value $baselineSha -Encoding ASCII

  $stage = "installing previous source revision"
  Write-Output "Acceptance stage: $stage"
  # Exercise the current setup code against a previous app payload. Stage its
  # matching installer support files too: the baseline app predates these files,
  # but the current setup invokes them during the same compatibility check.
  foreach ($name in @(
    "open-app.ps1", "run.ps1", "start-legacy.ps1", "configure-host-https.ps1",
    "renew-host-certificate.ps1", "configure-host-backups.ps1", "run-host-backup.ps1",
    "restart-host.ps1", "tray.ps1"
  )) {
    Copy-Item -LiteralPath (Join-Path $workspace "scripts\legacy\$name") `
      -Destination (Join-Path $sourcePath "scripts\legacy\$name") -Force
  }
  $qrDestination = Join-Path $sourcePath "artifacts\api-server\scripts"
  New-Item -ItemType Directory -Path $qrDestination -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $workspace "artifacts\api-server\scripts\render-host-qr.mjs") `
    -Destination (Join-Path $qrDestination "render-host-qr.mjs") -Force
  $baselineSetup = Join-Path $workspace "scripts\legacy\setup.ps1"
  $exitCode = Invoke-InstallerPowerShell $baselineSetup @("-RepoRoot", $sourcePath, "-InstallRoot", $installRoot) $setupLog
  if ($exitCode -ne 0) {
    throw "The real baseline install failed (exit $exitCode): $(Get-SafeSetupFailureSummary)"
  }
  $exitCode = Invoke-InstallerPowerShell (Join-Path $workspace "scripts\legacy\commit-source-revision.ps1") `
    @("-InstallRoot", $installRoot) (Join-Path $logRoot "baseline-revision.log")
  Assert ($exitCode -eq 0) "The baseline installed revision could not be recorded."
  Assert-Revision $installedRevisionPath $baselineSha
  $baselineConfig = @(Get-ConfigHashes)

  # The installed launcher is the route used by the scheduled SYSTEM updater.
  Copy-Item -LiteralPath (Join-Path $workspace "Get-Legacy.cmd") `
    -Destination (Join-Path $installRoot "Get-Legacy.cmd") -Force
  Copy-Item -LiteralPath (Join-Path $workspace "scripts\legacy\update-host.ps1") `
    -Destination $hostUpdaterScript -Force

  $stage = "seeding a disposable database record"
  Write-Output "Acceptance stage: $stage"
  $seededMarker = Invoke-InstallationDatabaseScalar `
    "WITH seeded AS (INSERT INTO factory_kv (scope, key, value) VALUES ('live', '$databaseMarkerKey', jsonb_build_object('marker', '$databaseMarker')) RETURNING value->>'marker' AS marker) SELECT marker FROM seeded;"
  $databaseMarkerSeeded = $true
  Assert ($seededMarker -eq $databaseMarker) "The synthetic installation database record returned an unexpected marker after insertion."

  $updateRevision = $headSha
  Assert ($updateRevision -ne $baselineSha) "The source revision did not change between the baseline and update."
  $stage = "running the simulated daily SYSTEM updater through Get-Legacy.cmd"
  Write-Output "Acceptance stage: $stage"
  # An administrator-added staff subnet must survive the unattended update.
  Set-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" `
    -RemoteAddress "LocalSubnet", "10.99.0.0/24" -ErrorAction Stop
  Start-ScheduledHostUpdate
  Assert (Test-Path -LiteralPath $hostUpdateLog -PathType Leaf) "The host updater did not create its log."
  Assert ((Get-Content -LiteralPath $hostUpdateLog -Raw) -match [regex]::Escape("Host updated to $updateRevision.")) `
    "The host updater did not record the staged source revision."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert-ConfigHashesUnchanged $baselineConfig
  $stage = "checking HTTPS readiness and installed resources"
  Write-Output "Acceptance stage: $stage"
  Wait-ForApplicationProbes
  $hostStatePath = Join-Path $env:ProgramData "LuciasLegacy\private\host.json"
  Assert (Test-Path -LiteralPath $hostStatePath -PathType Leaf) "The HTTPS host state is missing."
  $hostMode = (Get-Content -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\public\certificate-mode.txt") -Raw).Trim()
  $hostRootThumbprint = (Get-Content -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\public\root-thumbprint.txt") -Raw).Trim()
  Assert ($hostMode -eq "local" -and $hostRootThumbprint -match "^[A-Fa-f0-9]{40}$") `
    "The Windows acceptance install did not record its trusted local certificate authority."
  $sharedToolPaths = Get-SharedToolPaths
  Assert-InstalledAppResources
  $updatedRemote = @(Get-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" |
    Get-NetFirewallAddressFilter | ForEach-Object { $_.RemoteAddress })
  Assert ($updatedRemote -contains "LocalSubnet" -and ($updatedRemote -match "^10\.99\.0\.0/")) `
    "The update did not keep the administrator-added staff subnet."
  $preservedMarker = Invoke-InstallationDatabaseScalar `
    "SELECT value->>'marker' FROM factory_kv WHERE scope = 'live' AND key = '$databaseMarkerKey';"
  Assert ($preservedMarker -eq $databaseMarker) "The synthetic database record did not survive the successful update."
  Write-Output "Successful Windows update preserved the synthetic installation database record."

  # A successful update keeps the replaced app folder. Clear it so the failure
  # scenarios below only count backups that they create themselves.
  Get-ChildItem -LiteralPath $installRoot -Directory -Filter "app.bak-*" |
    Remove-Item -Recurse -Force -ErrorAction Stop
  Assert-NoAppBackupArtifacts

  $stage = "seeding an app-readable marker and disposable staff account"
  Write-Output "Acceptance stage: $stage"
  $brandsExists = Invoke-InstallationDatabaseScalar `
    "SELECT EXISTS (SELECT 1 FROM factory_kv WHERE scope = 'live' AND key = 'run-calc-brands');"
  Assert ($brandsExists -eq "t" -or $brandsExists -eq "f") "Could not snapshot the existing application brand record."
  $operationalBrandsExisted = $brandsExists -eq "t"
  if ($operationalBrandsExisted) {
    $operationalBrandsOriginalValue = Invoke-InstallationDatabaseScalar `
      "SELECT value::text FROM factory_kv WHERE scope = 'live' AND key = 'run-calc-brands';"
    $operationalBrandsOriginalUpdatedAt = Invoke-InstallationDatabaseScalar `
      "SELECT updated_at::text FROM factory_kv WHERE scope = 'live' AND key = 'run-calc-brands';"
    Assert $operationalBrandsOriginalValue "The existing application brand record could not be retained."
    Assert $operationalBrandsOriginalUpdatedAt "The existing application brand timestamp could not be retained."
  }
  $operationalBrandsSnapshotTaken = $true
  Invoke-InstallationDatabaseScalar `
    "INSERT INTO factory_kv (scope, key, value) VALUES ('live', 'run-calc-brands', COALESCE((SELECT value FROM factory_kv WHERE scope = 'live' AND key = 'run-calc-brands'), '[]'::jsonb) || to_jsonb('$databaseMarker'::text)) ON CONFLICT (scope, key) DO UPDATE SET value = factory_kv.value || to_jsonb('$databaseMarker'::text), updated_at = NOW() RETURNING key;" |
    Out-Null

  $envContent = Get-Content -LiteralPath (Join-Path $configRoot ".env") -Raw
  $signupCodeMatch = [regex]::Match($envContent, "(?m)^STAFF_SIGNUP_CODE=(.*)$")
  Assert $signupCodeMatch.Success "The disposable staff signup code is missing from the installation configuration."
  $acceptanceUsername = "accept-" + $runId.Substring(0, 20)
  $acceptancePassword = $runId + "aA1!"
  $signupBody = @{
    username = $acceptanceUsername
    password = $acceptancePassword
    accessCode = $signupCodeMatch.Groups[1].Value.Trim()
  } | ConvertTo-Json -Compress
  $acceptanceWebSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $signupResponse = Invoke-WebRequest -Method Post -Uri "$script:lanClientUrl/api/auth/sign-up" `
    -ContentType "application/json" -Body $signupBody -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 15
  Assert ($signupResponse.StatusCode -eq 201) "The synthetic staff sign-up did not return HTTP 201."
  Assert ([string]$signupResponse.Headers["Set-Cookie"] -match "(?i)(?:^|;)\s*Secure(?:;|$)") `
    "Production sign-up did not set a Secure session cookie over HTTPS."
  $signupResult = $signupResponse.Content | ConvertFrom-Json
  $acceptanceToken = [string]$signupResult.token
  $acceptanceUserId = [string]$signupResult.user.userId
  Assert $acceptanceToken "The disposable staff account did not receive an application session."
  Assert ($acceptanceUserId -match "^[0-9a-fA-F-]{36}$") "The disposable staff account ID is invalid."
  $sessionCookie = $acceptanceWebSession.Cookies.GetCookies([Uri]$script:lanClientUrl)["rc_auth"]
  Assert ($sessionCookie -and $sessionCookie.Secure) "The HTTPS session cookie was not retained as Secure."
  $signinBody = @{
    username = $acceptanceUsername
    password = $acceptancePassword
  } | ConvertTo-Json -Compress
  $signinResponse = Invoke-WebRequest -Method Post -Uri "$script:lanClientUrl/api/auth/sign-in" `
    -ContentType "application/json" -Body $signinBody -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 15
  Assert ($signinResponse.StatusCode -eq 200) "The synthetic staff account could not sign in through HTTPS."
  $sessionMe = Invoke-WebRequest -Uri "$script:lanClientUrl/api/me" -WebSession $acceptanceWebSession `
    -UseBasicParsing -TimeoutSec 15
  $sessionMeResult = $sessionMe.Content | ConvertFrom-Json
  Assert ($sessionMeResult.userId -eq $acceptanceUserId) "The HTTPS cookie session did not persist after sign-in."
  Assert-ApplicationCanReadMarker $acceptanceToken $databaseMarker

  # The server reads the live day by facility (Central) date, while hosted runners
  # use UTC. A runner-local date hides the run from the updater every evening.
  $syncToday = [System.TimeZoneInfo]::ConvertTimeBySystemTimeZoneId(
    [DateTime]::UtcNow, "Central Standard Time").ToString("yyyy-MM-dd")
  $syncBaseline = Invoke-WebRequest -Uri "$script:lanClientUrl/api/sync/today?today=$syncToday" `
    -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 20
  $syncData = $syncBaseline.Content | ConvertFrom-Json
  $syncSnapshotId = [string]$syncBaseline.Headers["X-Sync-Snapshot"]
  Assert ($syncSnapshotId -match "^[0-9a-f]{64}$") "The sync baseline did not include a canonical snapshot ID."
  $syncRunId = "acceptance-" + $runId
  $syncNow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $syncData.dayState.runs = @($syncData.dayState.runs) + @(@{
    id = $syncRunId
    brand = "Acceptance"
    flavor = "HTTPS sync"
  })
  $syncPayload = [ordered]@{
    dayState = $syncData.dayState
    runValues = $syncData.runValues
    runValuesUpdatedAt = $syncData.runValuesUpdatedAt
    runValueFieldVersions = $syncData.runValueFieldVersions
    syncVersion = 1
    completeness = "complete"
    baseSnapshotId = $syncSnapshotId
  }
  $syncWriteBody = @{ senderId = "windows-installer-acceptance"; payload = $syncPayload } |
    ConvertTo-Json -Depth 50 -Compress
  $syncWrite = Invoke-WebRequest -Uri "$script:lanClientUrl/api/sync/today?today=$syncToday&epoch=0" `
    -Method Put -ContentType "application/json" -Body $syncWriteBody `
    -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 30
  Assert ($syncWrite.StatusCode -eq 200) "The authenticated HTTPS run sync was not accepted."
  $syncWriteResult = $syncWrite.Content | ConvertFrom-Json
  $syncIntent = @{
    version = 1
    id = "acceptance-command-" + [Guid]::NewGuid().ToString("N")
    date = $syncToday
    runId = $syncRunId
    observedGeneration = "${syncRunId}:0"
    resetEpoch = 0
    effectiveAt = $syncNow
    action = "lifecycle"
    lifecycle = "start"
  }
  $syncCommandBody = @{
    senderId = "windows-installer-acceptance"
    deviceId = "windows-installer-acceptance"
    baseRevision = $syncWriteResult.canonicalRevision
    intent = $syncIntent
  } | ConvertTo-Json -Depth 20 -Compress
  $syncCommand = Invoke-WebRequest -Uri "$script:lanClientUrl/api/sync/operational-intents?today=$syncToday" `
    -Method Post -ContentType "application/json" -Body $syncCommandBody `
    -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 30
  $syncCommandResult = $syncCommand.Content | ConvertFrom-Json
  Assert ($syncCommand.StatusCode -eq 200 -and $syncCommandResult.outcome -eq "accepted") `
    "The operational start command was not accepted through the secure cookie session."
  $syncReadback = Invoke-WebRequest -Uri "$script:lanClientUrl/api/sync/today?today=$syncToday" `
    -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 20
  $syncReadbackData = $syncReadback.Content | ConvertFrom-Json
  $syncedRun = @($syncReadbackData.dayState.runs | Where-Object { $_.id -eq $syncRunId }) | Select-Object -First 1
  Assert ($syncedRun -and $syncedRun.startedAt) "The started run did not sync back through the secure cookie session."
  Write-Output "Secure sign-in, cookie session reuse, and authenticated run sync passed over HTTPS."

  # The run started above is still running, so an in-app update request must
  # start the SYSTEM updater and leave it waiting instead of restarting the app.
  $stage = "requesting an in-app server update while a run is running"
  Write-Output "Acceptance stage: $stage"
  $runStatePath = Join-Path $configRoot "run-state.json"
  $updateStatusPath = Join-Path $configRoot "update-status.json"
  Start-Sleep -Seconds 25
  Assert ((Get-Content -LiteralPath $runStatePath -Raw | ConvertFrom-Json).running -eq $true) `
    "The app did not report the running run to the host updater."
  Invoke-InstallationDatabaseScalar `
    "UPDATE user_roles SET role = 'manager' WHERE user_id = '$acceptanceUserId' RETURNING role;" | Out-Null
  $recordedRevision = (Get-Content -LiteralPath $installedRevisionPath -Raw).Trim()
  # Pretend to be behind so main is always newer than what is installed.
  Set-Content -LiteralPath $installedRevisionPath -Value ("0" * 40) -Encoding ASCII
  try {
    $startUri = "$script:lanClientUrl/api/host-update/start"
    $startBody = "{}"
    $startStatus = 0
    foreach ($attempt in 1..2) {
      try {
        $startStatus = (Invoke-WebRequest -Method Post -Uri $startUri -ContentType "application/json" `
          -Body $startBody -WebSession $acceptanceWebSession -UseBasicParsing -TimeoutSec 60).StatusCode
        break
      } catch {
        $startStatus = [int]$_.Exception.Response.StatusCode
        if ($startStatus -ne 409) { break }
        # main has not passed its checks: approve that exact version.
        $refusal = $_.ErrorDetails.Message | ConvertFrom-Json
        $startBody = @{ approvedSha = $refusal.latestSha } | ConvertTo-Json -Compress
      }
    }
    if ($startStatus -eq 503) {
      Write-Warning "GitHub was unreachable, so the in-app update request was not exercised."
    } else {
      Assert ($startStatus -eq 202) "The in-app update request returned HTTP $startStatus."
      $deadline = (Get-Date).AddMinutes(3)
      $updateState = ""
      while ($updateState -ne "waiting" -and (Get-Date) -lt $deadline) {
        Start-Sleep -Seconds 5
        $updateState = (Get-Content -LiteralPath $updateStatusPath -Raw | ConvertFrom-Json).state
      }
      Assert ($updateState -eq "waiting") "The app did not start the updater, or it did not wait for the run."
      Write-Output "The in-app update request started the SYSTEM updater, which waited for the running run."
    }
  } finally {
    Stop-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $updateStatusPath, (Join-Path $configRoot "update-request.json") -Force -ErrorAction SilentlyContinue
    Set-Content -LiteralPath $installedRevisionPath -Value $recordedRevision -Encoding ASCII
    Invoke-InstallationDatabaseScalar `
      "UPDATE user_roles SET role = 'operator' WHERE user_id = '$acceptanceUserId' RETURNING role;" | Out-Null
  }

  $stage = "creating and restoring the encrypted SYSTEM backup"
  Write-Output "Acceptance stage: $stage"
  Invoke-HostBackupRestoreAcceptance

  # A marker proves the exact previous app directory was put back after the build fails.
  $previousApp = Join-Path $installRoot "app"
  $previousPackageHash = (Get-FileHash -LiteralPath (Join-Path $previousApp "package.json") -Algorithm SHA256).Hash
  $appMarkerPath = Join-Path $previousApp "windows-acceptance-previous-app.txt"
  $appMarker = "previous-app-$runId"
  Set-Content -LiteralPath $appMarkerPath -Value $appMarker -Encoding ASCII

  $failedSource = Join-Path $testRoot "failed-source"
  New-Item -ItemType Directory -Path $failedSource -Force | Out-Null
  Get-ChildItem -LiteralPath $sourcePath -Force |
    Copy-Item -Destination $failedSource -Recurse -Force
  $failedPackagePath = Join-Path $failedSource "package.json"
  $failedPackage = Get-Content -LiteralPath $failedPackagePath -Raw | ConvertFrom-Json
  Assert ($failedPackage.scripts -and $failedPackage.scripts.build) "The source package has no build script to fail."
  $failedPackage.scripts.build = 'node -e "process.exit(1)"'
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllText($failedPackagePath, ($failedPackage | ConvertTo-Json -Depth 100), $utf8NoBom)
  $failedRevision = New-FailureRevision $updateRevision
  Assert ($failedRevision -ne $updateRevision) "The controlled failure revision did not change."
  Set-Content -LiteralPath $pendingRevisionPath -Value $failedRevision -Encoding ASCII

  $stage = "running the injected build failure and verifying rollback"
  Write-Output "Acceptance stage: $stage"
  $failedSetupExit = Invoke-InstallerUpdatePowerShell (Join-Path $failedSource "scripts\legacy\setup.ps1") `
    @("-RepoRoot", $failedSource, "-InstallRoot", $installRoot) $failedUpdateLog
  Assert ($failedSetupExit -ne 0) "The controlled failing build unexpectedly succeeded."
  $failedLog = Get-Content -LiteralPath $failedUpdateLog -Raw
  Assert ($failedLog -match "Build failed") "The update failed before reaching the injected build failure."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert ((Get-Content -LiteralPath $pendingRevisionPath -Raw).Trim().ToLowerInvariant() -eq $failedRevision) `
    "The failed source revision was not left pending."
  Assert-ConfigHashesUnchanged $baselineConfig
  Assert (Test-Path -LiteralPath $appMarkerPath) "The previous app folder was not restored after the failed build."
  Assert ((Get-Content -LiteralPath $appMarkerPath -Raw).Trim() -eq $appMarker) "The restored app marker changed."
  Assert ((Get-FileHash -LiteralPath (Join-Path $previousApp "package.json") -Algorithm SHA256).Hash -eq $previousPackageHash) `
    "The previous app package was not restored after the failed build."

  $appSnapshot = Get-DirectorySnapshot $previousApp
  $dependencyFailureRevision = New-FailureRevision $updateRevision "dependency-install"
  Assert ($dependencyFailureRevision -ne $updateRevision) "The controlled dependency-failure revision did not change."
  Set-Content -LiteralPath $pendingRevisionPath -Value $dependencyFailureRevision -Encoding ASCII
  $stage = "running both injected dependency-install failures and verifying rollback"
  Write-Output "Acceptance stage: $stage"
  $dependencyFailureLog = Join-Path $logRoot "dependency-failure-update.log"
  $dependencySetupExit = Invoke-InstallerUpdatePowerShell (Join-Path $failedSource "scripts\legacy\setup.ps1") `
    @("-RepoRoot", $failedSource, "-InstallRoot", $installRoot, "-AcceptanceTestFailDependencyInstall") `
    $dependencyFailureLog
  Assert ($dependencySetupExit -ne 0) "The controlled dependency-install failure unexpectedly succeeded."
  $dependencyFailureOutput = Get-Content -LiteralPath $dependencyFailureLog -Raw
  Assert ($dependencyFailureOutput -match "Acceptance test forced frozen-lockfile dependency install failure") `
    "The frozen-lockfile dependency-install attempt was not controlled."
  Assert ($dependencyFailureOutput -match "Acceptance test forced fallback dependency install failure") `
    "The fallback dependency-install attempt was not controlled."
  Assert ($dependencyFailureOutput -match "Dependency installation failed after both attempts") `
    "The update did not stop after both dependency-install attempts failed."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert ((Get-Content -LiteralPath $pendingRevisionPath -Raw).Trim().ToLowerInvariant() -eq $dependencyFailureRevision) `
    "The failed dependency-install revision was not left pending."
  Assert-ConfigHashesUnchanged $baselineConfig
  Assert-DirectorySnapshotUnchanged $previousApp $appSnapshot
  Assert ((Get-Content -LiteralPath $appMarkerPath -Raw).Trim() -eq $appMarker) `
    "The previous app marker changed after dependency-install rollback."
  Assert-NoAppBackupArtifacts

  $stage = "starting the restored app after dependency-install rollback"
  Write-Output "Acceptance stage: $stage"
  Enable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop | Out-Null
  Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop
  Wait-ForApplicationProbes
  Assert-Revision $installedRevisionPath $updateRevision
  Assert-ConfigHashesUnchanged $baselineConfig
  $appSnapshot = Get-DirectorySnapshot $previousApp

  $appRemovalMarkerPath = Join-Path $previousApp "windows-acceptance-app-removal-preserve.txt"
  $appRemovalMarker = "app-removal-preserve-$runId"
  Set-Content -LiteralPath $appRemovalMarkerPath -Value $appRemovalMarker -Encoding ASCII
  $appRemovalSnapshot = Get-DirectorySnapshot $previousApp
  $appRemovalFailureRevision = New-FailureRevision $updateRevision "app-removal"
  Assert ($appRemovalFailureRevision -ne $updateRevision) "The controlled app-removal revision did not change."
  Set-Content -LiteralPath $pendingRevisionPath -Value $appRemovalFailureRevision -Encoding ASCII

  $stage = "failing to remove the failed app folder and verifying backup preservation"
  Write-Output "Acceptance stage: $stage"
  $appRemovalSetupExit = Invoke-InstallerUpdatePowerShell (Join-Path $failedSource "scripts\legacy\setup.ps1") `
    @("-RepoRoot", $failedSource, "-InstallRoot", $installRoot, "-AcceptanceTestFailAppRemoval") `
    $appRemovalFailureLog
  Assert ($appRemovalSetupExit -ne 0) "The controlled failed-app removal unexpectedly succeeded."
  $appRemovalFailureOutput = Get-Content -LiteralPath $appRemovalFailureLog -Raw
  Assert ($appRemovalFailureOutput -match "Build failed") "The update did not report its build failure."
  Assert ($appRemovalFailureOutput -match "Update failed: Build failed\. ROLLBACK FAILED:") `
    "Setup did not report both the update and rollback errors together."
  Assert ($appRemovalFailureOutput -match "forced failed app folder removal failure") `
    "The failed-app removal injection did not run."
  Assert ($appRemovalFailureOutput -match "ROLLBACK FAILED: Access to the failed app folder was denied") `
    "Setup did not report the failed rollback removal clearly."
  Assert ($appRemovalFailureOutput -match "Previous application backup preserved at") `
    "Setup did not report where it preserved the prior application."
  Assert (Test-Path -LiteralPath $previousApp) "The failed update folder was not retained after removal failed."
  $appRemovalBackups = @(Get-ChildItem -LiteralPath $installRoot -Directory -Filter "app.bak-*" -ErrorAction SilentlyContinue)
  Assert ($appRemovalBackups.Count -eq 1) "The prior application backup was not preserved as one recoverable folder."
  Assert-DirectorySnapshotUnchanged $appRemovalBackups[0].FullName $appRemovalSnapshot
  Assert ((Get-Content -LiteralPath (Join-Path $appRemovalBackups[0].FullName "windows-acceptance-app-removal-preserve.txt") -Raw).Trim() -eq $appRemovalMarker) `
    "The preserved backup did not contain the original synthetic app marker."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert ((Get-Content -LiteralPath $pendingRevisionPath -Raw).Trim().ToLowerInvariant() -eq $appRemovalFailureRevision) `
    "The failed app-removal revision was not left pending."
  Assert-ConfigHashesUnchanged $baselineConfig

  # Recover the verified backup only after proving setup left it byte-for-byte intact.
  Remove-Item -LiteralPath $previousApp -Recurse -Force -ErrorAction Stop
  Move-Item -LiteralPath $appRemovalBackups[0].FullName -Destination $previousApp -ErrorAction Stop
  Assert-DirectorySnapshotUnchanged $previousApp $appRemovalSnapshot
  Assert-NoAppBackupArtifacts
  $appSnapshot = $appRemovalSnapshot
  Write-Output "Controlled failed-app removal passed: setup reported both failures, preserved the complete prior app backup, and the test recovered and removed it."
  $stage = "restarting the manually recovered prior app after the app-removal failure test"
  Write-Output "Acceptance stage: $stage"
  Enable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop | Out-Null
  Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop
  Wait-ForApplicationProbes
  Assert-Revision $installedRevisionPath $updateRevision
  Assert-ConfigHashesUnchanged $baselineConfig

  # Reuse the disposable source copy, but restore its successful build script
  # and redirect only its schema push to a reserved loopback port.
  Copy-Item -LiteralPath (Join-Path $sourcePath "package.json") -Destination $failedPackagePath -Force
  $schemaConfigPath = Join-Path $failedSource "lib\db\drizzle.config.ts"
  Assert (Test-Path -LiteralPath $schemaConfigPath -PathType Leaf) "The database schema config is missing from the test source."
  $schemaFailureInjection = @'
if (process.env.LUCIA_ACCEPTANCE_FAIL_SCHEMA_PUSH === "1") {
  console.error("controlled-schema-push-unreachable-database");
  process.env.DATABASE_URL = "postgresql://lucia_acceptance:synthetic-only@127.0.0.1:1/lucia_acceptance";
}
'@
  $schemaConfig = $schemaFailureInjection + "`r`n" + (Get-Content -LiteralPath $schemaConfigPath -Raw)
  [IO.File]::WriteAllText($schemaConfigPath, $schemaConfig, $utf8NoBom)
  $schemaFailureRevision = New-FailureRevision $updateRevision "schema-push"
  Assert ($schemaFailureRevision -ne $updateRevision) "The controlled schema-failure revision did not change."
  Set-Content -LiteralPath $pendingRevisionPath -Value $schemaFailureRevision -Encoding ASCII

  $previousSchemaFailureFlag = [Environment]::GetEnvironmentVariable("LUCIA_ACCEPTANCE_FAIL_SCHEMA_PUSH", "Process")
  try {
    $env:LUCIA_ACCEPTANCE_FAIL_SCHEMA_PUSH = "1"
    $stage = "running the injected schema-push failure and verifying rollback"
    Write-Output "Acceptance stage: $stage"
    $schemaSetupExit = Invoke-InstallerUpdatePowerShell (Join-Path $failedSource "scripts\legacy\setup.ps1") `
      @("-RepoRoot", $failedSource, "-InstallRoot", $installRoot) $schemaFailureLog
  } finally {
    if ($null -eq $previousSchemaFailureFlag) {
      Remove-Item Env:LUCIA_ACCEPTANCE_FAIL_SCHEMA_PUSH -ErrorAction SilentlyContinue
    } else {
      $env:LUCIA_ACCEPTANCE_FAIL_SCHEMA_PUSH = $previousSchemaFailureFlag
    }
  }

  Assert ($schemaSetupExit -ne 0) "The controlled schema-push failure unexpectedly succeeded."
  $schemaFailureOutput = Get-Content -LiteralPath $schemaFailureLog -Raw
  Assert ($schemaFailureOutput -match "Database schema push failed") "The update failed before reporting a schema-push failure."
  $schemaPushLogPath = Join-Path $installRoot "logs\schema-push.log"
  Assert (Test-Path -LiteralPath $schemaPushLogPath -PathType Leaf) "The schema-push log was not created."
  $schemaPushOutput = Get-Content -LiteralPath $schemaPushLogPath -Raw
  Assert ($schemaPushOutput -match "controlled-schema-push-unreachable-database") `
    "The real schema-push command did not use the controlled synthetic database target."
  Assert ($schemaPushOutput -match "Pulling schema from database") `
    "The schema push did not reach database introspection with the controlled loopback target."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert ((Get-Content -LiteralPath $pendingRevisionPath -Raw).Trim().ToLowerInvariant() -eq $schemaFailureRevision) `
    "The failed schema revision was not left pending."
  Assert-ConfigHashesUnchanged $baselineConfig
  Assert-DirectorySnapshotUnchanged $previousApp $appSnapshot
  Assert ((Get-Content -LiteralPath $appMarkerPath -Raw).Trim() -eq $appMarker) "The restored app marker changed after the schema failure."
  Assert-NoAppBackupArtifacts

  $stage = "restarting the restored app after schema-push rollback"
  Write-Output "Acceptance stage: $stage"
  Enable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop | Out-Null
  Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop
  Wait-ForApplicationProbes
  Assert-Revision $installedRevisionPath $updateRevision
  Assert-ConfigHashesUnchanged $baselineConfig

  $rollbackMarkerPath = Join-Path $previousApp "windows-acceptance-rollback-preserve.txt"
  $rollbackMarker = "rollback-preserve-$runId"
  Set-Content -LiteralPath $rollbackMarkerPath -Value $rollbackMarker -Encoding ASCII
  $rollbackAppSnapshot = Get-DirectorySnapshot $previousApp
  $rollbackFailureRevision = New-FailureRevision $updateRevision "rollback-restore"
  Assert ($rollbackFailureRevision -ne $updateRevision) "The controlled rollback-failure revision did not change."
  $rollbackFailurePackage = Get-Content -LiteralPath $failedPackagePath -Raw | ConvertFrom-Json
  $rollbackFailurePackage.scripts.build = 'node -e "process.exit(1)"'
  [IO.File]::WriteAllText($failedPackagePath, ($rollbackFailurePackage | ConvertTo-Json -Depth 100), $utf8NoBom)
  Set-Content -LiteralPath $pendingRevisionPath -Value $rollbackFailureRevision -Encoding ASCII

  $stage = "forcing backup restore failure and verifying the prior app remains recoverable"
  Write-Output "Acceptance stage: $stage"
  $rollbackSetupExit = Invoke-InstallerUpdatePowerShell (Join-Path $failedSource "scripts\legacy\setup.ps1") `
    @("-RepoRoot", $failedSource, "-InstallRoot", $installRoot, "-AcceptanceTestFailRollbackRestore") `
    $rollbackFailureLog
  Assert ($rollbackSetupExit -ne 0) "The controlled backup-restore failure unexpectedly succeeded."
  $rollbackFailureOutput = Get-Content -LiteralPath $rollbackFailureLog -Raw
  Assert ($rollbackFailureOutput -match "Build failed") "The controlled update did not fail during its build."
  Assert ($rollbackFailureOutput -match "Acceptance test forced backup restore failure") `
    "The backup-restore failure injection did not run."
  Assert ($rollbackFailureOutput -match "ROLLBACK FAILED:") "Setup did not report the rollback failure clearly."
  Assert ($rollbackFailureOutput -match "Previous application backup preserved at") `
    "Setup did not report where it preserved the prior application."
  Assert (-not (Test-Path -LiteralPath $previousApp)) `
    "The failed update unexpectedly left an application folder at the install destination."
  $recoverableBackups = @(Get-ChildItem -LiteralPath $installRoot -Directory -Filter "app.bak-*" -ErrorAction SilentlyContinue)
  Assert ($recoverableBackups.Count -eq 1) "The prior application backup was not preserved as one recoverable folder."
  Assert-DirectorySnapshotUnchanged $recoverableBackups[0].FullName $rollbackAppSnapshot
  Assert ((Get-Content -LiteralPath (Join-Path $recoverableBackups[0].FullName "windows-acceptance-rollback-preserve.txt") -Raw).Trim() -eq $rollbackMarker) `
    "The preserved backup did not contain the original synthetic app marker."
  Assert-Revision $installedRevisionPath $updateRevision
  Assert ((Get-Content -LiteralPath $pendingRevisionPath -Raw).Trim().ToLowerInvariant() -eq $rollbackFailureRevision) `
    "The failed rollback revision was not left pending."
  Assert-ConfigHashesUnchanged $baselineConfig

  # Restore only after proving setup retained the original payload under backup.
  Move-Item -LiteralPath $recoverableBackups[0].FullName -Destination $previousApp -ErrorAction Stop
  Assert-DirectorySnapshotUnchanged $previousApp $rollbackAppSnapshot
  Assert-NoAppBackupArtifacts
  $stage = "restarting the manually recovered prior app after the restore-failure test"
  Write-Output "Acceptance stage: $stage"
  Enable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop | Out-Null
  Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop
  Wait-ForApplicationProbes
  Assert-Revision $installedRevisionPath $updateRevision
  Assert-ConfigHashesUnchanged $baselineConfig

  Write-Output "Real Windows update rollback passed: build, dependency-install, and schema failures preserved the prior app, installed revision, and configuration; the restored app started successfully."
  Write-Output "Controlled backup-restore failure passed: setup reported rollback failure, preserved the complete prior app backup, and the test recovered and removed it."
} catch {
  $failure = "{0}: {1}" -f $stage, [string]$_
  Write-Output "Acceptance failure: $failure"
  if (Test-Path -LiteralPath $hostUpdateLog -PathType Leaf) {
    Write-Output "Host updater diagnostic log:"
    Get-Content -LiteralPath $hostUpdateLog | ForEach-Object { Write-Output $_ }
  }
  $setupStepLog = Join-Path $installRoot "logs\setup.log"
  if (Test-Path -LiteralPath $setupStepLog -PathType Leaf) {
    Write-Output "Installer step log (last 30 lines):"
    Get-Content -LiteralPath $setupStepLog -Tail 30 | ForEach-Object { Write-Output $_ }
  }
  $hostUpdateOutput = Join-Path $installRoot "logs\host-update-output.log"
  if (Test-Path -LiteralPath $hostUpdateOutput -PathType Leaf) {
    Write-Output "Updater error lines:"
    Get-Content -LiteralPath $hostUpdateOutput |
      Where-Object { $_ -match "FAIL|rror|not recognized|could not|failed|denied|Exception" } |
      Select-Object -Last 30 |
      ForEach-Object { Write-Output ($_ -replace "(postgres(ql)?://[^:]+:)[^@]+@", '$1***@') }
  }
} finally {
  if ($cleanupRequired) {
    if ($databaseMarkerSeeded) {
      try {
        $passwordPath = Join-Path $configRoot "postgres-password.txt"
        Assert (Test-Path -LiteralPath $passwordPath -PathType Leaf) "The installation database password file is missing before uninstall."
        $databasePassword = (Get-Content -LiteralPath $passwordPath -Raw).Trim()
        if (Test-Path -LiteralPath $configRoot -PathType Container) {
          Copy-Item -LiteralPath $configRoot -Destination $reinstallConfigBackup -Recurse -Force
        }
      } catch {
        $cleanupFailure = "Could not retain installation configuration for post-uninstall verification: $_"
      }
    }
    try {
      $stage = "uninstalling and verifying cleanup"
      Write-Output "Acceptance stage: $stage"
      Stop-InstalledAppProcesses
      if (Test-Path -LiteralPath $installRoot) {
        $uninstallExit = Invoke-InstallerPowerShell $uninstallScript `
          @("-InstallRoot", $installRoot, "-KeepBackups") $uninstallLog
        Assert ($uninstallExit -eq 0) "The uninstall script returned a failure status."
        Start-Sleep -Seconds 2
        Remove-Item -LiteralPath $installRoot -Recurse -Force -ErrorAction SilentlyContinue
      }
      Assert-NoInstalledAppResources
    } catch {
      if ($cleanupFailure) {
        $cleanupFailure = "$cleanupFailure; uninstall verification failed: $_"
      } else {
        $cleanupFailure = [string]$_
      }
    }
    if ($sharedToolPaths) {
      try {
        foreach ($toolPath in @(
          $sharedToolPaths.Node,
          $sharedToolPaths.Pnpm,
          $sharedToolPaths.Postgres,
          $sharedToolPaths.Ollama
        )) {
          Assert (Test-Path -LiteralPath $toolPath) "Uninstall removed a shared tool."
        }
        $service = Get-Service -Name $sharedToolPaths.PostgresService -ErrorAction SilentlyContinue
        Assert $service "Uninstall removed the shared PostgreSQL service."
        Write-Output "Shared Node.js, pnpm, PostgreSQL, and Ollama installations remain present."
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; shared-tool verification failed: $_"
        } else {
          $cleanupFailure = [string]$_
        }
      }
    }
    if ($databaseMarkerSeeded) {
      try {
        Assert ($null -ne $databasePassword) "The database password was not retained before uninstall."
        $preservedAfterUninstall = Invoke-InstallationDatabaseScalar `
          "SELECT value->>'marker' FROM factory_kv WHERE scope = 'live' AND key = '$databaseMarkerKey';" `
          $databasePassword
        Assert ($preservedAfterUninstall -eq $databaseMarker) "The synthetic database record did not remain readable after uninstall."
        Write-Output "Real Windows uninstall preserved the synthetic database record in the retained PostgreSQL service."
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; post-uninstall database verification failed: $_"
        } else {
          $cleanupFailure = "Post-uninstall database verification failed: $_"
        }
      }
    }

    if ($null -eq $failure -and -not $cleanupFailure -and $databaseMarkerSeeded) {
      try {
        $stage = "reinstalling against the retained database and reading the saved record"
        Write-Output "Acceptance stage: $stage"
        Assert (Test-Path -LiteralPath $reinstallConfigBackup -PathType Container) `
          "The temporary retained-configuration copy is missing."
        New-Item -ItemType Directory -Path $configRoot -Force | Out-Null
        Get-ChildItem -LiteralPath $reinstallConfigBackup -Force |
          Copy-Item -Destination $configRoot -Recurse -Force
        $reinstallSource = Expand-SourceRevision $headSha "reinstall"
        New-Item -ItemType Directory -Path $sourceRoot -Force | Out-Null
        Move-Item -LiteralPath $reinstallSource -Destination $sourcePath
        Set-Content -LiteralPath $pendingRevisionPath -Value $headSha -Encoding ASCII
        $reinstallExit = Invoke-InstallerPowerShell (Join-Path $sourcePath "scripts\legacy\setup.ps1") `
          @("-RepoRoot", $sourcePath, "-InstallRoot", $installRoot) $reinstallLog
        if ($reinstallExit -ne 0) {
          Write-SanitizedInstallerLogTail $reinstallLog
        }
        Assert ($reinstallExit -eq 0) "The real reinstall against retained PostgreSQL failed."
        $reinstallRevisionExit = Invoke-InstallerPowerShell `
          (Join-Path $workspace "scripts\legacy\commit-source-revision.ps1") `
          @("-InstallRoot", $installRoot) (Join-Path $logRoot "reinstall-revision.log")
        Assert ($reinstallRevisionExit -eq 0) "The reinstalled source revision could not be recorded."
        Assert-Revision $installedRevisionPath $headSha
        Wait-ForApplicationProbes
        $hostRootThumbprint = (Get-Content -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy\public\root-thumbprint.txt") -Raw).Trim()
        Assert-InstalledAppResources
        $signinBody = @{
          username = $acceptanceUsername
          password = $acceptancePassword
        } | ConvertTo-Json -Compress
        $reinstallSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
        $signinResponse = Invoke-WebRequest -Method Post -Uri "$script:lanClientUrl/api/auth/sign-in" `
          -ContentType "application/json" -Body $signinBody -WebSession $reinstallSession -UseBasicParsing -TimeoutSec 15
        Assert ($signinResponse.StatusCode -eq 200) "The reinstalled application could not sign in the retained staff account."
        Assert ([string]$signinResponse.Headers["Set-Cookie"] -match "(?i)(?:^|;)\s*Secure(?:;|$)") `
          "Reinstalled production sign-in did not set a Secure session cookie."
        $reinstalledToken = [string](($signinResponse.Content | ConvertFrom-Json).token)
        Assert $reinstalledToken "The reinstalled application could not sign in the retained staff account."
        $reinstalledMe = Invoke-WebRequest -Uri "$script:lanClientUrl/api/me" -WebSession $reinstallSession `
          -UseBasicParsing -TimeoutSec 15
        Assert (($reinstalledMe.Content | ConvertFrom-Json).userId -eq $acceptanceUserId) `
          "The reinstalled HTTPS session cookie did not authenticate the retained staff account."
        Assert-ApplicationCanReadMarker $reinstalledToken $databaseMarker
        Write-Output "Real Windows reinstall read the saved record through the authenticated application API."
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; reinstall verification failed: $_"
        } else {
          $cleanupFailure = "Reinstall verification failed: $_"
        }
      }
    }

    if ($databaseMarkerSeeded) {
      try {
        Assert ($null -ne $databasePassword) "The database password was not retained for synthetic-record cleanup."
        $removedMarker = Invoke-InstallationDatabaseScalar `
          "WITH removed AS (DELETE FROM factory_kv WHERE scope = 'live' AND key = '$databaseMarkerKey' AND value->>'marker' = '$databaseMarker' RETURNING key) SELECT key FROM removed;" `
          $databasePassword
        Assert ($removedMarker -eq $databaseMarkerKey) "The synthetic installation database record could not be removed."
        $databaseMarkerSeeded = $false
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; synthetic database record cleanup failed: $_"
        } else {
          $cleanupFailure = "Synthetic database record cleanup failed: $_"
        }
      }
    }
    if ($operationalBrandsSnapshotTaken) {
      try {
        Assert ($null -ne $databasePassword) "The database password was not retained for application-record cleanup."
        if ($operationalBrandsExisted) {
          $escapedBrandsValue = $operationalBrandsOriginalValue.Replace("'", "''")
          $escapedBrandsUpdatedAt = $operationalBrandsOriginalUpdatedAt.Replace("'", "''")
          $restoredBrands = Invoke-InstallationDatabaseScalar `
            "UPDATE factory_kv SET value = '$escapedBrandsValue'::jsonb, updated_at = '$escapedBrandsUpdatedAt'::timestamptz WHERE scope = 'live' AND key = 'run-calc-brands' RETURNING key;" `
            $databasePassword
          Assert ($restoredBrands -eq "run-calc-brands") "The prior application brand record could not be restored."
        } else {
          $removedBrands = Invoke-InstallationDatabaseScalar `
            "DELETE FROM factory_kv WHERE scope = 'live' AND key = 'run-calc-brands' RETURNING key;" `
            $databasePassword
          Assert ($removedBrands -eq "run-calc-brands") "The synthetic application brand record could not be removed."
        }
        $operationalBrandsSnapshotTaken = $false
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; application-record cleanup failed: $_"
        } else {
          $cleanupFailure = "Application-record cleanup failed: $_"
        }
      }
    }
    if ($acceptanceUserId) {
      try {
        Assert ($null -ne $databasePassword) "The database password was not retained for disposable-account cleanup."
        $removedUser = Invoke-InstallationDatabaseScalar `
          "DELETE FROM users WHERE id = '$acceptanceUserId' RETURNING id;" `
          $databasePassword
        Assert ($removedUser -eq $acceptanceUserId) "The disposable application account could not be removed."
        $acceptanceUserId = $null
        $acceptanceToken = $null
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; disposable-account cleanup failed: $_"
        } else {
          $cleanupFailure = "Disposable-account cleanup failed: $_"
        }
      }
    }

    try {
      $stage = "removing the reinstalled application resources"
      if (Test-Path -LiteralPath $installRoot) {
        $finalUninstallExit = Invoke-InstallerPowerShell $uninstallScript `
          @("-InstallRoot", $installRoot, "-KeepBackups") (Join-Path $logRoot "final-uninstall.log")
        Assert ($finalUninstallExit -eq 0) "The final uninstall script returned a failure status."
      }
      Assert-NoInstalledAppResources
      Remove-Item -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy") -Recurse -Force -ErrorAction SilentlyContinue
    } catch {
      if (Test-Path -LiteralPath $uninstallLog -PathType Leaf) {
        Write-Output "Uninstall diagnostic summary:"
        Get-Content -LiteralPath $uninstallLog |
          Where-Object { $_ -match "Step|Removed|Could not|Access|Error|remain" } |
          ForEach-Object { Write-Output $_ }
      }
      if ($cleanupFailure) {
        $cleanupFailure = "$cleanupFailure; final application cleanup failed: $_"
      } else {
        $cleanupFailure = "Final application cleanup failed: $_"
      }
    }

    $databasePassword = $null
    if (Test-Path -LiteralPath $testRoot) {
      try {
        Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction Stop
      } catch {
        $cleanupFailure = "The disposable update source files could not be removed: $_"
      }
    }
    if (Test-Path -LiteralPath $testRoot) {
      if ($cleanupFailure) {
        $cleanupFailure = "$cleanupFailure; the disposable update source files were not removed."
      } else {
        $cleanupFailure = "The disposable update source files were not removed."
      }
    }
    if (Test-Path -LiteralPath $logRoot) {
      try {
        Remove-Item -LiteralPath $logRoot -Recurse -Force -ErrorAction Stop
      } catch {
        if ($cleanupFailure) {
          $cleanupFailure = "$cleanupFailure; disposable installer logs could not be removed: $_"
        } else {
          $cleanupFailure = "The disposable installer logs could not be removed: $_"
        }
      }
    }
    if (Test-Path -LiteralPath $logRoot) {
      if ($cleanupFailure) {
        $cleanupFailure = "$cleanupFailure; disposable installer logs were not removed."
      } else {
        $cleanupFailure = "The disposable installer logs were not removed."
      }
    }
  }
}

if ($restoreDatabaseCreated -and $restoreDatabaseName -and $restoreDatabaseAdminPassword) {
  try {
    $previousPgPassword = $env:PGPASSWORD
    try {
      $env:PGPASSWORD = $restoreDatabaseAdminPassword
      $psql = Get-PostgresPsqlPath
      & $psql -X -q -w -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 -d postgres `
        -c "DROP DATABASE IF EXISTS $restoreDatabaseName WITH (FORCE);" 1>$null 2>$null
      Assert ($LASTEXITCODE -eq 0) "The isolated restore database could not be removed."
      $restoreDatabaseCreated = $false
    } finally {
      if ($null -eq $previousPgPassword) { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
      else { $env:PGPASSWORD = $previousPgPassword }
    }
  } catch {
    if ($cleanupFailure) {
      $cleanupFailure = "$cleanupFailure; isolated restore database cleanup failed: $_"
    } else {
      $cleanupFailure = "Isolated restore database cleanup failed: $_"
    }
  }
}

if ($cleanupFailure) {
  if ($failure) {
    throw "Real Windows installer acceptance failed: $failure; disposable-runner cleanup also failed: $cleanupFailure"
  }
  throw "Uninstall verification failed on the disposable runner: $cleanupFailure"
}
if ($failure) {
  throw "Real Windows installer acceptance failed: $failure"
}
Write-Output "Real Windows uninstall and reinstall acceptance passed: the saved record remained readable through the app, synthetic data was removed, and app resources were uninstalled."
