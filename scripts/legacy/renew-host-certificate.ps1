#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$root = Join-Path $env:ProgramData "LuciasLegacy"
$statePath = Join-Path $root "private\host.json"
$tokenPath = Join-Path $root "private\cloudflare-dns-token.txt"
$legoPath = Join-Path $root "tools\lego.exe"
$caddyPath = Join-Path $root "tools\caddy.exe"
$caddyFile = Join-Path $root "Caddyfile"
$logPath = Join-Path $root "logs\certificate-renewal.log"
$domainPattern = '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'

function Write-Status([string]$Message) {
  Add-Content -LiteralPath $logPath -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

try {
  if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) {
    throw "The HTTPS host configuration is missing."
  }
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  if ($state.mode -ne "domain" -or [string]$state.domain -notmatch $domainPattern) {
    throw "The saved domain certificate mode is invalid."
  }
  if (-not (Test-Path -LiteralPath $tokenPath -PathType Leaf) -or
      -not (Test-Path -LiteralPath $legoPath -PathType Leaf) -or
      -not (Test-Path -LiteralPath $caddyPath -PathType Leaf)) {
    throw "A required certificate renewal tool or credential file is missing."
  }
  $token = (Get-Content -LiteralPath $tokenPath -Raw).Trim()
  if ([string]::IsNullOrWhiteSpace($token)) { throw "The DNS provider credential file is empty." }

  $previousToken = $env:CF_DNS_API_TOKEN
  $env:CF_DNS_API_TOKEN = $token
  $legoLog = Join-Path $root "logs\certificate-renewal-output.log"
  try {
    & $legoPath "--path" (Join-Path $root "lego") "--email" ([string]$state.email) `
      "--accept-tos" "--dns" "cloudflare" "--domains" ([string]$state.domain) `
      "renew" "--days" "30" "--no-random-sleep" *> $legoLog
    if ($LASTEXITCODE -ne 0) { throw "The ACME renewal command failed (exit $LASTEXITCODE)." }
  } finally {
    $env:CF_DNS_API_TOKEN = $previousToken
    $token = $null
  }

  & $caddyPath reload --config $caddyFile --adapter caddyfile *> $legoLog
  if ($LASTEXITCODE -ne 0) { throw "Caddy could not reload the renewed certificate." }
  Write-Status "Certificate renewal check passed."
} catch {
  Write-Status ("FAIL: " + $_.Exception.Message)
  exit 1
}
