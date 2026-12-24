@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto neednode
where npm.cmd >nul 2>&1 || goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto neednode
set "PORT=4318"
node launcher.mjs
if errorlevel 1 goto fail
start "" "http://127.0.0.1:4318/"
exit /b 0
:neednode
echo Please install Node.js 24 with npm and try again.
:fail
pause
exit /b 1
