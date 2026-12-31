#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$root = Join-Path $env:ProgramData "LuciasLegacy"
$privateRoot = Join-Path $root "private"
$toolRoot = Join-Path $root "tools"
$caddyData = Join-Path $root "caddy-data"
$backupRoot = Join-Path $root "backups"
$logRoot = Join-Path $root "logs"
$statePath = Join-Path $privateRoot "host.json"
$caddyFile = Join-Path $root "Caddyfile"
$caddyPath = Join-Path $toolRoot "caddy.exe"
$legoPath = Join-Path $toolRoot "lego.exe"
$renewScript = Join-Path $InstallRoot "renew-host-certificate.ps1"
$renewTask = "LuciaLegacyCertificateRenewal"
$cloudflareTokenPath = Join-Path $privateRoot "cloudflare-dns-token.txt"

function Ensure-Directory([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
  }
}

function Protect-Path(
  [string]$Path,
  [bool]$IncludeUsers = $false,
  [bool]$Recursive = $false,
  [bool]$IncludeCurrentUser = $true
) {
  $isFile = Test-Path -LiteralPath $Path -PathType Leaf
  $permission = if ($isFile) { "F" } else { "(OI)(CI)F" }
  $readPermission = if ($isFile) { "RX" } else { "(OI)(CI)RX" }
  $rules = @("*S-1-5-18:$permission", "*S-1-5-32-544:$permission")
  if ($IncludeUsers) { $rules += "*S-1-5-32-545:$readPermission" }
  $currentSid = $null
  $currentUserEntries = @()
  if ($IncludeCurrentUser) {
    # Preserve setup's elevated identity after removing inherited access.
    $currentSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    if ($currentSid -notmatch '^S-1-5-(?:\d+-)*\d+$') {
      throw "Could not identify the installer account for protected host files."
    }
    if ($currentSid -notin @("S-1-5-18", "S-1-5-32-544")) {
      if ($isFile) {
        $rules += "*${currentSid}:F"
      } else {
        $rules += "*${currentSid}:(OI)(CI)F"
      }
    }
    if ($Recursive -and (Test-Path -LiteralPath $Path -PathType Container)) {
      $currentUserEntries = @(Get-ChildItem -LiteralPath $Path -Force -Recurse)
    }
  }
  $arguments = @($Path, "/inheritance:r", "/grant:r") + $rules
  if ($Recursive) { $arguments += @("/T", "/C") }
  & icacls.exe @arguments 1>$null
  if ($LASTEXITCODE -ne 0) { throw "Could not restrict access to $Path." }
  if ($IncludeCurrentUser) {
    # Preserve direct access to this exact path as well as inheritable access
    # for children; existing file ACLs may not inherit the directory ACE.
    & icacls.exe $Path /grant "*${currentSid}:F" 1>$null
    if ($LASTEXITCODE -ne 0) {
      throw "Could not preserve installer access to protected host files."
    }
  }
  # icacls applies inheritance flags while recursing, but existing files need
  # a direct user ACE after their inherited permissions have been removed.
  foreach ($entry in $currentUserEntries) {
    $currentUserRule = if ($entry.PSIsContainer) {
      "*${currentSid}:(OI)(CI)F"
    } else {
      "*${currentSid}:F"
    }
    & icacls.exe $entry.FullName /grant:r $currentUserRule 1>$null
    if ($LASTEXITCODE -ne 0) {
      throw "Could not preserve installer access to protected host files."
    }
  }
}

function Set-Setting([string]$Path, [string]$Name, [string]$Value) {
  if ($Value -match "[`r`n]") { throw "A host setting contains an invalid line break." }
  $lines = @()
  if (Test-Path -LiteralPath $Path -PathType Leaf) {
    $lines = @(Get-Content -LiteralPath $Path)
  }
  $found = $false
  for ($index = 0; $index -lt $lines.Count; $index++) {
    if ($lines[$index] -match ("^" + [regex]::Escape($Name) + "=")) {
      $lines[$index] = "$Name=$Value"
      $found = $true
    }
  }
  if (-not $found) { $lines += "$Name=$Value" }
  Set-Content -LiteralPath $Path -Value $lines -Encoding ASCII
}

