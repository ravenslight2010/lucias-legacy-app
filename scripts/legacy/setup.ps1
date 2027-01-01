#Requires -Version 5.1
param(
  [string]$RepoRoot,
  [string]$InstallRoot = "C:\runcalc\legacy",
  [switch]$TestMode,
  [switch]$AcceptanceTestFailDependencyInstall,
  [switch]$AcceptanceTestFailRollbackRestore,
  [switch]$UpdateMode,
  [switch]$AcceptanceTestFailAppRemoval,
  [ValidateSet("none", "build", "schema", "recovery")]
  [string]$TestFailureStage = "none"
)
$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "local-https-probe.ps1")
if ($UpdateMode -and ($TestMode -or $env:LUCIA_LEGACY_UPDATE_MODE -ne "1")) {
  throw "Update mode is reserved for the scheduled host updater."
}
if ($TestFailureStage -ne "none" -and -not $TestMode) {
  throw "Installer failure injection is available only in test mode."
}
if ($AcceptanceTestFailDependencyInstall) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if ($env:GITHUB_ACTIONS -ne "true" -or
      -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or
      $TestMode) {
    throw "Dependency-install failure injection is restricted to elevated GitHub Actions acceptance."
  }
}
if ($AcceptanceTestFailRollbackRestore) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if ($env:GITHUB_ACTIONS -ne "true" -or
      -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or
      $TestMode) {
    throw "Backup-restore failure injection is restricted to elevated GitHub Actions acceptance."
  }
}
if ($AcceptanceTestFailAppRemoval) {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  $principal = New-Object Security.Principal.WindowsPrincipal($identity)
  if ($env:GITHUB_ACTIONS -ne "true" -or
      -not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or
      $TestMode) {
    throw "Failed-app removal injection is restricted to elevated GitHub Actions acceptance."
  }
}
if ($TestMode) {
  . (Join-Path $PSScriptRoot "assert-test-install-root.ps1")
  Assert-TestInstallRoot $InstallRoot
}
. (Join-Path $PSScriptRoot "register-legacy-startup-task.ps1")
$NodeVersion = "26.15.1"
$LogDir = Join-Path $InstallRoot "logs"
$EnvFile = Join-Path $InstallRoot "config\.env"
$ApiPort = 8080
$WebPort = 5173
$ProxyPort = 443

function Ensure-Dir([string]$Path) {
  if (-not (Test-Path $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
}
Ensure-Dir $LogDir
Ensure-Dir (Join-Path $InstallRoot "config")

function Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $Message
  Add-Content -LiteralPath (Join-Path $LogDir "setup.log") -Value $line
  Write-Host $line
}
function Step([string]$Message) { Write-Host ""; Log "==> $Message" }
function Info([string]$Message) { Log "    $Message" }
function Fail([string]$Message) { Log "FAIL: $Message"; throw $Message }
function HasCmd([string]$Name) { return [bool](Get-Command $Name -ErrorAction SilentlyContinue) }
function Test-PreservedAppBackup([string]$Path) {
  $manifestPath = Join-Path $Path "package.json"
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $false }
  try {
    $manifest = Get-Content -LiteralPath $manifestPath -Raw -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
    return $null -ne $manifest -and $manifest -is [System.Management.Automation.PSCustomObject]
  } catch {
    return $false
  }
}
function Restore-PreservedAppIfMissing {
  $appDest = Join-Path $InstallRoot "app"
  if (Test-Path -LiteralPath $appDest) { return }

  $backups = @(Get-ChildItem -LiteralPath $InstallRoot -Directory -Filter "app.bak-*" -ErrorAction SilentlyContinue)
  if ($backups.Count -eq 0) { return }

  $rankedBackups = @(
    foreach ($backup in $backups) {
      $createdUtc = $backup.LastWriteTimeUtc
      if ($backup.Name -match '^app\.bak-(\d{8}-\d{6})-') {
        try {
          $created = [datetime]::ParseExact(
            $matches[1],
            "yyyyMMdd-HHmmss",
            [Globalization.CultureInfo]::InvariantCulture,
            [Globalization.DateTimeStyles]::AssumeLocal
          )
          $createdUtc = $created.ToUniversalTime()
        } catch {}
      }
      [pscustomobject]@{ Directory = $backup; CreatedUtc = $createdUtc }
    }
  )
  $validBackups = @(
    $rankedBackups |
      Where-Object { Test-PreservedAppBackup $_.Directory.FullName } |
      Sort-Object @{ Expression = { $_.CreatedUtc }; Descending = $true },
                  @{ Expression = { $_.Directory.Name }; Descending = $true }
  )

  if ($validBackups.Count -eq 0) {
    $backupList = ($backups | ForEach-Object { $_.FullName }) -join "; "
    Fail "The app folder is missing and no preserved backup contains a valid package.json. Backups were left untouched at: $backupList. Inspect a backup and restore it to $appDest, or move the invalid backup folders elsewhere, then run setup again."
  }

  $backupPath = $validBackups[0].Directory.FullName
  $stagingPath = Join-Path $InstallRoot ("app.recovery-" + [Guid]::NewGuid().ToString("N"))
  try {
    Copy-Item -LiteralPath $backupPath -Destination $stagingPath -Recurse -Force -ErrorAction Stop
    if ($TestFailureStage -eq "recovery") {
      Info "Test mode forced preserved-app recovery failure"
      throw "Simulated app backup recovery failure"
    }
    if (-not (Test-PreservedAppBackup $stagingPath)) {
      throw "The copied backup does not contain a valid package.json"
    }
    if (Test-Path -LiteralPath $appDest) {
      throw "The app folder appeared during recovery; refusing to replace it"
    }
    Move-Item -LiteralPath $stagingPath -Destination $appDest -ErrorAction Stop
    Info "Recovered missing app from preserved backup $backupPath"
  } catch {
    $recoveryFailure = [string]$_.Exception.Message
    $stagingStatus = ""
    if (Test-Path -LiteralPath $stagingPath) {
      try {
        Remove-Item -LiteralPath $stagingPath -Recurse -Force -ErrorAction Stop
      } catch {
        $stagingStatus = " Partial recovery files remain at $stagingPath."
      }
    }
    $backupStatus = if (Test-Path -LiteralPath $backupPath -PathType Container) {
      "The preserved backup remains at $backupPath."
    } else {
      "The preserved backup is no longer at $backupPath."
    }
    Fail "Could not recover the missing app from ${backupPath}: $recoveryFailure. $backupStatus$stagingStatus Ensure $appDest is absent and writable, inspect the backup, then run setup again. If recovery still fails, manually copy the backup contents to $appDest."
  }
}
function Progress([string]$Activity, [int]$Percent, [string]$Status = "", [string]$Current = "") {
  $params = @{ Activity = $Activity; PercentComplete = $Percent }
  if ($Status) { $params.Status = $Status }
  if ($Current) { $params.CurrentOperation = $Current }
  Write-Progress @params
}
function Progress-Done([string]$Activity) { Write-Progress -Activity $Activity -Completed }

