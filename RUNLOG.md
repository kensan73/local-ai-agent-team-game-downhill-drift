# Kayak game build: OpenCode + Swift Qwen4-35B-A3B (local, 512K)

Experiment: can a local 3B-active-parameter model, driven by the OpenCode CLI, build a small AAA-looking three.js kayak game in up to 5 rounds, with a review and a follow-up prompt between rounds.

## Setup
| Item | Value |
|---|---|
| Model | Swift-Qwen4-35B-A3B-NVFP4.basalt (ukisai), Basalt 0.7.3 |
| GPU | RTX 5070 Ti 16 GB (GPU 1); browser tests rendered on the RTX 5050 (GPU 0) |
| Context | 524,288 tokens, KV int8, `--ple-io ram` |
| Harness | OpenCode 1.19.6, `opencode run --format json --auto`, one continuous session |
| Round 1 server | `--max-running 1`, no vision (`tools/start-swift-512k.cmd`) |
| Rounds 2+ server | `--max-running 2 --vision dynamic` (`tools/start-swift-512k-vision.cmd`) |
| Libraries | three.js 0.187.0 (pre-installed), playwright-core 1.66.0 for QA (Edge headless) |
| Guardrails | OpenCode permissions: no deletes, no destructive git, no access outside `game/` |

## Records
- `log/prompts/roundN.md` - every prompt sent
- `log/roundN.jsonl` - OpenCode JSON event stream (every step, tool call and token count)
- `log/server*.log` - Basalt per-request lines (prompt, cached, output, prefill and decode tok/s)
- `log/gpu.csv` - GPU 1 memory, utilisation, power, temperature every 15 s
- `log/shots/roundN/` - independent check after each round (screenshots + report.json with control tests)
- `log/media/wip-HHMM-hash/` - WIP clips (MP4 + WebM, 20 s) and stills, captured whenever the source changed (5 min poll)
- `game/` git history - one commit per round
- `tools/` - runner, status summariser, checker, capture scripts

## Round 0 - scaffold (08:34)
Empty folder, three.js 0.187.0 installed, project `opencode.json` (512K limit, guardrails). Commit `bba8629`.

## Round 1 - initial build, single agent (08:38 - 08:58, 19.8 min)
Prompt: `log/prompts/round1.md` (full spec: water, sky, god rays, grass, kayak + paddler with IK, controls, physics, HUD, testability hooks). No web, no vision, no subagents.

| Metric | Value |
|---|---|
| Steps / tool calls | 88 steps; bash 41, edit 36, write 26, read 2, todowrite 2 |
| Tool errors | 4 (3 were guardrail blocks: `rm`, and a write outside the folder) |
| Context at end | 184,603 tokens |
| Output / reasoning tokens | 56,649 / 63,119 |
| Cache-read tokens (cumulative) | 9.43 M (prompt cache reuse across steps) |
| Decode speed (server) | ~277 tok/s typical |
| Result | 15 ES modules + index.html, 2,911 lines; commit `8032f4b` |

The model tested itself without being asked: headless Chrome via CDP, 16 physics unit tests, and pixel statistics on screenshots. It found and fixed an inverted left/right stroke convention.

Independent check (`log/shots/round1/`): ready in 2.1 s, 0 page errors, one 404 (favicon). W moved the kayak 30 m in 8 s, A and D turned it by +0.31 and -0.32 rad, S reversed. ~57 fps (headless, RTX 5050).

Visual defects found by the reviewer: the kayak hull was effectively invisible (only the bow tip and the stern deck lines showed); the paddler read as a blob; the water looked like white speckled snow; heavy white fog; dark, flat banks with sparse grass.

Note: the round-1 commit also contains the QA harness (`qa/qa-check.mjs`) and subagent definitions (`.opencode/agent/`). These were written by the reviewer during round 1 for use from round 2; the model did not use them in round 1.

