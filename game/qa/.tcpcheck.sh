#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.tc"; mkdir -p "$PWD/qa/.tc"
"$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --remote-debugging-port=9223 --remote-allow-origins='*' --user-data-dir="$PWD/qa/.tc" about:blank >/dev/null 2>&1 &
CPID=$!
sleep 5
echo "--- /proc/net/tcp LISTEN (state 0A) ---"
awk 'NR>1 && $4=="0A" {print $2, $3}' /proc/net/tcp 2>/dev/null | head -20
echo "--- /proc/net/tcp6 LISTEN ---"
awk 'NR>1 && $4=="0A" {print $2, $3}' /proc/net/tcp6 2>/dev/null | head -20
echo "--- grep 2405 (9223) ---"
grep -i 2405 /proc/net/tcp /proc/net/tcp6 2>/dev/null | head
kill -9 $CPID 2>/dev/null
