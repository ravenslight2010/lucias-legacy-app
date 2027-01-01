#Requires -Version 5.1
$ErrorActionPreference = "Stop"

if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_OS -ne "Windows" -or
    $env:RUNNER_ENVIRONMENT -ne "github-hosted") {
  throw "This startup simulation only runs on a disposable GitHub-hosted Windows runner."
}

$repoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\.."))
. (Join-Path $PSScriptRoot "local-https-probe.ps1")
$installRoot = "C:\runcalc\legacy"
$taskName = "LuciaLegacyApp"
$databaseName = "legacy_startup_" + [Guid]::NewGuid().ToString("N")
$databaseData = Join-Path $env:RUNNER_TEMP ("legacy-startup-pg-" + [Guid]::NewGuid().ToString("N"))
$initdbLog = Join-Path $env:RUNNER_TEMP "legacy-startup-initdb.log"
$databaseLog = Join-Path $env:RUNNER_TEMP "legacy-startup-postgres.log"
$createdbLog = Join-Path $env:RUNNER_TEMP "legacy-startup-createdb.log"
$schemaLog = Join-Path $env:RUNNER_TEMP "legacy-startup-schema.log"
$hostConfigLog = Join-Path $env:RUNNER_TEMP "legacy-startup-host-config.log"
$databasePort = 0
$postgresBin = $null
$postgresStarted = $false
$installRootCreated = $false
$startupTaskCreated = $false
$hostRootThumbprint = $null
$databaseUrl = $null
$apiStartupRetrySeconds = 45
$lateDatabaseDelaySeconds = 55
$databaseNeverStartsTimeoutSeconds = 60
$apiCrashRecoveryTimeoutSeconds = 90

function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

function Get-FreeLoopbackPort {
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  try {
    $listener.Start()
    return [int]$listener.LocalEndpoint.Port
  } finally {
    $listener.Stop()
  }
}

function New-RandomSecret([int]$Bytes = 32) {
  $buffer = New-Object byte[] $Bytes
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return [Convert]::ToBase64String($buffer)
}

function Get-ListeningConnections([int]$Port) {
  return @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

function Get-ListenerProcessId([int]$Port) {
  $processIds = @(Get-ListeningConnections $Port | Select-Object -ExpandProperty OwningProcess -Unique)
  if ($processIds.Count -ne 1) { return $null }
  return [int]$processIds[0]
}

function Install-LocalRootTrust {
  $root = Join-Path $env:ProgramData "LuciasLegacy"
  $source = Join-Path $root "caddy-data\caddy\pki\authorities\local\root.crt"
  $publicCopy = Join-Path $root "public\local-root-ca.crt"
  $deadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $deadline -and -not (Test-Path -LiteralPath $source -PathType Leaf)) {
    $null = Invoke-LegacyLocalHttpsProbe
    Start-Sleep -Milliseconds 500
  }
  if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    $taskInfo = if ($task) { Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction SilentlyContinue } else { $null }
    $taskState = if ($task) { [string]$task.State } else { "missing" }
    $lastTaskResult = if ($taskInfo) { [string]$taskInfo.LastTaskResult } else { "unavailable" }
    Write-Output "Startup simulation task state: $taskState; last result: $lastTaskResult"
    Write-StartupFailureDiagnostics
  }
  Assert (Test-Path -LiteralPath $source -PathType Leaf) "Caddy did not create its local root certificate."
  Copy-Item -LiteralPath $source -Destination $publicCopy -Force
  $certificateText = Get-Content -LiteralPath $publicCopy -Raw
  $base64 = $certificateText -replace '-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s', ''
  $certificateBytes = [Convert]::FromBase64String($base64)
  $derPath = Join-Path $env:RUNNER_TEMP "legacy-startup-local-root.der"
  try {
    [IO.File]::WriteAllBytes($derPath, $certificateBytes)
    $certificate = Import-Certificate -FilePath $derPath `
      -CertStoreLocation "Cert:\LocalMachine\Root" -ErrorAction Stop
    $script:hostRootThumbprint = [string]$certificate.Thumbprint
  } finally {
    [Array]::Clear($certificateBytes, 0, $certificateBytes.Length)
    Remove-Item -LiteralPath $derPath -Force -ErrorAction SilentlyContinue
  }
  Assert ($hostRootThumbprint -match "^[A-Fa-f0-9]{40}$") "The local root trust could not be recorded."
}

# Never pipe or redirect pg_ctl from PowerShell: the database server inherits the
# pipe, and PowerShell then waits for as long as the server keeps running.
function Invoke-PgCtl([string]$Arguments) {
  $process = Start-Process -FilePath (Join-Path $postgresBin "pg_ctl.exe") -ArgumentList $Arguments `
    -WindowStyle Hidden -PassThru
  $null = $process.Handle # Keeps ExitCode readable after the process exits.
  if (-not $process.WaitForExit(60000)) {
    $process.Kill()
    return 1
  }
  return $process.ExitCode
}

