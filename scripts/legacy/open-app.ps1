#Requires -Version 5.1
param([int]$Port = 5173, [int]$ApiPort = 8080, [int]$WaitSeconds = 90)
$web = "http://127.0.0.1:$Port/"
$ready = "http://127.0.0.1:$ApiPort/api/readyz"
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$up = $false
do {
  $webOk = $false
  $apiOk = $false
  try {
    $r = Invoke-WebRequest -Uri $web -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -lt 500) { $webOk = $true }
  } catch {}
  try {
    $h = Invoke-WebRequest -Uri $ready -UseBasicParsing -TimeoutSec 2
    if ($h.StatusCode -eq 200) { $apiOk = $true }
  } catch {}
  if ($webOk -and $apiOk) { $up = $true; break }
  Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

if (-not $up) {
  $logDir = "C:\runcalc\legacy\logs"
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show(
    "Lucia Legacy is not ready.`r`n`r`nWeb: $web`r`nAPI: $ready`r`n`r`nCheck $logDir\api.out.log and $logDir\schema-push.log",
    "Lucia Legacy",
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Warning
  ) | Out-Null
  exit 1
}

$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Start-Process $edge "--app=$web" } else { Start-Process $web }
