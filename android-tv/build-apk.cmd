@echo off
REM Compila el APK de SpotiCola Local con Docker (no requiere Android Studio).
REM Salida: public\app\spoticola-local.apk  (la firma se crea en android-tv\keystore\ si falta).
REM Opcional: build-apk.cmd http://192.168.0.10:3217   -> servidor por defecto dentro de la app
cd /d "%~dp0"
if not exist "..\public\app" mkdir "..\public\app"
docker image inspect spoticola-android-build >nul 2>&1 || docker build -f Dockerfile.build -t spoticola-android-build . || exit /b 1
docker run --rm -e DEFAULT_SERVER=%1 -v "%cd%":/project -v "%cd%\..\public\app":/out -v spoticola-gradle:/root/.gradle spoticola-android-build sh /project/build-inside.sh
