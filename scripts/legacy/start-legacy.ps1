#Requires -Version 5.1
$ErrorActionPreference = "Continue"
$InstallRoot = "C:\runcalc\legacy"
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

$machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
$user = [Environment]::GetEnvironmentVariable("Path", "User")
$env:Path = "$machine;$user;$env:ProgramFiles\nodejs;$env:LOCALAPPDATA\Programs\Ollama;$env:ProgramFiles\Ollama"

$node = "$env:ProgramFiles\nodejs\node.exe"
if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction SilentlyContinue).Source }
if (-not $node) { Log "FAIL: node not found"; exit 1 }

# Find a real pnpm. The SYSTEM task cannot see a per-user npm install,
# and the Node corepack shim prompts to download and then hangs.
$env:COREPACK_ENABLE_DOWNLOAD_PROMPT = "0"
$candidates = @(
  "C:\runcalc\legacy\bin\pnpm.cmd",
  "$env:ProgramFiles\nodejs\pnpm.cmd",
  "$env:APPDATA\npm\pnpm.cmd"
)
Get-ChildItem "C:\Users" -Directory -ErrorAction SilentlyContinue | ForEach-Object {
  $candidates += (Join-Path $_.FullName "AppData\Roaming\npm\pnpm.cmd")
}
$pnpm = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $pnpm) { Log "FAIL: pnpm not found"; exit 1 }
$shim = Get-Content $pnpm -Raw -ErrorAction SilentlyContinue
if ($shim -match "corepack") { Log "FAIL: only the broken corepack shim was found at $pnpm"; exit 1 }
$pnpmPrefix = @()
Log "Using pnpm: $pnpm"

if (Get-Command ollama -ErrorAction SilentlyContinue) {
  try { Invoke-WebRequest http://127.0.0.1:11434/api/tags -UseBasicParsing -TimeoutSec 2 | Out-Null; Log "Ollama already running" }
  catch { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden; Log "Started Ollama"; Start-Sleep 3 }
}

$app = Join-Path $InstallRoot "app"
$api = Join-Path $app "artifacts\api-server"
$svc = Get-Service -Name "postgresql*" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($svc -and $svc.Status -ne "Running") { Start-Service $svc.Name; Start-Sleep 5; Log "Started $($svc.Name)" }

function Start-Api {
  Log "Starting API on port $($env:PORT)"
  Start-Process -FilePath $node -ArgumentList "--enable-source-maps", "dist/index.mjs" `
    -WorkingDirectory $api -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "api.out.log") `
    -RedirectStandardError (Join-Path $LogDir "api.err.log")
}
function Start-Web {
  Log "Starting web preview on 5173"
  $arg = $pnpmPrefix + @("--filter", "@workspace/run-calculator", "exec", "vite", "preview", "--host", "0.0.0.0", "--port", "5173")
  Start-Process -FilePath $pnpm -ArgumentList $arg `
    -WorkingDirectory $app -PassThru -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $LogDir "web.out.log") `
    -RedirectStandardError (Join-Path $LogDir "web.err.log")
}

$apiProc = Start-Api
$webProc = Start-Web
Log "API PID $($apiProc.Id), Web PID $($webProc.Id)"

while ($true) {
  Start-Sleep 15
  if ($apiProc.HasExited) { Log "API exited; restarting"; $apiProc = Start-Api }
  if ($webProc.HasExited) { Log "Web exited; restarting"; $webProc = Start-Web }
}
