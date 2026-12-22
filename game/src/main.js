// Entry point: builds the world, runs the fixed-step physics + render loop,
// handles scoring, quality toggle (G), reset (R), help (H) and exposes the
// QA hooks window.__drift / window.__ready.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { clamp, damp } from './utils.js';
import { Track } from './world/track.js';
import { buildTerrain } from './world/terrain.js';
import { buildRoad } from './world/road.js';
import { computeRacingLine, buildRacingLineMesh } from './line/racingline.js';
import { buildScenery } from './world/scenery.js';
import { buildSky, updateSun } from './world/sky.js';
import { buildPost, updateGodRays } from './fx/post.js';
import { SkidMarks } from './fx/skidmarks.js';
import { Smoke } from './fx/smoke.js';
import { buildCar } from './car/car.js';
import { CarPhysics } from './car/physics.js';
import { Input } from './input.js';
import { ChaseCamera } from './camera.js';
import { UI } from './ui.js';

function boot() {
  const container = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    CONFIG.camera.fovBase, window.innerWidth / window.innerHeight, 0.3, 9000
  );

  // ---- World -------------------------------------------------------------
  const track = new Track();
  scene.add(buildTerrain(track));
  const line = computeRacingLine(track);
  scene.add(buildRoad(track, line));

  // ---- Finish gate: posts + crossbeam + FINISH banner (fs = length - 26,
  // same spot as the checkered plane; physics.finished triggers at s > length-27).
  {
    const half = CONFIG.road.halfWidth;
    const f = { pos: new THREE.Vector3(), tangent: new THREE.Vector3() };
    track.sample(track.length - 26, f);
    const gate = new THREE.Group();
    gate.position.copy(f.pos);
    gate.rotation.y = Math.atan2(f.tangent.x, f.tangent.z);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.6 });
    const postGeo = new THREE.BoxGeometry(0.22, 4.4, 0.22);
    for (const sx of [-1, 1]) {
      // Lateral +/- (half + 1.35): outside the guardrail (railOff = half + 1.15
      // in road.js) and outside the cliff-side car body reach (clamp half + 0.15
      // + 0.89 half-width = half + 1.04), so on the cliff side the car can never
      // clip a post. The hill-side clamp is wider (half + 4.2 centre), so the car
      // may visually pass a post there; accepted as cosmetic (posts are thin and
      // only near the finish line).
      const p = new THREE.Mesh(postGeo, postMat);
      p.position.set(sx * (half + 1.35), 2.2, 0);
      p.castShadow = false;
      gate.add(p);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 3.0, 0.25, 0.25), postMat);
    beam.position.y = 4.0;
    beam.castShadow = false;
    gate.add(beam);
    // Banner: generated canvas - checkered border + bold FINISH.
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 128;
    const g2 = cv.getContext('2d');
    g2.fillStyle = '#141414';
    g2.fillRect(0, 0, 512, 128);
    const cs = 16;
    for (let x = 0; x < 512 / cs; x++) {
      for (let y = 0; y < 128 / cs; y++) {
        if (x === 0 || y === 0 || x === 512 / cs - 1 || y === 128 / cs - 1) {
          g2.fillStyle = (x + y) % 2 ? '#eee' : '#111';
          g2.fillRect(x * cs, y * cs, cs, cs);
        }
      }
    }
    g2.fillStyle = '#fff';
    g2.font = 'bold 58px sans-serif';
    g2.textAlign = 'center';
    g2.textBaseline = 'middle';
    g2.fillText('FINISH', 256, 66);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(half * 2 + 1.0, 1.2),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
    );
    banner.position.y = 3.2;
    banner.rotation.y = Math.PI; // face oncoming drivers (was mirrored from the approach)
    banner.castShadow = false;
    gate.add(banner);
    scene.add(gate);
  }
  const racingLine = buildRacingLineMesh(track, line);
  scene.add(racingLine);

  let qualityLevel = 'high';
  const scenery = buildScenery(track, CONFIG.quality[qualityLevel]);
  scene.add(scenery.group);

  const skyRig = buildSky(scene, renderer);
  const post = buildPost(renderer, scene, camera);

  const skids = new SkidMarks(scene);
  const smoke = new Smoke(scene);

  const carModel = buildCar();
  carModel.root.rotation.order = 'YXZ'; // yaw then local pitch (slope alignment)
  scene.add(carModel.root);

  // Fake contact shadow: radial-gradient blob under the car so it sits on the
  // ground in close-ups (real shadow map is soft/offset at this sun angle).
  const contactShadow = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 5.0),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false,
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.05;
    m.renderOrder = 2;
    carModel.root.add(m);
    return m;
  })();

  const physics = new CarPhysics(track, scenery.obstacles);
  const chase = new ChaseCamera(camera);
  const input = new Input();
  const ui = new UI();

  // ---- Scoring state -----------------------------------------------------
  const scoreState = {
    score: 0, combo: 1, driftTime: 0, grace: 0, hairpins: 0, timeMs: 0,
  };

  function resetCarToRoad() {
    const near = track.nearest(physics.pos.x, physics.pos.z);
    physics.reset(near.s);
    skids.clearLast();
  }

  function fullRestart() {
    physics.reset(0);
    scoreState.score = 0;
    scoreState.combo = 1;
    scoreState.driftTime = 0;
    scoreState.grace = 0;
    scoreState.hairpins = 0;
    scoreState.timeMs = 0;
    skids.clearLast();
    ui.hideResults();
  }

  // ---- Adaptive performance ------------------------------------------------
  // Real GPUs at fullscreen/DPR2 are fill-rate bound where headless QA is
  // not, so fps can only be judged from the live frame time. One-way ladder:
  // 1) internal render scale 0.8, 2) god rays off, 3) bloom off, 4) low preset.
  // Manual G override always stays available.
  const perf = { scale: 1, step: 0, lowT: 0, cool: 3, maxStep: 5 };
  function perfPixelRatio() {
    return Math.min(window.devicePixelRatio, CONFIG.quality[qualityLevel].pixelRatio) * perf.scale;
  }
  function applyPerfScale() {
    renderer.setPixelRatio(perfPixelRatio());
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.composer.setPixelRatio(perfPixelRatio());
    post.composer.setSize(window.innerWidth, window.innerHeight);
  }
  function updatePerf(dt) {
    perf.cool -= dt;
    if (perf.step >= perf.maxStep || perf.cool > 0) return;
    perf.lowT = fpsEma < 45 ? perf.lowT + dt : Math.max(0, perf.lowT - dt * 2);
    if (perf.lowT < 2.5) return;
    perf.lowT = 0; perf.cool = 3; perf.step += 1;
    if (perf.step === 1) { perf.scale = 0.8; applyPerfScale(); ui.toast('Performance: render scale 80%'); }
    else if (perf.step === 2) { post.godRays.enabled = false; ui.toast('Performance: god rays off'); }
    else if (perf.step === 3) { post.bloom.enabled = false; ui.toast('Performance: bloom off'); }
    else if (perf.step === 4) { applyQuality('low'); ui.toast('Performance: low quality'); }
    else { perf.scale *= 0.8; skyRig.sun.castShadow = false; applyPerfScale(); ui.toast('Performance: shadows off'); }
  }
  window.__perf = perf; // QA/debug: adaptive-perf state.

  // ---- Quality toggle ----------------------------------------------------
  function applyQuality(level) {
    qualityLevel = level;
    const q = CONFIG.quality[level];
    applyPerfScale();
    post.bloom.enabled = q.bloom;
    post.godRays.enabled = q.godRays;

    skyRig.sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    if (skyRig.sun.shadow.map) {
      skyRig.sun.shadow.map.dispose();
      skyRig.sun.shadow.map = null;
    }

    // Assign the full stored count on 'high' (not min() against the current,
    // one-way, count); clamp to the total placed instances on 'low'.
    const setCount = (mesh, lowMax) => {
      const high = mesh.userData.highCount;
      mesh.count = level === 'high' ? high : Math.min(lowMax, high);
    };
    setCount(scenery.trees, CONFIG.quality.low.trees);
    setCount(scenery.shrubs, CONFIG.quality.low.shrubs);
    setCount(scenery.rocks, CONFIG.quality.low.rocks);
    // Rebuild the obstacle hash so culled instances stop colliding.
    scenery.setObstacles();
  }
  applyQuality('high');

  // ---- Keys --------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyG') applyQuality(qualityLevel === 'high' ? 'low' : 'high');
    if (e.code === 'KeyH') ui.toggleHelp();
    if (e.code === 'KeyR') {
      if (physics.finished) fullRestart();
      else resetCarToRoad();
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.composer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- Car visuals -------------------------------------------------------
  const _fwd = new THREE.Vector3();
  const _rgt = new THREE.Vector3();
  const _qaT = new THREE.Vector3();
  const _emitVel = new THREE.Vector3();
  const _prevL = { x: 0, y: 0, z: 0 };
  const _prevR = { x: 0, y: 0, z: 0 };
  let chassisRoll = 0, chassisPitch = 0, slopePitch = 0;

  function wheelWorld(side, out) {
    // side: -1 left, +1 right (car-local x); rear axle at local z = -1.25.
    _fwd.set(Math.sin(physics.heading), 0, Math.cos(physics.heading));
    _rgt.set(-_fwd.z, 0, _fwd.x);
    // Match the wheel offset used by buildCar (tyres stand proud of the clad).
    const wx = CONFIG.car.trackWidth / 2 + 0.22;
    const x = physics.pos.x + _rgt.x * side * wx - _fwd.x * 1.25;
    const z = physics.pos.z + _rgt.z * side * wx - _fwd.z * 1.25;
    out.x = x; out.z = z;
    out.y = track.terrainHeight(x, z) + 0.02;
    return out;
  }

  function updateCarVisuals(dt) {
    carModel.root.position.copy(physics.pos);
    carModel.root.rotation.y = physics.heading;

    // Match the road gradient so wheels stay planted on slopes: a level car
    // body sinks its rear wheels into the ground on a descent (user report).
    const fx = Math.sin(physics.heading), fz = Math.cos(physics.heading);
    const hF = track.terrainHeight(physics.pos.x + fx * 1.25, physics.pos.z + fz * 1.25);
    const hB = track.terrainHeight(physics.pos.x - fx * 1.25, physics.pos.z - fz * 1.25);
    slopePitch = damp(slopePitch, Math.atan2(hB - hF, 2.5), 8, dt);
    carModel.root.rotation.x = slopePitch;

    // Body roll/pitch/steer amplitudes tuned to read clearly from the chase cam.
    const rollTarget = -physics.steer * Math.min(1, physics.speed / 16) * 0.16;
    const pitchTarget = input.throttle ? -0.032 : input.brake && physics.speed > 2 ? 0.05 : 0;
    chassisRoll = damp(chassisRoll, rollTarget, 7, dt);
    chassisPitch = damp(chassisPitch, pitchTarget, 5, dt);
    carModel.chassis.rotation.z = chassisRoll;
    carModel.chassis.rotation.x = chassisPitch;

    const steerAngle = physics.steer * 0.50;
    for (const g of carModel.steerGroups) g.rotation.y = steerAngle;
    for (const w of carModel.wheels) w.rotation.x = physics.wheelSpin;

    // Ease the contact blob when the car hops off the tarmac (no instant snap).
    const csTarget = physics.offroad ? 0.35 : 1;
    contactShadow.material.opacity += (csTarget - contactShadow.material.opacity) * Math.min(1, dt * 6);
  }

  function updateFx(dt) {
    const driftingHard = physics.drifting || (input.handbrake && physics.speed > 6);
    if (driftingHard) {
      wheelWorld(-1, _prevL);
      wheelWorld(1, _prevR);
      const l = skids.lastPos(0);
      const r = skids.lastPos(1);
      skids.addSegment(0, l, _prevL);
      skids.addSegment(1, r, _prevR);
      _emitVel.set(physics.vel.x, 0, physics.vel.y);
      // Smoke seeded per rear wheel (wider plume) from the two contact patches.
      smoke.update(dt, true, _prevL, _emitVel,
        Math.min(1, Math.abs(physics.slip) / 0.5), _prevR);
    } else {
      skids.clearLast();
      smoke.update(dt, false, null, null, 0);
    }
    skids.update(dt);
  }

  // ---- Scoring -----------------------------------------------------------
  function updateScore(dt) {
    if (physics.finished) return;
    scoreState.timeMs += dt * 1000;
    if (physics.drifting) {
      scoreState.driftTime += dt;
      scoreState.grace = 0;
      const rate = CONFIG.score.perSecondBase *
        clamp(physics.speed / 20, 0, 2.2) *
        clamp(Math.abs(physics.slip) / 0.35, 0.2, 2.4);
      scoreState.combo = 1 + Math.min(
        CONFIG.score.comboMax - 1,
        Math.floor(scoreState.driftTime / CONFIG.score.comboGrowTime)
      );
      scoreState.score += rate * scoreState.combo * dt;
    } else {
      scoreState.grace += dt;
      if (scoreState.grace > CONFIG.score.comboGrace) {
        scoreState.combo = 1;
        scoreState.driftTime = 0;
      }
    }
    if (physics.events.hairpinBonus > 0 && physics.drifting) {
      scoreState.hairpins += physics.events.hairpinBonus;
      scoreState.score += CONFIG.score.hairpinBonus * physics.events.hairpinBonus;
      ui.toast(`HAIRPIN  +${CONFIG.score.hairpinBonus * physics.events.hairpinBonus}`);
    }
  }

  // ---- QA hooks ----------------------------------------------------------
  const driftState = {
    position: { x: 0, y: 0, z: 0 },
    heading: 0, speed: 0, driftAngle: 0, drifting: false,
    score: 0, progress: 0, timeMs: 0, fps: 0, finished: false,
  };
  window.__drift = driftState;
  window.__scene = scene; // QA/debug: scene graph inspection.
  window.__renderer = renderer; // QA/debug: renderer/shadow state inspection.
  window.__camera = camera; // QA/debug: camera inspection / close-up framing.
  window.__track = track; // QA/debug: track geometry for teleport-to-corner shots.
  window.__qaTeleport = (s) => { physics.reset(s); skids.clearLast(); chase._init = false; }; // QA: place car at arc-length s; chase snaps instead of lerping from the old spot.

  // QA: drop the car 55 m before the finish at 24 m/s so a run finishes fast.
  window.__qaFinish = () => {
    const fs = track.length - 55;
    physics.reset(fs);
    const f = { tangent: new THREE.Vector3() };
    track.sample(fs, f);
    physics.vel.set(f.tangent.x * 24, f.tangent.z * 24);
    skids.clearLast();
    chase._init = false;
  };

  // QA autopilot hook: track length + centerline sampling for test steering.
  const _qaOut = { pos: new THREE.Vector3(), tangent: new THREE.Vector3(), right: new THREE.Vector3() };
  window.__qa = {
    len: track.length,
    sample(s) {
      track.sample(s, _qaOut);
      return { tan: [_qaOut.tangent.x, _qaOut.tangent.z] };
    },
  };

  // ---- Main loop ---------------------------------------------------------
  const FIXED = 1 / 120;
  // Reused after the finish: no per-step allocation for the coasting input.
  const NO_INPUT = { throttle: false, brake: false, handbrake: false, steerTarget: 0 };
  let acc = 0;
  let last = performance.now();
  let fpsEma = 60;
  let firstFrame = true;

  function frame(now) {
    requestAnimationFrame(frame);
    try {
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.25) dt = 0.25;
      fpsEma += (1 / Math.max(dt, 1e-4) - fpsEma) * 0.05;
      updatePerf(dt);

      // Fixed-step physics.
      const inp = input.sample();
      acc += dt;
      let steps = 0;
      while (acc >= FIXED && steps < 8) {
        physics.step(FIXED, physics.finished ? NO_INPUT : inp);
        acc -= FIXED;
        steps++;
      }
      if (steps === 8) acc = 0;

      updateScore(dt);
      updateCarVisuals(dt);
      updateFx(dt);
      chase.update(physics, dt, physics.speed);

      // QA close-up camera override (qa/qa-check.mjs --closeups). Inert unless set.
      // qc.off/look are car-relative {f,r,u} components, re-evaluated every
      // frame so the car stays framed while moving; qc.pos/target are static.
      if (window.__qaCam) {
        const qc = window.__qaCam;
        if (qc.off) {
          const h = physics.heading;
          const fx = Math.sin(h), fz = Math.cos(h);
          const rx = -fz, rz = fx;
          const o = qc.off;
          const lk = qc.look || { f: 0, r: 0, u: 0 };
          camera.position.set(
            physics.pos.x + fx * o.f + rx * o.r,
            physics.pos.y + o.u,
            physics.pos.z + fz * o.f + rz * o.r,
          );
          camera.up.set(0, 1, 0);
          _qaT.set(
            physics.pos.x + fx * lk.f + rx * lk.r,
            physics.pos.y + lk.u,
            physics.pos.z + fz * lk.f + rz * lk.r,
          );
          camera.lookAt(_qaT);
        } else {
          camera.position.copy(qc.pos);
          camera.up.set(0, 1, 0);
          // Plain object target: pass components (lookAt(obj) would NaN the matrix).
          camera.lookAt(qc.target.x, qc.target.y, qc.target.z);
        }
        if (qc.fov && camera.fov !== qc.fov) { camera.fov = qc.fov; camera.updateProjectionMatrix(); }
      }

      // Racing line + sun + god rays follow the car.
      racingLine.material.uniforms.uTime.value = now / 1000;
      racingLine.material.uniforms.uCarPos.value.copy(physics.pos);
      scenery.pineSway.value = now / 1000;
      updateSun(skyRig.sun, skyRig.sunDir, physics.pos);
      // Haze band is camera-centred: it was origin-centred, so once the course
      // took the car >1 km from the origin its cylinder wall crossed the view
      // as a hard-edged white/grey slab (r5 QA 04/05/06).
      skyRig.hazeBand.position.set(physics.pos.x, skyRig.hazeY, physics.pos.z);
      // God rays: occluded when a ridge blocks the sun ray from the car.
      let sunVisible = true;
      {
        const sd = skyRig.sunDir;
        for (let t = 25; t <= 400; t += 25) {
          const sx = physics.pos.x + sd.x * t;
          const sy = physics.pos.y + sd.y * t;
          const sz = physics.pos.z + sd.z * t;
          if (track.terrainHeight(sx, sz) > sy) { sunVisible = false; break; }
        }
      }
      updateGodRays(post.godRays, camera, skyRig.sunDir, sunVisible, dt);

      if (physics.finished && ui.elResults.classList.contains('hidden')) {
        ui.showResults({
          timeMs: scoreState.timeMs,
          score: scoreState.score,
          hairpins: scoreState.hairpins,
        });
      }
      ui.update({
        timeMs: scoreState.timeMs,
        score: scoreState.score,
        combo: scoreState.combo,
        speed: physics.speed,
      });

      if (post.godRays.enabled || post.bloom.enabled) post.composer.render();
      else renderer.render(scene, camera);

      // QA state.
      driftState.position.x = physics.pos.x;
      driftState.position.y = physics.pos.y;
      driftState.position.z = physics.pos.z;
      driftState.heading = physics.heading;
      driftState.speed = physics.speed;
      driftState.driftAngle = physics.slip;
      driftState.drifting = physics.drifting;
      driftState.score = scoreState.score;
      driftState.progress = clamp(physics.s / track.length, 0, 1);
      driftState.timeMs = scoreState.timeMs;
      driftState.fps = fpsEma;
      driftState.finished = physics.finished;

      if (firstFrame) {
        firstFrame = false;
        window.__ready = true;
      }
    } catch (err) {
      console.error('frame error', err);
    }
  }
  requestAnimationFrame(frame);
}

boot();