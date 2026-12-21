#!/usr/bin/env bash
# usage: scripts/round.sh <round-number> [session-id]      (run from the repo root, with Basalt serving on :8080)
# Feeds prompts/round<N>.md to OpenCode (Swift Qwen4 on Basalt), records the JSON event log and timing,
# then commits the game folder. Round 1 starts a new session; rounds 2-5 pass the session id from round 1.
# Rounds 2+ use web search through Exa: set EXA_API_KEY in your environment first.
set -u
R="$1"; SESSION="${2:-}"
BASE="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$BASE/log"
cd "$BASE/game" || exit 1
BR="round-$R"
git checkout -q "$BR" 2>/dev/null || git checkout -q -b "$BR"
if [ "$R" -ge 2 ]; then
  if [ -n "${EXA_API_KEY:-}" ]; then export OPENCODE_ENABLE_EXA=1; else echo "note: EXA_API_KEY not set; round $R runs without web search" >&2; fi
fi
START=$(date -Iseconds)
echo "round $R start $START session=${SESSION:-new}" >> "$BASE/log/rounds.log"
ARGS=(run --format json --auto --title "drift-round-$R")
[ -n "$SESSION" ] && ARGS+=(--session "$SESSION")
opencode "${ARGS[@]}" < "$BASE/prompts/round$R.md" > "$BASE/log/round$R.jsonl" 2> "$BASE/log/round$R.stderr.log"
RC=$?
END=$(date -Iseconds)
echo "round $R end $END rc=$RC" >> "$BASE/log/rounds.log"
git add -A -- . >/dev/null 2>&1
git -c user.name="drift-experiment" -c user.email="noreply@local" commit -q -m "round $R: OpenCode + Swift Qwen4 multi-agent (rc=$RC)" >/dev/null 2>&1
echo "round $R done rc=$RC start=$START end=$END"
exit $RC
