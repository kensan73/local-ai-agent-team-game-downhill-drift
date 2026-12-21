You are building a complete, polished browser game in this folder: a third-person **arcade mountain drift racing game** — an 80s-era coupe sliding through hairpins on a winding mountain pass (touge) descent — with realistic, good-looking real-time graphics using three.js. Work autonomously until it is finished; do not stop to ask questions.

## Hard constraints (the environment)
- three.js 0.187.0 is already installed in `./node_modules/three`. There is NO network access and you must not install anything. Do not use a bundler or build step.
- Use native ES modules with an import map in `index.html` (already set up):
  `"three": "./node_modules/three/build/three.module.js"`, `"three/addons/": "./node_modules/three/examples/jsm/"`.
  You may use three.js addons (e.g. EffectComposer, passes, Sky) but write the key shaders yourself where it matters (road, racing line, skid marks).
- Do NOT start a web server or any long-running process; it will be served and tested for you at `http://localhost:8000/`. You may run quick checks such as `node --check <file>`.
- Do not delete files. Keep everything inside this folder.
- Structure the code into focused modules under `src/` (for example `main.js`, `world/mountain.js`, `world/road.js`, `world/scenery.js`, `car/car.js`, `car/physics.js`, `line/racingline.js`, `input.js`, `camera.js`, `ui.js`). Keep each file readable.

## The scene
- A mountain pass descent: a winding two-lane asphalt road with switchbacks and hairpins, carved down a mountainside from a summit start to a valley-base finish. One side is a hillside (pines, rocks, scrub); the other drops away to a valley floor with distant haze and ridgelines.
- **Road**: an asphalt ribbon that follows the terrain (build the heightfield around the road's centreline so the road sits flush). White edge lines, a darker worn racing groove along the ideal line, guardrail posts + rail on the cliff side, occasional roadside markers. The surface should read as asphalt (procedural noise detail, no image files), with subtle patches and tar lines.
- **Racing guide line (key feature)**: a thin ribbon projected on the road showing the ideal racing line through the upcoming corners — blue entering a corner, red at the apex, green on exit — fading out with distance ahead. Custom shader; it must be clearly visible in screenshots and help the player read the course.
- **Sky and sun**: physically inspired sky (three's Sky addon or your own), a low warm late-afternoon sun, directional sunlight with soft shadows (PCFSoft or VSM, shadow camera fitted around the player), hemisphere fill, valley haze / atmospheric perspective matching the sky. Bloom on sun glints, ACES Filmic tone mapping, sRGB output. Screen-space god rays through the trees would be excellent.
- **Scenery**: tens of thousands of instanced pines and shrubs on the hillside, scattered rocks, all with colour variation and sun-matched lighting. The road itself must stay clear of vegetation.
- Target 60 fps on a mid-range GPU. Add a quality toggle (key `G`) that lowers shadow map size, tree/grass counts and disables god rays.

## The car (most important gameplay part)
- A boxy 1980s coupe built from three.js geometry — NOT a box: two-box sedan/hatchback silhouette with a slightly sloped rear, front and rear bumpers, fixed headlights (emissive, glowing in the dusk light), dark tinted glass windows, side mirrors, wheels with rims and tyre sidewalls. Two-tone "panda" paint scheme (light lower body, darker upper/bonnet) with a glossy clear-coat look. Do not use any real brand names, model names or trademarks in code, text or geometry naming — it is a generic 80s coupe.
- The car must visibly react to driving: body roll into corners, nose dive under braking, squat under acceleration, wheels steering with input and spinning with speed.
- Drift feedback: tyre smoke puffs from the rear wheels during slides, and fading skid marks left on the road while the slip angle is high (trail quads or a render-target trail).

## Controls and physics (arcade, not a simulation)
- `W` = throttle, `S` = brake (and reverse at rest), `A`/`D` or arrow keys = steer, `Space` = handbrake (kicks the rear out to start a drift), `R` = reset onto the road, `H` hides the help overlay.
- **Arcade drift model** (the same proven pattern as an arcade ski-carve game): the car has a heading and a velocity as separate 2D vectors on the road plane. Steering rotates the heading and applies lateral force; grip gradually rotates the velocity toward the heading, and grip falls off with speed and with the handbrake — the difference between heading and velocity is the slip angle, i.e. the drift. Gravity pulls the car downhill along the road slope; brakes and drag keep speed manageable. Counter-steering should feel natural and recoverable.
- Drift scoring: points accumulate while slip angle is above a threshold, with a combo multiplier for a sustained drift and a bonus for completing a hairpin.
- Collisions: guardrails, trees and rocks push back and cost speed; driving off the road (past the edge lines) onto dirt slows the car heavily.
- Course: a continuous run from summit to base, roughly 2–3 km of road mixing fast sweepers with tight hairpins, ending at a finish line that shows a results overlay (time, drift score) with `R` to restart.
- Camera: third-person chase camera with smooth follow; it should look toward the direction of travel rather than the car's heading, so drifts are clearly visible; slight FOV increase with speed.
- HUD: speed in km/h, drift score with combo indicator, elapsed time, and a short controls help overlay.

## Testability (required)
Expose `window.__drift` with live read-only state: `{ position: {x,y,z}, heading /*radians*/, speed, driftAngle /*radians, heading-velocity*/, drifting /*bool*/, score, progress /*0..1 along the course*/, timeMs, fps }` and set `window.__ready = true` once the scene has finished loading and rendered its first frame. Never throw in the render loop; catch and log errors with `console.error`.

## Finish
When done, run `node --check` on every JS file, then write `README.md` describing the controls, architecture and each shader. Then reply with a short summary of what you built and anything you know is still weak.
