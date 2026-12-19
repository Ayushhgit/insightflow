#!/usr/bin/env bash
# Installs an app on an iPhone simulator, plays the scenario with the UI test in ios/, and collects screenshots, the log of
# the app and its crash reports.
# Usage: ci-ios.sh <path to the .app> <name>        SIMULATOR: id of the simulator (default: ios/boot-simulator.sh starts one)
set -uo pipefail
app=$1
here=$(cd "$(dirname "$0")" && pwd)
out=$here/../test-results/device-$2
work=${RUNNER_TEMP:-/tmp}/scenario
mkdir -p "$out" "$work"
out=$(cd "$out" && pwd)
about() { /usr/libexec/PlistBuddy -c "Print $1" "$app/Info.plist"; }
process=$(about CFBundleExecutable)

device=${SIMULATOR:-$(bash "$here/ios/boot-simulator.sh")}
xcrun simctl bootstatus "$device" -b | tail -1
xcrun simctl install "$device" "$app" || exit 1
# No introduction to typing by swiping in front of the keyboard.
xcrun simctl spawn "$device" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true

if ! command -v xcodegen > /dev/null; then
  curl -fsSL --retry 5 -o "$work/xcodegen.zip" https://github.com/yonaskolb/XcodeGen/releases/download/2.49.1/xcodegen.zip
  echo "85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b  $work/xcodegen.zip" | shasum -a 256 -c || exit 1
  unzip -qo "$work/xcodegen.zip" -d "$work"
  PATH=$work/xcodegen/bin:$PATH
fi
(cd "$here/ios" && xcodegen --quiet) || exit 1

TEST_RUNNER_PICTURES=$out TEST_RUNNER_BUNDLE_ID=$(about CFBundleIdentifier) TEST_RUNNER_IF_KEY=${IF_KEY:-} TEST_RUNNER_IF_HOST=${IF_HOST:-} TEST_RUNNER_TAPS=${TAPS:-} \
  xcodebuild test -project "$here/ios/Scenario.xcodeproj" -scheme Scenario -destination "id=$device" -derivedDataPath "$work/derived" 2>&1 |
  tee "$out/xcodebuild.log" |
  grep -E "error:|Test Case .*(passed|failed)|Executed|^\*\*"
status=${PIPESTATUS[0]}
xcrun simctl spawn "$device" log show --last 20m --style compact --predicate "process == \"$process\"" > "$out/device.log"
cp ~/Library/Logs/DiagnosticReports/"$process"-*.ips "$out/" 2> /dev/null
grep -E "InsightFlow|ReactNative|com.facebook.react|Terminating app" "$out/device.log" | tail -60 | cut -c1-400
exit "$status"
