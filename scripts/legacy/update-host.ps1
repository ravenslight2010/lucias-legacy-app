#Requires -Version 5.1
# Host updater. Pulls main from GitHub and rebuilds this PC.
# LAN clients do not use this. They update from this host through the PWA.
$ErrorActionPreference = "Stop"
$InstallRoot = "C:\runcalc\legacy"
$LogDir = Join-Path $InstallRoot "logs"
$StateFile = Join-Path $InstallRoot "config\installed-sha.txt"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$Log = Join-Path $LogDir "host-update.log"
function Log([string]$Message) {
  Add-Content -LiteralPath $Log -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

try {
  $remote = Invoke-RestMethod -Uri "https://api.github.com/repos/ravenslight2010/lucias-legacy-app/commits/main" -Headers @{ "User-Agent" = "lucia-legacy-host" }
  $sha = $remote.sha
  $installed = if (Test-Path $StateFile) { (Get-Content $StateFile -Raw).Trim() } else { "" }
  if ($sha -eq $installed) { Log "Already on $sha"; exit 0 }
  Log "Update available: $installed -> $sha"
  $cmd = Join-Path $InstallRoot "Get-Legacy.cmd"
  if (-not (Test-Path $cmd)) { $cmd = Join-Path $InstallRoot "source\main\Get-Legacy.cmd" }
  if (-not (Test-Path $cmd)) { throw "Get-Legacy.cmd not found" }
  $p = Start-Process -FilePath $cmd -Wait -PassThru -WindowStyle Hidden
  if ($p.ExitCode -ne 0) { throw "Get-Legacy.cmd exited $($p.ExitCode)" }
  Set-Content -LiteralPath $StateFile -Value $sha -Encoding ASCII
  Log "Host updated to $sha. Clients will see the new build from this PC."
} catch {
  Log "FAIL: $($_.Exception.Message)"
  exit 1
}
