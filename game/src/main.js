// Entry point: builds the world, wires modules together, runs the render loop
// and exposes window.__kayak / window.__ready for testing.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { waveHeight, meander, terrainHeight, RIVER } from './lib/noise.js';
import { createSkyAndLights } from './world/sky.js';
import { createTerrain } from './world/terrain.js';
import { createScatter, SPAWN } from './world/scatter.js';
import { createWater } from './world/water.js';
import { createGrass } from './world/grass.js';
import { createKayak } from './kayak/kayak.js';
import { createPaddler } from './kayak/paddler.js';
import { createPhysics } from './kayak/physics.js';
import { createSplash } from './fx/splash.js';
import { createInput } from './input.js';
import { createCamera } from './camera.js';
import { createGodRayPass } from './post/godrays.js';
import { createUI } from './ui.js';
import { createRace } from './game/race.js';
import * as audio from './audio.js'; // ANIM-C: procedural audio (splash/drip/scrape/chime)

const container = document.getElementById('game');

// --- renderer / scene / camera ------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // r187: PCF is the soft filter
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 4000);

// --- world ----------------------------------------------------------------------
const skyRig = createSkyAndLights(scene);
scene.add(createTerrain());
const scatter = createScatter();
scene.add(scatter.group);
const water = createWater(scene);
water.uniforms.uSunDir.value.copy(skyRig.sunDir);
water.uniforms.uSkyColor.value.copy(skyRig.skyHorizonColor);
water.uniforms.uSunColor.value.copy(skyRig.sunTint);
const grass = createGrass(scene);

const kayak = createKayak();
scene.add(kayak.group);
kayak.group.rotation.order = 'YXZ';
const paddler = createPaddler(kayak.group, kayak.seat);

const physics = createPhysics(scatter.colliders, SPAWN);
const splash = createSplash(scene);
splash.setPixelRatio(renderer.getPixelRatio());

const input = createInput(renderer.domElement);
const chaseCam = createCamera(camera, renderer.domElement);
const ui = createUI(scatter.colliders);

// --- race + game state machine --------------------------------------------------
const race = createRace(scene, SPAWN);
scene.add(race.group);
race.setKayakProvider((x, z, heading) => {
  physics.state.x = x;
  physics.state.z = z;
  physics.state.heading = heading;
  physics.state.vx = 0;
  physics.state.vz = 0;
  physics.state.omega = 0;
  physics.state.speed = 0;
  physics.state.grounded = false;
  physics.state.bump = 0;
});

let gameState = 'title'; // 'title' | 'playing' | 'paused' | 'finished'
let muted = false;
let titleAngle = 0.6;

function startGame() {
  if (gameState !== 'title') return;
  gameState = 'playing';
  ui.hideTitle();
  audio.init(); // first user gesture
  chaseCam.snap();
}
function restartRace() {
  physics.reset();
  race.reset(physics.state); // re-arm gates from the spawn position
  gameState = 'playing';
  ui.hideFinish();
  ui.setPaused(false);
  chaseCam.snap();
}
race.onEvent = (type, data) => {
  if (type === 'gate') ui.showToast(`Gate ${data.index + 1}/${race.gates.length}`);
  else if (type === 'miss') ui.showToast('Missed gate +5 s');
  else if (type === 'finish') {
    gameState = 'finished';
    ui.showFinish({
      total: race.total, raceTime: race.raceTime,
      penalties: race.penalties, best: race.bestTime,
    });
  }
};
if (new URLSearchParams(window.location.search).has('play')) {
  gameState = 'playing';
  ui.hideTitle();
}
renderer.domElement.addEventListener('pointerdown', startGame);

