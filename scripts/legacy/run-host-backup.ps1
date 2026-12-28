#Requires -Version 5.1
param([string]$InstallRoot = "C:\runcalc\legacy")
$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$root = Join-Path $env:ProgramData "LuciasLegacy"
$backupRoot = Join-Path $root "backups"
$privateRoot = Join-Path $root "private"
$logPath = Join-Path $root "logs\database-backup.log"
$passphrasePath = Join-Path $privateRoot "backup-passphrase.dpapi"
$temporaryPassphrasePath = Join-Path $privateRoot ("backup-passphrase-" + [Guid]::NewGuid().ToString("N") + ".txt")
$appRoot = Join-Path $InstallRoot "app"
$backupTool = Join-Path $appRoot "scripts\src\postgres-backup.mjs"
$node = Join-Path $env:ProgramFiles "nodejs\node.exe"
$envFile = Join-Path $InstallRoot "config\.env"

function Write-Status([string]$Message) {
  Add-Content -LiteralPath $logPath -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

function Protect-TemporaryFile([string]$Path) {
  & icacls.exe $Path /inheritance:r /grant:r `
    "*S-1-5-18:F" "*S-1-5-32-544:F" 1>$null
  if ($LASTEXITCODE -ne 0) { throw "Could not restrict the temporary backup credential file." }
}

try {
  if (-not (Test-Path -LiteralPath $envFile -PathType Leaf) -or
      -not (Test-Path -LiteralPath $backupTool -PathType Leaf) -or
      -not (Test-Path -LiteralPath $passphrasePath -PathType Leaf)) {
    throw "A required backup configuration file is missing."
  }
  if (-not (Test-Path -LiteralPath $node -PathType Leaf)) {
    $nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $nodeCommand) { throw "Node.js is not available to the scheduled backup task." }
    $node = $nodeCommand.Source
  }

  Get-Content -LiteralPath $envFile | ForEach-Object {
    if ($_ -match '^\s*([^#=]+)=(.*)$') {
      [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim(), "Process")
    }
  }
  if (-not $env:DATABASE_URL) { throw "The database URL is missing from the protected app configuration." }
  $serviceNamePath = Join-Path $InstallRoot "config\postgres-service-name.txt"
  if (Test-Path -LiteralPath $serviceNamePath -PathType Leaf) {
    $serviceName = (Get-Content -LiteralPath $serviceNamePath -Raw).Trim()
    if ($serviceName -notmatch '^[A-Za-z0-9_.-]+$') { throw "The saved PostgreSQL service name is invalid." }
    $serviceInfo = Get-CimInstance -ClassName Win32_Service -Filter "Name='$serviceName'" -ErrorAction Stop
    $binMatch = [regex]::Match([string]$serviceInfo.PathName, '(?i)"?(.+\\bin)\\pg_ctl\.exe"?')
    if ($binMatch.Success) {
      $postgresBin = $binMatch.Groups[1].Value
      foreach ($tool in @("pg_dump.exe", "pg_restore.exe", "psql.exe", "pg_config.exe")) {
        if (-not (Test-Path -LiteralPath (Join-Path $postgresBin $tool) -PathType Leaf)) {
          throw "The configured PostgreSQL installation is missing $tool."
        }
      }
      $env:Path = "$postgresBin;$env:Path"
    } else {
      throw "Could not locate the PostgreSQL binaries for the configured service."
    }
  } else {
    throw "The configured PostgreSQL service name is missing."
  }

  Add-Type -AssemblyName System.Security
  $protectedText = (Get-Content -LiteralPath $passphrasePath -Raw).Trim()
  $protectedBytes = [Convert]::FromBase64String($protectedText)
  $plainBytes = [Security.Cryptography.ProtectedData]::Unprotect(
    $protectedBytes,
    $null,
    [Security.Cryptography.DataProtectionScope]::LocalMachine
  )
  try {
    $passphrase = [Text.Encoding]::UTF8.GetString($plainBytes)
    [IO.File]::WriteAllText(
      $temporaryPassphrasePath,
      $passphrase,
      (New-Object System.Text.UTF8Encoding($false))
    )
    Protect-TemporaryFile $temporaryPassphrasePath
  } finally {
    [Array]::Clear($protectedBytes, 0, $protectedBytes.Length)
    [Array]::Clear($plainBytes, 0, $plainBytes.Length)
    $passphrase = $null
  }
  $env:BACKUP_ENCRYPTION_PASSPHRASE_FILE = $temporaryPassphrasePath

  $stamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd'T'HHmmss'Z'")
  $archive = Join-Path $backupRoot "lucia-$stamp.pgdump.enc"
  $outputLog = Join-Path $root "logs\database-backup-output.log"
  Write-Status "Encrypted database backup started."
  & $node $backupTool "backup" "--output" $archive *> $outputLog
  if ($LASTEXITCODE -ne 0) { throw "The encrypted database backup failed (exit $LASTEXITCODE)." }
  if (-not (Test-Path -LiteralPath $archive -PathType Leaf)) {
    throw "The backup tool reported success without creating an archive."
  }

  $retentionDeadline = (Get-Date).AddDays(-30)
  Get-ChildItem -LiteralPath $backupRoot -File -Filter "lucia-*.pgdump.enc" |
    Where-Object { $_.LastWriteTime -lt $retentionDeadline } |
    ForEach-Object {
      Remove-Item -LiteralPath $_.FullName -Force
      Remove-Item -LiteralPath ($_.FullName + ".meta.json") -Force -ErrorAction SilentlyContinue
    }
  Write-Status "Encrypted database backup completed; 30-day retention was applied."
} catch {
  Write-Status ("FAIL: " + $_.Exception.Message)
  exit 1
} finally {
  Remove-Item -LiteralPath $temporaryPassphrasePath -Force -ErrorAction SilentlyContinue
  Remove-Item Env:BACKUP_ENCRYPTION_PASSPHRASE_FILE -ErrorAction SilentlyContinue
}
