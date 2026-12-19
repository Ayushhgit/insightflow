#!/usr/bin/env bash
# Boots an iPhone simulator, installs the app, plays the scenario (e2e/apps/README.md) with Maestro from the outside, and
# collects screenshots and the device log.
# Usage: ios.sh <Runner.app> <folder for the results>
#        ios.sh, to boot the simulator only: after its first start it is busy for minutes, so start it before the build
set -uo pipefail
device=$(xcrun simctl list devices available -j |
  jq -r '[.devices | to_entries[] | select(.key | contains("iOS")) | .value[] | select(.name | startswith("iPhone"))] | last | .udid')
xcrun simctl boot "$device" 2> /dev/null # fails when it is running already, which is fine
[ $# -eq 0 ] && exit 0

app=$1
mkdir -p "$2"
out=$(cd "$2" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
xcrun simctl bootstatus "$device" -b || exit 1
xcrun simctl install "$device" "$app" || exit 1
xcrun simctl spawn "$device" log stream --style compact --predicate 'process == "Runner"' > "$out/device.log" 2>&1 &
log=$!

cd "$out" || exit 1 # Maestro writes its screenshots here
MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DRIVER_STARTUP_TIMEOUT=240000 \
  maestro --device "$device" test --debug-output "$out/maestro" "$here/ios.yaml"
status=$?
xcrun simctl io "$device" screenshot "$out/end.png"
kill $log
exit $status
