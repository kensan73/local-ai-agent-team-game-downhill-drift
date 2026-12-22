#!/usr/bin/env bash
# boot.sh - bring up the whole local AI game-dev setup after a reboot.
# Idempotent: anything already running/healthy is left alone.
# Usage:  scripts/boot.sh        (then open a terminal and run: opencode)
set -u
cd "$(dirname "$0")/.."

up() { curl -s -m 2 -o /dev/null "$1"; }

# 1. Model server (llama.cpp, Swift Qwen4-35B-A3B across both 3090s) on :9931
if ! up http://127.0.0.1:9931/health; then
  nohup ~/.local/bin/llama serve \
    -hf ukisai/Swift-Qwen4-35B-A3B-GGUF:Q4_K_M \
    -ngl 99 -sm layer -ts 1,1 -c 196608 -fa on -ctk q8_0 -ctv q8_0 \
    >/tmp/llama-server.log 2>&1 &
  echo "model server starting (weights load takes a minute; log: /tmp/llama-server.log)"
fi

# 2. Static game server on :8000
if ! up http://127.0.0.1:8000/; then
  nohup node scripts/serve.mjs game 8000 >/tmp/game-server.log 2>&1 &
  echo "game server started (log: /tmp/game-server.log)"
fi

# 3. geckodriver on :4444 (only the QA harness needs this)
if ! ss -tln 2>/dev/null | grep -q ':4444 '; then
  nohup /snap/firefox/8863/usr/lib/firefox/geckodriver --port 4444 \
    >/tmp/geckodriver.log 2>&1 &
  echo "geckodriver started (log: /tmp/geckodriver.log)"
fi

# Wait for the model server, then report.
for _ in $(seq 1 60); do
  up http://127.0.0.1:9931/health && break
  sleep 5
done
up http://127.0.0.1:9931/health && echo "model server: READY  (http://127.0.0.1:9931/v1)" \
  || echo "model server: NOT UP - check /tmp/llama-server.log"
up http://127.0.0.1:8000/ && echo "game server:   READY  (http://127.0.0.1:8000/)"

cat <<'EOF'

Next step: open a terminal, run  opencode  and start a session in this repo.
EOF
