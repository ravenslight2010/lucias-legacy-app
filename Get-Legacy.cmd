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
  echo Downloading latest source from main...
)
set "BOOTSTRAP=%TEMP%\legacy-bootstrap-%RANDOM%-%RANDOM%.ps1"
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; function DownloadBootstrap([string]$Uri,[string]$Path) { for ($attempt=1; $attempt -le 5; $attempt++) { try { Invoke-WebRequest -Uri $Uri -OutFile $Path -UseBasicParsing -TimeoutSec 30; return } catch { $status=0; if ($_.Exception.Response) { try { $status=[int]$_.Exception.Response.StatusCode } catch {} }; if ($attempt -ge 5 -or ($status -gt 0 -and $status -lt 500)) { throw }; Start-Sleep -Seconds ([int][Math]::Min(30,[Math]::Pow(2,$attempt))) } } }; $sha=$env:LUCIA_LEGACY_ACCEPTANCE_SHA; if ($sha) { if ($sha -notmatch '^[0-9a-fA-F]{40}$') { throw 'Invalid acceptance revision.' }; $uri='https://raw.githubusercontent.com/ravenslight2010/lucias-legacy-app/'+$sha+'/scripts/legacy/bootstrap-source.ps1' } else { $uri='https://raw.githubusercontent.com/ravenslight2010/lucias-legacy-app/main/scripts/legacy/bootstrap-source.ps1' }; DownloadBootstrap $uri '%BOOTSTRAP%'"
if errorlevel 1 (
  echo Could not download the source bootstrapper. Check internet access and try again.
  if /i not "%LUCIA_LEGACY_NONINTERACTIVE%"=="1" pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%BOOTSTRAP%" -InstallRoot "%ROOT%"
set "BOOTSTRAP_EC=%ERRORLEVEL%"
del "%BOOTSTRAP%" 2>nul
if not %BOOTSTRAP_EC%==0 (
  echo Download or extract failed. Check internet access and try again.
  if /i not "%LUCIA_LEGACY_NONINTERACTIVE%"=="1" pause
  exit /b %BOOTSTRAP_EC%
)

set "UPDATE_MODE_ARGS="
if /i "%LUCIA_LEGACY_UPDATE_MODE%"=="1" set "UPDATE_MODE_ARGS=-UpdateMode"
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\setup.ps1" -RepoRoot "%SOURCE%" -InstallRoot "%ROOT%" %UPDATE_MODE_ARGS%
set "EC=%ERRORLEVEL%"
if %EC%==0 powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\commit-source-revision.ps1" -InstallRoot "%ROOT%"
if %EC%==0 if errorlevel 1 set "EC=1"
echo.
if %EC%==0 (echo %MODE% OK - app is starting) else (echo %MODE% FAILED - see %ROOT%\logs)
if /i not "%LUCIA_LEGACY_NONINTERACTIVE%"=="1" pause
exit /b %EC%
