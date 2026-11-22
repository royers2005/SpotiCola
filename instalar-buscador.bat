@echo off
setlocal
cd /d "%~dp0"
python -m venv .runtime\ytmusic-venv
if errorlevel 1 exit /b 1
.runtime\ytmusic-venv\Scripts\python.exe -m pip install -r requirements-ytmusic.txt
if errorlevel 1 exit /b 1
echo YouTube Music instalado. Reinicia SpotiCola.
