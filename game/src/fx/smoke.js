// Tyre smoke: a pool of soft point sprites emitted from the rear wheels while
// drifting. Procedural soft circle in the fragment shader, per-point age for
// growth and fade, no textures.

import * as THREE from 'three';

const MAX = 260;

export class Smoke {
  constructor(scene) {
    this.positions = new Float32Array(MAX * 3);
    this.ages = new Float32Array(MAX).fill(1e9);
    this.vels = new Float32Array(MAX * 3);
    this.sizes = new Float32Array(MAX);
    this.seeds = new Float32Array(MAX);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1).setUsage(THREE.DynamicDrawUsage));

    const mat = new THREE.ShaderMaterial({
      uniforms: { uLife: { value: 0.65 } },
      vertexShader: /* glsl */ `
        attribute float aAge;
        attribute float aSize;
        attribute float aSeed;
        uniform float uLife;
        varying float vLife;
        varying float vSeed;
        void main() {
          vLife = clamp(aAge / uLife, 0.0, 1.0);
          vSeed = aSeed;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Per-point seed keeps overlapping sprites from chaining into a band.
          // Small, slow growth: puffs stay compact so the car stays readable.
          float grow = aSize * (0.7 + 0.6 * aSeed) * (0.7 + vLife * 1.1);
          gl_PointSize = min(grow * 520.0 / max(1.0, -mv.z), 160.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vSeed;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          // Soft radial falloff (quadratic): no hard edges, wispy centre.
          float soft = max(0.0, 1.0 - r * r);
          float a = soft * soft * pow(1.0 - vLife, 1.6) * 0.42 * (0.7 + 0.6 * vSeed);
          if (a < 0.008) discard;
          gl_FragColor = vec4(vec3(0.88, 0.86, 0.83), a);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.name = 'smoke';
    scene.add(this.points);

    this.next = 0;
    this._emitAcc = 0;
    this._burst = 0;
  }

  emit(x, y, z, vx, vy, vz, strength) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    const sd = Math.random();
    const sd2 = Math.random();
    this.seeds[i] = sd;
    // Wide lateral spread (across and along the wheel track) so consecutive
    // puffs separate instead of chaining into a continuous band.
    this.positions[i * 3] = x + (sd - 0.5) * 1.8;
    this.positions[i * 3 + 1] = y + 0.25 + sd2 * 0.5;
    this.positions[i * 3 + 2] = z + (sd2 - 0.5) * 1.8;
    this.vels[i * 3] = vx * 0.12 + (Math.random() - 0.5) * 0.9;
    // Mild buoyancy so puffs drift up and clear the skid marks without
    // piling into a ground-fog band that hides them.
    this.vels[i * 3 + 1] = vy * 0.08 + 0.7 + Math.random() * 0.4;
    this.vels[i * 3 + 2] = vz * 0.12 + (Math.random() - 0.5) * 0.9;
    this.ages[i] = 0;
    this.sizes[i] = (0.55 + Math.random() * 0.35) * (0.7 + strength * 0.5);
  }

  update(dt, active, emitPos, emitVel, strength, emitPos2) {
    if (active && emitPos) {
      // Bursted emission at a readable rate: discrete puffs, never a wall of
      // smoke over the car.
      this._emitAcc += dt * (18 + strength * 26);
      // Bursted emission: puffs arrive in clusters separated by gaps so the
      // trail reads as discrete puffs, not a continuous ribbon along the path.
      this._burst += dt;
      const on = (this._burst % 0.20) < 0.15;
      if (on) {
        while (this._emitAcc >= 1) {
          this._emitAcc -= 1;
          // Seed per rear wheel (wider plume): pick one of the two contact
          // patches at random when a second emitter is supplied.
          const p = (emitPos2 && Math.random() < 0.5) ? emitPos2 : emitPos;
          this.emit(p.x, p.y, p.z, emitVel.x, emitVel.y, emitVel.z, strength);
        }
      } else if (this._emitAcc > 5) {
        this._emitAcc = 5; // do not bank credits for a big burst later
      }
    } else {
      this._emitAcc = 0;
      this._burst = 0;
    }

    const p = this.positions, v = this.vels, a = this.ages;
    for (let i = 0; i < MAX; i++) {
      if (a[i] > 1e8) continue;
      a[i] += dt;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
      v[i * 3] *= 1 - dt * 0.7;
      v[i * 3 + 1] *= 1 - dt * 0.4;
      v[i * 3 + 2] *= 1 - dt * 0.7;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aAge.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
    this.points.geometry.attributes.aSeed.needsUpdate = true;
  }
}