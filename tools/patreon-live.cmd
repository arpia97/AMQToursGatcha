@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0patreon-live.ps1"
set "AMQ_EXIT=%ERRORLEVEL%"
pause
exit /b %AMQ_EXIT%
