#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
run() {
  local name="$1"; shift
  rm -rf "$PWD/qa/.dm"; mkdir -p "$PWD/qa/.dm"
  timeout 18 "$FULL" --headless --no-sandbox --disable-dev-shm-usage \
    --user-data-dir="$PWD/qa/.dm" "$@" >qa/.dm/out.txt 2>qa/.dm/err.txt
  local ec=$?
  echo "[$name] exit=$ec stdout_bytes=$(wc -c <qa/.dm/out.txt) :: $(head -c 120 qa/.dm/out.txt | tr '\n' ' ')"
}
run "about:blank +single-process" --dump-dom --single-process --disable-gpu "about:blank"
run "data +single-process" --dump-dom --single-process --disable-gpu "data:text/html,<h1>HI</h1>"
run "about:blank +no-zygote" --dump-dom --no-zygote --disable-gpu "about:blank"
run "data +disable-gpu-compositing" --dump-dom --disable-gpu --disable-gpu-compositing "data:text/html,<h1>HI</h1>"
