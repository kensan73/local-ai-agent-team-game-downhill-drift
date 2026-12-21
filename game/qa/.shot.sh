#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.sh"; mkdir -p "$PWD/qa/.sh"
timeout 40 "$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --user-data-dir="$PWD/qa/.sh" --window-size=960,600 --hide-scrollbars \
  --virtual-time-budget=9000 --run-all-compositor-stages-before-draw \
  --screenshot="$PWD/qa/.sh/game.png" "http://127.0.0.1:8000/" 2>&1 | tail -8
echo "--- screenshot? ---"; ls -la "$PWD/qa/.sh/game.png" 2>&1
