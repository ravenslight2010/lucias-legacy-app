#Requires -Version 5.1
param(
  [string]$InstallRoot = "C:\runcalc\legacy",
  [switch]$TestMode,
  [string]$CommitSha,
  [string]$ArchivePath,
  [string]$Repository = "ravenslight2010/lucias-legacy-app",
  [string]$Revision
)
$ErrorActionPreference = "Stop"

if ($Repository -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$') {
  throw "The source repository must be a valid owner/repository."
}
if ($Revision -and $Revision -notmatch '^[0-9a-fA-F]{40}$') {
  throw "The source revision must be a 40-character commit SHA."
}

if ($TestMode) {
  . (Join-Path $PSScriptRoot "assert-test-install-root.ps1")
  Assert-TestInstallRoot $InstallRoot
  if ($CommitSha -notmatch '^[0-9a-fA-F]{40}$') {
    throw "Test mode requires a 40-character hexadecimal source revision."
  }
  if (-not $ArchivePath -or -not (Test-Path -LiteralPath $ArchivePath -PathType Leaf)) {
    throw "Test mode requires an existing local source archive."
  }
  if ($Revision) {
    throw "Revision overrides are available only outside test mode."
  }
} elseif ($CommitSha -or $ArchivePath) {
  throw "Archive and commit overrides are available only in test mode."
}

$AcceptanceSha = [string]$env:LUCIA_LEGACY_ACCEPTANCE_SHA
if ($AcceptanceSha) {
  if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_OS -ne "Windows" -or
    $AcceptanceSha -notmatch '^[0-9a-fA-F]{40}$' -or
    [IO.Path]::GetFullPath($InstallRoot) -ne "C:\runcalc\legacy") {
    throw "The simulated source revision is not allowed outside Windows Actions acceptance."
  }
  if ($TestMode) { throw "The simulated source revision cannot be combined with test mode." }
}

$repo = $Repository
$repoName = ($repo -split "/")[1]
$root = [IO.Path]::GetFullPath($InstallRoot)
$sourceRoot = Join-Path $root "source"
$sourcePath = Join-Path $sourceRoot "main"
$pendingPath = Join-Path (Join-Path $root "config") "source-sha.pending.txt"
$workRoot = Join-Path $env:TEMP ("lucia-legacy-bootstrap-" + [Guid]::NewGuid().ToString("N"))
$backupPath = $null

function Invoke-GitHubDownload([string]$Uri, [string]$Path) {
  for ($attempt = 1; $attempt -le 5; $attempt++) {
    try {
      Invoke-WebRequest -Uri $Uri -OutFile $Path -UseBasicParsing -TimeoutSec 30
      return
    } catch {
      $status = 0
      if ($_.Exception.Response) {
        try { $status = [int]$_.Exception.Response.StatusCode } catch {}
      }
      if ($attempt -ge 5 -or ($status -gt 0 -and $status -lt 500)) { throw }
      Start-Sleep -Seconds ([int][Math]::Min(30, [Math]::Pow(2, $attempt)))
    }
  }
}

try {
  if (-not $TestMode) {
    $CommitSha = $Revision
    if ($AcceptanceSha) {
      if ($Revision -and $Revision -notmatch '^[0-9a-fA-F]{40}$') {
        throw "The acceptance source revision must be a 40-character commit SHA."
      }
      if ($Revision -and $Revision -ne $AcceptanceSha) {
        throw "The acceptance revision must match the requested source revision."
      }
      $CommitSha = $AcceptanceSha
    }
    if (-not $CommitSha) {
      $remote = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/commits/main" -Headers @{ "User-Agent" = "lucia-legacy-installer" }
      $CommitSha = [string]$remote.sha
    }
    if ($CommitSha -notmatch '^[0-9a-fA-F]{40}$') { throw "GitHub returned an invalid source revision." }
    $ArchivePath = Join-Path $workRoot ("source-" + $CommitSha + ".zip")
  }

  New-Item -ItemType Directory -Path $sourceRoot -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $root "config") -Force | Out-Null
  New-Item -ItemType Directory -Path $workRoot -Force | Out-Null
  if (-not $TestMode) {
    Invoke-GitHubDownload -Uri "https://codeload.github.com/$repo/zip/$CommitSha" -Path $ArchivePath
  }

  $extractRoot = Join-Path $workRoot "extract"
  New-Item -ItemType Directory -Path $extractRoot -Force | Out-Null
  # Use the Windows tar by full path: another tar earlier on PATH (such as Git's) cannot read ZIP files.
  & (Join-Path $env:SystemRoot "System32\tar.exe") -xf $ArchivePath -C $extractRoot
  if ($LASTEXITCODE -ne 0) { throw "Could not extract source archive." }
  $stagedSource = Join-Path $extractRoot ($repoName + "-" + $CommitSha)
  if (-not (Test-Path -LiteralPath (Join-Path $stagedSource "package.json") -PathType Leaf)) {
    throw "Downloaded source did not contain the expected package.json."
  }

  if (Test-Path -LiteralPath $sourcePath) {
    $backupPath = Join-Path $sourceRoot ("main.previous-" + [Guid]::NewGuid().ToString("N"))
    Move-Item -LiteralPath $sourcePath -Destination $backupPath
  }
  Move-Item -LiteralPath $stagedSource -Destination $sourcePath
  Set-Content -LiteralPath $pendingPath -Value $CommitSha.ToLowerInvariant() -Encoding ASCII
  if ($backupPath) { Remove-Item -LiteralPath $backupPath -Recurse -Force; $backupPath = $null }
} catch {
  if ($backupPath -and (Test-Path -LiteralPath $backupPath)) {
    if (Test-Path -LiteralPath $sourcePath) { Remove-Item -LiteralPath $sourcePath -Recurse -Force }
    Move-Item -LiteralPath $backupPath -Destination $sourcePath
  }
  throw
} finally {
  if (Test-Path -LiteralPath $workRoot) {
    Remove-Item -LiteralPath $workRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
