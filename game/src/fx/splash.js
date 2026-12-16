// Splash particles for blade entry/exit spray: a single pooled Points system
// carrying two kinds (branched in-shader via aKind):
//   kind 0 - droplets: tiny (1.5-3 px visible) hard-edged streaky specks,
//            warm white, launched 2.5-4 m/s biased along the blade swing,
//            gravity 9.8, they land and fade on the surface (long life).
//   kind 1 - mist: ~10-14 px soft puffs, alpha ~0.10, fade in ~0.3 s,
//            grow x2 over a short life.
import * as THREE from 'three';

const MAX = 900;
const G = 9.8;

export function createSplash(scene) {
  const positions = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);      // remaining 0..1
  const rate = new Float32Array(MAX);      // life decay per second (1/lifetime)
  const vel = new Float32Array(MAX * 3);
  const size = new Float32Array(MAX);      // sprite pixel size
  const kind = new Float32Array(MAX);      // 0 droplet, 1 mist
  const grow = new Float32Array(MAX);      // mist: extra size factor at end of life

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
  geo.setAttribute('aRate', new THREE.BufferAttribute(rate, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  geo.setAttribute('aGrow', new THREE.BufferAttribute(grow, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uPixelRatio: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aLife;
      attribute float aRate;
      attribute float aSize;
      attribute float aKind;
      attribute float aGrow;
      varying float vLife;
      varying float vKind;
      varying float vRate;
      uniform float uPixelRatio;
      void main() {
        vLife = aLife;
        vKind = aKind;
        vRate = aRate;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float age01 = 1.0 - aLife;
        float growF = mix(1.0, 1.0 + aGrow * age01, step(0.5, aKind));
        float px = aSize * growF * uPixelRatio;
        gl_PointSize = clamp(px, 1.0, 48.0 * uPixelRatio);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */`
      varying float vLife;
      varying float vKind;
      varying float vRate;
      void main() {
        if (vLife <= 0.0) discard; // dead pool slot: never rasterise
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        vec3 col;
        float a;
        if (vKind > 0.5) {
          // mist: soft radial falloff, faint, fade in ~0.3 s then out
          float ageSec = (1.0 - vLife) / max(vRate, 1e-3);
          float fadeIn = smoothstep(0.0, 0.3, ageSec);
          float fadeOut = smoothstep(0.0, 0.3, vLife);
          a = smoothstep(0.5, 0.05, d) * 0.10 * fadeIn * fadeOut;
          col = vec3(0.97, 0.95, 0.90);
        } else {
          // droplet: hard edge, warm white
          a = smoothstep(0.30, 0.18, d) * (0.5 + 0.5 * smoothstep(0.0, 0.35, vLife));
          col = vec3(0.97, 0.94, 0.88);
        }
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;

  // dir: world-space blade velocity (THREE.Vector3); speed: base m/s (2.5-4).
  function spawn(x, y, z, dir, speed, count, mistCount) {
    // horizontal bias direction from the blade swing (fallback: random)
    let bx = dir ? dir.x : 0, bz = dir ? dir.z : 0;
    let bl = Math.hypot(bx, bz);
    if (bl < 0.15) {
      const a = Math.random() * Math.PI * 2;
      bx = Math.cos(a); bz = Math.sin(a); bl = 1;
    } else { bx /= bl; bz /= bl; }

    for (let i = 0; i < count; i++) {
      const k = cursor;
      cursor = (cursor + 1) % MAX;
      positions[k * 3] = x + (Math.random() - 0.5) * 0.10;
      positions[k * 3 + 1] = y + 0.02 + Math.random() * 0.10;
      positions[k * 3 + 2] = z + (Math.random() - 0.5) * 0.10;
      // rotate the blade direction by up to ~55 deg, speed 2.5-4 m/s split
      // between horizontal (biased along the swing) and vertical (the arc)
      const rot = (Math.random() - 0.5) * 1.9;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const hx = (bx * cr - bz * sr), hz = (bx * sr + bz * cr);
      const sp = speed * (0.8 + Math.random() * 0.4);
      const hv = sp * (0.55 + Math.random() * 0.30);
      const vv = sp * (0.45 + Math.random() * 0.35);
      vel[k * 3] = hx * hv;
      vel[k * 3 + 1] = vv;
      vel[k * 3 + 2] = hz * hv;
      const lifetime = 0.9 + Math.random() * 0.5; // longer than the old 0.62 s
      life[k] = 1;
      rate[k] = 1 / lifetime;
      size[k] = 2.5 + Math.random() * 2.5; // sprite px -> ~1.5-3 px visible disc
      kind[k] = 0;
      grow[k] = 0;
    }
    for (let i = 0; i < mistCount; i++) {
      const k = cursor;
      cursor = (cursor + 1) % MAX;
      positions[k * 3] = x + (Math.random() - 0.5) * 0.22;
      positions[k * 3 + 1] = y + 0.04 + Math.random() * 0.10;
      positions[k * 3 + 2] = z + (Math.random() - 0.5) * 0.22;
      vel[k * 3] = bx * speed * 0.18 + (Math.random() - 0.5) * 0.3;
      vel[k * 3 + 1] = 0.25 + Math.random() * 0.2;
      vel[k * 3 + 2] = bz * speed * 0.18 + (Math.random() - 0.5) * 0.3;
      const lifetime = 0.45 + Math.random() * 0.25; // short
      life[k] = 1;
      rate[k] = 1 / lifetime;
      size[k] = 10 + Math.random() * 4; // px
      kind[k] = 1;
      grow[k] = 1; // x2 by end of life
    }
  }

  function update(dt) {
    let any = false;
    for (let k = 0; k < MAX; k++) {
      if (life[k] <= 0) continue;
      any = true;
      life[k] -= dt * rate[k];
      const isMist = kind[k] > 0.5;
      if (!isMist) {
        vel[k * 3 + 1] -= G * dt;
        const drag = 1 - 1.1 * dt;
        vel[k * 3] *= drag;
        vel[k * 3 + 2] *= drag;
      } else {
        const drag = 1 - 0.8 * dt;
        vel[k * 3] *= drag;
        vel[k * 3 + 1] *= drag;
        vel[k * 3 + 2] *= drag;
      }
      positions[k * 3] += vel[k * 3] * dt;
      positions[k * 3 + 1] += vel[k * 3 + 1] * dt;
      positions[k * 3 + 2] += vel[k * 3 + 2] * dt;
      if (!isMist) {
        // land on the surface and fade there instead of dying instantly
        if (positions[k * 3 + 1] < 0.015) {
          positions[k * 3 + 1] = 0.015;
          if (vel[k * 3 + 1] < 0) vel[k * 3 + 1] *= -0.22; // tiny splash-back
        }
      }
      if (positions[k * 3 + 1] < -0.05) life[k] = 0;
    }
    if (any) {
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aLife.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aKind.needsUpdate = true;
      geo.attributes.aRate.needsUpdate = true;
      geo.attributes.aGrow.needsUpdate = true;
    }
  }

  return {
    spawn, update,
    setPixelRatio(r) { mat.uniforms.uPixelRatio.value = r; },
  };
}