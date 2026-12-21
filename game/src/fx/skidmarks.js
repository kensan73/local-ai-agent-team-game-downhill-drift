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

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(this.indices, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 7.0 } },
      vertexShader: /* glsl */ `
        attribute float aAge;
        varying float vAge;
        void main() {
          vAge = aAge;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying float vAge;
        void main() {
          float a = 1.0 - smoothstep(0.0, uFade, vAge);
          if (a < 0.02) discard;
          gl_FragColor = vec4(0.05, 0.045, 0.045, a * 0.75);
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
  addSegment(wheelIdx, prev, now) {
    if (!prev) return;
    const dx = now.x - prev.x, dz = now.z - prev.z;
    if (dx * dx + dz * dz < 0.002) return;

    // Perpendicular for the quad width.
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len * 0.11, pz = dx / len * 0.11;
    const q = this.next;
    this.next = (this.next + 1) % MAX;
    const v = q * 4;
    const y = 0.03;
    const p = this.positions;
    p[v * 3] = prev.x + px; p[v * 3 + 1] = prev.y + y; p[v * 3 + 2] = prev.z + pz;
    p[(v + 1) * 3] = prev.x - px; p[(v + 1) * 3 + 1] = prev.y + y; p[(v + 1) * 3 + 2] = prev.z - pz;
    p[(v + 2) * 3] = now.x - px; p[(v + 2) * 3 + 1] = now.y + y; p[(v + 2) * 3 + 2] = now.z - pz;
    p[(v + 3) * 3] = now.x + px; p[(v + 3) * 3 + 1] = now.y + y; p[(v + 3) * 3 + 2] = now.z + pz;
    this.ages[v] = this.ages[v + 1] = this.ages[v + 2] = this.ages[v + 3] = 0;

    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aAge.needsUpdate = true;
    let l = this._last[wheelIdx];
    if (!l) l = this._last[wheelIdx] = { x: 0, y: 0, z: 0 };
    l.x = now.x; l.y = now.y; l.z = now.z;
  }

  update(dt) {
    this.time += dt;
    // Age everything; only the ring region touched recently needs a full pass
    // but the buffer is small enough (9600 floats) to just age all.
    const a = this.ages;
    for (let i = 0; i < a.length; i++) if (a[i] < 1e8) a[i] += dt;
    this.mesh.geometry.attributes.aAge.needsUpdate = true;
    // Track last positions for the segment test.
  }

  lastPos(wheelIdx) { return this._last[wheelIdx]; }
  clearLast() { this._last = [null, null]; }
}