// --- close-up camera presets (?shot=name, frozen subject, 1.5-4 m) -----------
const SHOT = new URLSearchParams(window.location.search).get('shot');
if (SHOT) { gameState = 'playing'; ui.hideTitle(); }
const _sp = new THREE.Vector3();
const _so = new THREE.Vector3();
const _sl = new THREE.Vector3();
let shotPhase = null; // null = at rest, number = frozen mid-stroke phase
shotPhase = (SHOT === 'paddler-close' || SHOT === 'paddler-side') ? 0.25 : null;
function applyShotPreset(st) {
  switch (SHOT) {
    case 'paddler-close': { // front three-quarter, mid-stroke
      shotPhase = 0.25;
      kayak.group.updateMatrixWorld();
      _so.set(1.5, 1.05, 1.6).applyQuaternion(kayak.group.quaternion);
      kayak.group.localToWorld(_sp.copy(kayak.seat));
      camera.position.copy(_sp).add(_so);
      camera.lookAt(_sp.x, _sp.y + 0.5, _sp.z);
      break;
    }
    case 'paddler-side': { // side view, mid-stroke
      shotPhase = 0.25;
      _so.set(2.1, 0.85, 0.15).applyQuaternion(kayak.group.quaternion);
      kayak.group.localToWorld(_sp.copy(kayak.seat));
      camera.position.copy(_sp).add(_so);
      camera.lookAt(_sp.x, _sp.y + 0.45, _sp.z);
      break;
    }
    case 'paddler-back': { // back three-quarter, at rest
      shotPhase = null;
      _so.set(-1.1, 1.3, -2.1).applyQuaternion(kayak.group.quaternion);
      kayak.group.localToWorld(_sp.copy(kayak.seat));
      camera.position.copy(_sp).add(_so);
      camera.lookAt(_sp.x, _sp.y + 0.5, _sp.z);
      break;
    }
    case 'tree-close': {
      const t = scatter.treeSpots[3] || scatter.treeSpots[0];
      camera.position.set(t.x + 2.6, t.y + 2.0, t.z + 2.6);
      camera.lookAt(t.x, t.y + 3.0, t.z);
      break;
    }
    case 'boulder-close': {
      const c = scatter.colliders[0] || { x: st.x, z: st.z + 4, r: 1 };
      camera.position.set(c.x + 1.8, 1.2, c.z + 1.8);
      camera.lookAt(c.x, 0.15, c.z);
      break;
    }
    case 'bank-wide': {
      const z = SPAWN.z + 26;
      const x = meander(z) + RIVER.halfWidth + 7;
      camera.position.set(x, terrainHeight(x, z) + 2.2, z);
      camera.lookAt(meander(z + 34) - 2, 0.6, z + 34);
      break;
    }
    case 'sun-rays': {
      const z = SPAWN.z + 10;
      const x = meander(z);
      camera.position.set(x, 2.4, z);
      _sl.copy(camera.position).addScaledVector(skyRig.sunDir, 50);
      _sl.y += 3;
      camera.lookAt(_sl);
      break;
    }
    default:
      // unknown preset: fall back to the chase framing
      shotPhase = null;
      chaseCam.snap();
      chaseCam.update(dt, input, st);
      break;
  }
}

// splash / ripple wiring
let lastRippleT = -10;
paddler.setSplashCallback((pos, kind, stroke) => {
  const side = stroke ? stroke.side : 1;
  if (kind === 'entry') {
    splash.spawn(pos.x, 0.06, pos.z, paddler.bladeState.vel, 3.4, 26, 5);
    water.addRipple(pos.x, pos.z, 1.3);
    lastRippleT = clockTime;
    audio.splash(side); // ANIM-C: blade-entry splash, panned to the stroke side
  } else {
    splash.spawn(pos.x, 0.05, pos.z, paddler.bladeState.vel, 2.2, 14, 3);
    water.addRipple(pos.x, pos.z, 0.5);
    audio.drip(side); // ANIM-C: blade-exit drips
  }
});

// ANIM-C: bank scrape -> scrape sound + a few sand-spray droplets at the hull
physics.onScrape = (bankSign) => {
  audio.scrape(bankSign * 0.6);
  const st0 = physics.state;
  splash.spawn(st0.x, 0.05, st0.z, null, 1.1, 6, 2);
};

