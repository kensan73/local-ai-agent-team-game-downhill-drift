# DOWNSTREAM: a kayak game built by a local AI team on one GPU

By Suhasa Rao S.

A three.js river-kayaking game built in five rounds by OpenCode, driving a team of AI agents.
Every agent ran on Swift Qwen4-35B-A3B (UkisAI), served locally by Basalt on a single RTX 5070 Ti 16 GB at 512K context.
Between rounds the build was reviewed and the next prompt written (all five are in `prompts/`). The model wrote all of the game code.

| | |
|---|---|
| Model | [ukisai/Swift-Qwen4-35B-A3B-Basalt](https://huggingface.co/ukisai/Swift-Qwen4-35B-A3B-Basalt), file `Swift-Qwen4-35B-A3B-NVFP4.basalt` |
| Engine | [Basalt](https://basalt.jgulfo.com/) 0.7.3, `--max-context 524288 --kv int8 --ple-io ram` |
| Harness | OpenCode 1.19.6, one continuous session; from round 2, a lead agent plus 5 subagents (qa, art-director, code-reviewer, shader-engineer, animator) |
| Hardware | RTX 5070 Ti 16 GB (model), AMD Ryzen 5 5600, 64 GB RAM |
| Run | 5 rounds, about 4 hours; 1,641 model requests; 2,358 tool calls; 154.0M prompt tokens, 83% served from the prompt cache; 1.9M generated tokens |

## What's here

| Folder | Contents |
|---|---|
| `prompts/` | The five round prompts, exactly as sent |
| `opencode/` | Project `opencode.json`, the global provider config (no key needed), `AGENTS.md` (team rules, from round 2) and the five subagent definitions |
| `game/` | The final game source, including the agents' QA harness (`qa/qa-check.mjs`) and probe scripts |
| `game-history.bundle` | Git history with one commit per round. Tags: `round0` (empty scaffold) to `round5`, plus `final` (a paddler fix OpenCode made after round 5) |
| `scripts/` | The round runner, the Basalt launch files for round 1 and rounds 2–5, the static server, and the round timings |
| `bench/` | Benchmark commands and results: Swift at 256K and 512K, Swift vs base Qwen4 at 256K, and 1/2/4 concurrent requests (`bench/RESULTS.md`) |
| `screenshots/` | QA screenshots after each round, round 1 vs final comparison stills, and close-ups (start of round 5, round 5 commit, final) |
| `video/` | 1080p clips: a replay of the round 2 OpenCode session log (time compressed), final gameplay, and the same path driven in each round |
| `RUNLOG.md` | The full run log: what each round changed, QA verdicts and art-director scores. It refers to the original workspace layout (`log/`, `tools/`); in this repo those files are in `prompts/`, `scripts/` and `bench/` |

To reproduce the run or play the game, see `HOW-TO-RUN.md`.

## Notes
- The game footage clips were rendered frame by frame from the real game at a fixed 60 fps clock, then downscaled. The in-game fps counter in them reads 60 for that reason.
- UkisAI's own benchmark claims for Swift are on its model card. The numbers in `bench/` were measured on the hardware above.
