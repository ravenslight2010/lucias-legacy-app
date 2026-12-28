@echo off
setlocal EnableExtensions
title Uninstall Lucia Legacy App
echo Lucia Legacy App uninstaller
set "ROOT=C:\runcalc\legacy"
net session >nul 2>&1
if not %errorlevel%==0 (
  echo This uninstall needs Administrator.
  echo Set UAC = CreateObject^("Shell.Application"^) > "%TEMP%\legacy-elevate.vbs"
  echo UAC.ShellExecute "%~f0", "%*", "", "runas", 1 >> "%TEMP%\legacy-elevate.vbs"
  cscript //nologo "%TEMP%\legacy-elevate.vbs"
  del "%TEMP%\legacy-elevate.vbs" 2>nul
  exit /b
)
echo This removes Lucia Legacy tasks, the tray shortcut, private-network firewall rules, certificates, and app files.
echo The uninstaller will ask separately whether to delete encrypted backups outside %ROOT%.
echo Node.js, pnpm, and PostgreSQL will be left installed.
set /p CONFIRM=Type YES to continue: 
if /I not "%CONFIRM%"=="YES" (echo Cancelled.& pause& exit /b 0)
echo Downloading the current uninstaller script...
set "SCRIPT=%TEMP%\legacy-uninstall.ps1"
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/ravenslight2010/lucias-legacy-app/main/scripts/legacy/uninstall.ps1' -OutFile '%SCRIPT%' -UseBasicParsing"
if errorlevel 1 (
  echo Could not download uninstall.ps1. Check internet access; no uninstall was attempted.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SCRIPT%" -InstallRoot "%ROOT%"
set "EC=%ERRORLEVEL%"
del "%SCRIPT%" 2>nul
if %EC%==0 (echo Uninstall OK) else (echo Uninstall finished with warnings - see output above)
pause
exit /b %EC%
