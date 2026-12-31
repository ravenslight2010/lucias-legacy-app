#Requires -Version 5.1
param([string]$AcceptanceRevision)

# Host updater. Pulls main from GitHub and rebuilds this PC.
# LAN clients do not use this. They update from this host through the PWA.
$ErrorActionPreference = "Stop"
$InstallRoot = "C:\runcalc\legacy"
$LogDir = Join-Path $InstallRoot "logs"
$StateFile = Join-Path $InstallRoot "config\source-sha.txt"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$Log = Join-Path $LogDir "host-update.log"
function Log([string]$Message) {
  Add-Content -LiteralPath $Log -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

# The app reads this to show what the updater is doing.
function Set-UpdateStatus([string]$State, [string]$Sha = "", [string]$Detail = "") {
  $path = Join-Path $InstallRoot "config\update-status.json"
  $json = @{ state = $State; sha = $Sha; detail = $Detail; at = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json -Compress
  try {
    Set-Content -LiteralPath "$path.tmp" -Value $json -Encoding ASCII
    Move-Item -LiteralPath "$path.tmp" -Destination $path -Force
  } catch {
    Log "Could not record update status: $($_.Exception.Message)"
  }
}

# The running app reports whether a production run is running. A missing or old
# report means the app is not running, so there is no run to interrupt.
function Test-RunRunning([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
  try {
    if (((Get-Date) - (Get-Item -LiteralPath $Path).LastWriteTime).TotalSeconds -gt 120) { return $false }
    $state = Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json
  } catch {
    return $true
  }
  # null means the app could not tell, so wait.
  return $state.running -ne $false
}

function Get-ApprovedSha([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return "" }
  try { return [string](Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json).approvedSha } catch { return "" }
}

# True only when GitHub's readiness check for this version finished successfully.
function Test-ChecksPassed($CheckRuns) {
  $latest = @($CheckRuns) | Where-Object { $_ } | Sort-Object { [long]$_.id } -Descending | Select-Object -First 1
  return [bool]($latest -and $latest.status -eq "completed" -and $latest.conclusion -eq "success")
}

$RequestFile = Join-Path $InstallRoot "config\update-request.json"
$RunStateFile = Join-Path $InstallRoot "config\run-state.json"
$sha = ""

try {
  # Never restart the app under a running run. Paused runs (breaks and
  # changeovers) do not block.
  $waitDeadline = (Get-Date).AddHours(18)
  $announcedWait = $false
  while (Test-RunRunning $RunStateFile) {
    if (-not $announcedWait) { Log "Waiting: a production run is running"; $announcedWait = $true }
    if ((Get-Date) -ge $waitDeadline) {
      Set-UpdateStatus "skipped" "" "A run stayed running, so the update did not start."
      Log "Skipped: a production run stayed running"
      Remove-Item -LiteralPath $RequestFile -Force -ErrorAction SilentlyContinue
      exit 0
    }
    Set-UpdateStatus "waiting"
    Start-Sleep -Seconds 30
  }

  if ($AcceptanceRevision) {
    if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_OS -ne "Windows" -or
      $AcceptanceRevision -notmatch "^[0-9a-fA-F]{40}$") {
      throw "The simulated update revision is not allowed outside Windows Actions acceptance."
    }
    $sha = $AcceptanceRevision.ToLowerInvariant()
  } else {
    $remote = Invoke-RestMethod -Uri "https://api.github.com/repos/ravenslight2010/lucias-legacy-app/commits/main" -Headers @{ "User-Agent" = "lucia-legacy-host" }
    $sha = [string]$remote.sha
  }
  $installed = if (Test-Path $StateFile) { (Get-Content $StateFile -Raw).Trim() } else { "" }
  if ($sha -eq $installed) {
    Log "Already on $sha"
    Set-UpdateStatus "succeeded" $sha "Already up to date."
    Remove-Item -LiteralPath $RequestFile -Force -ErrorAction SilentlyContinue
    exit 0
  }
  # A version that has not passed its checks installs only after a supervisor or
  # manager approves that exact version in the app.
  if (-not $AcceptanceRevision -and (Get-ApprovedSha $RequestFile) -ne $sha) {
    $runs = @()
    try {
      $checkName = [Uri]::EscapeDataString("Legacy automated readiness result")
      $runs = (Invoke-RestMethod -Uri "https://api.github.com/repos/ravenslight2010/lucias-legacy-app/commits/$sha/check-runs?check_name=$checkName" -Headers @{ "User-Agent" = "lucia-legacy-host" }).check_runs
    } catch {
      Log "Could not read GitHub check results: $($_.Exception.Message)"
    }
    if (-not (Test-ChecksPassed $runs)) {
      Set-UpdateStatus "skipped" $sha "This version has not passed its checks."
      Log "Skipped $sha because it has not passed its checks"
      Remove-Item -LiteralPath $RequestFile -Force -ErrorAction SilentlyContinue
      exit 0
    }
  }
  Log "Update available: $installed -> $sha"
  Set-UpdateStatus "running" $sha
  # Give open devices time to show that the server is updating.
  if (-not $AcceptanceRevision) { Start-Sleep -Seconds 30 }
  $cmd = Join-Path $InstallRoot "Get-Legacy.cmd"
  if (-not (Test-Path $cmd)) { $cmd = Join-Path $InstallRoot "source\main\Get-Legacy.cmd" }
  if (-not (Test-Path $cmd)) { throw "Get-Legacy.cmd not found" }
  $previousNonInteractive = $env:LUCIA_LEGACY_NONINTERACTIVE
  $previousAcceptanceRevision = $env:LUCIA_LEGACY_ACCEPTANCE_SHA
  $previousUpdateMode = $env:LUCIA_LEGACY_UPDATE_MODE
  $env:LUCIA_LEGACY_NONINTERACTIVE = "1"
  $env:LUCIA_LEGACY_UPDATE_MODE = "1"
  # Install exactly the version that was checked above.
  $env:LUCIA_LEGACY_UPDATE_SHA = $sha
  if ($AcceptanceRevision) {
    $env:LUCIA_LEGACY_ACCEPTANCE_SHA = $sha
  } else {
    Remove-Item Env:LUCIA_LEGACY_ACCEPTANCE_SHA -ErrorAction SilentlyContinue
  }
  try {
    $output = Join-Path $LogDir "host-update-output.log"
    $commandLine = "/d /s /c `"`"$cmd`" > `"$output`" 2>&1`""
    $p = Start-Process -FilePath $env:ComSpec -ArgumentList $commandLine -Wait -PassThru -WindowStyle Hidden
  } finally {
    Remove-Item Env:LUCIA_LEGACY_UPDATE_SHA -ErrorAction SilentlyContinue
    if ($null -eq $previousNonInteractive) {
      Remove-Item Env:LUCIA_LEGACY_NONINTERACTIVE -ErrorAction SilentlyContinue
    } else {
      $env:LUCIA_LEGACY_NONINTERACTIVE = $previousNonInteractive
    }
    if ($null -eq $previousAcceptanceRevision) {
      Remove-Item Env:LUCIA_LEGACY_ACCEPTANCE_SHA -ErrorAction SilentlyContinue
    } else {
      $env:LUCIA_LEGACY_ACCEPTANCE_SHA = $previousAcceptanceRevision
    }
    if ($null -eq $previousUpdateMode) {
      Remove-Item Env:LUCIA_LEGACY_UPDATE_MODE -ErrorAction SilentlyContinue
    } else {
      $env:LUCIA_LEGACY_UPDATE_MODE = $previousUpdateMode
    }
  }
  if ($p.ExitCode -ne 0) { throw "Get-Legacy.cmd exited $($p.ExitCode)" }
  Set-Content -LiteralPath $StateFile -Value $sha -Encoding ASCII
  Set-UpdateStatus "succeeded" $sha
  Remove-Item -LiteralPath $RequestFile -Force -ErrorAction SilentlyContinue
  Log "Host updated to $sha. Clients will see the new build from this PC."
} catch {
  Log "FAIL: $($_.Exception.Message)"
  Set-UpdateStatus "failed" $sha "The update failed. The previous version was kept if possible. See host-update.log."
  Remove-Item -LiteralPath $RequestFile -Force -ErrorAction SilentlyContinue
  exit 1
}