function Stop-AppListeners {
  if (-not $startupTaskCreated) { return }
  foreach ($port in @(443, 8080)) {
    foreach ($connection in (Get-ListeningConnections $port)) {
      $processId = [int]$connection.OwningProcess
      if ($processId -gt 4 -and $processId -ne $PID) {
        Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
      }
    }
  }
}

function Write-StartupFailureDiagnostics {
  $logRoot = Join-Path $installRoot "logs"
  $latestSupervisorLog = Get-ChildItem -LiteralPath $logRoot -Filter "start-*.log" -File -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $logs = @()
  if ($latestSupervisorLog) { $logs += $latestSupervisorLog.FullName }
  $logs += @(
    (Join-Path $logRoot "api.err.log"),
    (Join-Path $logRoot "api.out.log"),
    (Join-Path $logRoot "proxy.err.log"),
    (Join-Path $logRoot "proxy.out.log")
  )
  foreach ($path in $logs) {
    $name = [IO.Path]::GetFileName($path)
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
      Write-Output "Startup diagnostic: $name is unavailable."
      continue
    }
    Write-Output "Startup diagnostic: final $name lines (bounded and sanitized)."
    Get-Content -LiteralPath $path -Tail 30 -ErrorAction SilentlyContinue | ForEach-Object {
      $line = [string]$_
      $line = $line -replace '(?i)postgres(?:ql)?://\S+', '[redacted-database-url]'
      $line = $line -replace '(?i)bearer\s+\S+', 'Bearer [redacted]'
      $line = $line -replace '(?i)(password|secret|token|authorization|cookie|api[-_]?key|database_url)\s*[:=]\s*\S+', '$1=[redacted]'
      if ($line.Length -gt 500) { $line = $line.Substring(0, 500) }
      Write-Output $line
    }
  }
}

