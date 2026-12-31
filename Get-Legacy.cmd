@echo off
setlocal EnableExtensions
title Get Lucia Legacy App
echo Lucia Legacy App installer/updater
if defined LUCIA_LEGACY_ACCEPTANCE_SHA (
  echo Source: isolated acceptance revision
) else (
  echo Source: main (latest)
)
set "ROOT=C:\runcalc\legacy"
set "SOURCE=%ROOT%\source\main"

net session >nul 2>&1
if not %errorlevel%==0 (
  echo.
  echo This setup needs Administrator.
  echo A Windows prompt should appear. Click Yes.
  echo.
  echo Set UAC = CreateObject^("Shell.Application"^) > "%TEMP%\legacy-elevate.vbs"
  echo UAC.ShellExecute "%~f0", "%*", "", "runas", 1 >> "%TEMP%\legacy-elevate.vbs"
  cscript //nologo "%TEMP%\legacy-elevate.vbs"
  del "%TEMP%\legacy-elevate.vbs" 2>nul
  exit /b
)

mkdir "%ROOT%\logs" 2>nul
mkdir "%ROOT%\source" 2>nul
mkdir "%ROOT%\config" 2>nul

set "MODE=Installing"
if exist "%ROOT%\app\package.json" set "MODE=Updating"
echo %MODE% Lucia Legacy App...
echo Config and secrets are kept.

if defined LUCIA_LEGACY_ACCEPTANCE_SHA (
  echo Downloading isolated acceptance revision...
) else (
  echo Downloading installer for the latest main revision...
)
set "BOOTSTRAP=%TEMP%\legacy-bootstrap-%RANDOM%-%RANDOM%.ps1"
rem Resolve once so the bootstrapper and app archive come from the same commit.
powershell -NoProfile -ExecutionPolicy RemoteSigned -Command ^
  "$ErrorActionPreference='Stop';" ^
  "function DownloadBootstrap([string]$Uri,[string]$Path) { for ($attempt=1; $attempt -le 5; $attempt++) { try { Invoke-WebRequest -Uri $Uri -OutFile $Path -UseBasicParsing -TimeoutSec 30; return } catch { $status=0; if ($_.Exception.Response) { try { $status=[int]$_.Exception.Response.StatusCode } catch {} }; if ($attempt -ge 5 -or ($status -gt 0 -and $status -lt 500)) { throw }; Start-Sleep -Seconds ([int][Math]::Min(30,[Math]::Pow(2,$attempt))) } } };" ^
  "$repo='ravenslight2010/lucias-legacy-app';" ^
  "if ($env:CI -eq '1' -and $env:LEGACY_INSTALLER_REPOSITORY) { if ($env:LEGACY_INSTALLER_REPOSITORY -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$') { throw 'CI installer repository must be a valid owner/repository' }; $repo=$env:LEGACY_INSTALLER_REPOSITORY };" ^
  "$commit=''; $acceptance=$env:LUCIA_LEGACY_ACCEPTANCE_SHA;" ^
  "if ($acceptance) { if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_OS -ne 'Windows' -or $acceptance -notmatch '^[0-9a-fA-F]{40}$' -or '%ROOT%' -ne 'C:\runcalc\legacy') { throw 'Invalid isolated acceptance revision.' }; $commit=$acceptance.ToLowerInvariant() } elseif ($env:CI -eq '1' -and $env:LEGACY_INSTALLER_REF) { if ($env:LEGACY_INSTALLER_REF -notmatch '^[0-9a-fA-F]{40}$') { throw 'CI installer ref must be a full commit SHA' }; $commit=$env:LEGACY_INSTALLER_REF.ToLowerInvariant() } elseif ($env:LUCIA_LEGACY_UPDATE_MODE -eq '1' -and $env:LUCIA_LEGACY_UPDATE_SHA -match '^[0-9a-fA-F]{40}$') { $commit=$env:LUCIA_LEGACY_UPDATE_SHA.ToLowerInvariant() } else { $commit=(Invoke-RestMethod -Uri ('https://api.github.com/repos/'+$repo+'/commits/main') -Headers @{'User-Agent'='lucia-legacy-installer'}).sha };" ^
  "if ($commit -notmatch '^[0-9a-fA-F]{40}$') { throw 'GitHub returned an invalid source revision' };" ^
  "$uri='https://raw.githubusercontent.com/'+$repo+'/'+$commit+'/scripts/legacy/bootstrap-source.ps1';" ^
  "try { DownloadBootstrap $uri $env:BOOTSTRAP; & $env:BOOTSTRAP -InstallRoot '%ROOT%' -Repository $repo -Revision $commit } finally { Remove-Item -LiteralPath $env:BOOTSTRAP -Force -ErrorAction SilentlyContinue }"
if errorlevel 1 (
  echo Could not download the installer bootstrapper. Check internet access and try again.
  if /i not "%LUCIA_LEGACY_NONINTERACTIVE%"=="1" if not defined CI pause
  exit /b 1
)

set "UPDATE_MODE_ARGS="
if /i "%LUCIA_LEGACY_UPDATE_MODE%"=="1" set "UPDATE_MODE_ARGS=-UpdateMode"
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\setup.ps1" -RepoRoot "%SOURCE%" -InstallRoot "%ROOT%" %UPDATE_MODE_ARGS%
set "EC=%ERRORLEVEL%"
if %EC%==0 powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\commit-source-revision.ps1" -InstallRoot "%ROOT%"
if %EC%==0 if errorlevel 1 set "EC=1"
echo.
if %EC%==0 (echo %MODE% OK - app is starting) else (echo %MODE% FAILED - see %ROOT%\logs)
if /i not "%LUCIA_LEGACY_NONINTERACTIVE%"=="1" if not defined CI pause
exit /b %EC%