function New-RandomSecret([int]$Bytes = 32) {
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return ([BitConverter]::ToString($buffer)).Replace("-", "").ToLowerInvariant()
}

function Refresh-Path {
  $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $user = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machine;$user;$env:ProgramFiles\nodejs"
}

function Ensure-Node {
  Step "Node.js $NodeVersion"
  if ($TestMode) { Info "Test mode substituted Node.js setup"; return }
  Refresh-Path
  $node = Get-Command node -ErrorAction SilentlyContinue
  if ($node) {
    $ver = (& node -v).TrimStart("v")
    if ($ver -like "26.*") { Info "Using Node $ver"; return }
  }
  $msi = Join-Path $env:TEMP "node-v$NodeVersion-x64.msi"
  Invoke-WebRequest "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-x64.msi" -OutFile $msi -UseBasicParsing
  $p = Start-Process msiexec.exe -ArgumentList @("/i", "`"$msi`"", "/qn", "/norestart") -Wait -PassThru
  if ($p.ExitCode -ne 0) { Fail "Node MSI exited $($p.ExitCode)" }
  Refresh-Path
  Info "Installed Node $NodeVersion"
}

function Remove-BrokenPnpmShim {
  $nodeDir = "$env:ProgramFiles\nodejs"
  foreach ($name in @("pnpm.ps1", "pnpm.cmd", "pnpm")) {
    $path = Join-Path $nodeDir $name
    if (Test-Path $path) {
      $body = Get-Content $path -Raw -ErrorAction SilentlyContinue
      if ($body -match "corepack") {
        Remove-Item $path -Force -ErrorAction SilentlyContinue
        Info "Removed broken corepack shim $path"
      }
    }
  }
}

function Test-Pnpm {
  Refresh-Path
  $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
  if (-not $pnpm) { return $false }
  $out = & cmd.exe /c "pnpm -v" 2>&1
  return $LASTEXITCODE -eq 0 -and ($out -match "10\.")
}

function Select-PostgresServiceConfig(
  [object[]]$ServiceConfigs,
  [string]$PgCtlPath,
  [string]$ExpectedServiceName
) {
  $serviceCandidates = $ServiceConfigs |
    Where-Object {
      $_.PathName -and
      $_.PathName.IndexOf($PgCtlPath, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    }
  $serviceConfig = $serviceCandidates |
    Where-Object { $_.Name -eq $ExpectedServiceName } |
    Select-Object -First 1
  if (-not $serviceConfig) {
    $serviceConfig = $serviceCandidates | Select-Object -First 1
  }
  return $serviceConfig
}

function Save-PostgresServiceName([string]$Name) {
  if ($Name -notmatch '^[A-Za-z0-9_.-]+$') {
    Fail "PostgreSQL service name contains unsupported characters"
  }
  $path = Join-Path $InstallRoot "config\postgres-service-name.txt"
  Set-Content -LiteralPath $path -Value $Name -Encoding ASCII
  Info "Saved selected PostgreSQL service name to $path"
}

function Ensure-PostgresService([string]$Bin) {
  $version = Split-Path -Leaf (Split-Path -Parent $Bin)
  $expectedServiceName = "postgresql-x64-$version"
  $pgCtlPath = Join-Path $Bin "pg_ctl.exe"
  $readyProbe = Join-Path $Bin "pg_isready.exe"
  if (-not (Test-Path $readyProbe)) { Fail "PostgreSQL readiness probe was not found at $readyProbe" }
  & $readyProbe -h 127.0.0.1 -p 5432 -U postgres -d postgres -t 1 1>$null 2>$null
  $postgresReady = $LASTEXITCODE -eq 0

  $serviceConfig = $null
  try {
    $serviceConfigs = @(Get-CimInstance -ClassName Win32_Service -ErrorAction Stop)
    $serviceConfig = Select-PostgresServiceConfig `
      -ServiceConfigs $serviceConfigs `
      -PgCtlPath $pgCtlPath `
      -ExpectedServiceName $expectedServiceName
  } catch {
    Info "Could not inspect PostgreSQL services before checking readiness"
  }
  if ($serviceConfig) {
    $serviceName = $serviceConfig.Name
    Save-PostgresServiceName $serviceName
  }
  if ($postgresReady) {
    Info "PostgreSQL already accepts connections on 127.0.0.1:5432"
    return
  }

  if (-not $serviceConfig) {
    Fail "No PostgreSQL service for executable $pgCtlPath was found"
  }
  $serviceName = $serviceConfig.Name
  $service = Get-Service -Name $serviceName -ErrorAction Stop
  if ($serviceConfig.StartMode -eq "Disabled") {
    Info "Enabling required PostgreSQL service $serviceName"
    Set-Service -Name $serviceName -StartupType Manual -ErrorAction Stop
  }

  if ($service.Status -eq "Stopped") {
    Info "Starting PostgreSQL service $serviceName"
    try {
      Start-Service -Name $serviceName -ErrorAction Stop
    } catch {
      $serviceConfig = Get-CimInstance -ClassName Win32_Service -Filter "Name='$serviceName'" -ErrorAction SilentlyContinue
      if ($serviceConfig) {
        Info "PostgreSQL service state=$($serviceConfig.State), startMode=$($serviceConfig.StartMode)"
        $dataMatch = [regex]::Match($serviceConfig.PathName, '-D\s+"([^"]+)"')
        if ($env:CI -eq "1" -and $dataMatch.Success) {
          $logDirectory = Join-Path $dataMatch.Groups[1].Value "log"
          if (Test-Path $logDirectory) {
            $serverLog = Get-ChildItem $logDirectory -File -ErrorAction SilentlyContinue |
              Sort-Object LastWriteTime -Descending |
              Select-Object -First 1
            if ($serverLog) {
              Get-Content -LiteralPath $serverLog.FullName -Tail 20 -ErrorAction SilentlyContinue |
                ForEach-Object { Info "PostgreSQL: $_" }
            }
          }
        }
      }
      throw
    }
  } elseif ($service.Status -eq "Paused") {
    Info "Resuming PostgreSQL service $serviceName"
    Resume-Service -Name $serviceName -ErrorAction Stop
  }

  $service = Get-Service -Name $serviceName -ErrorAction Stop
  $service.WaitForStatus(
    [System.ServiceProcess.ServiceControllerStatus]::Running,
    [TimeSpan]::FromSeconds(90)
  )

  $deadline = (Get-Date).AddSeconds(120)
  while ((Get-Date) -lt $deadline) {
    & $readyProbe -h 127.0.0.1 -p 5432 -U postgres -d postgres -t 1 1>$null 2>$null
    if ($LASTEXITCODE -eq 0) {
      Info "PostgreSQL service $serviceName accepts connections on 127.0.0.1:5432"
      return
    }
    Start-Sleep -Seconds 1
  }
  Fail "PostgreSQL service $serviceName did not accept connections on 127.0.0.1:5432 within 120 seconds"
}

