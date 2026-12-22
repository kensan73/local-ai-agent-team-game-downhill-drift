Round 5 of 5 - the final polish round. Round 4 fixed the racing-line gradient (blue entry / red apex / green exit all trace corner apexes), removed the flat valley wall (terrain now dissolves into haze), lifted road albedo so markings/skids/contact shadows read, darkened tyres and tucked bumpers inside the car silhouette, and tuned steer damping and camera pull-in; my verification run (`qa/out/r4-verify/`, with `--closeups`) reports QA PASS at 60.1 fps sustained with 0 page errors and 32° handbrake slip. Now you lead a TEAM. Read `AGENTS.md` and follow its loop. Delegate with the `task` tool to the subagents `qa`, `art-director`, `code-reviewer`, `shader-engineer` and `animator` (see `.opencode/agent/`). Run independent work in parallel where you can.

## Start from evidence
First have `qa` run `node qa/qa-check.mjs r5-baseline --closeups` and LOOK at the screenshots yourself. Round 4's verification run is in `qa/out/r4-verify/`. This is the LAST round: finish the game to a shippable state. The items below were observed there or are round 4's own reported weaknesses:

1. MAJOR - drift feedback consistency: in `r4-verify/03-drift.png` the car is mid-drift (`drifting: true`) but tyre smoke is nearly invisible and there are no skid marks on the road behind it. Make skid marks lay down continuously while drifting and keep smoke at a moderate, readable level (visible puffs at the tyres, not opaque clouds, not absent). The QA drift screenshot must show BOTH skid marks and smoke.
2. MAJOR - endgame polish: a results overlay exists (`physics.finished`, results UI, R restarts). Verify it actually appears on finish with time/score/drift stats and that restart is clean; make the finish itself legible in the world (checkered gate or banner across the road at the finish point) so the player sees the end coming. QA must confirm the results flow end-to-end (you may extend the harness additively, e.g. a `--finish` mode that teleports or fast-forwards to the finish line; do not break existing modes or assertions).
3. MINOR - vertical wood-grain striping still visible on the tan cliff face (top-left of `07-closeup-wheels.png`): finish the UV/noise fix so large faces are stripe-free.
4. MINOR - round 4's reported weaknesses, pick up what is cheap and high-impact: blown-out sun disc (add subtle bloom or disc structure), road lacks micro-detail (normal/roughness variation so asphalt is not flat), tree hue variety minimal.
5. MINOR - no rail collision: the car can sit on the shoulder and the rail clips at point-blank closeups. Add a simple push-back so the car cannot pass the guardrail.
6. MINOR - driving feel (user report): QA fps is fine, so this is responsiveness only - steering near-instant with a short ramp, tight chase cam in drifts, slight FOV kick at speed. Keep drift stability: QA must still show >= 20° handbrake slip and clean recovery.

## Constraints
- Keep `window.__drift` and `window.__ready` working; the QA harness depends on them.
- `node qa/qa-check.mjs <label>` (and with `--closeups`) must report PASS with 0 page errors and sustained fps >= 55 before you finish.
- Do NOT start a web server or any long-running process; it is served at `http://127.0.0.1:8000/`. Do not install packages. ES modules only, three.js 0.187.0 from `./node_modules/three`. Do not delete files.

## Finish
Re-run QA until it reports PASS with no CRITICAL or MAJOR defects, then reply with a short report: what changed, the final QA verdict and test table, fps, and known remaining weaknesses.
