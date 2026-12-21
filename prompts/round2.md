Round 2 of 5. Round 1 built the complete game: a mountain-pass drift descent with chase camera, arcade drift physics (verification: handbrake drift reaches -21° slip with score accumulating and clean recovery), a switchback road with guardrails and instanced pines, HUD with speed/score/timer, and a working QA harness (`node qa/qa-check.mjs <label>`) that reports PASS at ~59 fps with 0 page errors. Now you lead a TEAM. Read `AGENTS.md` and follow its loop. Delegate with the `task` tool to the subagents `qa`, `art-director`, `code-reviewer`, `shader-engineer` and `animator` (see `.opencode/agent/`). Run independent work in parallel where you can.

## Start from evidence
First have `qa` run `node qa/qa-check.mjs r2-baseline` and LOOK at the screenshots yourself (`qa/out/r2-baseline/`). Round 1's own verification run is in `qa/out/r1-verify/`. The defects below were observed there:

1. CRITICAL - the racing guide line renders as a washed-out pale grey band down the middle of the road; the blue-in / red-apex / green-out gradient is not visible at all, and the band is too wide and flat, hugging the centreline instead of tracing an ideal line through the corners. Rebuild it as a proper ribbon: narrower, conforming to the road surface, clearly blue on corner entry, red at the apex, green on exit (verify the colour information actually reaches the screen - check the shader's varyings/uniforms and material blending), with soft edge fade and distance fade. It must read clearly in screenshots.
2. MAJOR - terrain texture artifacts: a dark checkerboard/striped moiré band across the hillside and the cliff wall (visible left of the road and on the right-hand cliff). Fix texture repeat/filtering (mipmaps, anisotropy, correct UV scale) and add plausible surface detail (dirt/rock colour variation) so the mountainside does not read as striped tarp.
3. MAJOR - no visible sun shadows: trees, car, rocks and guardrails cast no shadows on the ground. Enable/fix the directional shadow map (shadow camera bounds fitted around the player, bias, castShadow/receiveShadow flags) so the late-afternoon light reads.
4. MAJOR - the car reads as a plain white box from the chase camera: no two-tone panda paint visible, no bumper/wheel definition, no visible body roll or wheel steering in the drift shot. Give it the 80s coupe silhouette details (bumpers, dark glass, rims, two-tone paint), visible suspension response, and spinning/steering wheels.
5. MAJOR - drift feedback missing: no tyre smoke and no skid marks in the drift screenshot despite `drifting: true` and score accumulating. Verify the smoke and skid-mark systems actually trigger (thresholds, material depth-test, render order) and are visible from the chase camera.
6. MINOR - trees are uniform cones; add scale/hue variation, visible trunks, and some shrub/rock variety on the hillside.
7. MINOR - the guardrail reads as a flat grey ribbon; give it a post-and-rail profile.

## Constraints
- Keep `window.__drift` and `window.__ready` working; the QA harness depends on them.
- `node qa/qa-check.mjs <label>` must report PASS with 0 page errors and sustained fps >= 55 before you finish.
- Do NOT start a web server or any long-running process; it is served at `http://127.0.0.1:8000/`. Do not install packages. ES modules only, three.js 0.187.0 from `./node_modules/three`. Do not delete files.

## Finish
Re-run QA until it reports PASS with no CRITICAL or MAJOR defects, then reply with a short report: what changed, the final QA verdict and test table, fps, and known remaining weaknesses.
