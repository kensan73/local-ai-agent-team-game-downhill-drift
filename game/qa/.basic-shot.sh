#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.bs"; mkdir -p "$PWD/qa/.bs"
echo "=== test 1: data URL, no virtual time ==="
timeout 30 "$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --user-data-dir="$PWD/qa/.bs" --window-size=400,300 \
  --screenshot="$PWD/qa/.bs/t1.png" "data:text/html,<body style='background:red'><h1>HI</h1>" 2>&1 | tail -6
ls -la "$PWD/qa/.bs/t1.png" 2>&1
echo "=== test 2: with virtual-time-budget ==="
timeout 30 "$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --user-data-dir="$PWD/qa/.bs" --window-size=400,300 --virtual-time-budget=3000 \
  --screenshot="$PWD/qa/.bs/t2.png" "data:text/html,<body style='background:blue'><h1>HI</h1>" 2>&1 | tail -6
ls -la "$PWD/qa/.bs/t2.png" 2>&1
