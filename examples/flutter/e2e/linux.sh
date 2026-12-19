#!/usr/bin/env bash
# Plays the scenario (e2e/apps/README.md) in the Linux app with a real mouse and keyboard: xdotool on a virtual screen.
# Desktop apps cannot be asked where their buttons are, so the places are those of a window of 412 x 915. The screenshots
# show whether they still fit.
# Usage: xvfb-run -a -s "-screen 0 900x1000x24" linux.sh <app> <folder for the results>
set -uo pipefail
app=$1
mkdir -p "$2"
out=$(cd "$2" && pwd)
HOME=$(mktemp -d) # nothing is stored yet
export HOME LANG=en_US.UTF-8 NO_AT_BRIDGE=1
openbox &
sleep 1

start() {
  "$app" >> "$out/app.log" 2>&1 &
  process=$!
  window=$(xdotool search --sync --onlyvisible --pid $process | tail -1)
  xdotool windowsize "$window" 412 915 windowmove "$window" 20 30 windowactivate --sync "$window"
}

shots=0
shot() {
  shots=$((shots + 1))
  import -window root "$out/$(printf %02d $shots)-$1.png"
}

# tap <name> <y> [x] [times]
tap() {
  xdotool mousemove --window "$window" "${3:-206}" "$2"
  for _ in $(seq "${4:-1}"); do
    xdotool click 1
    sleep 0.1
  done
  sleep 1.5
  shot "$1"
}

start
sleep 4
shot home
tap product-filter-coffee 176
sleep 2
tap add-to-cart 420
tap size-guide 452 206 4
sleep 1
tap back 28 28
tap open-cart 292
tap coupon 96
xdotool type --delay 80 SECRET123
sleep 1
shot typed
tap checkout 152
tap sign-in 232
xdotool windowminimize "$window"
sleep 6
xdotool windowactivate --sync "$window"
sleep 1.5
tap break-things 264
sleep 2.5
kill -9 $process
sleep 1
start
sleep 4
shot second-start
xdotool windowminimize "$window"
sleep 4
kill -9 $process
echo played
