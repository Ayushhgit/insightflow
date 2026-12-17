#!/usr/bin/env bash
# Waits until a freshly booted emulator has calmed down. While it starts, its own System UI is often too slow, and the dialog
# that says so stays in front of every app. This answers "Wait".
calm=0
for _ in $(seq 60); do
  load=$(adb shell cat /proc/loadavg | cut -d. -f1)
  if adb shell dumpsys window windows | grep -q "Not Responding"; then
    calm=0
    read -r x1 y1 x2 y2 < <(adb shell "uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml" \
      | sed -nE 's/.*text="Wait"[^>]*bounds="\[([0-9]+),([0-9]+)\]\[([0-9]+),([0-9]+)\]".*/\1 \2 \3 \4/Ip')
    [ -n "${y2:-}" ] && echo "closing a dialog" && adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
  elif [ "${load:-99}" -lt 3 ]; then
    calm=$((calm + 1))
    [ "$calm" -ge 4 ] && break
  fi
  sleep 3
done
echo "load $(adb shell cat /proc/loadavg)"
