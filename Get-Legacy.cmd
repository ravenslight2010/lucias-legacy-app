@echo off
setlocal EnableExtensions
title Get Lucia Legacy App
echo Lucia Legacy App installer/updater
echo Source: main (latest)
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

echo Downloading latest source from main...
set "BOOTSTRAP=%TEMP%\legacy-bootstrap-%RANDOM%-%RANDOM%.ps1"
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/ravenslight2010/lucias-legacy-app/main/scripts/legacy/bootstrap-source.ps1' -OutFile '%BOOTSTRAP%' -UseBasicParsing"
if errorlevel 1 (
  echo Could not download the source bootstrapper. Check internet access and try again.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%BOOTSTRAP%" -InstallRoot "%ROOT%"
set "BOOTSTRAP_EC=%ERRORLEVEL%"
del "%BOOTSTRAP%" 2>nul
if not %BOOTSTRAP_EC%==0 (
  echo Download or extract failed. Check internet access and try again.
  pause
  exit /b %BOOTSTRAP_EC%
)

powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\setup.ps1" -RepoRoot "%SOURCE%" -InstallRoot "%ROOT%"
set "EC=%ERRORLEVEL%"
if %EC%==0 powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\commit-source-revision.ps1" -InstallRoot "%ROOT%"
if %EC%==0 if errorlevel 1 set "EC=1"
echo.
if %EC%==0 (echo %MODE% OK - app is starting) else (echo %MODE% FAILED - see %ROOT%\logs)
pause
exit /b %EC%
