#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.dm3"; mkdir -p "$PWD/qa/.dm3"
timeout 15 "$FULL" --headless --no-sandbox --disable-dev-shm-usage \
  --enable-logging=stderr --v=1 --log-level=0 \
  --user-data-dir="$PWD/qa/.dm3" --dump-dom "about:blank" >qa/.dm3/out.txt 2>qa/.dm3/err.txt
echo "exit=$? lines=$(wc -l <qa/.dm3/err.txt)"
echo "=== LAST 25 LOG LINES ==="
tail -25 qa/.dm3/err.txt
