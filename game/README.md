# Downstream — River Kayak

A third-person river kayaking game built with three.js 0.187 (native ES modules,
no build step). Paddle a winding river through a noise-generated valley at
late afternoon: stylised trees, instanced grass, custom water shader, god rays,
bloom and an articulated paddler with IK arms.

Serve the folder (e.g. `python -m http.server 8000` or any static server) and
open `index.html`. No installation needed — three.js is vendored in
`node_modules/three` and wired up with an import map.

## Controls

| Key | Action |
| --- | ---- |
| `A` / `D` | stroke on the left / right side (a left stroke pushes the bow right) |
| `W` | automatic alternating forward strokes |
| `S` | back-paddle (brake / reverse) |
| `Q` / `E` | sweep strokes for sharper left / right turns |
| `Shift` | power strokes — faster, but drains the stamina bar |
| mouse drag | orbit the chase camera |
| mouse wheel | zoom |
| `G` | quality toggle (shadow map size, grass count, god rays, reflections, pixel ratio) |
| `H` | hide / show the help overlay |
| `Esc` | pause / resume |
| `M` | mute / unmute the procedural audio |
| `R` | restart the race (also on the finish screen) |

## The game

Seven slalom gates (red/green striped poles hanging from a wire) plus a finish
banner lie down the river. Gates register in order when the kayak threads them;
a missed gate costs +5 s. The race HUD shows gate count, total time and
penalties; the finish screen shows total / race time / penalties / best time
(`localStorage`), and `R` restarts. The title screen drifts cinematically over
the river until the first key press or click; `?play` in the URL skips it.
All audio is procedural Web Audio (river + wind ambience, blade splash panned
to the stroke side, exit drips, bird calls, gate/finish chimes, bank scrape)
created lazily on the first gesture.

`window.__kayak` additionally exposes `gatesPassed`, `gatesMissed`,
`raceTime` and `state` (`title | playing | paused | finished`);
`window.__raceDebug` exposes `teleport(x, z, heading)`, the gate list and the
finish z for tests.

Close-up inspection presets: `?shot=paddler-close|paddler-side|paddler-back|
tree-close|boulder-close|bank-wide|sun-rays` places a frozen camera 1.5-4 m
from the subject (paddler presets freeze a mid-stroke or the rest pose). The QA
harness captures all of them at 1920x1080 with `--closeups`.

UI text is deliberately free of em dashes (asserted by the harness across the
title, playing, paused and finish screens); punctuation uses middots, colons
and commas.

## Testability

- `window.__kayak` — live state: `{ position: {x,y,z}, heading (radians),
  speed, strokeCount, stamina, fps }`.
- `window.__ready` — `true` once the scene has loaded and rendered its first frame.
- `window.__debug` — `{ keys, stroke }` (raw input set + stroke machine), handy
  for automated tests.
- The render loop never throws: errors are caught and logged with
  `console.error` (first 5, then silenced).

Headless checks used during development live in `test/`:
- `node test/physics-test.mjs` — pure-logic physics smoke tests (16 checks).
- `test/cdp-probe.mjs` / `test/input-debug.mjs` — drive the real page through
  Chrome DevTools Protocol (headless chrome + swiftshader).
- `test/png-map.mjs` / `test/png-stats.mjs` — decode the probe screenshot and
  print a coarse luminance/hue map (used to verify the scene renders).

## Architecture

```
index.html            import map, canvas, HUD DOM
src/
  main.js             wiring, render loop, post FX chain, quality toggle,
                      window.__kayak / __ready
  input.js            keyboard + mouse-drag/wheel state
  camera.js           third-person chase camera (orbit, zoom, terrain clamp, shake)
  ui.js               HUD: speed/stamina bars, compass, FPS, minimap, help
  lib/noise.js        shared value-noise/fBm, river shape (meander, profile),
                      current field, wave functions (JS + GLSL constants match)
  world/
    terrain.js        210x210 heightfield: river channel carved through fBm
                      hills, vertex-coloured (bed/sand/grass/rock)
    scatter.js        instanced rocks (channel colliders) + instanced trees
    water.js          custom water ShaderMaterial (see below) + ripple/wake API
    grass.js          42k instanced grass blades + reeds at the waterline,
                      wind sway injected into a Lambert material
    sky.js            three Sky addon, low warm sun, PCF shadows that follow
                      the player (texel-snapped), hemisphere fill, fog
  kayak/
    kayak.js          parametric hull (pointed bow/stern, rocker, cambered
                      deck), cockpit rim/interior, deck lines, seat backrest
    paddler.js        torso/head hierarchy, double-bladed paddle with
                      teardrop spooned blades + ferrule, two-bone IK arms,
                      authored stroke cycle, splash callbacks
    physics.js        stroke phase machine, thrust/yaw during the pull phase,
                      anisotropic drag, river current, bank/rock collisions,
                      terrain-aware beach collision + scrape events, stamina
  game/
    race.js           slalom course: gate/finish placement + visuals, ordered
                      crossing detection, penalties, timer, best time, reset
  audio.js            procedural Web Audio ambience + events (no files)
  fx/splash.js        pooled droplet/mist particle system
  post/godrays.js     radial-blur god-ray ShaderPass (luminance mask)
```

