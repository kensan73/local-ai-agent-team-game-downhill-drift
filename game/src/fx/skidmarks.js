// Fading skid marks: a preallocated ring buffer of quads laid on the road
// under the rear wheels while drifting. Per-vertex age fades them out in the
// fragment shader; old quads are recycled silently.

import * as THREE from 'three';

const MAX = 2400; // quads (4800 verts)

export class SkidMarks {
  constructor(scene) {
    this.positions = new Float32Array(MAX * 4 * 3);
    this.ages = new Float32Array(MAX * 4);      // seconds since birth (large = dead)
    this.indices = new Uint32Array(MAX * 6);
    const idx = this.indices;
    for (let q = 0; q < MAX; q++) {
      const v = q * 4, o = q * 6;
      idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2;
      idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3;
    }
    this.ages.fill(1e9);
    // Cross-width coordinate per vertex (+1/-1 at the quad rims) so the
    // fragment can feather the alpha to 0 at the edges — no hard polygon rims.
    const sides = new Float32Array(MAX * 4);
    for (let q = 0; q < MAX; q++) {
      const v = q * 4;
      sides[v] = 1; sides[v + 1] = -1; sides[v + 2] = -1; sides[v + 3] = 1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSide', new THREE.BufferAttribute(sides, 1));
    geo.setIndex(new THREE.BufferAttribute(this.indices, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 5.0 } },
      vertexShader: /* glsl */ `
        attribute float aAge;
        attribute float aSide;
        varying float vAge;
        varying float vSide;
        varying vec3 vWp;
        void main() {
          vAge = aAge;
          vSide = aSide;
          vWp = position; // mesh sits at the origin: positions are world-space
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying float vAge;
        varying float vSide;
        varying vec3 vWp;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        void main() {
          float a = 1.0 - smoothstep(0.0, uFade, vAge);
          // Feather to 0 at the quad rims; moderate peak alpha so accumulated
          // drifts tint the asphalt instead of sooting it near-black.
          float f = 1.0 - vSide * vSide;
          // Along-track world-space streak noise: rubber smear, not solid tape.
          float streak = 0.70 + 0.30 * vnoise(vWp.xz * 2.1 + vWp.y * 0.37);
          a *= 0.62 * (0.30 + 0.70 * f) * streak;
          if (a < 0.02) discard;
          gl_FragColor = vec4(0.10, 0.09, 0.085, a);
        }
      `,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'skidMarks';
    scene.add(this.mesh);

    this.next = 0;
    this._last = [null, null]; // per-wheel last position
    this.time = 0;
  }

  // prev/now: {x, y, z} world positions of a wheel contact patch.
  // NOTE: _last must be refreshed even when prev is null, otherwise the
  // ring of "last positions" never starts and no segment is ever emitted.
  addSegment(wheelIdx, prev, now) {
    let l = this._last[wheelIdx];
    if (!l) l = this._last[wheelIdx] = { x: 0, y: 0, z: 0 };
    if (!prev) {
      l.x = now.x; l.y = now.y; l.z = now.z;
      return;
    }
    const dx = now.x - prev.x, dz = now.z - prev.z;
    const d2 = dx * dx + dz * dz;
    // Teleport/stale-prev guard: a segment longer than ~1.4 m in one frame is
    // a stale _last across a teleport, not a wheel path — re-seed and skip so
    // no giant plank quad is ever laid (r5 art-director defect).
    if (d2 > 2.0 || d2 < 0.002) { l.x = now.x; l.y = now.y; l.z = now.z; return; }

    // Perpendicular for the quad width (~0.36 m twin-track read).
    const len = Math.sqrt(d2) || 1;
    const px = -dz / len * 0.21, pz = dx / len * 0.21;
    const q = this.next;
    this.next = (this.next + 1) % MAX;
    const v = q * 4;
    const y = 0.07; // lift clear of the road ribbon (p.y + 0.02) to avoid z-fight
    const p = this.positions;
    p[v * 3] = prev.x + px; p[v * 3 + 1] = prev.y + y; p[v * 3 + 2] = prev.z + pz;
    p[(v + 1) * 3] = prev.x - px; p[(v + 1) * 3 + 1] = prev.y + y; p[(v + 1) * 3 + 2] = prev.z - pz;
    p[(v + 2) * 3] = now.x - px; p[(v + 2) * 3 + 1] = now.y + y; p[(v + 2) * 3 + 2] = now.z - pz;
    p[(v + 3) * 3] = now.x + px; p[(v + 3) * 3 + 1] = now.y + y; p[(v + 3) * 3 + 2] = now.z + pz;
    this.ages[v] = this.ages[v + 1] = this.ages[v + 2] = this.ages[v + 3] = 0;

    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aAge.needsUpdate = true;
    l.x = now.x; l.y = now.y; l.z = now.z;
  }

  update(dt) {
    this.time += dt;
    // Age everything; only the ring region touched recently needs a full pass
    // but the buffer is small enough (9600 floats) to just age all.
    const a = this.ages;
    for (let i = 0; i < a.length; i++) if (a[i] < 1e8) a[i] += dt;
    this.mesh.geometry.attributes.aAge.needsUpdate = true;
  }

  lastPos(wheelIdx) { return this._last[wheelIdx]; }
  clearLast() { this._last = [null, null]; }
}