@echo off
cd /d "%~dp0"
node scripts\stamp-version.js %*
echo.
pause
