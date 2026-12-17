#!/bin/bash
# Builds the probe with swiftc, runs it on a fresh simulator and collects what it printed and drew.
set -euo pipefail
cd "$(dirname "$0")"
OUT="$1"
mkdir -p "$OUT" build/Probe.app
xcodebuild -version | tee "$OUT/xcode.txt"
xcrun simctl list devicetypes -j > "$OUT/devicetypes.json"
xcrun simctl list runtimes > "$OUT/runtimes.txt"
sqlite3 -csv "$(xcode-select -p)/Platforms/iPhoneOS.platform/usr/standalone/device_traits.db" "select ProductType, ProductDescription from Devices order by 1" > "$OUT/device_traits.csv" || true
SDK=(xcrun -sdk iphonesimulator)
"${SDK[@]}" clang -c -O1 -fobjc-arc -target arm64-apple-ios15.0-simulator probe.c -o build/probe.o
"${SDK[@]}" swiftc -parse-as-library -O -target arm64-apple-ios15.0-simulator -module-name Probe -import-objc-header probe.h Probe.swift Run.swift build/probe.o -o build/Probe.app/Probe
cp Info.plist build/Probe.app/
if [ -n "${3:-}" ]; then xcodebuild -downloadPlatform iOS -buildVersion "$3" 2>&1 | tail -3; xcrun simctl list runtimes; fi
read -r RUNTIME TYPE < <(xcrun simctl list runtimes -j | python3 -c '
import json, sys
best = None
for r in json.load(sys.stdin)["runtimes"]:
    if not r["isAvailable"] or ".iOS-%s-" % sys.argv[1] not in r["identifier"]: continue
    types = [t["identifier"] for t in r["supportedDeviceTypes"] if t["name"] in ("iPhone 17", "iPhone 16", "iPhone 15")]
    if types: best = max(best or (), (tuple(int(n) for n in r["version"].split(".")), r["identifier"], types[-1]))
print(best[1], best[2])' "$2")
echo "runtime $RUNTIME type $TYPE" | tee -a "$OUT/xcode.txt"
ID=$(xcrun simctl create probe "$TYPE" "$RUNTIME")
xcrun simctl boot "$ID"
xcrun simctl bootstatus "$ID" -b > /dev/null
xcrun simctl install "$ID" build/Probe.app
run() { (SIMCTL_CHILD_MODE=$1 xcrun simctl launch --console-pty "$ID" dev.insightflow.probe > "$OUT/$1.txt" 2>&1 & P=$!; for _ in $(seq 1 "$2"); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true); xcrun simctl terminate "$ID" dev.insightflow.probe 2>/dev/null || true; }
run url 240
run probe 60
DATA=$(xcrun simctl get_app_container "$ID" dev.insightflow.probe data)
cp -R "$DATA/Documents" "$OUT/documents"
xcrun simctl shutdown "$ID"; xcrun simctl delete "$ID"
