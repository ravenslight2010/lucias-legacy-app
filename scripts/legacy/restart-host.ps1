#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$logPath = Join-Path $InstallRoot "logs\host-restart.log"
$configRoot = Join-Path $InstallRoot "config"
$lockPath = Join-Path $configRoot "restart-in-progress.lock"

function Log([string]$Message) {
  Add-Content -LiteralPath $logPath -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

$lock = $null
try {
  $lock = [IO.File]::Open($lockPath, [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
} catch {
  exit 0
}

try {
  $previousRestartPath = Join-Path $configRoot "last-restart-utc.txt"
  if (Test-Path -LiteralPath $previousRestartPath -PathType Leaf) {
    $previous = [datetime]::Parse(
      (Get-Content -LiteralPath $previousRestartPath -Raw).Trim(),
      [Globalization.CultureInfo]::InvariantCulture,
      [Globalization.DateTimeStyles]::AssumeUniversal
    )
    if (((Get-Date).ToUniversalTime() - $previous.ToUniversalTime()).TotalSeconds -lt 45) {
      Log "Restart request was rate-limited."
      exit 0
    }
  }
  Set-Content -LiteralPath $previousRestartPath -Value ((Get-Date).ToUniversalTime().ToString("o")) -Encoding ASCII

  $processes = @(Get-CimInstance -ClassName Win32_Process -ErrorAction Stop)
  $supervisorId = $null
  $supervisorFile = Join-Path $configRoot "supervisor.pid"
  if (Test-Path -LiteralPath $supervisorFile -PathType Leaf) {
    $parsedPid = 0
    if ([int]::TryParse((Get-Content -LiteralPath $supervisorFile -Raw).Trim(), [ref]$parsedPid)) {
      $candidate = $processes | Where-Object { $_.ProcessId -eq $parsedPid } | Select-Object -First 1
      if ($candidate -and $candidate.Name -in @("powershell.exe", "pwsh.exe") -and
          ([string]$candidate.CommandLine).IndexOf((Join-Path $InstallRoot "start-legacy.ps1"), [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        $supervisorId = [int]$candidate.ProcessId
      }
    }
  }
  if (-not $supervisorId) {
    Log "The host supervisor was not running; starting it."
    Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
    foreach ($ownedListener in @(
      @{ Port = 8080; PidFile = "api.pid"; ProcessName = "node.exe"; Pattern = 'dist[\\/]index\.mjs' },
      @{ Port = 443; PidFile = "proxy.pid"; ProcessName = "caddy.exe"; Pattern = [regex]::Escape((Join-Path $env:ProgramData "LuciaLegacy\Caddyfile")) }
    )) {
      $pidPath = Join-Path $configRoot $ownedListener.PidFile
      $listenerPid = 0
      if (-not (Test-Path -LiteralPath $pidPath -PathType Leaf) -or
          -not [int]::TryParse((Get-Content -LiteralPath $pidPath -Raw).Trim(), [ref]$listenerPid)) {
        continue
      }
      $listener = Get-NetTCPConnection -LocalPort $ownedListener.Port -State Listen -ErrorAction SilentlyContinue |
        Where-Object { $_.OwningProcess -eq $listenerPid } | Select-Object -First 1
      if (-not $listener) { continue }
      $ownedProcess = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$listenerPid" -ErrorAction SilentlyContinue
      if ($ownedProcess -and $ownedProcess.Name -ieq $ownedListener.ProcessName -and
          ([string]$ownedProcess.CommandLine) -match $ownedListener.Pattern) {
        Stop-Process -Id $listenerPid -Force -ErrorAction SilentlyContinue
      }
    }
    Start-Sleep -Seconds 2
    Start-ScheduledTask -TaskName "LuciaLegacyApp"
  } else {
    $tree = [System.Collections.Generic.List[int]]::new()
    $treeSet = [System.Collections.Generic.HashSet[int]]::new()
    [void]$tree.Add($supervisorId)
    [void]$treeSet.Add($supervisorId)
    for ($index = 0; $index -lt $tree.Count; $index++) {
      foreach ($process in $processes) {
        if ([int]$process.ParentProcessId -eq $tree[$index] -and
            $treeSet.Add([int]$process.ProcessId)) {
          $tree.Add([int]$process.ProcessId)
        }
      }
    }

    Stop-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
    for ($index = $tree.Count - 1; $index -ge 0; $index--) {
      $processId = $tree[$index]
      if ($processId -eq $PID) { continue }
      Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 2
    Start-ScheduledTask -TaskName "LuciaLegacyApp"
  }

  $modePath = Join-Path $configRoot "host-certificate-mode.txt"
  $tlsEnabled = Test-Path -LiteralPath $modePath
  $frontPort = if ($tlsEnabled) { 443 } else { 5173 }
  $healthUrl = "http://127.0.0.1:8080/api/readyz"
  if ($tlsEnabled) {
    $publicRoot = Join-Path $env:ProgramData "LuciasLegacy\public"
    $certificateMode = (Get-Content -LiteralPath (Join-Path $publicRoot "certificate-mode.txt") -Raw).Trim()
    $healthBase = if ($certificateMode -eq "local") {
      "https://localhost"
    } else {
      (Get-Content -LiteralPath (Join-Path $publicRoot "host-address.txt") -Raw).Trim().TrimEnd("/")
    }
    $healthUrl = "$healthBase/api/readyz"
  }
  $deadline = (Get-Date).AddSeconds(60)
  do {
    $front = Get-NetTCPConnection -LocalPort $frontPort -State Listen -ErrorAction SilentlyContinue
    $api = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
    if ($front -and $api) {
      try {
        $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
        $ready = $response.Content | ConvertFrom-Json
        if ($response.StatusCode -eq 200 -and $ready.status -eq "ok") {
          Log "Host restart completed and the app passed its readiness check."
          exit 0
        }
      } catch {}
    }
    Start-Sleep -Seconds 1
  } while ((Get-Date) -lt $deadline)
  throw "The app did not reopen its listeners within 60 seconds."
} catch {
  Log ("FAIL: " + $_.Exception.Message)
  exit 1
} finally {
  if ($lock) { $lock.Dispose() }
  Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
}
