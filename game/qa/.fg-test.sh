#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.fg"; mkdir -p "$PWD/qa/.fg"
timeout 10 "$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --enable-logging=stderr --v=1 \
  --remote-debugging-port=9223 --user-data-dir="$PWD/qa/.fg" about:blank >qa/.fg/chrome.log 2>&1
echo "chrome exited"
