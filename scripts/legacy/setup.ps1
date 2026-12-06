#Requires -Version 5.1
param(
  [string]$RepoRoot,
  [string]$InstallRoot = "C:\runcalc\legacy"
)
$ErrorActionPreference = "Stop"
$NodeVersion = "24.22.3"
$LogDir = Join-Path $InstallRoot "logs"
$EnvFile = Join-Path $InstallRoot "config\.env"
$ApiPort = 8080
$WebPort = 5173

function Ensure-Dir([string]$Path) {
  if (-not (Test-Path $Path)) { New-Item -ItemType Directory -Path $Path -Force | Out-Null }
}
Ensure-Dir $LogDir
Ensure-Dir (Join-Path $InstallRoot "config")
Ensure-Dir (Join-Path $InstallRoot "app")

function Log([string]$Message) {
  $line = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $Message
  Add-Content -LiteralPath (Join-Path $LogDir "setup.log") -Value $line
  Write-Host $line
}
function Step([string]$Message) { Write-Host ""; Log "==> $Message" }
function Info([string]$Message) { Log "    $Message" }
function Fail([string]$Message) { Log "FAIL: $Message"; throw $Message }
function HasCmd([string]$Name) { return [bool](Get-Command $Name -ErrorAction SilentlyContinue) }
function Progress([string]$Activity, [int]$Percent, [string]$Status = "", [string]$Current = "") {
  $params = @{ Activity = $Activity; PercentComplete = $Percent }
  if ($Status) { $params.Status = $Status }
  if ($Current) { $params.CurrentOperation = $Current }
  Write-Progress @params
}
function Progress-Done([string]$Activity) { Write-Progress -Activity $Activity -Completed }

