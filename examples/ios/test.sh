#!/bin/bash
# Builds Corner Shop, or runs some of its tests, on the simulator with the id $SIMULATOR.
# Usage: test.sh build | test.sh <target>[/<class>]
set -uo pipefail
cd "$(dirname "$0")" || exit 1
out="${RUNNER_TEMP:-build}/ios"
mkdir -p "$out/logs"
name=${1//\//-}
if [ "$1" = build ]; then
  action=(build-for-testing)
else
  action=(test-without-building "-only-testing:$1" -parallel-testing-enabled NO -resultBundlePath "$out/$name.xcresult")
fi
# The whole log goes to a file; what matters is shown.
xcodebuild "${action[@]}" -project CornerShop.xcodeproj -scheme CornerShop -destination "id=$SIMULATOR" -derivedDataPath "$out/derived" 2>&1 |
  tee "$out/logs/$name.log" |
  grep -E "error:|warning: |Test Case .*(passed|failed|skipped)|InsightFlow:|Executed|^\*\*|Undefined symbol|ld: "
exit "${PIPESTATUS[0]}"
