# Touge Drift

A third-person arcade mountain drift racer in the browser, built with three.js
(0.187.0) as native ES modules — no bundler, no build step. Drive a boxy 1980s
coupe down a 2.4 km switchback touge descent at late-afternoon light: drift the
six hairpins, chain combos, and reach the base before the sun goes down.

## Run

The game is served statically (any static file server works):

```
npx serve .        # or python3 -m http.server, nginx, …
```

Open `http://127.0.0.1:8000/`. An import map in `index.html` maps `three` and
`three/addons/` to the local `node_modules/three` copies, so no network access
is needed at runtime.

## Controls

| Key | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake / reverse |
| `A` `D` / `←` `→` | Steer (left / right) |
| `Space` | Handbrake (kick the tail out) |
| `R` | Reset to road |
| `G` | Toggle graphics quality (high / low) |
| `H` | Hide / show the help panel |

Drift scoring: points per second of slip angle, combo multiplier grows while a
drift is sustained (1.6 s grace), hairpins pay a bonus. Collisions cost speed;
off-road grip and drag drop hard.

## Architecture

```
index.html            import map + entry, HUD container
src/
  main.js             orchestrator: boot(), fixed-step physics loop,
                      scoring, quality toggle, QA hooks
  config.js           all tuning constants (car, camera, sky, quality, score)
  utils.js            math helpers, seeded noise (mulberry32/value/fbm), SpatialHash
  input.js            keyboard state, e.code based
  camera.js           chase camera with speed FOV and damped follow
  ui.js               HUD (speed/score/time), help panel, results overlay, toasts
  world/
    track.js          course as straight/arc primitives resampled at 2 m;
                      heightfield queries, spatial hash, hairpin metadata
    terrain.js        world-space heightfield mesh, grass/rock/dirt zoning
    road.js           road ribbon mesh flush with terrain, asphalt shader
    scenery.js        instanced pines / shrubs / rocks, wind sway, ridgeline bands
    sky.js            three/addons Sky, sun + shadow light, hemisphere, fog, PMREM env
  line/
    racingline.js     racing-guide ribbon with entry/apex/exit shader
  fx/
    post.js           EffectComposer: bloom -> god rays -> OutputPass
    skidmarks.js      ring-buffer skid quad buffer with per-vertex age fade
    smoke.js          tyre-smoke Points with soft-circle shader
  car/
    car.js            coupe built from geometry, materials, contact shadow
    physics.js        arcade drift model (heading vs velocity vectors)
qa/
  qa-check.mjs        headless-Firefox QA driver (autopilot, screenshots, defects)
  wd.mjs              minimal W3C WebDriver client for geckodriver
  trap.html           error/console trap copy of the game page
```

The track is defined as an ordered list of straights and arcs in
`world/track.js`, resampled every 2 m; `track.terrainHeight(x, z)` lets every
system (road placement, scenery scattering, car ground contact) query the same
heightfield, so asphalt stays flush with the hillside.

## Shaders

- **Asphalt (`world/road.js`)** — `MeshStandardMaterial` + `onBeforeCompile`
  fragment injection: value-noise grain, fbm patch mix, tar-crack lines,
  worn racing groove darkening, white edge lines and dashed centre line, all
  in world space so the texture never swims.
- **Racing line (`line/racingline.js`)** — custom `ShaderMaterial` ribbon:
  blue at entry, red at apex, green at exit, alpha faded by distance from the
  car and by progress, animated dash flow.
- **Sky (`world/sky.js`)** — three.js `Sky` (Preetham) for the dome, matched
  `FogExp2` for valley haze, warm low sun as shadow-casting directional light,
  hemisphere fill, and a PMREM environment map generated from the sky so
  metals and paint have something to reflect.
- **God rays (`fx/post.js`)** — screen-space radial blur from the sun's screen
  position over a luminance mask of the HDR buffer (no depth pass), warm-tinted
  shafts with radial falloff, occluded when a ridge blocks the sun.
- **Bloom (`fx/post.js`)** — `UnrealBloomPass` thresholded above the sky's real
  HDR luminance so only the sun disc and specular hits glow.
- **Terrain (`world/terrain.js`)** — standard material + fragment injection:
  grass/dry/rock/dirt zoning by slope and side-of-road, horizontal strata
  bands on cliff faces, a second detail octave with distance fade.
- **Scenery (`world/scenery.js`)** — instanced foliage with a vertex-shader
  wind sway (height-weighted sine per instance).
- **Tyre smoke (`fx/smoke.js`)** — `Points` with a procedural soft-circle
  fragment shader, per-particle age/size/alpha.
- **Skid marks (`fx/skidmarks.js`)** — preallocated ring buffer of quads with
  per-vertex birth age; the fragment fades old marks out without any texture.

## Testability / QA

`window.__ready` becomes `true` after the first rendered frame;
`window.__drift` exposes `{ position, heading, speed, driftAngle, drifting,
score, progress, timeMs, fps }`; `window.__qa` exposes track sampling for test
steering. The render loop never throws (errors are caught and logged).

```
node qa/qa-check.mjs <label>
```

boots the game in headless Firefox through geckodriver (W3C WebDriver),
autopilots the car along the course, exercises handbrake drift, quality
toggle and reset, captures screenshots to `qa/out/<label>/` and prints a
PASS/FAIL defect table. `qa/wd.mjs` is the tiny WebDriver client;
`qa/trap.html` records console errors and page exceptions.