// Third-person chase camera: smooth follow, mouse-drag orbit, wheel zoom,
// terrain clamp and collision shake.
import * as THREE from 'three';
import { terrainHeight, clamp } from './lib/noise.js';

export function createCamera(camera, canvas) {
  let yawOffset = 0;     // user orbit offset around the kayak
  let pitch = 0.24;
  let dist = 5.0;
  // opening-shot framing: turn the look-at ~17° toward the low sun
  // (azimuth -30°) so the disc sits just above the left ridge line
  const FRAME_YAW = -0.30;

  const target = new THREE.Vector3();
  const desired = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const shake = new THREE.Vector3();

  let initialised = false;
  let fov = camera.fov;      // smoothed speed-widened fov
  let spdSm = 0;             // smoothed speed
  let roll = 0;              // smoothed yaw rate for the subtle bank

  function update(dt, input, kayakState) {
    // orbit input
    yawOffset -= input.drag.dx * 0.005;
    pitch = clamp(pitch + input.drag.dy * 0.004, 0.06, 1.2);
    input.drag.dx = 0;
    input.drag.dy = 0;
    dist = clamp(dist + input.getZoomDelta() * 0.004, 3.2, 14);

    // speed feel: fov widens with speed; chase lag loosens and the lead
    // distance grows (5.0 + speed*0.7 equivalent scaling) with speed
    spdSm += (kayakState.speed - spdSm) * (1 - Math.exp(-dt * 3));
    const sn = Math.min(spdSm, 3.5);
    const fovT = 55 + sn * 2.6;
    fov += (fovT - fov) * (1 - Math.exp(-dt * 2.5));
    if (Math.abs(fov - camera.fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const kFollow = 5 - 1.8 * clamp(spdSm / 3.5, 0, 1);
    const distEff = dist * (1 + sn * 0.14);

    const heading = kayakState.heading + yawOffset;
    const fx = Math.sin(heading), fz = Math.cos(heading);

    desired.set(
      kayakState.x - fx * distEff * Math.cos(pitch),
      1.4 + distEff * Math.sin(pitch),
      kayakState.z - fz * distEff * Math.cos(pitch)
    );

    // keep the camera above the terrain
    const groundY = terrainHeight(desired.x, desired.z) + 0.7;
    if (desired.y < groundY) desired.y = groundY;

    if (!initialised) {
      camera.position.copy(desired);
      initialised = true;
    } else {
      const k = 1 - Math.exp(-dt * kFollow);
      camera.position.lerp(desired, k);
    }

    // collision shake
    const b = kayakState.bump;
    if (b > 0.01) {
      const t = performance.now() * 0.06;
      shake.set(Math.sin(t * 1.3), Math.sin(t * 1.7 + 2), Math.cos(t * 1.1)).multiplyScalar(b * 0.12);
      camera.position.add(shake);
    }

    const tYaw = kayakState.heading + FRAME_YAW;
    target.set(
      kayakState.x + Math.sin(tYaw) * 3.0,
      1.15,
      kayakState.z + Math.cos(tYaw) * 3.0
    );
    lookAt.lerp(target, initialised ? 1 - Math.exp(-dt * 8) : 1);
    camera.lookAt(lookAt.x, lookAt.y, lookAt.z);
    // subtle bank into the turn: roll about the view axis with smoothed omega
    roll += (kayakState.omega - roll) * (1 - Math.exp(-dt * 6));
    camera.rotateZ(-roll * 0.05);
  }

  return { update, snap: () => { initialised = false; } };
}