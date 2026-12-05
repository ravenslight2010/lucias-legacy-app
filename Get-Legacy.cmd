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

set "MODE=Installing"
if exist "%ROOT%\app\package.json" set "MODE=Updating"
echo %MODE% Lucia Legacy App...
echo Config and secrets are kept.

echo Downloading latest source from main...
powershell -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$archive=Join-Path $env:TEMP 'legacy-main.zip';" ^
  "Invoke-WebRequest -Uri 'https://codeload.github.com/ravenslight2010/lucias-legacy-app/zip/refs/heads/main' -OutFile $archive -UseBasicParsing;" ^
  "if (Test-Path -LiteralPath '%SOURCE%') { Remove-Item -LiteralPath '%SOURCE%' -Recurse -Force };" ^
  "$extract=Join-Path $env:TEMP ([Guid]::NewGuid().ToString());" ^
  "Expand-Archive -LiteralPath $archive -DestinationPath $extract;" ^
  "Move-Item -LiteralPath (Join-Path $extract 'lucias-legacy-app-main') -Destination '%SOURCE%';"
if errorlevel 1 (
  echo Download failed. Check internet access and try again.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\setup.ps1" -RepoRoot "%SOURCE%" -InstallRoot "%ROOT%"
set "EC=%ERRORLEVEL%"
echo.
if %EC%==0 (echo %MODE% OK - app is starting) else (echo %MODE% FAILED - see %ROOT%\logs)
pause
exit /b %EC%