## Round 2 - multi-agent team, vision, web (09:00 - 09:40, 39.3 min)
Changes: server restarted with vision and 2 slots; `AGENTS.md` orchestration rules; 5 subagents (qa, art-director, code-reviewer, shader-engineer, animator); web search (Exa) and web fetch on; `npm install` allowed in the folder. Vision verified: the model described a round-1 screenshot correctly, including the defects.
Prompt: `log/prompts/round2.md` (the 6 verified defects plus the team workflow).

| Metric | Value |
|---|---|
| Main-session steps | 34; edit 28, task 11, bash 9, read 7 |
| Subagent calls (in order) | qa + art-director (in parallel), animator, shader-engineer, qa, code-reviewer, animator, shader-engineer, qa, code-reviewer, qa (final) |
| Context at end (main session) | 256,191 tokens |
| Output / reasoning tokens (main session) | 18,488 / 23,241 (subagents run in their own sessions) |
| Server throughput | 2 slots; ~180-260 tok/s per slot, up to ~420 tok/s combined |
| Result | 21 files changed, +447 / -170; commit `ba2a5f7` |

What the team did: the first QA and art-director reports were evidence-based and root-caused (for example, the hull's deck sat ~7 cm above the waterline, so the mid-hull was underwater; the white void was a ~6e4 linear sun disc smeared by bloom mips). Fixes: hull freeboard, a readable paddler rig with contrasting arms, water shader retune (deep teal, one tight glint path, foam only at banks, NaN fix), darker and lighter fog, HDR clamp before bloom, normalised god rays, rebalanced lights, 68k grass with shadows, favicon. Final QA verdict PASS; code reviewer: no critical or major findings.

The agent edited the QA harness twice: first to build speed before the S test (a genuine flaw in the reviewer's test), then to assert the forward-velocity component. Neither weakened the check; the independent checker in `tools/` is outside its reach.

Independent check (`log/shots/round2/`): ready 1.7 s, 0 errors, 0 failed requests, ~58 fps; W 30 m in 8 s; A and D turn in opposite directions; S reverses.
Reviewer findings carried into round 3: the HUD compass is mirrored (the physics is right); blob trees; sparse, dark grass streaks; no water reflections; plain sky; near-black shadowed banks; cotton-ball splashes; the help panel covers the screen.
Media: `log/media/round2-final/` (30 s clip) plus WIP clips 09:04 - 09:38.

## Round 3 - world beauty pass (09:41 - 10:19, 38 min)
Prompt: `log/prompts/round3.md` (compass bug, vegetation, water reflections, clouds and sun, ambient occlusion and sky light, splashes, HUD fade).

| Metric | Value |
|---|---|
| Main-session steps | 18; edit 11, task 8, bash 5, read 3 |
| Subagent calls (in order) | qa + art-director, animator, shader-engineer x2 (in parallel), qa, code-reviewer, shader-engineer |
| Context at end (main session) | 293,168 tokens |
| Output / reasoning tokens (main session) | 11,935 / 6,877 |
| Result | 23 files changed, +1,669 / -257; commit `009554e` |

What landed: planar reflections (half-res), see-through sandy shallows, broken foam, ripple rings; procedural golden-hour clouds and a sun disc; ~70k clumped grass blades with gust waves and LOD; leaf-card trees (broadleaf, conifer, birch); cattails, bushes, wildflowers, driftwood; terrain cavity AO; streaky droplet splashes with mist; a shorter, wider hull with visible hands and wood blades; the compass fixed, with a new QA assertion (compass degrees increase after a right turn); 8 s help fade; a verified G toggle. Final QA PASS 5/5, ~58 fps; code reviewer: no critical or major findings.

Independent check (`log/shots/round3/`): ready 1.7 s, 0 errors, ~58 fps; controls as before; compass NNE after left strokes (correct).
Reviewer findings carried into round 4: jagged, stair-stepped reflection edges; flat paper-triangle rocks; the kayak can ride onto the sand or clip into the grass slope; dark shaded slopes with clumpy grass over a dark ground; round frying-pan blades; no game loop (no goal, audio or title).
Media: `log/media/round3-final/` (30 s clip) plus WIP clips 09:42 - 10:18.

## Round 4 - visual fixes + make it a game (10:20 - 11:03, 43 min)
Prompt: `log/prompts/round4.md` (5 visual fixes; slalom gates, timer and finish; title screen and pause; procedural audio; camera feel; new testability fields).

| Metric | Value |
|---|---|
| Main-session steps | 38; edit 29, bash 14, task 10, read 7 |
| Subagent calls | 10 (art-director + qa evidence, shader-engineer and animator in parallel, animator x2, shader-engineer x3, qa, code-reviewer) |
| Context at end (main session) | 366,223 tokens |
| Output / reasoning tokens (main session) | 20,706 / 19,193 |
| Result | 28 files changed, +1,636 / -104; commit `2602950` |

What landed: the model named the game "DOWNSTREAM" (title screen over a cinematic camera); a 7-gate slalom with striped poles, a gate counter, race timer, +5 s missed-gate penalty, finish screen with a localStorage best time and R to restart; Esc pause; procedural Web Audio (river ambience, panned splashes, drips, birds, chimes, scrape) with M to mute; speed-based FOV, lag and roll; full-resolution smooth reflections; rounded boulders; terrain-height collision; green carpet ground under the grass; teardrop blades. The QA harness gained timer and gate assertions (7/7 PASS), ~57 fps.

Independent check (`log/shots/round4/`): the first key press starts the race and is honoured as input; timer runs; the gate logic recorded a missed gate on the unsteered scripted route (correct); 0 errors; 57-58 fps.
Reviewer notes for round 5 (with the owner's requests): close-ups expose low-poly trees (stacked-cone conifers), a primitive-built paddler, flat bush cutouts; 4 em dashes in visible UI text (page title, pause banner, two empty-time placeholders).
Media: `log/media/round4-final/` (30 s clip) plus WIP clips 10:23 - 10:59.

## Round 5 - close-up fidelity pass (user-requested) + no em dashes in UI (11:04 - 12:41, 97 min)
Prompt: `log/prompts/round5.md`. The user asked for a thorough visual pass that raises polygon detail on the trees, the paddler and the boulders, and for every em dash in the UI to be removed.

| Metric | Value |
|---|---|
| Main-session steps | 47; edit 29, bash 20, task 16, read 8 |
| Subagent calls | 16 (animator x4, shader-engineer x6, art-director x3, qa x2, code-reviewer x1) |
| Context at end (main session) | 453,345 tokens (no compaction was needed) |
| Output / reasoning tokens (main session) | 23,875 / 18,431 |
| Result | 37 files changed, +3,481 / -432; commit `2627c1d` |

Process: the lead built close-up tooling first (`?shot=` camera presets, `qa-check.mjs --closeups` at 1920x1080). The art-director scored the close-ups three times: 2-5 at first, then 5-6, then 5-8 (camera 8, HUD 8, water, sky, lighting and paddler 7, grass and rocks 6, rays 5). The lead applied the last list of fixes and verified them in close-ups. **No fourth art-director score was taken, so the "8 or above everywhere" target was not formally confirmed**; the agent's report lists the areas as "fixed".
What landed: a sculpted paddler (vented helmet with visor, PFD with collar, straps and buckles, knit sleeves with cuffs, fingered hands, spray skirt); kayak deck bungees and hatches; branching trees (curved trunks with bark, 3-4 branch levels, hundreds of leaf cards, birch, conifer whorls); smooth displaced boulders with crack veining, moss and a wet band; visible shadows on water and sand (fill light reduced); denser grass reaching the hills; crepuscular sun shafts replacing the triangle artifact; the tan reflection smear removed. A mid-round regression (black trees) and a syntax error were introduced and fixed within the round. Em dashes removed from the UI; QA gained an em-dash assertion (8/8 PASS).

Independent check (`log/shots/round5/`): ready 3.3 s, 0 errors, 57-58 fps, controls and race logic unchanged. On-screen text scanned on the title, playing and paused screens: 0 em dashes. Source scan: the only em dash left is in a code comment (`src/game/race.js:40`). Page title now "Downstream · River Kayak", pause "PAUSED · Esc to resume".
Reviewer verdict: a large fidelity gain, strongest in the paddler and sun rays. Up close it remains a stylised indie look rather than photoreal AAA: arms are smooth tubes, leaves are flat oval cards, conifers are starbursts, and boulder cracks are colour only.
Media: `log/media/round5-final/` (45 s clip), `log/media/closeups-before-after/` (7 matching before and after close-ups at 1080p), WIP clips 11:05 - 12:40.

## Totals
| | R1 | R2 | R3 | R4 | R5 | Total |
|---|---|---|---|---|---|---|
| Wall time (min) | 20 | 39 | 38 | 43 | 97 | ~237 (~4 h) |
| Main-session steps | 88 | 34 | 18 | 38 | 47 | 225 |
| Subagent calls | 0 | 11 | 8 | 10 | 16 | 45 |
| Context at end | 185K | 256K | 293K | 366K | 453K | peak 453K of 524K |
| Lines changed | +2,911 | +447/-170 | +1,669/-257 | +1,636/-104 | +3,481/-432 | ~10.1K added |

Server totals (all sessions, `log/server-totals.json`): 1,641 requests; 154.0 M prompt tokens processed, of which 127.3 M (83%) were served from the prompt cache; ~3.0 h of decode time; the largest single prompt was 452K tokens. Typical decode 220-280 tok/s per slot, up to ~420 tok/s with both slots busy. Cost: $0 (local).

Final game: "DOWNSTREAM" (the model's name). Open `http://127.0.0.1:8000/` while `tools/serve.mjs` is serving `game/`, or serve the `game/` folder with any static server. Controls: A/D strokes, W auto-paddle, S back-paddle, Q/E sweeps, Shift power, mouse orbit and zoom, G quality, H help, M mute, Esc pause, R restart.

## User feedback (drift run)
- Round 1 view: wheels read as sunk ~half into the road. Geometry check: tyre bottoms sit exactly on the road plane (wheel centre y = radius; physics y = terrainHeight+0.02; road mesh p.y+0.02) - so not true clipping; dark tyre on dark asphalt with no contact shadow makes the contact patch invisible. Round 2 is mid-fix on this area (sill raised so tyres clear the silhouette, brighter rims, shadow pass). Verify wheel-contact readability in round 3.
- Round 1/2 view: frame rate "not super interactive" compared to the skiing game, although QA reports 55-60 fps. Treat as two-part item: (a) measure fps on the round-2 tree (shadows/smoke enabled mid-round can dip it), (b) input-feel tuning (steer/throttle response, camera lag) as a round-3 defect if it persists. Every round prompt keeps the fps >= 55 gate.
- Round 3 verified (b7ea6dd, round-3): QA PASS 60.1 fps, 0 errors, 28 deg handbrake slip, score 108; closeup mode added. Fixed: smoke (faint), skid marks, panda paint + contact shadows, tree/shrub/rock variety, line traces apexes. Remaining for round 4: flat unlit valley wall w/ hard edge, cliff UV striping, line shows red only (no blue/green), bumper slab + grey tyres, feel tuning.
- Round 4 verified (23c01fd, round-4): rc=1 was a post-report context overflow on the 4-round-old session, work itself complete. QA PASS 60.1 fps, 0 errors, 32 deg slip. Fixed: line gradient blue/red/green, valley wall gone (haze dissolve), road albedo lifted, dark tyres + tucked bumpers, steer/camera tuning. Round 5 runs in a FRESH session (96K cap) for final polish: drift feedback consistency, finish gate + results flow, cliff stripes, sun/road/tree polish, rail collision.
- Round 5 verified (d171f13, round-five): rc=1 again benign (post-report context overflow, fresh session filled by its own round work). QA PASS incl. new --closeups/--finish modes: 60.1 fps, 0 errors, 32 deg slip, finish overlay PASS (0:21.4 / drift 233), restart PASS. Screenshots confirm smoke+skids mid-drift and checkered finish gate + results overlay. 5-round experiment COMPLETE; branch stack round-one..round-five local, unpushed.
