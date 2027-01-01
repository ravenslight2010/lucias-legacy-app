#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Continue"
$LogDir = Join-Path $InstallRoot "logs"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$LogFile = Join-Path $LogDir ("start-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".log")
function Log([string]$Message) {
  Add-Content -LiteralPath $LogFile -Value ("[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $Message)
}
Log "Lucia Legacy start (user: $env:USERNAME)"
try {
  Set-Content -LiteralPath (Join-Path $InstallRoot "config\supervisor.pid") -Value $PID -Encoding ASCII -ErrorAction Stop
} catch {
  Log "FAIL: supervisor PID marker could not be written ($($_.Exception.GetType().Name))"
  exit 1
}

$EnvFile = Join-Path $InstallRoot "config\.env"
$databaseUrlLoaded = $false
$loadedEnvironmentNames = @()
if (-not (Test-Path -LiteralPath $EnvFile -PathType Leaf)) {
  Log "FAIL: protected environment file not found"
  exit 1
}
Log "Loading protected environment config"
try {
  $environmentLines = @(Get-Content -LiteralPath $EnvFile -ErrorAction Stop)
} catch {
  Log "FAIL: protected environment file could not be read ($($_.Exception.GetType().Name))"
  exit 1
}
foreach ($rawLine in $environmentLines) {
  $line = ([string]$rawLine).TrimStart([char]0xFEFF)
  if ([string]::IsNullOrWhiteSpace($line) -or $line.TrimStart().StartsWith("#")) {
    continue
  }
  $environmentMatch = [regex]::Match($line, '^\s*([^#=]+?)\s*=(.*)$')
  if (-not $environmentMatch.Success) { continue }
  $name = $environmentMatch.Groups[1].Value.Trim()
  if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }
  $value = $environmentMatch.Groups[2].Value.Trim()
  try {
    Set-Item -Path "Env:$name" -Value $value -ErrorAction Stop
  } catch {
    Log "FAIL: protected environment variable $name could not be loaded ($($_.Exception.GetType().Name))"
    exit 1
  }
  $loadedEnvironmentNames += $name
  if ($name -eq "DATABASE_URL") { $databaseUrlLoaded = -not [string]::IsNullOrWhiteSpace($value) }
}
if (-not $databaseUrlLoaded) {
  $loadedKeys = if ($loadedEnvironmentNames.Count) { $loadedEnvironmentNames -join "," } else { "none" }
  Log "FAIL: DATABASE_URL was not loaded from the protected environment file (keys: $loadedKeys)"
  exit 1
}
$databaseUrl = $env:DATABASE_URL
if ([string]::IsNullOrWhiteSpace($databaseUrl)) {
  Log "FAIL: DATABASE_URL was not available to the supervisor process"
  exit 1
}
Log "Loaded protected environment config (DATABASE_URL present; value not recorded)"

# Lets the API show and start in-app server updates on this PC.
$env:LUCIA_HOST_INSTALL_ROOT = $InstallRoot

$node = [Environment]::GetEnvironmentVariable("LEGACY_NODE_EXE", "Process")
if ($node -and -not (Test-Path -LiteralPath $node)) { Log "FAIL: configured node executable not found"; exit 1 }
if (-not $node) { $node = "$env:ProgramFiles\nodejs\node.exe" }
if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $node) { Log "FAIL: node not found"; exit 1 }
Log "Using node: $node"

function Get-ConfiguredPostgresService([string]$ServiceNameFile) {
  if (Test-Path -LiteralPath $ServiceNameFile) {
    $serviceName = (Get-Content -LiteralPath $ServiceNameFile -Raw).Trim()
    if ($serviceName -notmatch '^[A-Za-z0-9_.-]+$') { return $null }
    return Get-Service -Name $serviceName -ErrorAction SilentlyContinue
  }
  # Compatibility for installs created before setup saved the selected name.
  return Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
}

$serviceNameFile = Join-Path $InstallRoot "config\postgres-service-name.txt"
$svc = Get-ConfiguredPostgresService $serviceNameFile
if ($svc -and $svc.Status -ne "Running") { Start-Service $svc.Name; Start-Sleep 5; Log "Started $($svc.Name)" }

