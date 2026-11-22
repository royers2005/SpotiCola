#!/bin/sh
# Se ejecuta dentro del contenedor Docker (ver build-apk.cmd).
set -e
cd /project
if [ ! -f keystore/keystore.properties ]; then
  echo "Creando firma del APK (keystore/)... guardala: hace falta para publicar actualizaciones."
  mkdir -p keystore
  PASS=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')
  keytool -genkeypair -noprompt -keystore keystore/spoticola.jks -alias spoticola -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" -dname "CN=SpotiCola Local, O=SpotiCola, C=AR"
  printf 'storeFile=spoticola.jks\nstorePassword=%s\nkeyAlias=spoticola\nkeyPassword=%s\n' "$PASS" "$PASS" > keystore/keystore.properties
fi

# Cada compilación es una versión nueva: las TVs y tótems la detectan y se actualizan solos.
CODE=$(( $(sed -n 's/^versionCode=//p' version.properties | tr -d '\r') + 1 ))
NAME="1.0.$CODE"
printf 'versionCode=%s\n' "$CODE" > version.properties

gradle --no-daemon -q assembleRelease -PappVersionCode=$CODE -PappVersionName=$NAME ${DEFAULT_SERVER:+-PdefaultServer=$DEFAULT_SERVER}
mkdir -p /out
cp app/build/outputs/apk/release/app-release.apk /out/spoticola-local.apk
printf '{"versionCode":%s,"versionName":"%s","builtAt":"%s"}\n' "$CODE" "$NAME" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > /out/version.json
echo "APK listo: public/app/spoticola-local.apk (version $NAME)"
