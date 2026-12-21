#!/bin/bash
CHROME=/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome
rm -rf "$PWD/qa/.chromeprofile"; mkdir -p "$PWD/qa/.chromeprofile"
"$CHROME" --headless=new --no-sandbox --disable-dev-shm-usage --enable-unsafe-swiftshader \
  --remote-debugging-port=0 --user-data-dir="$PWD/qa/.chromeprofile" about:blank \
  >qa/.chrome-out.log 2>&1 &
CPID=$!
sleep 4
echo "--- alive? ---"; ps -p $CPID >/dev/null 2>&1 && echo ALIVE || echo DEAD
echo "--- DevToolsActivePort file ---"; cat "$PWD/qa/.chromeprofile/DevToolsActivePort" 2>&1
echo "--- full log ---"; cat qa/.chrome-out.log
echo "--- any listening tcp (all) ---"; ss -ltnp 2>/dev/null | grep -i chrome | head
kill -9 $CPID 2>/dev/null; pkill -9 -P $CPID 2>/dev/null
