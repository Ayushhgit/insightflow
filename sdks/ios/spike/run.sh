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
RUNTIME=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys; r=[x for x in json.load(sys.stdin)["runtimes"] if x["isAvailable"] and x["identifier"].split(".")[-1].startswith("iOS-"+sys.argv[1]+"-")]; r.sort(key=lambda x:[int(n) for n in x["version"].split(".")]); print(r[-1]["identifier"])' "$2")
TYPE=$(xcrun simctl list runtimes -j | python3 -c 'import json,sys; r={x["identifier"]:x for x in json.load(sys.stdin)["runtimes"]}[sys.argv[1]]; print([d["identifier"] for d in r["supportedDeviceTypes"] if "iPhone-1" in d["identifier"]][-1])' "$RUNTIME")
echo "runtime $RUNTIME type $TYPE" | tee -a "$OUT/xcode.txt"
ID=$(xcrun simctl create probe "$TYPE" "$RUNTIME")
xcrun simctl boot "$ID"
xcrun simctl bootstatus "$ID" -b > /dev/null
xcrun simctl install "$ID" build/Probe.app
run() { (SIMCTL_CHILD_MODE=$1 xcrun simctl launch --console-pty "$ID" dev.insightflow.probe > "$OUT/$1.txt" 2>&1 & P=$!; for _ in $(seq 1 "$2"); do kill -0 $P 2>/dev/null || break; sleep 1; done; kill $P 2>/dev/null || true); xcrun simctl terminate "$ID" dev.insightflow.probe 2>/dev/null || true; }
run probe 60
run trap 15
run fatal 15
run nil 15
run exception 15
xcrun simctl openurl "$ID" "ifprobe://product/1?utm_source=newsletter" || true
sleep 8
xcrun simctl io "$ID" screenshot "$OUT/after-openurl.png" || true
DATA=$(xcrun simctl get_app_container "$ID" dev.insightflow.probe data)
cp -R "$DATA/Documents" "$OUT/documents"
xcrun simctl shutdown "$ID"; xcrun simctl delete "$ID"
