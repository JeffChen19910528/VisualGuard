#!/usr/bin/env bash
# Builds demo.apk with the Android SDK command line tools only (no Gradle). Needs ANDROID_HOME and a JDK.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?set ANDROID_HOME}"
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-* | sort -V | tail -1)/android.jar
rm -rf out && mkdir -p out/classes out/dex
"$tools/aapt2" link -o out/unsigned.apk --manifest AndroidManifest.xml -I "$platform"
javac -source 11 -target 11 -Xlint:-options -classpath "$platform" -d out/classes java/org/visualguard/demo/*.java
java -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 24 --lib "$platform" --output out/dex $(find out/classes -name '*.class')
(cd out/dex && jar uf ../unsigned.apk classes.dex)
"$tools/zipalign" -f 4 out/unsigned.apk out/aligned.apk
# A throwaway debug key, generated for this fixture build only.
keytool -genkeypair -keystore out/debug.jks -storepass android -keypass android -alias debug -keyalg RSA -validity 30 -dname "CN=VisualGuard Fixture" >/dev/null 2>&1
java -jar "$tools/lib/apksigner.jar" sign --ks out/debug.jks --ks-pass pass:android --out demo.apk out/aligned.apk
echo "built $(pwd)/demo.apk"
