#!/usr/bin/env bash
# Prepares a GitHub runner for an emulator.
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm4all.rules
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm

# While an old Android boots, the question whether it is ready can stay without an answer for good. The emulator action asks
# again only when the question ends, so this ends it.
nohup bash -c '
  while sleep 5; do
    ps -eo pid,etimes,args | awk "\$2 > 20 && /adb.*getprop sys.boot_completed/ && !/awk/ { print \$1 }" | xargs -r kill
  done' > /dev/null 2>&1 &