function Wait-ForAppReady([int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $environmentLoaded = $false
  while ((Get-Date) -lt $deadline) {
    $webReady = $false
    $liveReady = $false
    $databaseReady = $false
    try {
      $web = Invoke-WebRequest -Uri "https://localhost/" -UseBasicParsing -TimeoutSec 3
      $webReady = $web.StatusCode -eq 200
    } catch { }
    try {
      $live = Invoke-WebRequest -Uri "https://localhost/api/livez" -UseBasicParsing -TimeoutSec 3
      $liveReady = $live.StatusCode -eq 200
    } catch { }
    try {
      $ready = Invoke-RestMethod -Uri "https://localhost/api/readyz" -TimeoutSec 3
      $databaseReady = $ready.status -eq "ok" -and
        $ready.checks.database -eq "ok" -and $ready.checks.auditProtection -eq "ok"
    } catch { }

    $webListening = @(Get-ListeningConnections 443).Count -gt 0
    $apiListening = @(Get-ListeningConnections 8080).Count -gt 0
    $taskRunning = (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue).State -eq "Running"
    $latestSupervisorLog = Get-ChildItem -LiteralPath (Join-Path $installRoot "logs") `
      -Filter "start-*.log" -File -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($latestSupervisorLog) {
      $environmentLoaded = Select-String -LiteralPath $latestSupervisorLog.FullName `
        -Pattern "Loaded protected environment config \(DATABASE_URL present; value not recorded\)" `
        -Quiet -ErrorAction SilentlyContinue
    }
    if ($webListening -and $apiListening -and $webReady -and $liveReady -and
        $databaseReady -and $taskRunning -and $environmentLoaded) {
      return
    }
    Start-Sleep -Seconds 1
  }
  Write-StartupFailureDiagnostics
  throw ("The SYSTEM startup task did not restore both listeners and database-backed readiness in time. " +
    "webListening=$webListening apiListening=$apiListening web=$webReady livez=$liveReady " +
    "readyz=$databaseReady taskRunning=$taskRunning environmentLoaded=$environmentLoaded")
}

function Wait-ForApiCrashRecovery([int]$CrashedApiProcessId, [int]$ExpectedWebProcessId, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $taskRunning = (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue).State -eq "Running"
    if (-not $taskRunning) {
      throw "The SYSTEM startup task stopped during API crash recovery."
    }
    $webProcessId = Get-ListenerProcessId 443
    if ($webProcessId -ne $ExpectedWebProcessId) {
      throw "The web listener stopped or changed process during API crash recovery."
    }

    $webReady = $false
    $liveReady = $false
    $databaseReady = $false
    try {
      $web = Invoke-WebRequest -Uri "https://localhost/" -UseBasicParsing -TimeoutSec 3
      $webReady = $web.StatusCode -eq 200
    } catch { }
    try {
      $live = Invoke-WebRequest -Uri "https://localhost/api/livez" -UseBasicParsing -TimeoutSec 3
      $liveReady = $live.StatusCode -eq 200
    } catch { }
    try {
      $ready = Invoke-RestMethod -Uri "https://localhost/api/readyz" -TimeoutSec 3
      $databaseReady = $ready.status -eq "ok" -and
        $ready.checks.database -eq "ok" -and $ready.checks.auditProtection -eq "ok"
    } catch { }

    $apiProcessId = Get-ListenerProcessId 8080
    if ($webReady -and $apiProcessId -and $apiProcessId -ne $CrashedApiProcessId -and
        $liveReady -and $databaseReady -and $taskRunning) {
      return
    }
    Start-Sleep -Seconds 1
  }
  throw "The SYSTEM supervisor did not restore database-backed API readiness after an unexpected API exit."
}

function Wait-ForAppUnavailable([int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  $webListening = $false
  $apiListening = $false
  $webReady = $false
  $liveReady = $false
  $taskRunning = $false
  while ((Get-Date) -lt $deadline) {
    $ready = $false
    try {
      $web = Invoke-WebRequest -Uri "https://localhost/" -UseBasicParsing -TimeoutSec 3
      $webReady = $web.StatusCode -eq 200
    } catch { $webReady = $false }
    try {
      $live = Invoke-WebRequest -Uri "https://localhost/api/livez" -UseBasicParsing -TimeoutSec 3
      $liveReady = $live.StatusCode -eq 200
    } catch { $liveReady = $false }
    try {
      $response = Invoke-WebRequest -Uri "https://localhost/api/readyz" -UseBasicParsing -TimeoutSec 3
      $ready = $response.StatusCode -eq 200
    } catch { $ready = $false }

    if ($ready) {
      throw "The app reported database-backed readiness while the disposable database was stopped."
    }
    $webListening = @(Get-ListeningConnections 443).Count -gt 0
    $apiListening = @(Get-ListeningConnections 8080).Count -gt 0
    $taskRunning = (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue).State -eq "Running"
    Start-Sleep -Seconds 1
  }
  Assert ($webListening -and $apiListening -and $webReady -and $liveReady -and $taskRunning) `
    "The app did not keep both listeners and liveness available during the bounded database outage."
}

function Wait-ForTaskStopped([int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if (-not $task -or $task.State -eq "Ready") { return }
    Start-Sleep -Milliseconds 250
  }
  throw "The SYSTEM startup task did not stop cleanly for the recovery simulation."
}

try {
  Assert (-not (Test-Path -LiteralPath $installRoot)) "The disposable runner already has the legacy install path; refusing to overwrite it."
  Assert (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) "The disposable runner already has the LuciaLegacyApp task."
  Assert (@(Get-ListeningConnections 443).Count -eq 0 -and @(Get-ListeningConnections 8080).Count -eq 0) `
    "The expected application ports are already in use."
  Assert (-not (Test-Path -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy"))) `
    "The disposable runner already has Lucia Legacy host data."

  $nodeCommand = Get-Command node.exe -ErrorAction Stop
  $nodePath = $nodeCommand.Source
  $pgRoot = Join-Path $env:ProgramFiles "PostgreSQL"
  $postgresInstall = Get-ChildItem -LiteralPath $pgRoot -Directory -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "bin\initdb.exe") } |
    Select-Object -First 1
  Assert ([bool]$postgresInstall) "The Windows runner image does not include PostgreSQL tools."
  $postgresBin = Join-Path $postgresInstall.FullName "bin"
  foreach ($tool in @("initdb.exe", "pg_ctl.exe", "createdb.exe")) {
    Assert (Test-Path -LiteralPath (Join-Path $postgresBin $tool)) "A required PostgreSQL tool is missing."
  }

  $databasePort = Get-FreeLoopbackPort
  New-Item -ItemType Directory -Path $databaseData -Force | Out-Null
  $initdb = Join-Path $postgresBin "initdb.exe"
  & $initdb -D $databaseData -U postgres --auth-local=trust --auth-host=trust --no-instructions *> $initdbLog
  Assert ($LASTEXITCODE -eq 0) "Could not initialize the disposable PostgreSQL cluster."

  $pgStart = "-D `"$databaseData`" -o `"-h 127.0.0.1 -p $databasePort`" -l `"$databaseLog`" start -w -t 30"
  $pgStop = "-D `"$databaseData`" -m fast stop -w -t 30"
  Assert ((Invoke-PgCtl $pgStart) -eq 0) "Could not start the disposable PostgreSQL cluster."
  $postgresStarted = $true

  $createdb = Join-Path $postgresBin "createdb.exe"
  & $createdb -h 127.0.0.1 -p $databasePort -U postgres $databaseName *> $createdbLog
  Assert ($LASTEXITCODE -eq 0) "Could not create the disposable readiness database."

  $databaseUrl = "postgres://postgres@127.0.0.1:$databasePort/$databaseName"
  $previousDatabaseUrl = $env:DATABASE_URL
  try {
    $env:DATABASE_URL = $databaseUrl
    Push-Location $repoRoot
    try {
      $pnpm = (Get-Command pnpm.cmd -ErrorAction Stop).Source
      & $pnpm --filter @workspace/db run push *> $schemaLog
      Assert ($LASTEXITCODE -eq 0) "Could not prepare the disposable database schema."
    } finally {
      Pop-Location
    }
  } finally {
    if ($null -eq $previousDatabaseUrl) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
    else { $env:DATABASE_URL = $previousDatabaseUrl }
  }

  New-Item -ItemType Directory -Path (Join-Path $installRoot "config") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $installRoot "logs") -Force | Out-Null
  $installRootCreated = $true
  Set-Content -LiteralPath (Join-Path $installRoot ".ci-startup-simulation") `
    -Value "Disposable GitHub-hosted startup simulation" -Encoding ASCII
  Copy-Item -LiteralPath (Join-Path $repoRoot "scripts\legacy\start-legacy.ps1") `
    -Destination (Join-Path $installRoot "start-legacy.ps1") -Force
  New-Item -ItemType Junction -Path (Join-Path $installRoot "app") -Target $repoRoot | Out-Null
  $authTokenSecret = New-RandomSecret
  $sessionSecret = New-RandomSecret
  @(
    "DATABASE_URL=$databaseUrl"
    "PORT=8080"
    "NODE_ENV=production"
    "AUTH_TOKEN_SECRET=$authTokenSecret"
    "SESSION_SECRET=$sessionSecret"
    "LEGACY_NODE_EXE=$nodePath"
  ) | Set-Content -LiteralPath (Join-Path $installRoot "config\.env") -Encoding ASCII
  Set-Content -LiteralPath (Join-Path $installRoot "config\postgres-service-name.txt") `
    -Value "startup-test-no-service" -Encoding ASCII
  $env:CI = "1"
  $hostConfigurator = Join-Path $repoRoot "scripts\legacy\configure-host-https.ps1"
  & "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile `
    -NonInteractive -ExecutionPolicy Bypass -File $hostConfigurator -InstallRoot $installRoot *> $hostConfigLog
  Assert ($LASTEXITCODE -eq 0) "Could not configure the disposable local HTTPS proxy."

  # Match setup's final secret-file ACLs before launching the app as SYSTEM.
  # The host configurator applies inheritable directory rules; existing files
  # also need direct SYSTEM access after inheritance is removed.
  $startupEnvironmentFile = Join-Path $installRoot "config\.env"
  $installerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $environmentRules = @("*S-1-5-18:F", "*S-1-5-32-544:F")
  if ($installerSid -notin @("S-1-5-18", "S-1-5-32-544")) {
    $environmentRules += "*${installerSid}:F"
  }
  & icacls.exe $startupEnvironmentFile /inheritance:r /grant:r $environmentRules 1>$null
  Assert ($LASTEXITCODE -eq 0) "Could not protect the startup simulation environment file."

  . (Join-Path $PSScriptRoot "register-legacy-startup-task.ps1")
  $startupTaskCreated = $true
  Register-LegacyAppStartupTask -InstallRoot $installRoot

  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction Stop
  Assert ($task.Principal.UserId -in @("SYSTEM", "NT AUTHORITY\SYSTEM", "S-1-5-18")) `
    "The startup task is not registered with the SYSTEM principal."
  $hasBootTrigger = @($task.Triggers | Where-Object {
    $_.CimClass.CimClassName -eq "MSFT_TaskBootTrigger"
  }).Count -gt 0
  Assert $hasBootTrigger "The startup task does not have an AtStartup trigger."
  $timeLimit = [string]$task.Settings.ExecutionTimeLimit
  Assert ($timeLimit -in @("PT0S", "00:00:00", "0.00:00:00")) `
    "The always-on startup task has an execution time limit."
  Assert ([int]$task.Settings.RestartCount -ge 999) `
    "The startup task does not retry supervisor failures persistently."

  Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
  Install-LocalRootTrust
  Wait-ForAppReady 90

  $webProcessId = Get-ListenerProcessId 443
  $apiProcessId = Get-ListenerProcessId 8080
  Assert ($webProcessId -and $apiProcessId) "Could not identify the running web and API processes."
  Stop-Process -Id $apiProcessId -Force -ErrorAction Stop
  Wait-ForApiCrashRecovery $apiProcessId $webProcessId $apiCrashRecoveryTimeoutSeconds
  Write-Output "Windows unexpected API crash recovery passed."

  # A real VM reboot is unavailable in a hosted runner. Stop the task and its
  # children, then invoke the same SYSTEM startup task again as a boot simulation.
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Wait-ForTaskStopped 20
  Stop-AppListeners
  $stopDeadline = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $stopDeadline -and
      (@(Get-ListeningConnections 443).Count -gt 0 -or @(Get-ListeningConnections 8080).Count -gt 0)) {
    Stop-AppListeners
    Start-Sleep -Milliseconds 250
  }
  Assert (@(Get-ListeningConnections 443).Count -eq 0 -and @(Get-ListeningConnections 8080).Count -eq 0) `
    "Application listeners remained open after the simulated restart stop."

  Assert ((Invoke-PgCtl $pgStop) -eq 0) "Could not stop the disposable PostgreSQL cluster for the late-start simulation."
  $postgresStarted = $false
  Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
  Wait-ForAppUnavailable $lateDatabaseDelaySeconds
  Assert ((Invoke-PgCtl $pgStart) -eq 0) "Could not start the disposable PostgreSQL cluster after the app task began."
  $postgresStarted = $true
  Wait-ForAppReady ($apiStartupRetrySeconds + 75)

  # Prove a permanently unavailable database does not hang the CI test: the
  # API remains live but database-backed readiness stays unavailable for the
  # documented 60-second observation bound.
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  Wait-ForTaskStopped 20
  Stop-AppListeners
  $stopDeadline = (Get-Date).AddSeconds(15)
  while ((Get-Date) -lt $stopDeadline -and
      (@(Get-ListeningConnections 443).Count -gt 0 -or @(Get-ListeningConnections 8080).Count -gt 0)) {
    Stop-AppListeners
    Start-Sleep -Milliseconds 250
  }
  Assert (@(Get-ListeningConnections 443).Count -eq 0 -and @(Get-ListeningConnections 8080).Count -eq 0) `
    "Application listeners remained open before the no-database timeout check."
  Assert ((Invoke-PgCtl $pgStop) -eq 0) "Could not stop the disposable PostgreSQL cluster for the bounded outage check."
  $postgresStarted = $false
  Start-ScheduledTask -TaskName $taskName -ErrorAction Stop
  Wait-ForAppUnavailable $databaseNeverStartsTimeoutSeconds
  Write-Output "Windows late-PostgreSQL recovery passed: both listeners and database-backed readiness recovered after PostgreSQL started late."
  Write-Output "Windows unavailable-PostgreSQL bound passed: database-backed readiness stayed unavailable for the 60-second check."
} finally {
  if ($startupTaskCreated) {
    Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  }
  Stop-AppListeners
  if ($hostRootThumbprint -match "^[A-Fa-f0-9]{40}$") {
    Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$hostRootThumbprint" -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath (Join-Path $env:ProgramData "LuciasLegacy") -Recurse -Force -ErrorAction SilentlyContinue
  if ($postgresStarted -and $postgresBin) {
    $null = Invoke-PgCtl $pgStop
  }
  $appPath = Join-Path $installRoot "app"
  if ($installRootCreated -and (Test-Path -LiteralPath $installRoot)) {
    $marker = Join-Path $installRoot ".ci-startup-simulation"
    if ((Test-Path -LiteralPath $marker) -and
        (Get-Content -LiteralPath $marker -Raw).Trim() -eq "Disposable GitHub-hosted startup simulation") {
      if (Test-Path -LiteralPath $appPath) {
        & $env:ComSpec /c "rmdir `"$appPath`"" *> $null
      }
      if (-not (Test-Path -LiteralPath $appPath)) {
        Remove-Item -LiteralPath $installRoot -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
  }
  if (Test-Path -LiteralPath $databaseData) {
    Remove-Item -LiteralPath $databaseData -Recurse -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath $initdbLog, $databaseLog, $createdbLog, $schemaLog, $hostConfigLog `
    -Force -ErrorAction SilentlyContinue
}
