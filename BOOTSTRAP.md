# BOOTSTRAP — how to fire this whole setup back up

After a reboot, the easy way — one script at the repo root:

```bash
~/local-ai-agent-team-game/start_opencode_ide_to_develop_team_game.sh
```

It boots everything below, then opens OpenCode. Or do it manually, from a terminal:

```bash
cd ~/local-ai-agent-team-game
scripts/boot.sh     # starts model server (:9931), game server (:8000), geckodriver (:4444)
opencode            # the IDE; start a session in this repo
```

That's it. `boot.sh` is idempotent — safe to re-run; it skips anything already healthy.

## What each piece is

| Piece | Port | What it is | Started by |
|---|---|---|---|
| Model server | 9931 | llama.cpp serving Swift-Qwen4-35B-A3B-GGUF Q4_K_M across both RTX 3090s, 196K ctx, q8 KV | `boot.sh` (waits for `/health`) |
| Game server | 8000 | `scripts/serve.mjs game 8000` — serves the working tree at http://127.0.0.1:8000/ | `boot.sh` |
| geckodriver | 4444 | headless Firefox WebDriver for `game/qa/qa-check.mjs` | `boot.sh` |
| OpenCode | — | the IDE/agent harness; config at `~/.config/opencode/opencode.json` points at `http://127.0.0.1:9931/v1`, model `basalt/swift-qwen4-35b-a3b` | you, manually |

## Quick checks

```bash
curl -s http://127.0.0.1:9931/health          # {"status":"ok"}
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/   # 200
```

## If something's off

| Symptom | Fix |
|---|---|
| Model server never becomes ready | `tail /tmp/llama-server.log` — usually a VRAM collision (something else grabbed the GPUs) or a stale HF cache download |
| `opencode` can't reach the model | Confirm `:9931` is up first; the IDE config lives in `~/.config/opencode/opencode.json` |
| Game page won't load | `tail /tmp/game-server.log`; make sure nothing else owns port 8000 |
| QA harness can't connect | geckodriver must be running on 4444 (`boot.sh` handles it); one session at a time |

## Where the game lives

- Working tree = current branch (`perf-one`: adaptive fps ladder + slope-aligned wheels).
- Stacked history: `round-one` … `round-five`; pushed to
  https://github.com/kensan73/local-ai-agent-team-game-downhill-drift
- Skiing game: `skiing-game` branch of https://github.com/kensan73/local-ai-agent-team-game
- Full experiment log: `RUNLOG.md`
