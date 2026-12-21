#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.dm"; mkdir -p "$PWD/qa/.dm"
echo "=== dump-dom ==="
timeout 25 "$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --user-data-dir="$PWD/qa/.dm" --dump-dom "data:text/html,<h1>HI</h1>" >qa/.dm/out.txt 2>qa/.dm/err.txt
echo "exit=$?"
echo "--- stdout ---"; cat qa/.dm/out.txt
echo "--- stderr (tail) ---"; tail -8 qa/.dm/err.txt