function Ensure-PostgresLoopback {
  Step "PostgreSQL network binding"
  $serviceNamePath = Join-Path $InstallRoot "config\postgres-service-name.txt"
  if (-not (Test-Path -LiteralPath $serviceNamePath -PathType Leaf)) {
    Fail "The PostgreSQL Windows service name is missing."
  }
  $serviceName = (Get-Content -LiteralPath $serviceNamePath -Raw).Trim()
  if ($serviceName -notmatch '^[A-Za-z0-9_.-]+$') {
    Fail "The PostgreSQL Windows service name is invalid."
  }
  $current = [string](& psql -X -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 -d postgres -tAc "SHOW listen_addresses")
  if ($LASTEXITCODE -ne 0) { Fail "Could not inspect PostgreSQL network binding." }
  if ($current.Trim() -ne "localhost") {
    $appTask = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
    if ($appTask -and $appTask.State -eq "Running") {
      Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop
    }
    & psql -X -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 -d postgres `
      -c "ALTER SYSTEM SET listen_addresses = 'localhost';"
    if ($LASTEXITCODE -ne 0) { Fail "Could not restrict PostgreSQL to loopback." }
    Restart-Service -Name $serviceName -ErrorAction Stop
    $service = Get-Service -Name $serviceName -ErrorAction Stop
    $service.WaitForStatus(
      [System.ServiceProcess.ServiceControllerStatus]::Running,
      [TimeSpan]::FromSeconds(90)
    )
    $deadline = (Get-Date).AddSeconds(120)
    do {
      & pg_isready -h 127.0.0.1 -p 5432 -U postgres -d postgres -t 1 1>$null 2>$null
      if ($LASTEXITCODE -eq 0) { break }
      Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    if ($LASTEXITCODE -ne 0) { Fail "PostgreSQL did not restart with loopback-only binding." }
  }
  $listeners = @(Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue)
  if ($listeners.Count -eq 0 -or
      @($listeners | Where-Object { $_.LocalAddress -notin @("127.0.0.1", "::1") }).Count -gt 0) {
    Fail "PostgreSQL is listening beyond loopback; refusing to expose the LAN host."
  }
  Info "PostgreSQL listens only on IPv4 and IPv6 loopback."
}

function Ensure-Pnpm {
  Step "pnpm 10.34.10"
  if ($TestMode) { Info "Test mode substituted pnpm setup"; return }
  Remove-BrokenPnpmShim
  if (Test-Pnpm) { Info "pnpm already works"; return }
  Info "Installing pnpm with npm"
  & npm install -g pnpm@10.34.10
  Refresh-Path
  if (-not (Test-Pnpm)) { Fail "pnpm is not usable after install" }
  $bin = Join-Path $InstallRoot "bin"
  Ensure-Dir $bin
  $global = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
  if ($global) { Copy-Item $global (Join-Path $bin "pnpm.cmd") -Force; Info "Copied pnpm for the SYSTEM task" }
  $env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"
  Info "pnpm ready"
}

function Ensure-Postgres {
  Step "PostgreSQL"
  if ($TestMode) {
    if (-not (Test-Path -LiteralPath $EnvFile)) {
      Set-Content -LiteralPath $EnvFile -Value "TEST_INSTALLER_CONFIG=fixture-only" -Encoding ASCII
    }
    Info "Test mode substituted PostgreSQL and configuration setup"
    return
  }
  $ids = @("PostgreSQL.PostgreSQL.17", "PostgreSQL.PostgreSQL.16")
  $bin = $null
  foreach ($root in @("C:\Program Files\PostgreSQL")) {
    if (Test-Path $root) {
      $bin = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "bin" } |
        Where-Object { Test-Path (Join-Path $_ "psql.exe") } |
        Select-Object -First 1
      if ($bin) { break }
    }
  }
  if (-not $bin) {
    foreach ($id in $ids) {
      Info "Trying winget --id $id --source winget"
      & winget install --id $id --exact --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity
      if ($LASTEXITCODE -eq 0) { break }
    }
    Start-Sleep -Seconds 3
    foreach ($root in @("C:\Program Files\PostgreSQL")) {
      if (Test-Path $root) {
        $bin = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
          ForEach-Object { Join-Path $_.FullName "bin" } |
          Where-Object { Test-Path (Join-Path $_ "psql.exe") } |
          Select-Object -First 1
        if ($bin) { break }
      }
    }
  }
  if (-not $bin) { Fail "PostgreSQL bin directory not found after install" }
  Info "Using PostgreSQL at $bin"
  $env:Path = "$bin;$env:Path"
  Ensure-PostgresService -Bin $bin
  $pwFile = Join-Path $InstallRoot "config\postgres-password.txt"
  if (-not (Test-Path $pwFile)) {
    $pw = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
    Set-Content -LiteralPath $pwFile -Value $pw -Encoding ASCII
    Info "Generated local postgres password"
  } else {
    $pw = (Get-Content $pwFile -Raw).Trim()
  }
  $superFile = Join-Path $InstallRoot "config\postgres-superuser.txt"
  $candidates = @()
  if ($env:PGPASSWORD) { $candidates += $env:PGPASSWORD }
  if (Test-Path $superFile) { $candidates += (Get-Content $superFile -Raw).Trim() }
  $candidates += @("postgres", $pw)
  $authed = $false
  foreach ($candidate in $candidates | Select-Object -Unique) {
    if (-not $candidate) { continue }
    $env:PGPASSWORD = $candidate
    & psql -U postgres -h 127.0.0.1 -d postgres -c "SELECT 1" 1>$null 2>$null
    if ($LASTEXITCODE -eq 0) { $authed = $true; Info "Authenticated as postgres"; break }
  }
  if (-not $authed) {
    Fail "Cannot log in as postgres. Put the PostgreSQL superuser password in $superFile and run the installer again."
  }
  Ensure-PostgresLoopback
  # An earlier install may have left the role behind with a password that no
  # longer matches the saved one, so set it either way.
  $roleSql = "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'legacy') THEN CREATE ROLE legacy LOGIN PASSWORD '$pw'; ELSE ALTER ROLE legacy WITH LOGIN PASSWORD '$pw'; END IF; END `$`$;"
  & psql -U postgres -h 127.0.0.1 -d postgres -c $roleSql
  if ($LASTEXITCODE -ne 0) { Fail "Could not create role legacy" }
  $maintenanceRoleSql = "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'audit_maintenance') THEN CREATE ROLE audit_maintenance NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS; END IF; END `$`$;"
  & psql -U postgres -h 127.0.0.1 -d postgres -c $maintenanceRoleSql
  if ($LASTEXITCODE -ne 0) { Fail "Could not provision audit_maintenance role" }
  $exists = [string](& psql -U postgres -h 127.0.0.1 -d postgres -tAc "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'legacy')")
  if ($LASTEXITCODE -ne 0) { Fail "Could not check whether database legacy exists" }
  if ($exists.Trim() -ne "t") {
    & psql -U postgres -h 127.0.0.1 -d postgres -c "CREATE DATABASE legacy OWNER legacy;"
    if ($LASTEXITCODE -ne 0) { Fail "Could not create database legacy" }
  }
  $env:PGPASSWORD = $pw
  & psql -U legacy -h 127.0.0.1 -d legacy -c "SELECT 1"
  if ($LASTEXITCODE -ne 0) { Fail "Role legacy cannot connect to database legacy" }
  Info "Database legacy verified"
  $authSecretFile = Join-Path $InstallRoot "config\auth-token-secret.txt"
  if (-not (Test-Path $authSecretFile)) {
    Set-Content -LiteralPath $authSecretFile -Value (New-RandomSecret) -Encoding ASCII
    Info "Generated auth token secret"
  }
  $authSecret = (Get-Content $authSecretFile -Raw).Trim()
  if ($authSecret.Length -lt 32) { Fail "Auth token secret in $authSecretFile is too short" }
  @"
DATABASE_URL=postgres://legacy:${pw}@127.0.0.1:5432/legacy
PORT=$ApiPort
NODE_ENV=production
AUTH_TOKEN_SECRET=$authSecret
"@ | Set-Content -LiteralPath $EnvFile -Encoding ASCII
  Info "Wrote $EnvFile"
  $codeFile = Join-Path $InstallRoot "config\facility-code.txt"
  if (-not (Test-Path $codeFile)) {
    $code = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 8 | ForEach-Object { [char]$_ })
    Set-Content -LiteralPath $codeFile -Value $code -Encoding ASCII
    Info "Generated facility code in $codeFile"
  } else {
    $code = (Get-Content $codeFile -Raw).Trim()
  }
  if (-not (Select-String -Path $EnvFile -Pattern '^STAFF_SIGNUP_CODE=' -Quiet)) {
    Add-Content -LiteralPath $EnvFile -Value "STAFF_SIGNUP_CODE=$code"
    Info "Wrote STAFF_SIGNUP_CODE"
  }
  if (-not (Select-String -Path $EnvFile -Pattern '^INITIAL_MANAGER_USERNAME=' -Quiet)) {
    Add-Content -LiteralPath $EnvFile -Value "INITIAL_MANAGER_USERNAME=manager"
    Info "Wrote INITIAL_MANAGER_USERNAME"
  }
  if (-not (Select-String -Path $EnvFile -Pattern '^INITIAL_MANAGER_ACCESS_CODE=' -Quiet)) {
    Add-Content -LiteralPath $EnvFile -Value "INITIAL_MANAGER_ACCESS_CODE=$code"
    Info "Wrote INITIAL_MANAGER_ACCESS_CODE"
  }
  Set-Content -LiteralPath (Join-Path $InstallRoot "config\initial-manager.txt") -Value "username=manager`nfacility-code=$code" -Encoding ASCII
}

function Verify-UpdatePrerequisites {
  Step "Checking installed tools and database"
  Refresh-Path
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) { Fail "Installed Node.js is not available to the scheduled updater" }
  $nodeVersion = (& node -v).TrimStart("v")
  if ($nodeVersion -notlike "26.*") { Fail "Installed Node.js version is not supported by this update" }
  if (-not (Test-Pnpm)) { Fail "Installed pnpm is not available to the scheduled updater" }

  $postgresRoot = "C:\Program Files\PostgreSQL"
  $postgresBin = $null
  if (Test-Path -LiteralPath $postgresRoot) {
    $postgresBin = Get-ChildItem -LiteralPath $postgresRoot -Directory -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName "bin" } |
      Where-Object { Test-Path -LiteralPath (Join-Path $_ "psql.exe") } |
      Select-Object -First 1
  }
  if (-not $postgresBin) { Fail "Installed PostgreSQL is not available to the scheduled updater" }
  $env:Path = "$postgresBin;$env:Path"

  $passwordFile = Join-Path $InstallRoot "config\postgres-password.txt"
  if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) { Fail "Existing application configuration is missing" }
  if (-not (Test-Path -LiteralPath $passwordFile -PathType Leaf)) { Fail "Existing PostgreSQL configuration is missing" }
  $env:PGPASSWORD = (Get-Content -LiteralPath $passwordFile -Raw).Trim()
  & (Join-Path $postgresBin "psql.exe") -X -w -U legacy -h 127.0.0.1 -d legacy -c "SELECT 1" 1>$null 2>$null
  if ($LASTEXITCODE -ne 0) { Fail "The existing PostgreSQL database is not available to the scheduled updater" }
  Info "Existing Node.js, pnpm, PostgreSQL, configuration, and database are ready"
}


