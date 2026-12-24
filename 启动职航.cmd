@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto neednode
where npm.cmd >nul 2>&1 || goto neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto neednode
if not exist "node_modules\nodemailer\package.json" goto deps
if not exist "node_modules\playwright-core\package.json" goto deps
if not exist "node_modules\.bin\vite.cmd" goto deps
goto checkbuild
:deps
  echo Installing dependencies. Please keep this window open...
  call npm.cmd ci --include=dev --no-audit --no-fund
  if errorlevel 1 goto fail
  goto build
:checkbuild
if exist "dist\index.html" goto launch
:build
  call npm.cmd run build
  if errorlevel 1 goto fail
:launch
node launcher.mjs
if errorlevel 1 goto fail
start "" "http://127.0.0.1:4318/"
exit /b 0
:neednode
echo Please install Node.js 24 with npm and try again.
:fail
pause
exit /b 1
