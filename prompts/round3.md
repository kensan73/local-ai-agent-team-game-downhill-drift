Round 3 of 5. Round 2 fixed the critical defects: the racing line now shows colour (blue entry, red apex), sun shadows work (trees, car, guardrails all cast), tyre smoke and skid marks appear during drifts, the guardrail has a post-and-rail profile, and the car gained two-tone trim; my verification run (`qa/out/r2-verify/`) reports QA PASS at 60.0 fps sustained with 0 page errors. Now you lead a TEAM. Read `AGENTS.md` and follow its loop. Delegate with the `task` tool to the subagents `qa`, `art-director`, `code-reviewer`, `shader-engineer` and `animator` (see `.opencode/agent/`). Run independent work in parallel where you can.

## Start from evidence
First have `qa` run `node qa/qa-check.mjs r3-baseline` and LOOK at the screenshots yourself. Round 2's verification run is in `qa/out/r2-verify/`. The defects below were observed there:

1. MAJOR - the racing line ribbon is coloured but reads as a solid, opaque, wide stripe (see `02-driving.png`: a flat blue band from under the camera to the horizon). Make it narrower (roughly half the current width), translucent (alpha-blended or additive with a soft glow edge), fading out at BOTH the near end (do not draw under the camera) and the far end, with a smooth blue -> red -> green gradient along its length. It must trace the ideal line through corners - offset toward the apex on entry and exit - not sit flat on the centreline.
2. MAJOR - a flat dark band cuts across the middle of the screen at the horizon (left and centre, beyond the road, visible in both shots) reading as an unlit wall with a hard top edge. Investigate what it is (cliff-side terrain material/lighting, or a missing/mis-shaded valley floor) and fix it so the valley reads as sunlit depth with atmospheric haze, not a black stripe.
3. MAJOR - tyre smoke is overdone: in `03-drift.png` huge opaque clouds completely hide the car. Reduce particle size, count and opacity, add soft radial falloff and shorter lifetimes so the car and road stay readable mid-drift; skid marks must remain visible on the road.
4. MAJOR - wheel contact readability (user report): wheels look sunk into the road because the contact patch is invisible against dark asphalt. Add a subtle contact shadow (dark decal or AO blob under each tyre and under the car) and ensure the rim edges catch light so the tyre silhouette reads.
5. MAJOR - driving feel (user report): the car feels less responsive than a tight arcade racer. Tune input-to-response latency (steering applies immediately, throttle builds quickly), tighten the chase camera follow during drifts so counter-steer reads clearly, and add a slight FOV/speed kick. Drift physics must stay stable: QA must still show >= 20° slip on handbrake and clean recovery.
6. MINOR - trees are still uniform cones: add scale/hue/lean variation, a few shrubs, and vary rock shapes.
7. MAJOR - extend the QA harness additively with a `--closeups` mode: place the camera close to the car (wheels, front three-quarter) and close to a corner (racing line) and save those shots, so wheel contact and line quality can be judged in stills. Do not break the existing default mode or its assertions.

## Constraints
- Keep `window.__drift` and `window.__ready` working; the QA harness depends on them.
- `node qa/qa-check.mjs <label>` must report PASS with 0 page errors and sustained fps >= 55 before you finish.
- Do NOT start a web server or any long-running process; it is served at `http://127.0.0.1:8000/`. Do not install packages. ES modules only, three.js 0.187.0 from `./node_modules/three`. Do not delete files.

## Finish
Re-run QA until it reports PASS with no CRITICAL or MAJOR defects, then reply with a short report: what changed, the final QA verdict and test table, fps, and known remaining weaknesses.
