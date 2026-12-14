#Requires -Version 5.1
param([int]$Port = 5173, [int]$WaitSeconds = 45)
$url = "http://127.0.0.1:$Port/"
$deadline = (Get-Date).AddSeconds($WaitSeconds)
do {
  try { $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -lt 500) { break } } catch {}
  Start-Sleep -Milliseconds 400
} while ((Get-Date) -lt $deadline)
$edge = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($edge) { Start-Process $edge "--app=$url" } else { Start-Process $url }