function Refresh-Path {
  $machine = [Environment]::GetEnvironmentVariable("Path", "Machine")
  $user = [Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$machine;$user;$env:ProgramFiles\nodejs"
}

function Ensure-Node {
  Step "Node.js $NodeVersion"
  Refresh-Path
  $node = Get-Command node -ErrorAction SilentlyContinue
  if ($node) {
    $ver = (& node -v).TrimStart("v")
    if ($ver -like "24.*") { Info "Using Node $ver"; return }
  }
  $msi = Join-Path $env:TEMP "node-v$NodeVersion-x64.msi"
  Invoke-WebRequest "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-x64.msi" -OutFile $msi -UseBasicParsing
  $p = Start-Process msiexec.exe -ArgumentList @("/i", "`"$msi`"", "/qn", "/norestart") -Wait -PassThru
  if ($p.ExitCode -ne 0) { Fail "Node MSI exited $($p.ExitCode)" }
  Refresh-Path
  Info "Installed Node $NodeVersion"
}

function Ensure-Pnpm {
  Step "pnpm"
  Refresh-Path
  if (HasCmd "pnpm") { Info "pnpm already present"; return }
  & corepack enable
  & corepack prepare pnpm@12.21.0 --activate
  Refresh-Path
  if (-not (HasCmd "pnpm")) { Fail "pnpm not available after corepack" }
  Info "pnpm ready"
}

function Ensure-Postgres {
  Step "PostgreSQL"
  $ids = @("PostgreSQL.PostgreSQL.17", "PostgreSQL.PostgreSQL.16")
  $bin = $null
  foreach ($root in @("C:\Program Files\PostgreSQL")) {
    if (Test-Path $root) {
      $bin = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
        ForEach-Object { Join-Path $_.FullName "bin" } |
        Where-Object { Test-Path (Join-Path $_ "psql.exe") } |
        Select-Object -First 1
      if ($bin) { break }
    }
  }
  if (-not $bin) {
    foreach ($id in $ids) {
      Info "Trying winget --id $id --source winget"
      & winget install --id $id --exact --source winget --accept-package-agreements --accept-source-agreements --silent --disable-interactivity
      if ($LASTEXITCODE -eq 0) { break }
    }
    Start-Sleep -Seconds 3
    foreach ($root in @("C:\Program Files\PostgreSQL")) {
      if (Test-Path $root) {
        $bin = Get-ChildItem $root -Directory -ErrorAction SilentlyContinue |
          ForEach-Object { Join-Path $_.FullName "bin" } |
          Where-Object { Test-Path (Join-Path $_ "psql.exe") } |
          Select-Object -First 1
        if ($bin) { break }
      }
    }
  }
  if (-not $bin) { Fail "PostgreSQL bin directory not found after install" }
  Info "Using PostgreSQL at $bin"
  $env:Path = "$bin;$env:Path"
  $pwFile = Join-Path $InstallRoot "config\postgres-password.txt"
  if (-not (Test-Path $pwFile)) {
    $pw = -join ((48..57 + 65..90 + 97..122) | Get-Random -Count 24 | ForEach-Object { [char]$_ })
    Set-Content -LiteralPath $pwFile -Value $pw -Encoding ASCII
    Info "Generated local postgres password"
  } else {
    $pw = (Get-Content $pwFile -Raw).Trim()
  }
  $env:PGPASSWORD = "postgres"
  & psql -U postgres -h 127.0.0.1 -c "SELECT 1" 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { $env:PGPASSWORD = $pw }
  & psql -U postgres -h 127.0.0.1 -c "DO `$`$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'legacy') THEN CREATE ROLE legacy LOGIN PASSWORD '$pw'; END IF; END `$`$;" 2>$null
  & psql -U postgres -h 127.0.0.1 -c "SELECT 1 FROM pg_database WHERE datname = 'legacy'" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    & psql -U postgres -h 127.0.0.1 -c "CREATE DATABASE legacy OWNER legacy;"
  }
  Info "Database legacy / role legacy ensured"
  @"
DATABASE_URL=postgres://legacy:${pw}@127.0.0.1:5432/legacy
PORT=$ApiPort
NODE_ENV=production
"@ | Set-Content -LiteralPath $EnvFile -Encoding ASCII
  Info "Wrote $EnvFile"
}

function Install-App {
  Step "Application payload"
  $appDest = Join-Path $InstallRoot "app"
  if (Test-Path $appDest) { Remove-Item $appDest -Recurse -Force }
  Copy-Item -LiteralPath $RepoRoot -Destination $appDest -Recurse -Force
  Info "Payload copied to $appDest"
  Push-Location $appDest
  try {
    & pnpm install --frozen-lockfile
    if ($LASTEXITCODE -ne 0) { & pnpm install }
    & pnpm run build
    if ($LASTEXITCODE -ne 0) { Fail "Build failed" }
    Info "Dependencies installed and build completed"
  } finally { Pop-Location }
}

function Install-Launchers {
  Step "Launchers"
  foreach ($name in @("open-app.ps1", "run.ps1", "start-legacy.ps1")) {
    $src = Join-Path $RepoRoot "scripts\legacy\$name"
    if (Test-Path $src) { Copy-Item $src (Join-Path $InstallRoot $name) -Force }
  }
  Info "Launchers installed"
}

function New-AppShortcuts {
  Step "Shortcuts"
  $shell = New-Object -ComObject WScript.Shell
  $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $run = Join-Path $InstallRoot "run.ps1"
  $args = "-NoProfile -ExecutionPolicy RemoteSigned -File `"$run`""
  $locations = @(
    (Join-Path ([Environment]::GetFolderPath("CommonDesktopDirectory")) "Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("CommonStartMenu")) "Programs\Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "Lucia Legacy.lnk"),
    (Join-Path ([Environment]::GetFolderPath("StartMenu")) "Programs\Lucia Legacy.lnk")
  )
  foreach ($linkPath in $locations) {
    $dir = Split-Path $linkPath -Parent
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $shortcut = $shell.CreateShortcut($linkPath)
    $shortcut.TargetPath = $ps
    $shortcut.Arguments = $args
    $shortcut.WorkingDirectory = $InstallRoot
    $shortcut.Description = "Lucia Legacy App"
    $shortcut.Save()
    Info "Created $linkPath"
  }
}

function Register-StartupTask {
  Step "System startup task"
  $startScript = Join-Path $InstallRoot "start-legacy.ps1"
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startScript`""
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName "LuciaLegacyApp" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Info "Registered LuciaLegacyApp scheduled task (AtStartup, SYSTEM)"
}

function Open-Firewall {
  Step "Firewall"
  foreach ($port in @($ApiPort, $WebPort)) {
    $name = "Lucia Legacy App $port"
    if (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue) { Info "Rule $name exists"; continue }
    try {
      New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -ErrorAction Stop | Out-Null
      Info "Opened inbound TCP $port"
    } catch { Info "Could not open $port" }
  }
}

function Show-LanUrl {
  Step "Network address"
  $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
    Select-Object -ExpandProperty IPAddress
  $urlFile = Join-Path $InstallRoot "LAN-URL.txt"
  $lines = @("Lucia Legacy App:")
  $lines += "  Local:  http://localhost:$WebPort"
  foreach ($ip in $ips) { $lines += "  LAN:    http://${ip}:$WebPort"; Info "LAN URL: http://${ip}:$WebPort" }
  Set-Content -LiteralPath $urlFile -Value ($lines -join "`r`n") -Encoding UTF8
  Info "Wrote $urlFile"
}

function Verify {
  Step "Verification"
  Refresh-Path
  if (-not (HasCmd "node")) { Fail "Node missing" }
  if (-not (HasCmd "pnpm")) { Fail "pnpm missing" }
  if (-not (Test-Path $EnvFile)) { Fail ".env missing" }
  if (-not (Test-Path (Join-Path $InstallRoot "app\package.json"))) { Fail "app payload missing" }
  $task = Get-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction SilentlyContinue
  if (-not $task) { Fail "Startup task missing" }
  Info "Node, pnpm, config, payload, and startup task verified"
}

if (-not $RepoRoot) { $RepoRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\..")) }
$RepoRoot = [IO.Path]::GetFullPath($RepoRoot)
if (-not (Test-Path (Join-Path $RepoRoot "package.json"))) { Fail "Invalid source at $RepoRoot" }

Progress "Legacy Setup" 5 "Step 1 of 6" "Node.js"
Ensure-Node
Progress "Legacy Setup" 20 "Step 2 of 6" "pnpm"
Ensure-Pnpm
Progress "Legacy Setup" 35 "Step 3 of 6" "PostgreSQL"
Ensure-Postgres
Progress "Legacy Setup" 55 "Step 4 of 6" "Application"
Install-App
Progress "Legacy Setup" 80 "Step 5 of 6" "Startup task"
Install-Launchers
New-AppShortcuts
Register-StartupTask
Progress "Legacy Setup" 95 "Step 6 of 6" "Verification"
Verify
Open-Firewall
Show-LanUrl
try { Start-ScheduledTask -TaskName "LuciaLegacyApp" -ErrorAction Stop; Info "Started LuciaLegacyApp task" } catch { Info "Could not start task" }
$run = Join-Path $InstallRoot "run.ps1"
if (Test-Path $run) { Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$run`""; Info "Launched run.ps1" }
Progress-Done "Legacy Setup"
Info "Setup complete. The app is starting and will also start at system boot."
