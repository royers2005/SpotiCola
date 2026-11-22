@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1" iniciar
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "http://127.0.0.1:3217/app"
exit /b 0
