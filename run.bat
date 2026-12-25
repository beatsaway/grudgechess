@echo off
setlocal
title GRUDGE - Chess with a chip on its shoulder
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js was not found on your PATH.
  echo   Install the current LTS build from https://nodejs.org and run this file again.
  echo.
  pause
  exit /b 1
)

echo.
echo   Starting GRUDGE. Your browser will open when Rook is ready.
echo   Keep this window open while you play. Press Ctrl+C to stop.
echo.

node server.mjs --open
set EXITCODE=%ERRORLEVEL%

echo.
if not "%EXITCODE%"=="0" (
  echo   GRUDGE stopped with exit code %EXITCODE%. See the message above.
) else (
  echo   GRUDGE stopped.
)
echo.
pause
exit /b %EXITCODE%
