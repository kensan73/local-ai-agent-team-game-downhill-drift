// Third-person chase camera: follows behind the velocity direction (where the
// car is actually going), not the heading, so drifts look natural. Slight FOV
// increase with speed.

import * as THREE from 'three';
import { CONFIG } from './config.js';
import { damp } from './utils.js';

export class ChaseCamera {
  constructor(camera) {
    this.camera = camera;
    this.camPos = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, 1);
    this._init = false;
    this._desired = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._look = new THREE.Vector3();
  }

  update(car, dt, speed) {
    const C = CONFIG.camera;

    // Direction of travel: velocity when moving, heading otherwise.
    if (car.speed > 2) this._target.set(car.vel.x, 0, car.vel.y).normalize();
    else this._target.set(Math.sin(car.heading), 0, Math.cos(car.heading));

    if (!this._init) {
      this.dir.copy(this._target);
      this._init = true;
    } else {
      this.dir.lerp(this._target, 1 - Math.exp(-4.5 * dt)).normalize();
    }

    const back = C.dist + speed * 0.06;
    this._desired.set(
      car.pos.x - this.dir.x * back,
      car.pos.y + C.height + speed * 0.012,
      car.pos.z - this.dir.z * back
    );
    if (this.camPos.lengthSq() === 0) {
      this.camPos.copy(this._desired);
    } else {
      this.camPos.x = damp(this.camPos.x, this._desired.x, C.posDamp, dt);
      this.camPos.y = damp(this.camPos.y, this._desired.y, C.posDamp * 1.5, dt);
      this.camPos.z = damp(this.camPos.z, this._desired.z, C.posDamp, dt);
    }

    this._look.set(
      car.pos.x + this.dir.x * C.lookAhead,
      car.pos.y + 1.2,
      car.pos.z + this.dir.z * C.lookAhead
    );
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this._look);

    const fov = C.fovBase + Math.min(C.fovSpeedAdd, speed * 0.55);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, fov, 3, dt);
      this.camera.updateProjectionMatrix();
    }
  }
}