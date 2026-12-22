// A generic boxy 1980s two-box coupe built from primitives: extruded side
// profiles for the lower body and greenhouse, bumpers, lights, mirrors,
// wheels with rims. Two-tone panda paint with a glossy clear coat.
// Model forward is +Z; car.rotation.y = heading.

import * as THREE from 'three';
import { CONFIG } from '../config.js';

function extrudeSideProfile(points, width, bevel = 0.055) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  // Shape (x=length, y=up) extruded along z(width) -> car space (x=width, y=up, z=length)
  geo.rotateY(-Math.PI / 2);
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  // Recentre across the width (translate by MINUS the centre, not plus).
  geo.translate(-(bb.min.x + bb.max.x) / 2, 0, 0);
  return geo;
}

function makeWheel(radius, width, side = 1) {
  const group = new THREE.Group(); // spin group (rotates around X = axle)
  const tyreGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
  tyreGeo.rotateZ(Math.PI / 2);
  const tyre = new THREE.Mesh(tyreGeo, wheelMats.tyre);
  tyre.castShadow = true;
  group.add(tyre);

  const rimGeo = new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width + 0.02, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, wheelMats.rim);
  group.add(rim);

  const hubGeo = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, width + 0.05, 8);
  hubGeo.rotateZ(Math.PI / 2);
  group.add(new THREE.Mesh(hubGeo, wheelMats.rim));

  // Five spokes on the outer face.
  const spokeGeo = new THREE.BoxGeometry(0.03, radius * 1.1, 0.055);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, wheelMats.rimDark);
    spoke.rotation.x = (i / 5) * Math.PI * 2;
    // Outward face: +x for right wheels, -x for left wheels.
    spoke.position.x = side * (width / 2 + 0.005);
    group.add(spoke);
  }

  // Bright sidewall ring on the outer face: gives the wheel a readable
  // outline against dark asphalt even when the tyre is in shadow.
  const ringGeo = new THREE.RingGeometry(radius * 0.68, radius * 0.8, 20);
  ringGeo.rotateY(side * Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, wheelMats.sidewall);
  ring.position.x = side * (width / 2 + 0.004);
  group.add(ring);
  return group;
}

const wheelMats = {
  // Lighter, glossier, flat-shaded: the low sun catches facet highlights on
  // the tread so the tyre silhouette reads against the dark road. Sheen adds
  // a grazing-angle rim light so the tyre edge pops from any distance.
  tyre: new THREE.MeshPhysicalMaterial({
    // Dark rubber: the bright sidewall ring + rim carry the wheel silhouette,
    // so the tyre mass itself should read black, not washed-out grey.
    color: 0x17191d, roughness: 0.72, flatShading: true,
    sheen: 0.2, sheenColor: new THREE.Color(0x4a5563), sheenRoughness: 0.6,
  }),
  rim: new THREE.MeshStandardMaterial({ color: 0xdadde1, metalness: 0.95, roughness: 0.22 }),
  rimDark: new THREE.MeshStandardMaterial({ color: 0x5a5f66, metalness: 0.8, roughness: 0.45 }),
  sidewall: new THREE.MeshStandardMaterial({ color: 0x8b929b, metalness: 0.05, roughness: 0.6 }),
};

