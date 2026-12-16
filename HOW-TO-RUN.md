# How to run

These are the steps used for the original run on Windows 11, in Git Bash and cmd.

## Play the final game

    git clone game-history.bundle downstream
    cd downstream
    git checkout final
    npm install                              # three 0.187.0
    node ../scripts/serve.mjs . 8000         # any static server works
    # open http://127.0.0.1:8000/   (?play skips the title screen, ?shot=paddler-close etc. for close-ups)

Controls: A/D strokes, W auto-paddle, S back-paddle, Q/E sweep turns, Shift power stroke, mouse drag to orbit, wheel to zoom, G quality, H help, M mute, Esc pause, R restart.

The `game/` folder holds the same final source if you'd rather not use git.

## Reproduce the run

### 1. Model server
- An NVIDIA Blackwell GPU (`sm_120`). The run used an RTX 5070 Ti 16 GB. Basalt keeps the experts that don't fit in VRAM in system RAM; the run used 64 GB.
- Basalt 0.7.3 (https://basalt.jgulfo.com/). On Windows it was built from source with Visual Studio 2022 and CUDA 13.5.
- Download the model into the Basalt folder:

      hf download ukisai/Swift-Qwen4-35B-A3B-Basalt Swift-Qwen4-35B-A3B-NVFP4.basalt --local-dir models

- From the Basalt folder, start the round 1 server (`scripts/start-swift-512k-round1.cmd`).
  Change `--gpu 1` to your card's index (the original machine's GPU 0 drives the monitor).
  The server listens on `http://127.0.0.1:8080/v1`.

### 2. OpenCode
- Install OpenCode 1.19.6 (`npm install -g opencode-ai@1.19.6`).
- Copy `opencode/global-opencode.json` to `~/.config/opencode/opencode.json`. It points OpenCode at the local Basalt server.
  The server needs no API key; the config just carries a placeholder.

### 3. Game folder
`scripts/round.sh` runs OpenCode in the `game/` folder at the repo root. For a rerun, move the finished game aside and start from the empty scaffold:

    mv game game-final
    git clone game-history.bundle game
    cd game
    git checkout -b rerun round0             # empty scaffold: package.json (three 0.187.0) and opencode.json
    npm install
    npm install playwright-core@1.66.0       # for the agents' QA screenshots (headless Microsoft Edge)
    mkdir -p .opencode/agent && cp ../opencode/agents/*.md .opencode/agent/   # the five subagents, present from round 1
    cd ..

Keep the game served the whole time, in another terminal: `node scripts/serve.mjs game 8000`.
The prompts and agents expect `http://127.0.0.1:8000/`.

### 4. Rounds

    scripts/round.sh 1                       # round 1: single agent, no vision, no web
    opencode session list                    # note the session id

Before round 2, the setup was changed. These changes are in the `round2` commit:
- Restart Basalt with `scripts/start-swift-512k-rounds2-5.cmd`: 2 concurrent requests, and vision so the agents can read screenshots.
- Replace the project `opencode.json` with `opencode/opencode.json`: vision input, web search and fetch, and the `task` tool for subagents.
- Add `opencode/AGENTS.md` (the team workflow) to the game folder.
- Set `EXA_API_KEY` to your own key for web search.

Then:

    scripts/round.sh 2 <session-id>
    scripts/round.sh 3 <session-id>
    scripts/round.sh 4 <session-id>
    scripts/round.sh 5 <session-id>

Each round appends to `log/` (the OpenCode JSON events) and commits the game folder.
The model samples at temperature 1.0, so a rerun will build a different game.

## Benchmarks
See `bench/COMMANDS.md` and `bench/RESULTS.md`.