function Ensure-Ollama {
  Step "Ollama"
  if ($TestMode) { Info "Test mode substituted Ollama setup"; return }
  Refresh-Path
  if (HasCmd "ollama") { Info "Ollama already present"; return }
  Info "Installing Ollama"
  & winget install --id Ollama.Ollama --exact --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity
  Refresh-Path
  $ollamaPaths = @(
    "$env:LOCALAPPDATA\Programs\Ollama",
    "$env:ProgramFiles\Ollama"
  )
  foreach ($dir in $ollamaPaths) {
    if (Test-Path (Join-Path $dir "ollama.exe")) { $env:Path = "$dir;$env:Path" }
  }
  if (-not (HasCmd "ollama")) { Fail "Ollama not available after install" }
  Info "Ollama installed"
}

function Get-RecommendedModel {
  $ramGB = 8
  try {
    $bytes = [int64](Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory
    $ramGB = [math]::Round($bytes / 1GB, 1)
  } catch {}
  $model = "qwen2.5:1.5b"
  if ($ramGB -ge 16) { $model = "qwen2.5:7b" }
  elseif ($ramGB -ge 8) { $model = "qwen2.5:3b" }
  Info "RAM ${ramGB}GB -> recommended model $model"
  return $model
}

function Ensure-Model([string]$Model) {
  Step "Local model $Model"
  if ($TestMode) { Info "Test mode substituted model download"; return }
  try { Invoke-WebRequest http://127.0.0.1:11434/api/tags -UseBasicParsing -TimeoutSec 3 | Out-Null }
  catch { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden; Start-Sleep 3 }
  & ollama pull $Model
  if ($LASTEXITCODE -ne 0) { Fail "ollama pull failed for $Model" }
  Info "Model $Model ready"
}

function Write-AiEnv([string]$Model) {
  Step "AI configuration"
  if ($TestMode) { Info "Test mode preserved the isolated configuration"; return }
  $cloudKey = $env:CLOUD_AI_API_KEY
  if (-not $cloudKey) { $cloudKey = $env:GROQ_API_KEY }
  $cloudBase = if ($env:CLOUD_AI_BASE_URL) { $env:CLOUD_AI_BASE_URL } else { "https://api.groq.com/openai/v1" }
  $cloudModel = if ($env:CLOUD_AI_MODEL) { $env:CLOUD_AI_MODEL } else { "llama-3.3-70b-versatile" }
  if (-not $cloudKey) {
    Info "No GROQ_API_KEY / CLOUD_AI_API_KEY in the environment."
    Info "Cloud fallback stays inactive until you add CLOUD_AI_API_KEY to $EnvFile"
    $cloudKey = ""
  }
  $ai = @"
LOCAL_AI_BASE_URL=http://127.0.0.1:11434/v1
LOCAL_AI_MODEL=$Model
CLOUD_AI_BASE_URL=$cloudBase
CLOUD_AI_API_KEY=$cloudKey
CLOUD_AI_MODEL=$cloudModel
LOCAL_AI_FALLBACK_TO_GEMINI=false
"@
  Add-Content -LiteralPath $EnvFile -Value $ai -Encoding ASCII
  Info "Local AI: http://127.0.0.1:11434/v1 ($Model)"
  Info "Cloud fallback: $cloudBase ($cloudModel)"
}

function Stop-RunningApp {
  Step "Stopping running app"
  Disable-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue | Out-Null
  Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
  if ($UpdateMode) {
    $appProcessIds = @(Get-NetTCPConnection -LocalPort $ApiPort, $WebPort, $ProxyPort -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique)
    foreach ($processId in $appProcessIds) {
      Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
      Info "Stopped app listener PID $processId"
    }
  } else {
    Get-Process node, pnpm, ollama -ErrorAction SilentlyContinue | ForEach-Object {
      Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
      Info "Stopped $($_.ProcessName) PID $($_.Id)"
    }
  }
  Start-Sleep -Seconds 3
}

function Install-Dependencies {
  Info "Installing dependencies with the frozen lockfile"
  if ($AcceptanceTestFailDependencyInstall) {
    Info "Acceptance test forced frozen-lockfile dependency install failure"
    $frozenExitCode = 1
  } else {
    & pnpm install --frozen-lockfile
    $frozenExitCode = $LASTEXITCODE
  }

  if ($frozenExitCode -ne 0) {
    Info "Frozen-lockfile dependency install failed (exit $frozenExitCode); retrying without the lockfile"
    if ($AcceptanceTestFailDependencyInstall) {
      Info "Acceptance test forced fallback dependency install failure"
      $fallbackExitCode = 1
    } else {
      & pnpm install
      $fallbackExitCode = $LASTEXITCODE
    }
    if ($fallbackExitCode -ne 0) {
      Fail "Dependency installation failed after both attempts (frozen-lockfile exit $frozenExitCode, fallback exit $fallbackExitCode)"
    }
  }
}

function Install-App {
  Step "Application payload"
  if (-not $TestMode) { Stop-RunningApp }
  $appDest = Join-Path $InstallRoot "app"
  $backupPath = $null
  if (Test-Path $appDest) {
    $bak = Join-Path $InstallRoot ("app.bak-" + (Get-Date -Format "yyyyMMdd-HHmmss") + "-" + [Guid]::NewGuid().ToString("N"))
    try {
      Rename-Item -LiteralPath $appDest -NewName (Split-Path $bak -Leaf) -ErrorAction Stop
      $backupPath = $bak
      Info "Moved old app to $bak"
    } catch {
      Info "Rename failed; copying over the existing folder"
    }
  }
  try {
    if (-not (Test-Path $appDest)) {
      Copy-Item -LiteralPath $RepoRoot -Destination $appDest -Recurse -Force
    } else {
      & robocopy $RepoRoot $appDest /E /NFL /NDL /NJH /NJS /nc /ns /np | Out-Null
      if ($LASTEXITCODE -ge 8) { Fail "Could not copy payload over locked folder" }
    }
    Info "Payload copied to $appDest"
    if ($TestMode) {
      if ($TestFailureStage -eq "build") { Fail "Simulated application build failure" }
      if ($TestFailureStage -eq "schema") { Fail "Simulated database setup failure" }
      Info "Test mode substituted package installation, build, and schema setup"
      return
    }
    Push-Location $appDest
    try {
      Install-Dependencies
      & pnpm run build
      if ($LASTEXITCODE -ne 0) { Fail "Build failed" }
      Info "Dependencies installed and build completed"
      Info "Pushing database schema"
      Get-Content $EnvFile | ForEach-Object {
        if ($_ -match '^\s*([^#=]+)=(.*)$') {
          [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
        }
      }
      $pushLog = Join-Path $LogDir "schema-push.log"
      $env:CI = "1"
      $env:DEBUG = "drizzle-kit:*"
      Push-Location (Join-Path $appDest "lib\db")
      try {
        & cmd.exe /c "pnpm exec drizzle-kit push --config ./drizzle.config.ts --force > `"$pushLog`" 2>&1"
        $pushCode = $LASTEXITCODE
        if ($pushCode -eq 0) {
          & cmd.exe /c "pnpm run apply-audit-log-protection >> `"$pushLog`" 2>&1"
          $auditCode = $LASTEXITCODE
        } else {
          $auditCode = 1
        }
      } finally { Pop-Location }
      if ($pushCode -ne 0) {
        Fail "Database schema push failed (exit $pushCode). See $pushLog"
      }
      if ($auditCode -ne 0) {
        Fail "Audit-log protection failed (exit $auditCode). See $pushLog"
      }
      Info "Schema and audit protection applied"
    } finally { Pop-Location }
  } catch {
    if ($backupPath -and (Test-Path $backupPath)) {
      $updateFailure = [string]$_.Exception.Message
      try {
        if (Test-Path $appDest) {
          if ($AcceptanceTestFailAppRemoval) {
            Info "Acceptance test forced failed app folder removal failure"
            throw "Access to the failed app folder was denied during rollback."
          }
          Remove-Item -LiteralPath $appDest -Recurse -Force -ErrorAction Stop
        }
        if ($AcceptanceTestFailRollbackRestore) {
          Info "Acceptance test forced backup restore failure"
          throw "Acceptance test forced backup restore failure"
        }
        Move-Item -LiteralPath $backupPath -Destination $appDest -Force -ErrorAction Stop
        Info "Restored previous application after update failure"
      } catch {
        $rollbackFailure = [string]$_.Exception.Message
        if (Test-Path -LiteralPath $backupPath -PathType Container) {
          $backupStatus = "Previous application backup preserved at $backupPath."
        } else {
          $backupStatus = "The previous application backup is no longer at $backupPath."
        }
        $rollbackSummary = "ROLLBACK FAILED: $rollbackFailure. $backupStatus"
        Info $rollbackSummary
        throw "Update failed: $updateFailure. $rollbackSummary"
      }
    }
    throw
  }
}

function Install-Launchers {
  Step "Launchers"
  foreach ($name in @(
    "open-app.ps1",
    "run.ps1",
    "start-legacy.ps1",
    "configure-host-https.ps1",
    "renew-host-certificate.ps1",
    "configure-host-backups.ps1",
    "run-host-backup.ps1",
    "restart-host.ps1",
    "tray.ps1"
  )) {
    $src = Join-Path $RepoRoot "scripts\legacy\$name"
    if (Test-Path $src) { Copy-Item $src (Join-Path $InstallRoot $name) -Force }
  }
  Info "Launchers installed"
}

function Configure-HostHttps {
  Step "HTTPS host"
  $configurator = Join-Path $InstallRoot "configure-host-https.ps1"
  if (-not (Test-Path -LiteralPath $configurator -PathType Leaf)) {
    Fail "The HTTPS configuration script was not installed."
  }
  & $configurator -InstallRoot $InstallRoot
  if ($LASTEXITCODE -ne 0) { Fail "HTTPS host configuration failed." }
}

function Configure-HostBackups {
  Step "Nightly encrypted database backup"
  $configurator = Join-Path $InstallRoot "configure-host-backups.ps1"
  if (-not (Test-Path -LiteralPath $configurator -PathType Leaf)) {
    Fail "The encrypted backup configuration script was not installed."
  }
  & $configurator -InstallRoot $InstallRoot
  if ($LASTEXITCODE -ne 0) { Fail "Nightly backup configuration failed." }
}

function Install-LocalRootTrust {
  $modePath = Join-Path $InstallRoot "config\host-certificate-mode.txt"
  if (-not (Test-Path -LiteralPath $modePath -PathType Leaf)) { return }
  if ((Get-Content -LiteralPath $modePath -Raw).Trim() -ne "local") { return }

  $programDataRoot = Join-Path $env:ProgramData "LuciasLegacy"
  $source = Join-Path $programDataRoot "caddy-data\caddy\pki\authorities\local\root.crt"
  $publicCopy = Join-Path $programDataRoot "public\local-root-ca.crt"
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline -and -not (Test-Path -LiteralPath $source -PathType Leaf)) {
    $null = Invoke-LegacyLocalHttpsProbe
    Start-Sleep -Milliseconds 500
  }
  if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    Fail "Caddy did not create its local root certificate. See $LogDir."
  }

  Copy-Item -LiteralPath $source -Destination $publicCopy -Force
  $certificateText = Get-Content -LiteralPath $publicCopy -Raw
  $base64 = $certificateText -replace '-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s', ''
  $certificateBytes = [Convert]::FromBase64String($base64)
  $derPath = Join-Path (Join-Path $programDataRoot "private") "local-root-ca.der"
  [IO.File]::WriteAllBytes($derPath, $certificateBytes)
  [Array]::Clear($certificateBytes, 0, $certificateBytes.Length)
  $certificate = Import-Certificate -FilePath $derPath -CertStoreLocation "Cert:\LocalMachine\Root" -ErrorAction Stop
  Remove-Item -LiteralPath $derPath -Force -ErrorAction SilentlyContinue
  $thumbprint = [string]$certificate.Thumbprint
  if (-not $thumbprint -and $certificate.PSObject.Properties["Thumbprint"]) {
    $thumbprint = [string]$certificate.Thumbprint
  }
  if ($thumbprint -notmatch "^[A-Fa-f0-9]{40}$") {
    Fail "The local certificate thumbprint could not be recorded for uninstall."
  }
  # A certificate thumbprint is public metadata. Keep it beside the public root
  # certificate so setup and uninstall never need to reopen private host state.
  Set-Content -LiteralPath (Join-Path $programDataRoot "public\root-thumbprint.txt") `
    -Value $thumbprint -Encoding ASCII
  Info "Installed the local certificate authority for this host account; the public root certificate is available for client setup."
}

function Protect-InstallFiles {
  $markerPath = Join-Path $InstallRoot "config\permissions-secured.txt"
  # Uninstall can reset inherited ACLs while retaining this marker and the
  # configuration. Reapply protection on every setup instead of trusting it.
  Step "Protecting server secrets"
  $configRoot = Join-Path $InstallRoot "config"
  $secretFiles = @(
    (Join-Path $configRoot ".env"),
    (Join-Path $configRoot "auth-token-secret.txt"),
    (Join-Path $configRoot "facility-code.txt"),
    (Join-Path $configRoot "initial-manager.txt"),
    (Join-Path $configRoot "postgres-password.txt"),
    (Join-Path $configRoot "postgres-superuser.txt")
  )
  # Keep the setup identity able to verify the install after inheritance is removed.
  $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($currentSid -notmatch '^S-1-5-(?:\d+-)*\d+$') {
    Fail "Could not identify the installer account for protected host files."
  }
  $configEntries = @(Get-ChildItem -LiteralPath $configRoot -Force -Recurse)
  $logEntries = @(Get-ChildItem -LiteralPath $LogDir -Force -Recurse)
  $protectedEntries = @($configEntries + $logEntries)
  $configRules = @("*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F")
  if ($currentSid -notin @("S-1-5-18", "S-1-5-32-544")) {
    $configRules += "*${currentSid}:(OI)(CI)F"
  }
  & icacls.exe $configRoot /inheritance:r /grant:r $configRules 1>$null
  if ($LASTEXITCODE -ne 0) { Fail "Could not restrict access to server configuration." }
  foreach ($entry in $configEntries) {
    $entryRules = @("*S-1-5-18:F", "*S-1-5-32-544:F")
    if ($entry.PSIsContainer) {
      $entryRules = @("*S-1-5-18:(OI)(CI)F", "*S-1-5-32-544:(OI)(CI)F")
    }
    if ($currentSid -notin @("S-1-5-18", "S-1-5-32-544")) {
      $currentUserRule = if ($entry.PSIsContainer) {
        "*${currentSid}:(OI)(CI)F"
      } else {
        "*${currentSid}:F"
      }
      $entryRules += $currentUserRule
    }
    & icacls.exe $entry.FullName /inheritance:r /grant:r $entryRules 1>$null
    if ($LASTEXITCODE -ne 0) {
      Fail "Could not preserve installer access to protected configuration and log files."
    }
  }
  foreach ($entry in $protectedEntries) {
    $currentUserRule = if ($entry.PSIsContainer) {
      "*${currentSid}:(OI)(CI)F"
    } else {
      "*${currentSid}:F"
    }
    & icacls.exe $entry.FullName /grant:r $currentUserRule 1>$null
    if ($LASTEXITCODE -ne 0) {
      Fail "Could not preserve installer access to existing configuration and log files."
    }
  }
  # These are files, not directories. Directory inheritance flags on a file ACE
  # do not grant the authorized accounts access to the file itself.
  $rules = @("*S-1-5-18:F", "*S-1-5-32-544:F")
  if ($currentSid -notin @("S-1-5-18", "S-1-5-32-544")) {
    $rules += "*${currentSid}:F"
  }
  foreach ($secretFile in $secretFiles) {
    if (-not (Test-Path -LiteralPath $secretFile -PathType Leaf)) { continue }
    & icacls.exe $secretFile /inheritance:r /grant:r $rules 1>$null
    if ($LASTEXITCODE -ne 0) { Fail "Could not restrict access to server secrets." }
  }
  # Do not reset the application, PID, or log ACL trees. Existing log permissions
  # stay intact; only the current setup identity receives a direct ACE above.
  Set-Content -LiteralPath $markerPath -Value "Server secrets restricted to SYSTEM, Administrators, and the installing account." -Encoding ASCII
  Info "Application files and logs retain existing access; server secrets are restricted."
}

function New-AppShortcuts {
  Step "Shortcuts"
  if ($TestMode) { Info "Test mode substituted shortcut creation"; return }
  $shell = New-Object -ComObject WScript.Shell
  $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $run = Join-Path $InstallRoot "run.ps1"
  $args = "-NoProfile -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File `"$run`""
  $locations = @(
    (Join-Path ([Environment]::GetFolderPath("CommonDesktopDirectory")) "Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("CommonStartMenu")) "Programs\Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Lucia Legacy.lnk")
  )
  foreach ($linkPath in $locations) {
    $dir = Split-Path $linkPath -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $shortcut = $shell.CreateShortcut($linkPath)
    $shortcut.TargetPath = $ps
    $shortcut.Arguments = $args
    $shortcut.WorkingDirectory = $InstallRoot
    $shortcut.Description = "Lucia Legacy App"
    $shortcut.Save()
    Info "Created $linkPath"
  }
}

function Register-HostRestartTask {
  Step "Standard-user restart control"
  if ($TestMode) { Info "Test mode substituted the restart task"; return }
  $modePath = Join-Path $InstallRoot "config\host-certificate-mode.txt"
  if (-not (Test-Path -LiteralPath $modePath -PathType Leaf)) { return }
  $restartScript = Join-Path $InstallRoot "restart-host.ps1"
  if (-not (Test-Path -LiteralPath $restartScript -PathType Leaf)) {
    Fail "The controlled host restart script is missing."
  }
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$restartScript`" -InstallRoot `"$InstallRoot`""
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 2)
  Register-ScheduledTask -TaskName "LuciaLegacyRestart" -Action $action `
    -Principal $principal -Settings $settings -Force | Out-Null

  $taskService = New-Object -ComObject Schedule.Service
  $taskService.Connect()
  $registeredTask = $taskService.GetFolder("\").GetTask("LuciaLegacyRestart")
  $registeredTask.SetSecurityDescriptor("D:(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGX;;;BU)", 0)
  Info "Registered the fixed SYSTEM restart task for standard-user tray control."
}

function Register-HostTray {
  Step "Host status tray app"
  if ($TestMode) { Info "Test mode substituted the tray shortcut"; return }
  $trayScript = Join-Path $InstallRoot "tray.ps1"
  if (-not (Test-Path -LiteralPath $trayScript -PathType Leaf)) {
    Fail "The host tray app script is missing."
  }
  $startup = Join-Path ([Environment]::GetFolderPath("CommonStartMenu")) "Programs\Startup"
  if (-not (Test-Path -LiteralPath $startup -PathType Container)) {
    New-Item -ItemType Directory -Path $startup -Force | Out-Null
  }
  $linkPath = Join-Path $startup "Lucia Legacy Tray.lnk"
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($linkPath)
  $shortcut.TargetPath = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $shortcut.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File `"$trayScript`" -InstallRoot `"$InstallRoot`""
  $shortcut.WorkingDirectory = $InstallRoot
  $shortcut.Description = "Lucia Legacy host health and address"
  $shortcut.Save()
  Info "Added the tray app to the all-users Startup folder."
}

