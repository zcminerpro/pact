@echo off
title PACT local
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening nodejs.org - install the LTS version, then run this file again.
  start https://nodejs.org/en/download
  pause
  exit /b
)
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8788 " ^| findstr LISTENING') do taskkill /pid %%a /f >nul 2>nul
echo PACT is running at http://127.0.0.1:8788
echo Keep this window open. Close it to stop PACT.
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8788"
node test\server.mjs 8788
pause
