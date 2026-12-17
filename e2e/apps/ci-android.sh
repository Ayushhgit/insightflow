#!/usr/bin/env bash
# Runs inside the emulator action: installs an app, plays the scenario, collects the device log.
# Usage: ci-android.sh <apk> <name>
set -uo pipefail
apk=$1
out=e2e/test-results/device-$2
mkdir -p "$out"
adb wait-for-device
# "Booted" comes long before the device is done starting: wait until it stays fairly idle, at most two minutes.
for _ in $(seq 24); do
  load=$(adb shell cat /proc/loadavg | cut -d. -f1)
  [ "${load:-99}" -lt 3 ] && break
  sleep 5
done
adb logcat -c || true
adb install -r -g "$apk" || exit 1
node e2e/apps/drive-android.mjs --shots "$out"
status=$?
adb logcat -d -v time > "$out/logcat.txt"
grep -E "InsightFlow|ReactNative|Capacitor/Console|chromium|E/AndroidRuntime|FATAL|DEBUG +\(" "$out/logcat.txt" | tail -80
exit $status
