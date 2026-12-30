#Requires -Version 5.1
param([int]$Port = 5173, [int]$ApiPort = 8080, [int]$WaitSeconds = 90)
$ProgressPreference = "SilentlyContinue"
$addressPath = Join-Path $env:ProgramData "LuciasLegacy\public\host-address.txt"
$modePath = Join-Path $env:ProgramData "LuciasLegacy\public\certificate-mode.txt"
$tlsEnabled = Test-Path -LiteralPath $addressPath -PathType Leaf
if ($tlsEnabled) {
  if (-not (Test-Path -LiteralPath $addressPath -PathType Leaf)) {
    throw "The installed HTTPS address is missing."
  }
  $mode = if (Test-Path -LiteralPath $modePath -PathType Leaf) { (Get-Content -LiteralPath $modePath -Raw).Trim() } else { "" }
  $web = if ($mode -eq "local") {
    "https://localhost/"
  } else {
    (Get-Content -LiteralPath $addressPath -Raw).Trim().TrimEnd("/") + "/"
  }
} else {
  $web = "http://127.0.0.1:$Port/"
}
$ready = "http://127.0.0.1:$ApiPort/api/readyz"
$deadline = (Get-Date).AddSeconds($WaitSeconds)
$up = $false
# The local certificate authority publishes no revocation list, so Windows curl
# rejects the connection unless that one check is skipped. The certificate chain
# and host name are still verified.
$tlsArgs = @(if ($tlsEnabled -and $mode -eq "local") { "--ssl-no-revoke" })
do {
  $webCode = & curl.exe @tlsArgs -sS -m 2 -o NUL -w "%{http_code}" $web 2>$null
  $apiCode = & curl.exe -sS -m 2 -o NUL -w "%{http_code}" $ready 2>$null
  if ($webCode -eq "200" -and $apiCode -eq "200") { $up = $true; break }
  Start-Sleep -Milliseconds 500
} while ((Get-Date) -lt $deadline)

if (-not $up) {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.MessageBox]::Show(
    "Lucia Legacy is not ready.`r`n`r`nWeb: $web`r`nAPI: $ready`r`n`r`nCheck C:\runcalc\legacy\logs",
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
