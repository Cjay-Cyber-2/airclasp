#!/usr/bin/env bash
# Builds an empty Android app that answers to Freighter's link, so the test phone can open it.
set -euo pipefail
OUT=$1; WORK=$(mktemp -d)
TOOLS=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
PLATFORM=$(ls -d "$ANDROID_HOME"/platforms/android-[0-9]* | sort -V | tail -1)
cat > "$WORK/AndroidManifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.airclasp.standin">
  <application android:hasCode="false" android:label="Stand-in wallet">
    <activity android:name="android.app.Activity" android:exported="true" android:launchMode="singleTask">
      <intent-filter>
        <action android:name="android.intent.action.VIEW"/>
        <category android:name="android.intent.category.DEFAULT"/>
        <category android:name="android.intent.category.BROWSABLE"/>
        <data android:scheme="freighterwallet"/>
      </intent-filter>
    </activity>
  </application>
</manifest>
XML
"$TOOLS/aapt2" link -o "$WORK/raw.apk" --manifest "$WORK/AndroidManifest.xml" -I "$PLATFORM/android.jar" \
  --min-sdk-version 26 --target-sdk-version 34 --version-code 1 --version-name 1
"$TOOLS/zipalign" 4 "$WORK/raw.apk" "$WORK/aligned.apk"
keytool -genkeypair -keystore "$WORK/key" -storepass stand-in -alias test -keyalg RSA -dname CN=test 2>/dev/null
"$TOOLS/apksigner" sign --ks "$WORK/key" --ks-pass pass:stand-in --out "$OUT" "$WORK/aligned.apk"
