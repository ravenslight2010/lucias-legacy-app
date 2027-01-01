#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$setupPath = Join-Path $PSScriptRoot "..\setup.ps1"
$setup = Get-Content -LiteralPath $setupPath -Raw

if ($setup -notmatch 'Recovering through the host supervisor') {
  throw "Setup does not route a failed startup through the host supervisor."
}
if ($setup -notmatch 'Join-Path \$InstallRoot "restart-host\.ps1"') {
  throw "Setup does not use the installed host-recovery script."
}
if ($setup -notmatch 'Start-Process -FilePath "powershell\.exe"[\s\S]{0,400}-PassThru -Wait') {
  throw "Setup does not wait for the bounded host-recovery result."
}
if ($setup -notmatch 'if \(\$restartProcess\.ExitCode -ne 0\)') {
  throw "Setup does not fail when host recovery fails."
}
if ($setup -match 'Scheduled task did not open the ports\. Starting the app directly') {
  throw "Setup can launch a second supervisor without stopping the first."
}

Write-Output "Windows installer startup fallback contract passed."