Coordinate conventions: the kayak's bow points along local `+Z`, up is `+Y`,
and — in a right-handed frame with forward `+Z` — the boat's **right** side is
`cross(forward, up) = -X`, so **left is local `+X`**. World heading `θ` maps
forward to `(sin θ, 0, cos θ)`; `θ+` therefore turns the bow toward the boat's
left, and a left stroke (`A`) applies negative yaw (bow right), per real kayak
steering.

## Shaders

**Water** (`world/water.js`) — one `ShaderMaterial`, no image files:
- *Vertex*: three sine waves (constants shared with `lib/noise.js` so the kayak
  bobs on the same surface it renders), expanding ripple rings from paddle
  splashes, and a small surface dip behind the moving kayak.
- *Fragment*:
  - **planar reflection**: a half-res mirror render target (mirrored chase
    camera with the oblique near-clip ported from `Reflector.js`) sampled with
    normal-distorted UVs and Schlick fresnel; `G` quality falls back to the
    analytic sky colour;
  - **shallow transparency**: an analytic riverbed palette (sand / deep bed)
    blended by depth so the bed reads through the shallows;
  - procedural detail normals from a **tileable fBm `DataTexture` generated in
    code**, sampled in two anisotropic layers stretched and scrolled along the
    local flow direction so the current is visibly downstream;
  - **depth-based colour**: an analytic mirror of the terrain height function
    gives water depth per pixel — turquoise over the shallow banks, deep
    green-blue mid-channel;
  - sharp **sun specular** (reflection-direction masked) that the bloom pass
    turns into a glint;
  - **foam**: broken animated lace where depth ≈ 0 (banks), contact lace around
    channel rocks, a V-shaped **wake** behind the moving kayak, and rings
    around every registered ripple;
  - a soft contact-shadow ellipse under the hull.

**Foliage** (`world/scatter.js`, `world/grass.js`) — trees in three species
(broadleaf, conifer, birch) with merged trunk/branch geometry and canopies of
alpha-tested leaf-card quads (code-generated leaf texture), travelling wind
sway and sun back-light translucency; ~70k instanced grass blades in clumps
with baked base→tip colour gradients, travelling gust waves, distance LOD and
a sky-floor term so shadowed grass never reads black; cattails, bushes,
wildflowers and driftwood at the waterline; terrain carries baked cavity AO,
macro dry/lush patches and two-scale micro-detail.

**Sky / clouds / rays** (`world/sky.js`, `post/godrays.js`) — Preedy sky at a
10°/-30° golden-hour sun, a scrolling procedural cloud dome lit warm from the
sun side, matched warm fog, and god rays whose radial accumulation is
normalised, thresholded above the mie aureole and gated by base-pixel
luminance so shafts never veil dark foreground.

**Splash** (`fx/splash.js`) — point-sprite shader with life-based size/alpha.

## Performance notes

- One directional shadow map (2048 high / 1024 low) fitted to the player and
  snapped to the shadow-texel grid to avoid shimmer.
- `G` drops grass to ~28%, shrinks the shadow map, disables god rays and caps
  the pixel ratio at 1.
- All instancing: grass, reeds, rocks, trees are single draw calls each.

## Known weaknesses

- Boulder crack relief is albedo-only (a derivative normal bump burned white
  specular veins along the crack ridges, so it was removed); at extreme range
  the domes flatten to albedo shading by design.
- Leaf/needle cards stay stylised at <1.5 m (alpha-tested quads); canopies
  close well at gameplay distance.
- God-ray shafts read pale over the bright bloom halo; the warm tint is limited
  by the ACES rolloff.
- Water depth colouring uses an analytic approximation of the terrain, so the
  foam band can sit a few centimetres off the rendered shoreline.
- Reflection RT is half-res MSAA + tent blur: smooth but slightly soft at
  extreme grazing angles.
- Sky is a stylised scrolling cloud band; the sun disc reads as a compact
  warm glow rather than a crisp disc.
- Headless swiftshader runs at ~2 fps; the QA harness measures ~57-58 fps at
  1280×720 on this machine.
- Scratch probe scripts (`qa/probe-*.mjs`, `qa/scatter.bak.js`, `probe-*.mjs`,
  `peek-stroke.mjs`) and chrome test profiles under `test/` are development
  leftovers kept per the no-delete rule (gitignored).