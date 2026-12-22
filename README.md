# DOWNHILL DRIFT: an arcade touge racer built by a local AI team on dual RTX 3090s

A three.js Initial D-style mountain drift racer built in five rounds by OpenCode, driving a team of AI agents.
Every agent ran on Swift Qwen4-35B-A3B (UkisAI), served locally by Basalt on a dual-NVIDIA-GeForce-RTX-3090 rig
(24 GB each) with a 96K context cap. Between rounds the build was reviewed and the next prompt written (all five
are in `prompts/`). The model wrote all of the game code.

| | |
|---|---|
| Model | Swift Qwen4-35B-A3B (ukisai), served locally via Basalt |
| Hardware | Dual NVIDIA GeForce RTX 3090 (24 GB each), AMD Ryzen 9 7900X, 64 GB RAM |
| Harness | OpenCode CLI, one stacked branch per round (`round-one` … `round-five`) |
| QA | `game/qa/qa-check.mjs` — headless Firefox over WebDriver: autopilot, drift, fps gate, finish flow |
| Run | 5 rounds + post-experiment fixes on `perf-one` (adaptive fps ladder, slope-aligned wheel plant) |

## The game

Mountain Drift: a downhill touge descent with arcade ski-style drift physics, a visible racing guide line
(blue/red/green by corner type), drift scoring with combos and hairpin bonuses, a checkered finish gate
with results overlay, skid marks and tyre smoke, and an adaptive performance ladder that keeps 60 fps on
real GPUs. Serve `game/` with any static server and open `http://127.0.0.1:8000/`.

Controls: W throttle, S brake, A/D steer, Space handbrake, G quality toggle, H help, R restart.

## What's here

| Folder | Content |
|---|---|
| `game/` | The game (three.js, ES modules, no build step) + QA harness |
| `prompts/` | The five round prompts, each written from the previous round's QA evidence |
| `scripts/round.sh` | Round runner: per-round branch checkout, review gate, fresh session |
| `RUNLOG.md` | Full experiment log: per-round verdicts, user feedback folded in, timing |
| `log/` | Round timings and session logs |

## Credits

Follows the format of the original experiment by Suhasa Rao S.:
[github.com/suhasaraos/local-ai-agent-team-game](https://github.com/suhasaraos/local-ai-agent-team-game)
(the kayak game "DOWNSTREAM", built on a single RTX 5070 Ti). Same local-model team loop, new mountain.
