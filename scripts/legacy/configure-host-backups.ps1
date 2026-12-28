#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$root = Join-Path $env:ProgramData "LuciasLegacy"
$privateRoot = Join-Path $root "private"
$backupRoot = Join-Path $root "backups"
$logRoot = Join-Path $root "logs"
$passphrasePath = Join-Path $privateRoot "backup-passphrase.dpapi"
$backupScript = Join-Path $InstallRoot "run-host-backup.ps1"
$taskName = "LuciaLegacyDailyBackup"

function Ensure-Directory([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Container)) {
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
  }
}

function Protect-Path([string]$Path) {
  $isFile = Test-Path -LiteralPath $Path -PathType Leaf
  $permission = if ($isFile) { "F" } else { "(OI)(CI)F" }
  $rules = @("*S-1-5-18:$permission", "*S-1-5-32-544:$permission")
  $installerSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  if ($installerSid -and $installerSid -notin @("S-1-5-18", "S-1-5-32-544")) {
    $rules += "*${installerSid}:$permission"
  }
  $arguments = @($Path, "/inheritance:r", "/grant:r") + $rules
  if (-not $isFile) { $arguments += @("/T", "/C") }
  & icacls.exe @arguments 1>$null
  if ($LASTEXITCODE -ne 0) { throw "Could not restrict access to the encrypted backup configuration." }
}

function Convert-SecureStringToPlainText([Security.SecureString]$Value) {
  $pointer = [IntPtr]::Zero
  try {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    if ($pointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    $Value.Dispose()
  }
}

Ensure-Directory $root
Ensure-Directory $privateRoot
Ensure-Directory $backupRoot
Ensure-Directory $logRoot
Protect-Path $privateRoot
Protect-Path $backupRoot
Protect-Path $logRoot

if (-not (Test-Path -LiteralPath $passphrasePath -PathType Leaf)) {
  if ($env:CI -eq "1" -or $env:LUCIA_LEGACY_NONINTERACTIVE -eq "1") {
    $randomBytes = New-Object byte[] 32
    $random = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $random.GetBytes($randomBytes) } finally { $random.Dispose() }
    $passphrase = [Convert]::ToBase64String($randomBytes)
    [Array]::Clear($randomBytes, 0, $randomBytes.Length)
  } else {
    Write-Host ""
    Write-Host "Nightly database backups are encrypted. Keep this passphrase in a password manager off this computer."
    Write-Host "You will need it to restore backups on another computer."
    $first = Read-Host "Enter an encryption passphrase (at least 16 characters)" -AsSecureString
    $second = Read-Host "Re-enter the encryption passphrase" -AsSecureString
    $passphrase = Convert-SecureStringToPlainText $first
    $confirmation = Convert-SecureStringToPlainText $second
    if ($passphrase.Length -lt 16 -or $passphrase -cne $confirmation) {
      throw "The backup passphrases did not match or were shorter than 16 characters."
    }
    $confirmation = $null
  }

  Add-Type -AssemblyName System.Security
  $plainBytes = [Text.Encoding]::UTF8.GetBytes($passphrase)
  $protectedBytes = $null
  try {
    $protectedBytes = [Security.Cryptography.ProtectedData]::Protect(
      $plainBytes,
      $null,
      [Security.Cryptography.DataProtectionScope]::LocalMachine
    )
    Set-Content -LiteralPath $passphrasePath -Value ([Convert]::ToBase64String($protectedBytes)) -Encoding ASCII
  } finally {
    [Array]::Clear($plainBytes, 0, $plainBytes.Length)
    $passphrase = $null
    if ($protectedBytes) { [Array]::Clear($protectedBytes, 0, $protectedBytes.Length) }
  }
  Protect-Path $passphrasePath
  Write-Host "The passphrase is protected for SYSTEM tasks on this host. Keep your copy off this computer."
}

if (-not (Test-Path -LiteralPath $backupScript -PathType Leaf)) {
  throw "The nightly backup runner was not installed."
}
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$backupScript`" -InstallRoot `"$InstallRoot`""
$trigger = New-ScheduledTaskTrigger -Daily -At 2:00AM
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null
Write-Host "Nightly encrypted database backups are scheduled for 2:00 AM."
