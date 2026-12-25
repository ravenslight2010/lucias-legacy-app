@echo off
setlocal EnableExtensions
title Get Lucia Legacy App
echo Lucia Legacy App installer/updater
echo Source: main by default; CI may pin a revision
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

echo Downloading installer source...
rem CI ref and repository values are validated before use in URLs and file paths.
powershell -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$repo='ravenslight2010/lucias-legacy-app';" ^
  "if ($env:CI -eq '1' -and $env:LEGACY_INSTALLER_REPOSITORY) { if ($env:LEGACY_INSTALLER_REPOSITORY -notmatch '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$') { throw 'CI installer repository must be a valid owner/repository' }; $repo=$env:LEGACY_INSTALLER_REPOSITORY };" ^
  "$commit='';" ^
  "if ($env:CI -eq '1' -and $env:LEGACY_INSTALLER_REF) { if ($env:LEGACY_INSTALLER_REF -notmatch '^[0-9a-fA-F]{40}$') { throw 'CI installer ref must be a full commit SHA' }; $commit=$env:LEGACY_INSTALLER_REF.ToLowerInvariant() } else { $commit=(Invoke-RestMethod -Uri ('https://api.github.com/repos/'+$repo+'/commits/main') -Headers @{'User-Agent'='lucia-legacy-installer'}).sha };" ^
  "if ($commit -notmatch '^[0-9a-fA-F]{40}$') { throw 'GitHub returned an invalid commit SHA' };" ^
  "$repoName=($repo -split '/')[1];" ^
  "$archive=Join-Path $env:TEMP ('lucia-legacy-'+$commit+'.zip');" ^
  "$extract=Join-Path $env:TEMP ('lucia-legacy-'+[Guid]::NewGuid().ToString());" ^
  "Invoke-WebRequest -Uri ('https://codeload.github.com/'+$repo+'/zip/'+$commit) -OutFile $archive -UseBasicParsing;" ^
  "New-Item -ItemType Directory -Path $extract -Force | Out-Null;" ^
  "& tar.exe -xf $archive -C $extract;" ^
  "if ($LASTEXITCODE -ne 0) { throw 'Could not extract source archive' };" ^
  "$staged=Join-Path $extract ($repoName+'-'+$commit);" ^
  "if (-not (Test-Path -LiteralPath (Join-Path $staged 'package.json'))) { throw 'Downloaded source did not contain package.json' };" ^
  "$stagedTarget='%SOURCE%.new'; if (Test-Path -LiteralPath $stagedTarget) { Remove-Item -LiteralPath $stagedTarget -Recurse -Force }; Move-Item -LiteralPath $staged -Destination $stagedTarget;" ^
  "if (Test-Path -LiteralPath '%SOURCE%') { Remove-Item -LiteralPath '%SOURCE%' -Recurse -Force }; Move-Item -LiteralPath $stagedTarget -Destination '%SOURCE%';" ^
  "Set-Content -LiteralPath (Join-Path '%ROOT%' 'config\source-sha.pending.txt') -Value $commit -Encoding ASCII;" ^
  "Remove-Item -LiteralPath $archive,$extract -Recurse -Force -ErrorAction SilentlyContinue;"
if errorlevel 1 (
  echo Download or extract failed. Check internet access and try again.
  if not defined CI pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy RemoteSigned -File "%SOURCE%\scripts\legacy\setup.ps1" -RepoRoot "%SOURCE%" -InstallRoot "%ROOT%"
set "EC=%ERRORLEVEL%"
echo.
if %EC%==0 (echo %MODE% OK - app is starting) else (echo %MODE% FAILED - see %ROOT%\logs)
if %EC%==0 move /Y "%ROOT%\config\source-sha.pending.txt" "%ROOT%\config\source-sha.txt" >nul
if not defined CI pause
exit /b %EC%
