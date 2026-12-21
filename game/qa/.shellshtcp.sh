#!/bin/bash
SHELL_BIN=/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell
rm -rf "$PWD/qa/.st"; mkdir -p "$PWD/qa/.st"
"$SHELL_BIN" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --remote-debugging-port=9223 --user-data-dir="$PWD/qa/.st" about:blank >/dev/null 2>&1 &
CPID=$!
sleep 4
echo "--- alive? ---"; ps -p $CPID >/dev/null 2>&1 && echo ALIVE || echo DEAD
echo "--- 9223 (0x2405) in /proc/net/tcp? ---"; grep -i 2405 /proc/net/tcp /proc/net/tcp6 2>/dev/null | head
echo "--- all LISTEN ---"; awk 'NR>1 && $4=="0A"{print $2}' /proc/net/tcp /proc/net/tcp6 2>/dev/null | head
echo "--- try connect ---"
node --input-type=module -e "
import http from 'http';
http.get('http://127.0.0.1:9223/json/version', r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>console.log('OK',d.slice(0,200)));}).on('error',e=>console.log('ERR',e.code));
"
kill -9 $CPID 2>/dev/null
