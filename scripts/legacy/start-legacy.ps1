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

$EnvFile = Join-Path $InstallRoot "config\.env"
if (Test-Path $EnvFile) {
  Get-Content $EnvFile | ForEach-Object {
    if ($_ -match '^\s*([^#=]+)=(.*)$') {
      [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
    }
  }
}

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
$vite = Join-Path $web "node_modules\vite\bin\vite.js"
if (-not (Test-Path $vite)) { $vite = Join-Path $app "node_modules\vite\bin\vite.js" }
if (-not (Test-Path $vite)) { Log "FAIL: vite.js not found"; exit 1 }

function Start-Api {
  Log "Starting API"
  Start-Process -FilePath $node -ArgumentList "--enable-source-maps", "dist/index.mjs" `
    -WorkingDirectory $api -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "api.out.log") `
    -RedirectStandardError (Join-Path $LogDir "api.err.log")
}
function Start-Web {
  Log "Starting web preview"
  Start-Process -FilePath $node -ArgumentList "`"$vite`"", "preview", "--host", "0.0.0.0", "--port", "5173" `
    -WorkingDirectory $web -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "web.out.log") `
    -RedirectStandardError (Join-Path $LogDir "web.err.log")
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
$webProc = Start-Web
$apiStartedAt = Get-Date
$apiStartupRetrySeconds = 45
Log "API PID $($apiProc.Id), Web PID $($webProc.Id)"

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
  if ($webProc.HasExited) { Log "Web exited; restarting"; $webProc = Start-Web }
}
