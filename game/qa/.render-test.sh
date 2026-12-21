#!/bin/bash
SHELL_BIN=/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell
rm -rf "$PWD/qa/.rp"; mkdir -p "$PWD/qa/.rp"
timeout 25 "$SHELL_BIN" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --user-data-dir="$PWD/qa/.rp" --window-size=400,300 \
  --screenshot="$PWD/qa/.rp/shot.png" "data:text/html,<h1>hello</h1>" 2>&1 | tail -5
echo "--- screenshot file? ---"; ls -la "$PWD/qa/.rp/shot.png" 2>&1
