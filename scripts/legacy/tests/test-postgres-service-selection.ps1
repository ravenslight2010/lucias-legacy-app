#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$setupPath = Join-Path $PSScriptRoot "..\setup.ps1"
$source = [System.IO.File]::ReadAllText($setupPath)
$tokens = $null
$parseErrors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseInput(
  $source,
  [ref]$tokens,
  [ref]$parseErrors
)
if ($parseErrors -and $parseErrors.Count -gt 0) {
  throw "setup.ps1 did not parse: $($parseErrors[0])"
}

$selectorAst = $ast.Find({
  param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq "Select-PostgresServiceConfig"
}, $true)
if (-not $selectorAst) {
  throw "Select-PostgresServiceConfig was not found in setup.ps1"
}
. ([scriptblock]::Create($selectorAst.Extent.Text))

$pgCtlPath = "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe"
$customService = [pscustomobject]@{
  Name = "postgresql-legacy"
  PathName = "`"$pgCtlPath`" runservice"
}
$otherVersion = [pscustomobject]@{
  Name = "postgresql-x64-16"
  PathName = "`"C:\Program Files\PostgreSQL\16\bin\pg_ctl.exe`" runservice"
}

$selected = Select-PostgresServiceConfig `
  -ServiceConfigs @($otherVersion, $customService) `
  -PgCtlPath $pgCtlPath `
  -ExpectedServiceName "postgresql-x64-17"
if ($selected.Name -ne "postgresql-legacy") {
  throw "Expected the matching non-derived service name, got '$($selected.Name)'"
}

$expectedService = [pscustomobject]@{
  Name = "postgresql-x64-17"
  PathName = "`"$pgCtlPath`" runservice"
}
$preferred = Select-PostgresServiceConfig `
  -ServiceConfigs @($customService, $expectedService) `
  -PgCtlPath $pgCtlPath `
  -ExpectedServiceName "postgresql-x64-17"
if ($preferred.Name -ne "postgresql-x64-17") {
  throw "Expected the version-matched service to be preferred"
}

$saveAst = $ast.Find({
  param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq "Save-PostgresServiceName"
}, $true)
if (-not $saveAst) {
  throw "Save-PostgresServiceName was not found in setup.ps1"
}
. ([scriptblock]::Create($saveAst.Extent.Text))
function Info([string]$Message) {}

$installRoot = Join-Path ([IO.Path]::GetTempPath()) ("lucia-postgres-" + [guid]::NewGuid().ToString("N"))
$configDir = Join-Path $installRoot "config"
New-Item -ItemType Directory -Path $configDir -Force | Out-Null
try {
  $InstallRoot = $installRoot
  Save-PostgresServiceName "postgresql-legacy"
  $savedName = (Get-Content (Join-Path $configDir "postgres-service-name.txt") -Raw).Trim()
  if ($savedName -ne "postgresql-legacy") {
    throw "Expected the selected custom PostgreSQL service name to be persisted"
  }
} finally {
  Remove-Item -LiteralPath $installRoot -Recurse -Force -ErrorAction SilentlyContinue
}

$startPath = Join-Path $PSScriptRoot "..\start-legacy.ps1"
$startSource = [System.IO.File]::ReadAllText($startPath)
$startTokens = $null
$startErrors = $null
$startAst = [System.Management.Automation.Language.Parser]::ParseInput(
  $startSource,
  [ref]$startTokens,
  [ref]$startErrors
)
if ($startErrors -and $startErrors.Count -gt 0) {
  throw "start-legacy.ps1 did not parse: $($startErrors[0])"
}
$startupServiceAst = $startAst.Find({
  param($node)
  $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and
    $node.Name -eq "Get-ConfiguredPostgresService"
}, $true)
if (-not $startupServiceAst) {
  throw "Get-ConfiguredPostgresService was not found in start-legacy.ps1"
}
. ([scriptblock]::Create($startupServiceAst.Extent.Text))
$script:requestedServiceNames = @()
function Get-Service {
  [CmdletBinding()]
  param([string]$Name)
  $script:requestedServiceNames += $Name
  return [pscustomobject]@{ Name = $Name; Status = "Stopped" }
}
$serviceNamePath = Join-Path ([IO.Path]::GetTempPath()) ("lucia-service-" + [guid]::NewGuid().ToString("N"))
try {
  Set-Content -LiteralPath $serviceNamePath -Value "postgresql-legacy" -Encoding ASCII
  $service = Get-ConfiguredPostgresService $serviceNamePath
  if ($service.Name -ne "postgresql-legacy") {
    throw "Startup did not select the persisted custom PostgreSQL service"
  }
  if ($script:requestedServiceNames.Count -ne 1 -or $script:requestedServiceNames[0] -ne "postgresql-legacy") {
    throw "Startup must query only the exact persisted service name"
  }
} finally {
  Remove-Item -LiteralPath $serviceNamePath -Force -ErrorAction SilentlyContinue
}

Write-Host "PostgreSQL service selection, persistence, and exact-name startup passed."