$app = Join-Path $InstallRoot "app"
$api = Join-Path $app "artifacts\api-server"
$web = Join-Path $app "artifacts\run-calculator"
$CertificateModeFile = Join-Path $InstallRoot "config\host-certificate-mode.txt"
$TlsEnabled = Test-Path -LiteralPath $CertificateModeFile -PathType Leaf
$caddyData = Join-Path $env:ProgramData "LuciasLegacy\caddy-data"
$caddyConfig = Join-Path $env:ProgramData "LuciasLegacy\Caddyfile"
$caddyExe = [Environment]::GetEnvironmentVariable("LEGACY_CADDY_EXE", "Process")
if (Test-Path -LiteralPath (Join-Path $InstallRoot "config\caddy-path.txt") -PathType Leaf) {
  $caddyExe = (Get-Content -LiteralPath (Join-Path $InstallRoot "config\caddy-path.txt") -Raw).Trim()
}
if (-not $caddyExe) {
  $caddyCommand = Get-Command caddy.exe -ErrorAction SilentlyContinue
  if ($caddyCommand) { $caddyExe = $caddyCommand.Source }
}
if ($TlsEnabled -and (-not $caddyExe -or -not (Test-Path -LiteralPath $caddyExe))) {
  Log "FAIL: Caddy is required by the saved HTTPS configuration but was not found"
  exit 1
}
$vite = $null
$webProc = $null
if (-not $TlsEnabled) {
  $vite = Join-Path $web "node_modules\vite\bin\vite.js"
  if (-not (Test-Path $vite)) { $vite = Join-Path $app "node_modules\vite\bin\vite.js" }
  if (-not (Test-Path $vite)) { Log "FAIL: vite.js not found for the existing HTTP configuration"; exit 1 }
}

function Start-Api {
  Log "Starting API"
  $process = Start-Process -FilePath $node -ArgumentList "--enable-source-maps", "dist/index.mjs" `
    -WorkingDirectory $api -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "api.out.log") `
    -RedirectStandardError (Join-Path $LogDir "api.err.log")
  Set-Content -LiteralPath (Join-Path $InstallRoot "config\api.pid") -Value $process.Id -Encoding ASCII
  return $process
}
function Start-Web {
  Log "Starting web preview"
  $process = Start-Process -FilePath $node -ArgumentList "`"$vite`"", "preview", "--host", "0.0.0.0", "--port", "5173" `
    -WorkingDirectory $web -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "web.out.log") `
    -RedirectStandardError (Join-Path $LogDir "web.err.log")
  Set-Content -LiteralPath (Join-Path $InstallRoot "config\web.pid") -Value $process.Id -Encoding ASCII
  return $process
}
function Start-Caddy {
  if (-not (Test-Path -LiteralPath $caddyConfig -PathType Leaf)) {
    Log "FAIL: HTTPS is enabled but the Caddy configuration is missing"
    exit 1
  }
  $env:XDG_DATA_HOME = $caddyData
  Log "Starting HTTPS proxy"
  $process = Start-Process -FilePath $caddyExe -ArgumentList "run", "--config", "`"$caddyConfig`"", "--adapter", "caddyfile" `
    -WorkingDirectory (Split-Path -Parent $caddyConfig) -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "proxy.out.log") `
    -RedirectStandardError (Join-Path $LogDir "proxy.err.log")
  Set-Content -LiteralPath (Join-Path $InstallRoot "config\proxy.pid") -Value $process.Id -Encoding ASCII
  return $process
}
function Test-ApiLive {
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8080/api/livez" -UseBasicParsing -TimeoutSec 3
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}
function Test-ApiReady {
  try {
    $response = Invoke-WebRequest -Uri "http://127.0.0.1:8080/api/readyz" -UseBasicParsing -TimeoutSec 3
    return $response.StatusCode -eq 200
  } catch {
    return $false
  }
}

$apiProc = Start-Api
$proxyProc = if ($TlsEnabled) { Start-Caddy } else { $null }
if (-not $TlsEnabled) { $webProc = Start-Web }
$apiStartedAt = Get-Date
$apiStartupRetrySeconds = 45
if ($TlsEnabled) {
  Log "API PID $($apiProc.Id), HTTPS proxy PID $($proxyProc.Id)"
} else {
  Log "Legacy HTTP mode: API PID $($apiProc.Id), Web PID $($webProc.Id)"
}

while ($true) {
  Start-Sleep 15
  if ($apiProc.HasExited) {
    Log "API exited; restarting"
    $apiProc = Start-Api
    $apiStartedAt = Get-Date
  } elseif ((Get-Date) -ge $apiStartedAt.AddSeconds($apiStartupRetrySeconds) -and
      (Test-ApiLive) -and -not (Test-ApiReady)) {
    # A database outage during startup leaves the API listener alive but its
    # startup phase failed. Retry initialization periodically so PostgreSQL
    # becoming available later can restore database-backed readiness.
    Log "API remained live but unready; retrying startup"
    Stop-Process -Id $apiProc.Id -Force -ErrorAction SilentlyContinue
    $apiProc.WaitForExit(5000)
    $apiProc = Start-Api
    $apiStartedAt = Get-Date
  }
  if ($TlsEnabled -and $proxyProc.HasExited) {
    Log "HTTPS proxy exited; restarting"
    $proxyProc = Start-Caddy
  }
  if (-not $TlsEnabled -and $webProc.HasExited) { Log "Web exited; restarting"; $webProc = Start-Web }
}
