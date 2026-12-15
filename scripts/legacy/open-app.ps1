#Requires -Version 5.1
param([int]$Port = 5173, [int]$WaitSeconds = 60)
$url = "http://127.0.0.1:$Port/"
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$up = $false
do {
  try {
    $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -lt 500) { $up = $true; break }
  } catch {}
  Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

if (-not $up) {
  $logDir = "C:\runcalc\legacy\logs"
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show(
    "Lucia Legacy did not start on port $Port.`r`n`r`nCheck $logDir\web.err.log and $logDir\api.err.log",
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
if ($edge) { Start-Process $edge "--app=$url" } else { Start-Process $url }