function Get-VerifiedReleaseAsset([string]$Repository, [string]$Version, [string]$Asset, [string]$ChecksumFile, [string]$Destination) {
  Ensure-Directory (Split-Path -Parent $Destination)
  $temporaryRoot = Join-Path $env:TEMP ("lucia-release-" + [Guid]::NewGuid().ToString("N"))
  Ensure-Directory $temporaryRoot
  $archive = Join-Path $temporaryRoot $Asset
  $checksums = Join-Path $temporaryRoot $ChecksumFile
  try {
    $releaseBase = "https://github.com/$Repository/releases/download/$Version"
    Invoke-WebRequest -Uri "$releaseBase/$Asset" -OutFile $archive -UseBasicParsing -TimeoutSec 120
    Invoke-WebRequest -Uri "$releaseBase/$ChecksumFile" -OutFile $checksums -UseBasicParsing -TimeoutSec 30
    $line = Get-Content -LiteralPath $checksums |
      Where-Object { $_ -match ("^\s*([0-9a-fA-F]{128}|[0-9a-fA-F]{64})\s+\*?" + [regex]::Escape($Asset) + "\s*$") } |
      Select-Object -First 1
    if (-not $line) { throw "The official checksum file did not list $Asset." }
    $expected = [regex]::Match($line, "([0-9a-fA-F]{128}|[0-9a-fA-F]{64})").Groups[1].Value.ToLowerInvariant()
    $algorithm = if ($expected.Length -eq 128) { "SHA512" } else { "SHA256" }
    $actual = (Get-FileHash -LiteralPath $archive -Algorithm $algorithm).Hash.ToLowerInvariant()
    if ($actual -ne $expected) { throw "The downloaded $Asset failed its official checksum check." }

    Expand-Archive -LiteralPath $archive -DestinationPath $temporaryRoot -Force
    $executable = Get-ChildItem -LiteralPath $temporaryRoot -Filter "*.exe" -File |
      Select-Object -First 1
    if (-not $executable) { throw "The verified $Asset did not contain a Windows executable." }
    Copy-Item -LiteralPath $executable.FullName -Destination $Destination -Force
  } finally {
    Remove-Item -LiteralPath $temporaryRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Ensure-Caddy {
  if (-not (Test-Path -LiteralPath $caddyPath -PathType Leaf)) {
    Get-VerifiedReleaseAsset "caddyserver/caddy" "v2.11.9" `
      "caddy_2.11.9_windows_amd64.zip" "caddy_2.11.9_checksums.txt" $caddyPath
  }
  $versionOutput = & $caddyPath version 2>$null
  if ($LASTEXITCODE -ne 0 -or [string]$versionOutput -notmatch "2\.11\.9") {
    throw "The verified Caddy executable is not the expected version."
  }
}

function Read-CloudflareToken {
  $secureToken = Read-Host "Enter a scoped Cloudflare token with Zone Read and DNS Edit" -AsSecureString
  $confirmToken = Read-Host "Re-enter the Cloudflare token" -AsSecureString
  $tokenPointer = [IntPtr]::Zero
  $confirmPointer = [IntPtr]::Zero
  try {
    $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    $confirmPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmToken)
    $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
    $confirmation = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($confirmPointer)
    if ([string]::IsNullOrWhiteSpace($token) -or $token -ne $confirmation) {
      throw "The Cloudflare token entries did not match."
    }
    return $token
  } finally {
    if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
    if ($confirmPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmPointer) }
    $secureToken.Dispose()
    $confirmToken.Dispose()
  }
}

function Invoke-Lego([string]$Domain, [string]$Email, [string]$Command) {
  $token = (Get-Content -LiteralPath $cloudflareTokenPath -Raw).Trim()
  if ([string]::IsNullOrWhiteSpace($token)) { throw "The saved Cloudflare token file is empty." }
  $previousToken = $env:CF_DNS_API_TOKEN
  try {
    $env:CF_DNS_API_TOKEN = $token
    $arguments = @(
      "--path", (Join-Path $root "lego")
      "--email", $Email
      "--accept-tos"
      "--dns", "cloudflare"
      "--domains", $Domain
      $Command
    )
    if ($Command -eq "renew") { $arguments += @("--days", "30", "--no-random-sleep") }
    & $legoPath @arguments
    if ($LASTEXITCODE -ne 0) { throw "Certificate command failed (exit $LASTEXITCODE)." }
  } finally {
    $env:CF_DNS_API_TOKEN = $previousToken
    $token = $null
  }
}

function Choose-CertificateMode {
  if ($env:LUCIA_LEGACY_CERT_MODE) {
    $requested = $env:LUCIA_LEGACY_CERT_MODE.Trim().ToLowerInvariant()
    if ($requested -notin @("local", "domain")) { throw "LUCIA_LEGACY_CERT_MODE must be local or domain." }
    return $requested
  }
  if ($env:CI -eq "1" -or $env:LUCIA_LEGACY_NONINTERACTIVE -eq "1") {
    return "local"
  }

  Write-Host ""
  Write-Host "Choose the HTTPS certificate mode:"
  Write-Host "  1. Domain name + public certificate (recommended when you own a domain)"
  Write-Host "  2. Local certificate authority (no domain; client devices must trust it)"
  while ($true) {
    $choice = (Read-Host "Enter 1 or 2").Trim()
    if ($choice -eq "1") { return "domain" }
    if ($choice -eq "2") { return "local" }
    Write-Host "Enter 1 or 2."
  }
}

function Get-PrivateLanIPv4 {
  $candidates = @()
  $routes = @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
    Sort-Object RouteMetric, InterfaceMetric)
  foreach ($route in $routes) {
    $candidates += @(Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $route.InterfaceIndex `
      -AddressState Preferred -ErrorAction SilentlyContinue | Select-Object -ExpandProperty IPAddress)
  }
  if ($candidates.Count -eq 0) {
    $candidates = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty IPAddress)
  }
  foreach ($candidate in $candidates) {
    if ($candidate -match '^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$') {
      return $candidate
    }
  }
  return ""
}

