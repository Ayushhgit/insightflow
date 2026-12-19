#!/bin/bash
# Starts an iPhone simulator in the background and prints its id. The first start takes minutes: do this before a long build.
# Usage: boot-simulator.sh [iOS version, such as 18]
set -euo pipefail
id=$(xcrun simctl list devices available --json | python3 -c '
import json, sys
wanted = sys.argv[1]
found = []
for runtime, devices in json.load(sys.stdin)["devices"].items():
    version = runtime.split("iOS-")[-1].replace("-", ".") if "iOS-" in runtime else ""
    if not version or (wanted and version.split(".")[0] != wanted): continue
    for device in devices:
        if device["name"] in ("iPhone 17", "iPhone 16", "iPhone 15"):
            found.append(([int(part) for part in version.split(".")], device["name"], device["udid"]))
print(max(found)[2])
' "${1:-}")
nohup xcrun simctl bootstatus "$id" -b > /dev/null 2>&1 &
echo "$id"
