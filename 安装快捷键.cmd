@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\cscript.exe" //nologo "%~dp0scripts\install-shortcut.wsf"
set "result=%errorlevel%"
if /i not "%~1"=="/quiet" pause
exit /b %result%
