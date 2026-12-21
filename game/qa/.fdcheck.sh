#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.fd"; mkdir -p "$PWD/qa/.fd"
"$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --remote-debugging-pipe --user-data-dir="$PWD/qa/.fd" about:blank >/dev/null 2>&1 &
CPID=$!
sleep 3
echo "--- main browser pid fds 3,4 ---"
for fd in 3 4; do echo -n "fd $fd -> "; ls -la /proc/$CPID/fd/$fd 2>&1 | sed 's/.*-> //'; done
echo "--- all chrome pids ---"; pgrep -f chrome | head
kill -9 $CPID 2>/dev/null