function Select-PrivateLanIPv4 {
  $detected = Get-PrivateLanIPv4
  if ($env:CI -eq "1" -or $env:LUCIA_LEGACY_NONINTERACTIVE -eq "1") {
    return $detected
  }
  if ($detected) {
    Write-Host "Detected private LAN address: $detected"
    Write-Host "Reserve this address with the network administrator before clients rely on it."
  }
  while ($true) {
    $answer = (Read-Host "Private IPv4 address for direct HTTPS access [$detected]").Trim()
    $candidate = if ($answer) { $answer } else { $detected }
    if (-not $candidate) {
      Write-Host "Enter an IPv4 address assigned to this host on the facility LAN."
      continue
    }
    $isPrivate = $candidate -match '^(10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$'
    $isAssigned = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -eq $candidate }).Count -gt 0
    if ($isPrivate -and $isAssigned) { return $candidate }
    Write-Host "Choose a private IPv4 address currently assigned to this Windows host."
  }
}

function Write-CaddyConfiguration([string]$Mode, [string]$Domain, [string]$LanAddress) {
  $lines = @(
    "{"
    "    admin 127.0.0.1:2019"
    "    auto_https disable_redirects"
    "}"
    ""
  )
  if ($Mode -eq "local") {
    $localAddresses = if ($LanAddress) {
      "https://lucia.local, https://localhost, https://$LanAddress"
    } else {
      "https://lucia.local, https://localhost"
    }
    $lines += @(
      "$localAddresses {"
      "    tls internal"
      "    reverse_proxy 127.0.0.1:8080"
      "}"
    )
  } else {
    $certificate = (Join-Path (Join-Path $root "lego\certificates") "$Domain.crt").Replace("\", "/")
    $privateKey = (Join-Path (Join-Path $root "lego\certificates") "$Domain.key").Replace("\", "/")
    $lines += @(
      "https://$Domain {"
      "    tls `"$certificate`" `"$privateKey`""
      "    reverse_proxy 127.0.0.1:8080"
      "}"
    )
  }
  Set-Content -LiteralPath $caddyFile -Value $lines -Encoding ASCII
}

Ensure-Directory $root
Ensure-Directory $privateRoot
Ensure-Directory $toolRoot
Ensure-Directory $backupRoot
Ensure-Directory $logRoot
Ensure-Directory $caddyData
Ensure-Directory (Join-Path $root "public")
Protect-Path $root $true
Protect-Path $privateRoot $false $true
Protect-Path $toolRoot $false
# Encrypted backup archives are created by the service account and can retain
# protected file ACLs across reinstalls. SYSTEM and Administrators own recovery;
# do not try to grant the interactive installer identity on each existing file.
Protect-Path -Path $backupRoot -IncludeUsers $false -Recursive $true -IncludeCurrentUser $false
Protect-Path $caddyData $false $true
Protect-Path $logRoot $false $true
# Public LAN addresses and the public root certificate intentionally inherit
# normal read access. Only private host state, tools, logs, and backups need ACLs.

$configRoot = Join-Path $InstallRoot "config"
if (-not (Test-Path -LiteralPath $configRoot -PathType Container)) {
  New-Item -ItemType Directory -Path $configRoot -Force | Out-Null
}
Protect-Path $configRoot $false $true $true

$existingState = $null
if (Test-Path -LiteralPath $statePath -PathType Leaf) {
  $current = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
  $existingState = $current
  if ($env:CI -ne "1" -and $env:LUCIA_LEGACY_NONINTERACTIVE -ne "1") {
    $change = Read-Host "Current HTTPS mode is '$($current.mode)'. Type CHANGE to choose another mode, or press Enter to keep it"
    if ($change -cne "CHANGE") { return }
  } else {
    return
  }
}

$mode = Choose-CertificateMode
if ($existingState -and $existingState.mode -eq "local" -and $mode -ne "local") {
  $oldThumbprint = [string]$existingState.rootThumbprint
  if ($oldThumbprint -match "^[A-Fa-f0-9]{40}$") {
    Remove-Item -LiteralPath "Cert:\LocalMachine\Root\$oldThumbprint" -Force -ErrorAction SilentlyContinue
  }
  Remove-Item -LiteralPath (Join-Path $root "public\local-root-ca.crt") -Force -ErrorAction SilentlyContinue
}
$domain = ""
$email = ""
$lanAddress = ""
if ($mode -eq "domain") {
  $domain = (Read-Host "Enter the facility hostname (for example, app.example.com)").Trim().ToLowerInvariant()
  if ($domain -notmatch '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$') {
    throw "Enter one complete DNS hostname, without a scheme, path, wildcard, or port."
  }
  $email = (Read-Host "Enter an email for certificate expiry notices").Trim()
  if ($email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw "Enter a valid certificate account email address." }

  Ensure-Caddy
  Get-VerifiedReleaseAsset "go-acme/lego" "v4.26.0" `
    "lego_v4.26.0_windows_amd64.zip" "lego_4.26.0_checksums.txt" $legoPath
  $token = Read-CloudflareToken
  try {
    Set-Content -LiteralPath $cloudflareTokenPath -Value $token -Encoding ASCII
  } finally {
    $token = $null
  }
  Protect-Path $cloudflareTokenPath $false
  Invoke-Lego $domain $email "run"
  $certificatePath = Join-Path $root "lego\certificates\$domain.crt"
  $privateKeyPath = Join-Path $root "lego\certificates\$domain.key"
  if (-not (Test-Path -LiteralPath $certificatePath -PathType Leaf) -or
      -not (Test-Path -LiteralPath $privateKeyPath -PathType Leaf)) {
    throw "The ACME client did not create both certificate files."
  }
  Protect-Path (Join-Path $root "lego") $false $true
  Remove-Item -LiteralPath (Join-Path $root "public\local-root-ca.crt") -Force -ErrorAction SilentlyContinue
} else {
  $lanAddress = Select-PrivateLanIPv4
  if (-not $lanAddress) {
    throw "No private IPv4 address was detected. Connect the host to its private LAN and rerun setup."
  }
  Ensure-Caddy
  Remove-Item -LiteralPath $cloudflareTokenPath -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $root "lego") -Recurse -Force -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $renewTask -Confirm:$false -ErrorAction SilentlyContinue
}

Write-CaddyConfiguration $mode $domain $lanAddress
# Caddy can emit a harmless formatting warning on stderr. Windows PowerShell 5.1
# may turn native stderr into NativeCommandError while preference is Stop, so
# preserve explicit exit-code checks while suppressing that preference behavior.
$nativeErrorPreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
  $null = & $caddyPath fmt --overwrite $caddyFile 2>$null
  if ($LASTEXITCODE -ne 0) {
    throw "Caddy could not format the saved HTTPS configuration."
  }
  $validationOutput = & $caddyPath adapt --config $caddyFile --adapter caddyfile 2>&1
} finally {
  $ErrorActionPreference = $nativeErrorPreference
}
if ($LASTEXITCODE -ne 0) {
  throw "Caddy rejected the saved HTTPS configuration."
}
Set-Setting (Join-Path $configRoot ".env") "HOST" "127.0.0.1"
Set-Setting (Join-Path $configRoot ".env") "TRUST_PROXY" "loopback"
Set-Setting (Join-Path $configRoot ".env") "LUCIA_HOST_CERTIFICATE_MODE" $mode
Set-Content -LiteralPath (Join-Path $configRoot "host-certificate-mode.txt") -Value $mode -Encoding ASCII
Set-Content -LiteralPath (Join-Path $configRoot "caddy-path.txt") -Value $caddyPath -Encoding ASCII
$hostState = [ordered]@{
  mode = $mode
  domain = $domain
  lanAddress = $lanAddress
  email = $email
  url = if ($mode -eq "local") { "https://lucia.local" } else { "https://$domain" }
  addresses = if ($mode -eq "local") { @("https://lucia.local", "https://$lanAddress") } else { @("https://$domain") }
  certificatePath = if ($mode -eq "domain") { Join-Path $root "lego\certificates\$domain.crt" } else { "" }
  privateKeyPath = if ($mode -eq "domain") { Join-Path $root "lego\certificates\$domain.key" } else { "" }
}
Set-Content -LiteralPath $statePath -Value ($hostState | ConvertTo-Json) -Encoding UTF8
Protect-Path -Path $statePath -IncludeCurrentUser $true
$publicDirectory = Join-Path $root "public"
Set-Content -LiteralPath (Join-Path $publicDirectory "host-address.txt") -Value $hostState.url -Encoding ASCII
Set-Content -LiteralPath (Join-Path $publicDirectory "host-addresses.json") `
  -Value (ConvertTo-Json -InputObject @($hostState.addresses) -Compress) -Encoding ASCII
Set-Content -LiteralPath (Join-Path $publicDirectory "certificate-mode.txt") -Value $mode -Encoding ASCII
# Keep public host metadata readable by users without making it writable.
Protect-Path -Path (Join-Path $publicDirectory "host-address.txt") -IncludeUsers $true -IncludeCurrentUser $true
Protect-Path -Path (Join-Path $publicDirectory "host-addresses.json") -IncludeUsers $true -IncludeCurrentUser $true
Protect-Path -Path (Join-Path $publicDirectory "certificate-mode.txt") -IncludeUsers $true -IncludeCurrentUser $true

if ($mode -eq "domain") {
  if (-not (Test-Path -LiteralPath $renewScript -PathType Leaf)) {
    throw "The certificate renewal script was not installed."
  }
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$renewScript`" -InstallRoot `"$InstallRoot`""
  $trigger = New-ScheduledTaskTrigger -Daily -At 4:00AM
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  Register-ScheduledTask -TaskName $renewTask -Action $action -Trigger $trigger `
    -Principal $principal -Settings $settings -Force | Out-Null
}

Write-Host "HTTPS host settings saved. The API is restricted to loopback; Caddy is the only LAN entry point."
if ($mode -eq "local") {
  Write-Host "Local address: https://lucia.local"
  Write-Host "Direct LAN address: https://$lanAddress"
  Write-Host "After the host starts, copy the public root certificate from:"
  Write-Host "  $(Join-Path $root 'public\local-root-ca.crt')"
  Write-Host "Install it only on the facility devices that will use the app."
} else {
  Write-Host "Domain address: https://$domain"
  Write-Host "A scoped Cloudflare token is stored under restricted SYSTEM/Administrators permissions."
}
