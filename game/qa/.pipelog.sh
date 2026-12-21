#!/bin/bash
SHELL_BIN=/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell
rm -rf "$PWD/qa/.pl"; mkdir -p "$PWD/qa/.pl"
timeout 8 "$SHELL_BIN" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --enable-logging=stderr --v=1 --remote-debugging-pipe --user-data-dir="$PWD/qa/.pl" about:blank \
  >qa/.pl/log.txt 2>&1
echo "exited"
