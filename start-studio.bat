@echo off
title VIVEKVISUALS Local Portfolio Server
cd /d "%~dp0"
echo Starting VIVEKVISUALS Portfolio on http://localhost:5500/ ...
start "" "http://localhost:5500/"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 5500
pause