function Register-StartupTask {
  Step "System startup task"
  if ($TestMode) {
    Info "Test mode substituted LuciaLegacyApp and LuciaLegacyHostUpdate scheduled tasks"
    return
  }
  Register-LegacyAppStartupTask -InstallRoot $InstallRoot
  Info "Registered LuciaLegacyApp scheduled task (AtStartup, SYSTEM)"
  $updater = Join-Path $InstallRoot "update-host.ps1"
  Copy-Item (Join-Path $PSScriptRoot "update-host.ps1") $updater -Force
  Copy-Item (Join-Path $RepoRoot "Get-Legacy.cmd") (Join-Path $InstallRoot "Get-Legacy.cmd") -Force
  $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$updater`""
  $trigger = New-ScheduledTaskTrigger -Daily -At 3am
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName "LuciaLegacyHostUpdate" -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
  Info "Registered daily host update from GitHub (3:00). Clients update from this PC."
}

function Open-Firewall {
  Step "Firewall"
  if ($TestMode) { Info "Test mode substituted firewall rules"; return }
  $modePath = Join-Path $InstallRoot "config\host-certificate-mode.txt"
  $tlsEnabled = Test-Path -LiteralPath $modePath -PathType Leaf
  $legacyRules = @("Lucia Legacy App 8080", "Lucia Legacy App 5173")
  if ($tlsEnabled) {
    $certificateMode = (Get-Content -LiteralPath $modePath -Raw).Trim()
    foreach ($ruleName in $legacyRules) {
      Remove-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    }
    # The rule is rebuilt on every unattended update. Keep private-range
    # subnets an administrator added, such as a separate staff Wi-Fi.
    $addedSubnets = @(Get-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" -ErrorAction SilentlyContinue |
      Get-NetFirewallAddressFilter |
      ForEach-Object { $_.RemoteAddress } |
      Where-Object { $_ -match '^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(/[\d.]+)?$' })
    Remove-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" -ErrorAction SilentlyContinue
    New-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" -Direction Inbound -Protocol TCP `
      -LocalPort $ProxyPort -Profile Domain,Private -RemoteAddress (@("LocalSubnet") + $addedSubnets) -Action Allow -ErrorAction Stop | Out-Null
    Info "Allowed HTTPS only from local addresses on private or domain networks on TCP 443."
    Remove-NetFirewallRule -DisplayName "Lucia Legacy mDNS 5353" -ErrorAction SilentlyContinue
    if ($certificateMode -eq "local") {
      New-NetFirewallRule -DisplayName "Lucia Legacy mDNS 5353" -Direction Inbound -Protocol UDP `
        -LocalPort 5353 -Profile Domain,Private -RemoteAddress LocalSubnet -Action Allow -ErrorAction Stop | Out-Null
      Info "Allowed local HTTPS name discovery only from local addresses on private or domain networks on UDP 5353."
    }
    return
  }

  Remove-NetFirewallRule -DisplayName "Lucia Legacy mDNS 5353" -ErrorAction SilentlyContinue
  foreach ($port in @($ApiPort, $WebPort)) {
    $name = "Lucia Legacy App $port"
    $rule = Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
    if ($rule) {
      $rule | Set-NetFirewallRule -Profile Domain,Private -RemoteAddress LocalSubnet -ErrorAction Stop
    } else {
      New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $port `
        -Profile Domain,Private -RemoteAddress LocalSubnet -Action Allow -ErrorAction Stop | Out-Null
    }
    Info "Kept the existing HTTP listener on private or domain network TCP $port until an administrator switches this host to HTTPS."
  }
}

