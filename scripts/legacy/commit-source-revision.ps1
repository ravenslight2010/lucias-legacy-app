#Requires -Version 5.1
param(
  [string]$InstallRoot = "C:\runcalc\legacy",
  [switch]$TestMode
)
$ErrorActionPreference = "Stop"

if ($TestMode) {
  . (Join-Path $PSScriptRoot "assert-test-install-root.ps1")
  Assert-TestInstallRoot $InstallRoot
}

$configRoot = Join-Path ([IO.Path]::GetFullPath($InstallRoot)) "config"
$pendingPath = Join-Path $configRoot "source-sha.pending.txt"
$installedPath = Join-Path $configRoot "source-sha.txt"
if (-not (Test-Path -LiteralPath $pendingPath -PathType Leaf)) {
  throw "No pending source revision is available to record."
}
$revision = (Get-Content -LiteralPath $pendingPath -Raw).Trim()
if ($revision -notmatch '^[0-9a-fA-F]{40}$') {
  throw "The pending source revision is invalid."
}
Move-Item -LiteralPath $pendingPath -Destination $installedPath -Force