// --- post-processing --------------------------------------------------------------
const size = new THREE.Vector2();
renderer.getSize(size);
// MSAA verified clean (0 vs 4) after the water-shader speckle fix; 4 keeps
// terrain/grass edges crisp for ~1 fps
const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
// HDR clamp before bloom: the Sky sun disc is ~6e4 linear; UnrealBloom's wide
// mips smear even a small ultra-bright pixel into a frame-wide white wash.
// Hue-preserving clamp (scale by uMax/max-channel, don't min() per channel):
// the disc keeps its warm golden hue instead of clipping to flat white, while
// staying >1 after ACES so bloom + god rays still see a hot core.
const hdrClamp = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uMax: { value: 40 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uMax; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float m = max(c.r, max(c.g, c.b));
      float s = m > 1e-4 ? min(m, uMax) / m : 0.0;
      gl_FragColor = vec4(c * s, 1.0);
    }`,
});
composer.addPass(hdrClamp);
// threshold 24: the clamped disc (40) blooms warm; the broad near-sun mie
// halo (5-20) stays under threshold so it cannot smear a frame-wide wash.
// 24 (not 20) trims the bloom skirt so the sun reads as a compact disc+glow
// and sun-facing slopes keep grass detail (round-5 re-balance)
const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.12, 0.25, 24.0);
composer.addPass(bloom);
const godrays = createGodRayPass();
composer.addPass(godrays.pass);
composer.addPass(new OutputPass());
// adopt the renderer's pixel ratio so the post chain is not half-res on hidpi
composer.setSize(window.innerWidth, window.innerHeight);
// debug handle for render diagnostics (pass enable/disable, fog, sky)
window.__post = { bloom, godrays, composer, camera, renderer, scene };

// --- water mirror reflection RT -------------------------------------------------
// Half-res mirror render of terrain + trees + sky + clouds (water, grass and
// splash hidden for speed; paddler + hull stay so they reflect). Mirror camera
// and oblique near-clip ported from three/addons/objects/Reflector.js (r187).
// MSAA (4x) on the half-res RT: kills the stair-step jaggies on reflected
// tree lines; tent blur in water.js smears what is left. reflScale drops to
// quarter-res on low quality (paired with uReflBlur=0 there).
const reflRT = new THREE.WebGLRenderTarget(640, 360, { type: THREE.HalfFloatType, samples: 4 });
let reflOn = true;
let reflScale = 0.5;
const reflCam = new THREE.PerspectiveCamera();
const splashPoints = scene.children.find((o) => o.isPoints) || null;
const _rtex = new THREE.Matrix4();
const _rplane = new THREE.Plane();
const _rclip = new THREE.Vector4();
const _rq = new THREE.Vector4();
const _rn = new THREE.Vector3(0, 1, 0);
const _rzero = new THREE.Vector3(0, 0, 0);
const _rfwd = new THREE.Vector3();
const _rtgt = new THREE.Vector3();
water.uniforms.uReflTex.value = reflRT.texture;

// rock contact foam: feed the 12 colliders NEAREST the kayak each frame into
// uRockFoam[12] (insertion select, no per-frame allocation)
const _rkIdx = new Int32Array(12);
const _rkD = new Float32Array(12);
let _rkCount = 0;
function updateRockFoam(kx, kz) {
  const colliders = scatter.colliders;
  _rkCount = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const dx = c.x - kx, dz = c.z - kz;
    const d = dx * dx + dz * dz;
    if (_rkCount < 12) {
      let j = _rkCount++;
      while (j > 0 && _rkD[j - 1] > d) { _rkD[j] = _rkD[j - 1]; _rkIdx[j] = _rkIdx[j - 1]; j--; }
      _rkD[j] = d; _rkIdx[j] = i;
    } else if (d < _rkD[11]) {
      let j = 11;
      while (j > 0 && _rkD[j - 1] > d) { _rkD[j] = _rkD[j - 1]; _rkIdx[j] = _rkIdx[j - 1]; j--; }
      _rkD[j] = d; _rkIdx[j] = i;
    }
  }
  const slot = water.uniforms.uRockFoam.value;
  for (let i = 0; i < 12; i++) {
    if (i < _rkCount) {
      const c = colliders[_rkIdx[i]];
      slot[i].set(c.x, c.z, c.r, 0.30 + c.r * 0.12);
    } else {
      slot[i].set(0, 0, 0, 0);
    }
  }
}

function renderReflection() {
  camera.updateMatrixWorld();
  // mirrored chase camera about y=0 (Reflector.js: reflect view, negate, add)
  reflCam.position.set(camera.position.x, -camera.position.y, camera.position.z);
  camera.getWorldDirection(_rfwd);
  _rtgt.copy(camera.position).add(_rfwd);
  _rtgt.y = -_rtgt.y;
  reflCam.up.set(0, -1, 0);
  reflCam.lookAt(_rtgt);
  reflCam.near = camera.near;
  reflCam.far = camera.far;
  reflCam.updateMatrixWorld();
  reflCam.projectionMatrix.copy(camera.projectionMatrix);
  // texture matrix from the UNmodified projection, as in Reflector.js
  _rtex.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  _rtex.multiply(reflCam.projectionMatrix);
  _rtex.multiply(reflCam.matrixWorldInverse);
  _rtex.multiply(water.mesh.matrixWorld);
  water.uniforms.uTextureMatrix.value.copy(_rtex);
  // oblique near clip at the water plane (Lengyel, via Reflector.js)
  _rplane.setFromNormalAndCoplanarPoint(_rn, _rzero);
  _rplane.applyMatrix4(reflCam.matrixWorldInverse);
  _rclip.set(_rplane.normal.x, _rplane.normal.y, _rplane.normal.z, _rplane.constant);
  const pm = reflCam.projectionMatrix;
  _rq.x = (Math.sign(_rclip.x) + pm.elements[8]) / pm.elements[0];
  _rq.y = (Math.sign(_rclip.y) + pm.elements[9]) / pm.elements[5];
  _rq.z = -1.0;
  _rq.w = (1.0 + pm.elements[10]) / pm.elements[14];
  _rclip.multiplyScalar(2.0 / _rclip.dot(_rq));
  pm.elements[2] = _rclip.x;
  pm.elements[6] = _rclip.y;
  pm.elements[10] = _rclip.z + 1.0 - 0.06;
  pm.elements[14] = _rclip.w;

  water.mesh.visible = false;
  grass.group.visible = false;
  if (splashPoints) splashPoints.visible = false;
  renderer.shadowMap.autoUpdate = false;
  try {
    renderer.setRenderTarget(reflRT);
    renderer.render(scene, reflCam);
    renderer.setRenderTarget(null);
  } finally {
    renderer.shadowMap.autoUpdate = true;
    water.mesh.visible = true;
    grass.group.visible = true;
    if (splashPoints) splashPoints.visible = true;
  }
}

// --- quality toggle -----------------------------------------------------------------
let highQuality = true;
function applyQuality() {
  grass.setQuality(highQuality);
  if (scatter.setQuality) scatter.setQuality(!highQuality);
  skyRig.setShadowMapSize(highQuality ? 2048 : 1024);
  skyRig.setClouds(highQuality);
  godrays.setEnabled(highQuality);
  reflOn = highQuality;
  water.uniforms.uReflOn.value = highQuality ? 1 : 0;
  // low quality: skip the tent blur and run the mirror RT at quarter res
  water.uniforms.uReflBlur.value = highQuality ? 1 : 0;
  reflScale = highQuality ? 0.5 : 0.25;
  const pr = highQuality ? Math.min(window.devicePixelRatio, 2) : 1;
  renderer.setPixelRatio(pr);
  composer.setPixelRatio(pr);
  splash.setPixelRatio(pr);
  onResize();
  ui.showToast(highQuality ? 'Quality: high' : 'Quality: low');
}
input.onKey((code) => {
  if (code === 'KeyG') { highQuality = !highQuality; applyQuality(); return; }
  if (code === 'KeyH') { ui.toggleHelp(); return; }
  if (gameState === 'title') { startGame(); return; } // any key starts and is honoured
  if (code === 'Escape') {
    if (gameState === 'playing') { gameState = 'paused'; ui.setPaused(true); }
    else if (gameState === 'paused') { gameState = 'playing'; ui.setPaused(false); }
    return;
  }
  if (code === 'KeyM') {
    muted = !muted;
    audio.setMuted(muted);
    ui.showToast(muted ? 'Sound off' : 'Sound on');
    return;
  }
  if (code === 'KeyR' && gameState !== 'title') restartRace();
});

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  const rw = Math.max(160, Math.floor(w * reflScale));
  const rh = Math.max(90, Math.floor(h * reflScale));
  reflRT.setSize(rw, rh);
  water.uniforms.uReflTexel.value.set(1 / rw, 1 / rh);
  reflCam.aspect = w / h;
  reflCam.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// --- testability hooks -----------------------------------------------------------------
const kayakState = {
  position: { x: 0, y: 0, z: 0 },
  heading: 0,
  speed: 0,
  vx: 0,
  vz: 0,
  strokeCount: 0,
  stamina: 1,
  fps: 0,
  gatesPassed: 0,
  gatesMissed: 0,
  raceTime: 0,
  state: 'title',
};
window.__kayak = kayakState;
window.__ready = false;
window.__debug = { keys: input.keys, stroke: physics.stroke, ui };

// --- main loop -----------------------------------------------------------------------------
const timer = new THREE.Timer();
timer.connect(document);
let clockTime = 0;
let fpsEma = 60;
let errorCount = 0;
let firstFrameDone = false;

function frame() {
  try {
    timer.update();
    const rawDt = timer.getDelta();
    const dt = Math.min(rawDt, 0.05);
    clockTime += dt;
    fpsEma += (1 / Math.max(rawDt, 1e-4) - fpsEma) * 0.06;

    // physics + animation (frozen on title/paused/finished and on shot presets)
    const playing = gameState === 'playing' && !SHOT;
    if (playing) physics.update(dt, input, clockTime);
    const st = physics.state;
    if (playing) race.update(dt, st);
    if (SHOT) {
      // frozen pose for the close-up presets
      if (shotPhase !== null) {
        physics.stroke.active = true;
        physics.stroke.side = 1;
        physics.stroke.phase = shotPhase;
        physics.stroke.type = 'forward';
      } else {
        physics.stroke.active = false;
      }
    }

    // kayak placement: position + wave bobbing/roll (before the paddler poses,
    // so IK and splash world positions use this frame's kayak transform)
    const bobY = waveHeight(st.x, st.z, clockTime) * 0.6;
    const e = 0.7;
    // left vector is (cos h, -sin h): hR samples the boat's right (-X) side
    const hR = waveHeight(st.x - Math.cos(st.heading) * e, st.z + Math.sin(st.heading) * e, clockTime);
    const hL = waveHeight(st.x + Math.cos(st.heading) * e, st.z - Math.sin(st.heading) * e, clockTime);
    const hF = waveHeight(st.x + Math.sin(st.heading) * e, st.z + Math.cos(st.heading) * e, clockTime);
    const hB = waveHeight(st.x - Math.sin(st.heading) * e, st.z - Math.cos(st.heading) * e, clockTime);
    kayak.group.position.set(st.x, bobY, st.z);
    kayak.group.rotation.y = st.heading;
    kayak.group.rotation.x = (hB - hF) / (2 * e) * 0.8;   // pitch
    kayak.group.rotation.z = (hR - hL) / (2 * e) * 0.9;   // roll

    paddler.update(physics.stroke, dt, clockTime);

    // continuous paddle ripples while a blade is buried (not on frozen presets)
    if (!SHOT && paddler.bladeState.inWater && clockTime - lastRippleT > 0.22) {
      water.addRipple(paddler.bladeState.worldPos.x, paddler.bladeState.worldPos.z, 0.3);
      lastRippleT = clockTime;
    }

    // water follows the kayak; rock foam feeds the 12 nearest colliders
    water.setKayak(st.x, st.z, Math.sin(st.heading), Math.cos(st.heading), st.speed / 3.5);
    updateRockFoam(st.x, st.z);
    water.update(clockTime);
    audio.update(dt, st); // ANIM-C: speed-reactive river ambience + bird scheduler

    // world updates
    grass.update(clockTime);
    splash.update(dt);
    skyRig.follow(st.x, st.z);
    skyRig.updateClouds(clockTime);
    if (gameState === 'title') {
      // slow cinematic drift over the river behind the title card
      titleAngle += dt * 0.12;
      camera.position.set(st.x + Math.sin(titleAngle) * 8, 2.6, st.z + Math.cos(titleAngle) * 8);
      camera.lookAt(st.x, 0.9, st.z);
    } else if (SHOT) {
      applyShotPreset(st);
    } else {
      chaseCam.update(dt, input, st);
    }
    godrays.update(camera, kayak.group.position, skyRig.sunDir, clockTime, dt);

    // HUD + test state
    ui.update(st, fpsEma, race, gameState);
    kayakState.position.x = st.x;
    kayakState.position.y = kayak.group.position.y;
    kayakState.position.z = st.z;
    kayakState.heading = st.heading;
    kayakState.speed = st.speed;
    kayakState.vx = st.vx;
    kayakState.vz = st.vz;
    kayakState.strokeCount = st.strokeCount;
    kayakState.stamina = st.stamina;
    kayakState.fps = fpsEma;
    kayakState.gatesPassed = race.gatesPassed;
    kayakState.gatesMissed = race.gatesMissed;
    kayakState.raceTime = race.raceTime;
    kayakState.state = gameState;

    if (reflOn) renderReflection();
    composer.render();

    if (!firstFrameDone) {
      firstFrameDone = true;
      window.__ready = true;
    }
  } catch (err) {
    if (errorCount < 5) {
      console.error('[kayak] frame error:', err);
      errorCount++;
    }
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);