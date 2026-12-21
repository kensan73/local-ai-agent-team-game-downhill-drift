#!/bin/bash
FULL=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.fp"; mkdir -p "$PWD/qa/.fp"
"$FULL" --headless --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --remote-debugging-port=9223 --user-data-dir="$PWD/qa/.fp" about:blank \
  >qa/.fp.log 2>&1 &
CPID=$!
sleep 4
echo "--- alive? ---"; ps -p $CPID >/dev/null 2>&1 && echo ALIVE || echo DEAD
echo "--- port 9223 ---"; ss -ltn 2>/dev/null | grep 9223 || echo NOT-LISTENING
echo "--- DevToolsActivePort ---"; cat "$PWD/qa/.fp/DevToolsActivePort" 2>&1
echo "--- /json/version ---"
node --input-type=module -e "
import http from 'http';
http.get('http://127.0.0.1:9223/json/version', r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>console.log(d.slice(0,300)));}).on('error',e=>console.log('ERR',e.code));
"
echo "--- log ---"; cat qa/.fp.log
kill -9 $CPID 2>/dev/null; pkill -9 -P $CPID 2>/dev/null
