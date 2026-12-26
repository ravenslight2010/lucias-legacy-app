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

try {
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
  if ($sha -eq $installed) { Log "Already on $sha"; exit 0 }
  Log "Update available: $installed -> $sha"
  $cmd = Join-Path $InstallRoot "Get-Legacy.cmd"
  if (-not (Test-Path $cmd)) { $cmd = Join-Path $InstallRoot "source\main\Get-Legacy.cmd" }
  if (-not (Test-Path $cmd)) { throw "Get-Legacy.cmd not found" }
  $previousNonInteractive = $env:LUCIA_LEGACY_NONINTERACTIVE
  $previousAcceptanceRevision = $env:LUCIA_LEGACY_ACCEPTANCE_SHA
  $previousUpdateMode = $env:LUCIA_LEGACY_UPDATE_MODE
  $env:LUCIA_LEGACY_NONINTERACTIVE = "1"
  $env:LUCIA_LEGACY_UPDATE_MODE = "1"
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
  Log "Host updated to $sha. Clients will see the new build from this PC."
} catch {
  Log "FAIL: $($_.Exception.Message)"
  exit 1
}
