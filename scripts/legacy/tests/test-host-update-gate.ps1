#Requires -Version 5.1
# Checks the rules update-host.ps1 uses before it restarts the app. The updater
# runs when invoked, so only its function definitions are loaded here.
$ErrorActionPreference = "Stop"
$updater = Join-Path (Split-Path -Parent $PSScriptRoot) "update-host.ps1"
$ast = [System.Management.Automation.Language.Parser]::ParseFile($updater, [ref]$null, [ref]$null)
foreach ($definition in $ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true)) {
  . ([ScriptBlock]::Create($definition.Extent.Text))
}

function Assert($Condition, [string]$Message) { if (-not $Condition) { throw $Message } }

$root = Join-Path ([IO.Path]::GetTempPath()) ("lucia-gate-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $root | Out-Null
try {
  $state = Join-Path $root "run-state.json"
  Assert (-not (Test-RunRunning $state)) "A missing report (app not running) must not block."
  Set-Content -LiteralPath $state -Value '{"running":true}'
  Assert (Test-RunRunning $state) "A running run must block."
  Set-Content -LiteralPath $state -Value '{"running":null}'
  Assert (Test-RunRunning $state) "An unknown run state must block."
  Set-Content -LiteralPath $state -Value 'not json'
  Assert (Test-RunRunning $state) "An unreadable report must block."
  Set-Content -LiteralPath $state -Value '{"running":false}'
  Assert (-not (Test-RunRunning $state)) "No running run must not block."
  Set-Content -LiteralPath $state -Value '{"running":true}'
  (Get-Item -LiteralPath $state).LastWriteTime = (Get-Date).AddMinutes(-10)
  Assert (-not (Test-RunRunning $state)) "An old report must not block."

  $request = Join-Path $root "update-request.json"
  Assert ((Get-ApprovedSha $request) -eq "") "No request approves nothing."
  Set-Content -LiteralPath $request -Value '{"approvedSha":"abc"}'
  Assert ((Get-ApprovedSha $request) -eq "abc") "The approved version was not read."

  $pass = [pscustomobject]@{ id = 2; status = "completed"; conclusion = "success" }
  $fail = [pscustomobject]@{ id = 1; status = "completed"; conclusion = "failure" }
  $pending = [pscustomobject]@{ id = 3; status = "in_progress"; conclusion = $null }
  Assert (Test-ChecksPassed @($fail, $pass)) "The newest successful result must pass."
  Assert (-not (Test-ChecksPassed @($fail))) "A failed result must not pass."
  Assert (-not (Test-ChecksPassed @($pass, $pending))) "A pending newer result must not pass."
  Assert (-not (Test-ChecksPassed @())) "No result must not pass."
  Write-Output "Host update gate checks passed."
} finally {
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
