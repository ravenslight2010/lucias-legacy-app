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

Write-Host "PostgreSQL service selection accepts custom names and prefers exact version matches."