function Show-LanUrl {
  Step "Network address"
  $ips = @()
  if (-not $TestMode) {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
      Select-Object -ExpandProperty IPAddress
  }
  $urlFile = Join-Path $InstallRoot "LAN-URL.txt"
  $modePath = Join-Path $InstallRoot "config\host-certificate-mode.txt"
  $lines = @("Lucia Legacy App:")
  if (Test-Path -LiteralPath $modePath -PathType Leaf) {
    $programDataRoot = Join-Path $env:ProgramData "LuciasLegacy"
    $addressPath = Join-Path $programDataRoot "public\host-address.txt"
    $address = if (Test-Path -LiteralPath $addressPath) { (Get-Content -LiteralPath $addressPath -Raw).Trim() } else { "" }
    if (-not $address) { Fail "The HTTPS host address is missing." }
    $addressesPath = Join-Path $programDataRoot "public\host-addresses.json"
    $addresses = if (Test-Path -LiteralPath $addressesPath) {
      @(Get-Content -LiteralPath $addressesPath -Raw | ConvertFrom-Json)
    } else {
      @($address)
    }
    foreach ($clientAddress in $addresses) {
      $lines += "  HTTPS:  $clientAddress"
      Info "HTTPS address: $clientAddress"
    }
  } else {
    $lines += "  Local:  http://localhost:$WebPort"
    foreach ($ip in $ips) { $lines += "  LAN:    http://${ip}:$WebPort"; Info "LAN URL: http://${ip}:$WebPort" }
  }
  Set-Content -LiteralPath $urlFile -Value ($lines -join "`r`n") -Encoding UTF8
  Info "Wrote $urlFile"
}

