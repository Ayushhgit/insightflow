#!/usr/bin/env bash
# Runs inside the emulator action: installs an app, plays the scenario, collects the device log.
# Usage: ci-android.sh <apk> <name>
set -uo pipefail
apk=$1
out=e2e/test-results/device-$2
mkdir -p "$out"
adb wait-for-device
adb logcat -c || true
adb install -r -g "$apk" || exit 1
node e2e/apps/drive-android.mjs --shots "$out"
status=$?
adb logcat -d -v time > "$out/logcat.txt"
grep -E "InsightFlow|ReactNativeJS|AndroidRuntime|FATAL" "$out/logcat.txt" | tail -60
exit $status
