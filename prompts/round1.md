You are building a complete, polished browser game in this folder: a third-person **river kayaking game** with realistic, good-looking real-time graphics using three.js. Work autonomously until it is finished; do not stop to ask questions.

## Hard constraints (the environment)
- three.js 0.187.0 is already installed in `./node_modules/three`. There is NO network access and you must not install anything. Do not use a bundler or build step.
- Use native ES modules with an import map in `index.html`:
  `"three": "./node_modules/three/build/three.module.js"`, `"three/addons/": "./node_modules/three/examples/jsm/"`.
  You may use three.js addons (e.g. EffectComposer, passes, Sky) but write the key shaders yourself where it matters (water, grass, god rays).
- Do NOT start a web server or any long-running process; it will be served and tested for you at `http://localhost:8000/`. You may run quick checks such as `node --check <file>`.
- Do not delete files. Keep everything inside this folder.
- Structure the code into focused modules under `src/` (for example `main.js`, `world/terrain.js`, `world/water.js`, `world/grass.js`, `world/sky.js`, `kayak/kayak.js`, `kayak/paddler.js`, `kayak/physics.js`, `input.js`, `camera.js`, `post/godrays.js`, `ui.js`). Keep each file readable.

## The scene
- A winding river through a valley: carved terrain banks (procedural noise heightfield), rocks, some trees (simple stylised but well-lit), reeds near the banks.
- **Water**: custom shader. Layered scrolling normal detail (procedural or generated in-code, no image files), Fresnel reflection of the sky colour, a sharp sun specular glint, depth-based colour (shallow turquoise near the banks to deep green-blue in the middle, use a depth or distance-to-bank approximation), soft foam where water meets the banks and rocks, and visible flow in the river's downstream direction. Small waves in the vertex shader. A wake and ripples behind the kayak and around paddle strokes would be excellent.
- **Sky and sun**: physically inspired sky (three's Sky addon or your own), a low warm sun (late afternoon), directional sunlight with soft shadows (PCFSoft or VSM, shadow camera fitted to the area around the player), hemisphere/ambient fill, light fog/atmospheric perspective that matches the sky colour.
- **Sun rays**: screen-space god rays (radial blur from the sun's screen position with occlusion mask) as a post-processing pass, plus bloom on the sun glint. Tone mapping ACES Filmic, sRGB output.
- **Grass**: tens of thousands of instanced grass blades on the banks with a custom vertex shader for wind sway, colour variation, and lighting that matches the sun; it must not grow on the water.
- Target 60 fps on a mid-range GPU. Add a quality toggle (key `G`) that lowers shadow map size, grass count and disables god rays.

## The kayak and paddler (most important gameplay part)
- A sit-in kayak modelled from three.js geometry (a lathed/shaped hull, cockpit rim, deck lines), not a box.
- A person seated in the cockpit: torso, head with helmet, upper arms, forearms, hands, life vest. Build it as a hierarchy so the joints can rotate.
- A double-bladed paddle held in both hands. The paddle and arms must actually animate: a real stroke cycle (catch at the toes, pull back to the hip, exit, recovery), torso rotation with the stroke, blades dipping into the water on the correct side. Hands must stay on the paddle shaft during the whole cycle (solve the arms with simple two-bone IK toward the hand positions on the shaft).
- Splash particles and ripples when a blade enters and leaves the water.

## Controls and physics
- `A` = stroke on the LEFT side, `D` = stroke on the RIGHT side (like a real kayak: a left stroke pushes the bow right, a right stroke pushes it left). Holding `W` = automatic alternating forward strokes. `S` = back-paddle (brake / reverse). `Q`/`E` = sweep strokes for sharper turns. `Shift` = power strokes (faster but tires the paddler: a stamina bar).
- Physics: each stroke applies forward thrust and yaw torque during the pull phase only; linear and angular drag (more drag sideways than forward so it tracks straight); the river current pushes the kayak downstream and is stronger in the middle; gentle bobbing and roll from waves; collision with banks and rocks (push back, lose speed, small bump).
- Camera: third-person chase camera with smooth follow; mouse drag to orbit; mouse wheel to zoom.
- HUD: speed, stamina, a small minimap or compass/heading, and a short controls help overlay that can be hidden with `H`.

## Testability (required)
Expose `window.__kayak` with live read-only state: `{ position: {x,y,z}, heading /*radians*/, speed, strokeCount, stamina, fps }` and set `window.__ready = true` once the scene has finished loading and rendered its first frame. Never throw in the render loop; catch and log errors with `console.error`.

## Finish
When done, run `node --check` on every JS file, then write `README.md` describing the controls, architecture and each shader. Then reply with a short summary of what you built and anything you know is still weak.