function Verify {
  Step "Verification"
  if ($TestMode) {
    if (-not (Test-Path $EnvFile)) { Fail ".env missing" }
    if (-not (Test-Path (Join-Path $InstallRoot "app\package.json"))) { Fail "app payload missing" }
    Info "Test mode verified isolated configuration and app payload"
    return
  }
  Refresh-Path
  if (-not (HasCmd "node")) { Fail "Node missing" }
  if (-not (HasCmd "pnpm")) { Fail "pnpm missing" }
  if (-not (Test-Path $EnvFile)) { Fail ".env missing" }
  if (-not (Test-Path (Join-Path $InstallRoot "app\package.json"))) { Fail "app payload missing" }
  $task = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
  if (-not $task) { Fail "Startup task missing" }
  Info "Node, pnpm, config, payload, and startup task verified"
}

if (-not $RepoRoot) { $RepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\..")) }
$RepoRoot = [IO.Path]::GetFullPath($RepoRoot)
if (-not (Test-Path (Join-Path $RepoRoot "package.json"))) { Fail "Invalid source at $RepoRoot" }
Restore-PreservedAppIfMissing

if ($TestMode) {
  Ensure-Node
  Ensure-Pnpm
  Ensure-Postgres
  Ensure-Ollama
  $model = "test-only-model"
  Ensure-Model $model
  Write-AiEnv $model
  Install-App
  Install-Launchers
  New-AppShortcuts
  Register-StartupTask
  Verify
  Open-Firewall
  Show-LanUrl
  exit 0
}

if ($UpdateMode) {
  Progress "Legacy Update" 10 "Step 1 of 4" "Checking installed tools"
  Verify-UpdatePrerequisites
  Progress "Legacy Update" 35 "Step 2 of 4" "Updating application"
  Install-App
  Install-Launchers
  Progress "Legacy Update" 80 "Step 3 of 4" "Verifying installation"
  Register-StartupTask
  Verify
  Open-Firewall
  Show-LanUrl
} else {
  Progress "Legacy Setup" 5 "Step 1 of 6" "Node.js"
  Ensure-Node
  Progress "Legacy Setup" 20 "Step 2 of 6" "pnpm"
  Ensure-Pnpm
  Progress "Legacy Setup" 30 "Step 3 of 7" "PostgreSQL"
  Ensure-Postgres
  Progress "Legacy Setup" 45 "Step 4 of 7" "Ollama"
  Ensure-Ollama
  $model = Get-RecommendedModel
  Ensure-Model $model
  Write-AiEnv $model
  Progress "Legacy Setup" 60 "Step 5 of 7" "Application"
  Install-App
  Progress "Legacy Setup" 80 "Step 6 of 7" "Startup task"
  Install-Launchers
  New-AppShortcuts
  Configure-HostHttps
  Configure-HostBackups
  Register-StartupTask
  Register-HostRestartTask
  Register-HostTray
  Progress "Legacy Setup" 95 "Step 7 of 7" "Verification"
  Verify
  Open-Firewall
  Show-LanUrl
}
# Restrict protected files before the SYSTEM startup task reads the environment.
# This gives the task an explicit file-level ACE even when an existing config
# file did not inherit the config directory's newly-applied ACL.
Protect-InstallFiles

try { Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop; Info "Started LuciaLegacyApp task" } catch { Info "Could not start task" }

function Test-Listening([int]$Port) {
  return [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}
$deadline = (Get-Date).AddSeconds(25)
  $tlsEnabled = Test-Path -LiteralPath (Join-Path $InstallRoot "config\host-certificate-mode.txt")
  $frontPort = if ($tlsEnabled) { $ProxyPort } else { $WebPort }
  while ((Get-Date) -lt $deadline -and -not ((Test-Listening $frontPort) -and (Test-Listening $ApiPort))) { Start-Sleep 1 }
  if (-not ((Test-Listening $frontPort) -and (Test-Listening $ApiPort))) {
  Info "Scheduled task did not open the ports. Recovering through the host supervisor."
  $restartScript = Join-Path $InstallRoot "restart-host.ps1"
  if (-not (Test-Path -LiteralPath $restartScript -PathType Leaf)) {
    Fail "Startup recovery script is missing. See $LogDir"
  }
  $restartProcess = Start-Process -FilePath "powershell.exe" `
    -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$restartScript`" -InstallRoot `"$InstallRoot`"" `
    -PassThru -Wait
  if ($restartProcess.ExitCode -ne 0) {
    Fail "Startup recovery did not restore app readiness. See $(Join-Path $LogDir "host-restart.log")"
  }
}
  if (-not (Test-Listening $frontPort)) { Fail "The app front end is not listening on $frontPort. See $LogDir" }
  if (-not (Test-Listening $ApiPort)) { Fail "API is not listening on $ApiPort. See $LogDir" }
  if ($tlsEnabled) { Install-LocalRootTrust }
  Info "App front end and API are listening"

$run = Join-Path $InstallRoot "run.ps1"
if (Test-Path $run) { Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$run`""; Info "Launched run.ps1" }
Progress-Done "Legacy Setup"
Info "Setup complete. The app is running and will also start at system boot."
