Round 4 of 5. Round 3 fixed tyre smoke (faint wisps, car readable mid-drift), skid marks render, the car gained two-tone panda paint with dark glass, spoked rims, red taillights and tyre contact shadows, trees/shrubs/rocks vary on the hillside, and the racing line now traces corner apexes; my verification runs (`qa/out/r3-verify/`, `qa/out/r3-close/`) report QA PASS at ~60 fps sustained with 0 page errors, handbrake drift 28° slip with clean recovery. Now you lead a TEAM. Read `AGENTS.md` and follow its loop. Delegate with the `task` tool to the subagents `qa`, `art-director`, `code-reviewer`, `shader-engineer` and `animator` (see `.opencode/agent/`). Run independent work in parallel where you can.

## Start from evidence
First have `qa` run `node qa/qa-check.mjs r4-baseline --closeups` and LOOK at the screenshots yourself. Round 3's verification runs are in `qa/out/r3-verify/` and `qa/out/r3-close/`. The defects below were observed there:

1. MAJOR - the cliff/valley side still reads as a flat, unlit brown-grey WALL with a hard straight top edge cutting across the horizon (left half of `09-corner-line.png`, both `r3-verify` shots). It is the cliff-side terrain seen edge-on: untextured, unlit, ending in a visible mesh boundary. Fix so the valley reads as sunlit depth: brighten the cliff-side terrain with sky/hemi light and a haze gradient toward the valley floor, push the terrain edge far enough out (or add layered distant-mountain silhouettes with atmospheric fade) that no hard boundary is visible from the road or from the closeup cameras.
2. MAJOR - vertical wood-grain striping on the tan cliff and hillside faces (top-centre of `09-corner-line.png`, top-left of `07-closeup-wheels.png`): texture banding from stretched UVs. Fix the terrain/cliff material UV scale, mipmaps and anisotropy, or blend colour variation from world-space noise so large faces do not show stripes.
3. MAJOR - racing line colour: only the red apex segment is visible; there is no blue entry and no green exit anywhere (`09-corner-line.png`), and the near-camera segment is a wide saturated purple band (`r3-verify/02-driving.png`). Fix the vertex-colour mapping along the ribbon so entry=blue, apex=red, exit=green are all visible in a corner closeup, narrow the ribbon, and fade the segment under/near the camera.
4. MINOR - car rear-end details (`07-closeup-wheels.png`): the black rear bumper slab protrudes past the body silhouette; tyres render as washed-out light grey discs instead of dark rubber. Fix bumper proportions and darken tyre material while keeping rims bright.
5. MINOR - driving feel (user report): QA fps is fine, so focus on responsiveness: steering should apply near-instantly with a short ramp, throttle build quick, chase camera tight during drifts with a slight FOV kick at speed. Keep drift stability: QA must still show >= 20° handbrake slip and clean recovery.

## Constraints
- Keep `window.__drift` and `window.__ready` working; the QA harness depends on them.
- `node qa/qa-check.mjs <label>` (and with `--closeups`) must report PASS with 0 page errors and sustained fps >= 55 before you finish.
- Do NOT start a web server or any long-running process; it is served at `http://127.0.0.1:8000/`. Do not install packages. ES modules only, three.js 0.187.0 from `./node_modules/three`. Do not delete files.

## Finish
Re-run QA until it reports PASS with no CRITICAL or MAJOR defects, then reply with a short report: what changed, the final QA verdict and test table, fps, and known remaining weaknesses.
