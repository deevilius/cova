@echo off
rem COVA Studio: double-click to start it in its own window. Puts a "COVA Studio" shortcut on the desktop.
rem Arguments are passed on to "cova app", e.g. start-studio.cmd --no-window
setlocal
cd /d "%~dp0"
set "COVA_HOME=%~dp0"
set "COVA_HOME=%COVA_HOME:~0,-1%"
title COVA Studio

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Install Node.js 22 or 24 first, see docs\contributing\workstation-setup.md.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo First start: installing the npm packages. This takes a few minutes ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)

rem the shortcut is created when it is missing and corrected when the repository moved
powershell -NoProfile -ExecutionPolicy Bypass -Command "$target = Join-Path $env:COVA_HOME 'start-studio.cmd'; $link = Join-Path ([Environment]::GetFolderPath('Desktop')) 'COVA Studio.lnk'; $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link); if ($s.TargetPath -ne $target) { $s.TargetPath = $target; $s.WorkingDirectory = $env:COVA_HOME; $s.IconLocation = (Join-Path $env:COVA_HOME 'scripts\studio\cova.ico') + ',0'; $s.WindowStyle = 7; $s.Description = 'COVA Studio'; $s.Save(); Write-Host 'Shortcut on your desktop: COVA Studio' }" 2>nul

node packages\cli\bin\cova.js app %*
if errorlevel 1 pause
endlocal
