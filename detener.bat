@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1" detener
if errorlevel 1 (
  pause
  exit /b 1
)
exit /b 0
