@echo off
cd /d "%~dp0"
start "Mind Arena server" cmd /k npm start
timeout /t 2 >nul
start "" "http://localhost:3100/?mode=demo"
