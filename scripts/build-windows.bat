@echo off
cd /d %~dp0..
where node >nul 2>nul || (echo Node.js install koro: https://nodejs.org & pause & exit /b)
call npm install
call npm test
call npm run dist:win
echo.
echo Done! dist folder-e MSRPlay zip pabe.
pause
