#!/bin/bash
# Concurrency benchmark driver: build launch with --max-running 2 for 1 and 2 requests, --max-running 4 for 4.
cd "$(dirname "$0")"
start() { # $1 = max-running
  cmd //c "serve-conc.cmd $1" > server-mr$1.log 2>&1 &
  SP=$!
  for i in $(seq 1 120); do grep -q "\] ready" server-mr$1.log 2>/dev/null && break; sleep 1; done; grep -q "\] ready" server-mr$1.log || { echo "server did not start"; cat server-mr$1.log; exit 1; }
  grep "\] ready\|\] slots\|\] loaded" server-mr$1.log
}
stopsrv() { powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='basalt.exe'\" | Where-Object { \$_.CommandLine -match 'swift-qwen4-35b-a3b' -and \$_.CommandLine -match '--max-running $1' } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force }"; sleep 3; }
b() { node conc-bench.mjs $1 $2 $3 server-mr$4.log res-c$1-$3.json 2>&1 | grep -v "^$"; }
echo "=== $(date +%H:%M:%S) server --max-running 2"; start 2
b 1 3 code 2; b 2 2 code 2; b 1 2 code-warm 2; b 2 2 code-warm 2; b 1 2 struct 2; b 2 2 struct 2
stopsrv 2
echo "=== $(date +%H:%M:%S) server --max-running 4"; start 4
b 4 2 code 4; b 4 2 code-warm 4; b 4 2 struct 4
stopsrv 4
echo "=== $(date +%H:%M:%S) done"
