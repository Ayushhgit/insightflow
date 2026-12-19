#!/usr/bin/env bash
# Runs the device tests on the emulator that is open, and keeps what they reported and every picture they caused.
# Usage: run.sh <folder for the results>, after ./gradlew -p device-tests assembleDebug assembleDebugAndroidTest
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$1
app=dev.insightflow.devicetests
mkdir -p "$out"
bash "$here/settle.sh"
adb install -r "$here/build/outputs/apk/debug/insightflow-device-tests-debug.apk" || exit 1
adb install -r "$here/build/outputs/apk/androidTest/debug/insightflow-device-tests-debug-androidTest.apk" || exit 1
adb shell settings put secure show_ime_with_hard_keyboard 1
# Some tests let the app crash. Where Android can do without telling the user in a dialog, it should.
adb shell settings put global hide_error_dialogs 1
adb logcat -c || true
adb shell am instrument -w $app.test/androidx.test.runner.AndroidJUnitRunner | tee "$out/tests.txt"
adb logcat -d -v time > "$out/logcat.txt"
if ! adb pull "/sdcard/Android/data/$app/files/pictures" "$out/pictures" > /dev/null 2>&1; then
  # Without a memory card the pictures are in the app's own folder, which only root may read.
  adb root > /dev/null
  sleep 3
  adb wait-for-device
  adb pull "/data/data/$app/files/pictures" "$out/pictures" > /dev/null
fi
grep -q "^OK (" "$out/tests.txt"
