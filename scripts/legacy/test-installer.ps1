#Requires -Version 5.1
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

$scriptRoot = $PSScriptRoot
$testRootGuard = Join-Path $scriptRoot "assert-test-install-root.ps1"
. $testRootGuard
$bootstrapScript = Join-Path $scriptRoot "bootstrap-source.ps1"
$setupScript = Join-Path $scriptRoot "setup.ps1"
$commitScript = Join-Path $scriptRoot "commit-source-revision.ps1"
$testRoot = Join-Path $env:TEMP ("legacy-installer-test-" + [Guid]::NewGuid().ToString("N"))
$installRoot = Join-Path $testRoot "install"
$fixtureRoot = Join-Path $testRoot "fixtures"
$fixtureSecret = "retained-config-placeholder"
Assert-TestInstallRoot $testRoot

function Assert([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

function Invoke-PowerShell([string]$Script, [string[]]$Arguments) {
  $output = & powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $Script @Arguments 2>&1
  $exitCode = $LASTEXITCODE
  $text = ($output | ForEach-Object { [string]$_ }) -join "`n"
  if ($text.Contains($fixtureSecret)) { throw "Installer diagnostics exposed fixture configuration." }
  return [pscustomobject]@{ ExitCode = $exitCode; Output = $text }
}

function New-SourceArchive([string]$Name, [string]$Revision, [string]$Marker) {
  $archiveRoot = Join-Path (Join-Path $fixtureRoot $Name) ("lucias-legacy-app-" + $Revision)
  New-Item -ItemType Directory -Path $archiveRoot -Force | Out-Null
  Set-Content -LiteralPath (Join-Path $archiveRoot "package.json") -Value '{"name":"installer-fixture","version":"1.0.0"}' -Encoding ASCII
  Set-Content -LiteralPath (Join-Path $archiveRoot "fixture-marker.txt") -Value $Marker -Encoding ASCII
  $archivePath = Join-Path $fixtureRoot "$Name.zip"
  [IO.Compression.ZipFile]::CreateFromDirectory((Split-Path $archiveRoot -Parent), $archivePath)
  return $archivePath
}

function Invoke-Bootstrap([string]$ArchivePath, [string]$Revision) {
  return Invoke-PowerShell $bootstrapScript @(
    "-InstallRoot", $installRoot, "-TestMode", "-CommitSha", $Revision, "-ArchivePath", $ArchivePath
  )
}

function Invoke-Setup([string]$RepoRoot, [string]$FailureStage = "none") {
  return Invoke-PowerShell $setupScript @(
    "-RepoRoot", $RepoRoot, "-InstallRoot", $installRoot, "-TestMode", "-TestFailureStage", $FailureStage
  )
}

function Commit-Revision {
  return Invoke-PowerShell $commitScript @("-InstallRoot", $installRoot, "-TestMode")
}

try {
  New-Item -ItemType Directory -Path $fixtureRoot -Force | Out-Null
  $revisionOne = "1111111111111111111111111111111111111111"
  $revisionTwo = "2222222222222222222222222222222222222222"
  $archiveOne = New-SourceArchive "first" $revisionOne "first-payload"
  $archiveTwo = New-SourceArchive "second" $revisionTwo "second-payload"

  $bootstrap = Invoke-Bootstrap $archiveOne $revisionOne
  Assert ($bootstrap.ExitCode -eq 0) "Fresh source bootstrap failed."
  $sourcePath = Join-Path $installRoot "source\main"
  Assert ((Get-Content (Join-Path $sourcePath "fixture-marker.txt") -Raw).Trim() -eq "first-payload") "Fresh source payload was not staged."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.pending.txt") -Raw).Trim() -eq $revisionOne) "Fresh source revision was not staged."

  $configPath = Join-Path $installRoot "config\.env"
  $freshSetup = Invoke-Setup $sourcePath
  Assert ($freshSetup.ExitCode -eq 0) "Fresh app setup failed."
  Assert ((Get-Content (Join-Path $installRoot "app\fixture-marker.txt") -Raw).Trim() -eq "first-payload") "Fresh app payload was not installed."
  Assert ((Get-Content $configPath -Raw).Trim() -eq "TEST_INSTALLER_CONFIG=fixture-only") "Fresh setup did not create its isolated configuration."
  $setupLog = Get-Content (Join-Path $installRoot "logs\setup.log") -Raw
  foreach ($substitute in @("substituted Node.js setup", "substituted pnpm setup", "substituted PostgreSQL",
      "substituted Ollama setup", "substituted model download", "substituted package installation, build, and schema setup",
      "substituted shortcut creation", "substituted LuciaLegacyApp and LuciaLegacyHostUpdate scheduled tasks",
      "substituted firewall rules")) {
    Assert ($setupLog.Contains($substitute)) "Host setup did not exercise the expected controlled substitute: $substitute"
  }
  Set-Content -LiteralPath $configPath -Value "TEST_CONFIG_SENTINEL=$fixtureSecret" -Encoding ASCII
  $freshCommit = Commit-Revision
  Assert ($freshCommit.ExitCode -eq 0) "Fresh source revision commit failed."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.txt") -Raw).Trim() -eq $revisionOne) "Installed source revision was not recorded."
  Assert (-not (Test-Path (Join-Path $installRoot "config\source-sha.pending.txt"))) "Successful revision commit left a pending revision."

  $updateBootstrap = Invoke-Bootstrap $archiveTwo $revisionTwo
  Assert ($updateBootstrap.ExitCode -eq 0) "Update source bootstrap failed."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.txt") -Raw).Trim() -eq $revisionOne) "Bootstrap advanced the installed revision before setup succeeded."
  $failedUpdate = Invoke-Setup $sourcePath "build"
  Assert ($failedUpdate.ExitCode -ne 0) "Injected update build failure unexpectedly succeeded."
  Assert ($failedUpdate.Output -match "Simulated application build failure") "Failure diagnostics did not identify the simulated build failure."
  Assert ((Get-Content (Join-Path $installRoot "app\fixture-marker.txt") -Raw).Trim() -eq "first-payload") "Failed update did not restore the previous app."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.txt") -Raw).Trim() -eq $revisionOne) "Failed update advanced the installed source revision."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.pending.txt") -Raw).Trim() -eq $revisionTwo) "Failed update did not retain the uncommitted source revision."
  Assert ((Get-Content $configPath -Raw).Trim() -eq "TEST_CONFIG_SENTINEL=$fixtureSecret") "Failed update changed existing configuration."

  $successfulUpdate = Invoke-Setup $sourcePath
  Assert ($successfulUpdate.ExitCode -eq 0) "Successful update setup failed."
  Assert ((Get-Content (Join-Path $installRoot "app\fixture-marker.txt") -Raw).Trim() -eq "second-payload") "Successful update did not install the new app."
  Assert ((Get-Content $configPath -Raw).Trim() -eq "TEST_CONFIG_SENTINEL=$fixtureSecret") "Successful update changed existing configuration."
  $updateCommit = Commit-Revision
  Assert ($updateCommit.ExitCode -eq 0) "Updated source revision commit failed."
  Assert ((Get-Content (Join-Path $installRoot "config\source-sha.txt") -Raw).Trim() -eq $revisionTwo) "Successful update did not record the new source revision."
  Assert (-not (Test-Path (Join-Path $installRoot "config\source-sha.pending.txt"))) "Successful update left a pending revision."

  $unsafeBootstrap = Invoke-PowerShell $bootstrapScript @(
    "-InstallRoot", "C:\runcalc\legacy", "-TestMode", "-CommitSha", $revisionOne, "-ArchivePath", $archiveOne
  )
  Assert ($unsafeBootstrap.ExitCode -ne 0) "Bootstrap test mode accepted the real installation path."
  $unsafeSetup = Invoke-PowerShell $setupScript @(
    "-RepoRoot", $sourcePath, "-InstallRoot", "C:\runcalc\legacy", "-TestMode"
  )
  Assert ($unsafeSetup.ExitCode -ne 0) "Setup test mode accepted the real installation path."
  $unsafeCommit = Invoke-PowerShell $commitScript @(
    "-InstallRoot", "C:\runcalc\legacy", "-TestMode"
  )
  Assert ($unsafeCommit.ExitCode -ne 0) "Revision test mode accepted the real installation path."

  Write-Output "Windows installer lifecycle checks passed (temporary files removed)."
} finally {
  if (Test-Path -LiteralPath $testRoot) {
    Remove-Item -LiteralPath $testRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