function radialShadowTexture(size, stops) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.5);
  for (const [o, a] of stops) g.addColorStop(o, `rgba(0,0,0,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(cv);
}

// Cheap baked contact shadow: radial-gradient alpha plane just above the
// ground so the car stays grounded even with coarse shadow maps.
function makeContactShadow() {
  const tex = radialShadowTexture(128, [[0, 0.72], [0.55, 0.42], [1, 0]]);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  mesh.renderOrder = 1;
  return mesh;
}

// Tight AO blob under one tyre: a dark elliptical patch that anchors the
// contact point visually against dark asphalt. Parented to the wheel's
// steer group so it follows steering; sits on the ground plane (car-local
// y ~ 0.035, i.e. slightly above the body shadow).
function makeWheelShadow() {
  const tex = radialShadowTexture(64, [[0, 0.78], [0.5, 0.5], [1, 0]]);
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, fog: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.78), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  return mesh;
}

export function buildCar() {
  const C = CONFIG.car;
  const root = new THREE.Group();
  root.name = 'carRoot';
  const chassis = new THREE.Group(); // body roll / pitch applied here
  root.add(chassis);
  root.add(makeContactShadow());

  const lowerMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6e1d3, metalness: 0.2, roughness: 0.34,
    clearcoat: 1.0, clearcoatRoughness: 0.12,
  });
  const upperMat = new THREE.MeshPhysicalMaterial({
    color: 0x30363e, metalness: 0.15, roughness: 0.3,
    clearcoat: 1.0, clearcoatRoughness: 0.1,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0c1015, metalness: 0.2, roughness: 0.08, clearcoat: 1.0,
    envMapIntensity: 1.4,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.55, metalness: 0.2 });
  const claddingMat = new THREE.MeshStandardMaterial({ color: 0x26282c, roughness: 0.6, metalness: 0.15 });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x9a9a90, emissive: 0xfff1c8, emissiveIntensity: 2.6, roughness: 0.3,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x5a1210, emissive: 0xff2d18, emissiveIntensity: 1.8, roughness: 0.4,
  });

  // Lower body side profile (z = length, y = up), beltline at 0.96. Sill raised
  // to ~0.45 so the tyres (top 0.66) clear the body silhouette from behind.
  const lowerProfile = [
    [-2.10, 0.45], [-2.18, 0.58], [-2.12, 0.90], [-1.95, 0.96],
    [0.70, 0.96], [1.30, 0.91], [1.95, 0.81], [2.15, 0.64],
    [2.18, 0.48], [2.05, 0.44],
  ];
  const lower = new THREE.Mesh(extrudeSideProfile(lowerProfile, C.width), lowerMat);
  lower.castShadow = true;
  chassis.add(lower);

  // Dark lower cladding band (panda two-tone): follows the sill, sits 3 cm
  // proud of the body sides so it reads from behind and the side.
  const cladProfile = [
    [-2.12, 0.40], [-2.20, 0.50], [-2.16, 0.66], [2.00, 0.66],
    [2.18, 0.58], [2.22, 0.48], [2.08, 0.40],
  ];
  const cladding = new THREE.Mesh(extrudeSideProfile(cladProfile, C.width + 0.06, 0.03), claddingMat);
  cladding.castShadow = true;
  chassis.add(cladding);

  // Greenhouse (dark glass) + roof panel (panda upper).
  const cabinProfile = [
    [-1.88, 0.95], [-1.02, 1.27], [0.14, 1.29], [0.72, 0.96],
  ];
  const cabin = new THREE.Mesh(extrudeSideProfile(cabinProfile, C.width - 0.22, 0.04), glassMat);
  cabin.castShadow = true;
  chassis.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.05, 1.30), upperMat);
  roof.position.set(0, 1.305, -0.45);
  roof.castShadow = true;
  chassis.add(roof);

  // Dark bonnet plate.
  const bonnet = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.04, 1.05), upperMat);
  bonnet.position.set(0, 0.925, 1.32);
  bonnet.rotation.x = -0.045;
  chassis.add(bonnet);

  // Bumpers: narrower slabs tucked up under the body overhang (body rear edge
  // z -2.18 @ y 0.58, sill -2.10 @ y 0.45) so they never read as a dark box
  // sticking out behind the silhouette.
  const bumpF = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.22, 0.14), trimMat);
  bumpF.position.set(0, 0.42, 2.11);
  chassis.add(bumpF);
  const bumpR = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.22, 0.14), trimMat);
  bumpR.position.set(0, 0.40, -2.10);
  chassis.add(bumpR);

  // Head / tail lights.
  for (const side of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.06), headMat);
    head.position.set(side * 0.58, 0.72, 2.20);
    chassis.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.06), tailMat);
    tail.position.set(side * 0.52, 0.78, -2.20);
    chassis.add(tail);
  }

  // Mirrors.
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.1), trimMat);
    stalk.position.set(side * 0.86, 1.0, 0.62);
    chassis.add(stalk);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 0.14), trimMat);
    mirror.position.set(side * 0.93, 1.03, 0.62);
    chassis.add(mirror);
  }

  // Wheels: steer groups (front) containing spin meshes.
  const wheels = [];
  const steerGroups = [];
  const wx = C.trackWidth / 2 + 0.22; // tyres stand well proud of the 0.92 m clad half-width
  const positions = [
    [-wx, C.wheelRadius, 1.25, true],
    [wx, C.wheelRadius, 1.25, true],
    [-wx, C.wheelRadius, -1.25, false],
    [wx, C.wheelRadius, -1.25, false],
  ];
  for (const [x, y, z, front] of positions) {
    const steer = new THREE.Group();
    steer.position.set(x, y, z);
    const spin = makeWheel(C.wheelRadius, C.wheelWidth, x < 0 ? -1 : 1);
    steer.add(spin);
    // Contact AO blob under this tyre (ground plane at car-local y ~ 0.035).
    const ws = makeWheelShadow();
    ws.position.y = 0.035 - y;
    steer.add(ws);
    root.add(steer);
    wheels.push(spin);
    if (front) steerGroups.push(steer);
  }

  return { root, chassis, wheels, steerGroups };
}