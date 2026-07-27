@echo off
setlocal
cd /d "%~dp0..\.."

where node >nul 2>nul || (
  echo Node.js 22 or newer is required. Install it from https://nodejs.org/ and run this again.
  pause
  exit /b 1
)

node -e "const major=Number(process.versions.node.split('.')[0]); if (major < 22) process.exit(1)" || (
  echo Node.js 22 or newer is required.
  node --version
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing complete dependencies...
  call npm ci
  if errorlevel 1 goto failed
)

if not exist dist\server\entry.mjs (
  echo Building the application...
  call npm run build
  if errorlevel 1 goto failed
)

set HOST=127.0.0.1
set PORT=4321
set BELLAEX_DATA_DIR=%LOCALAPPDATA%\BellaEx Quotation\data
set NODE_ENV=production

echo Starting BellaEx Quotation...
echo Open http://127.0.0.1:4321/admin in your browser.
call npm run preview -- --host 127.0.0.1 --port 4321
exit /b %errorlevel%

:failed
echo BellaEx Quotation could not start. Check the message above.
pause
exit /b 1
