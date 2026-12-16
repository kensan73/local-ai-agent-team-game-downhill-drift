// Sit-in kayak built from a parametric hull surface: pointed bow/stern,
// rocker, cambered deck, plus cockpit rim, dark cockpit interior, deck
// bungees with clips, hatches, hull seam and a skeg line. Local frame: bow
// toward +Z, up +Y, left +X.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp } from '../lib/noise.js';

export const KAYAK = {
  length: 3.25, // short enough that the hull reads against the seated paddler
  seatT: 0.52, // cockpit centre along the hull (0 = stern, 1 = bow)
};

function freeboard(t) {
  const lift =
    0.30 * Math.pow(THREE.MathUtils.smoothstep(t, 0.72, 1.0), 1.6) +
    0.26 * Math.pow(THREE.MathUtils.smoothstep(1 - t, 0.72, 1.0), 1.6);
  return 0.09 + lift; // keel ~0.09 under y=0, deck ~0.19 above
}

function hullPoint(t, a, out) {
  const L = KAYAK.length;
  const s = Math.sin(Math.PI * t);
  const bw = 0.335 * Math.pow(Math.max(s, 0), 0.72); // slightly wider mid-section
  const eh = 0.155 * (0.45 + 0.55 * Math.pow(Math.max(s, 0), 0.5));
  const yc = freeboard(t);
  const sa = Math.sin(a);
  const y = yc + (sa >= 0 ? 0.62 : 1.12) * eh * sa;
  out.set(bw * Math.cos(a), y, (t - 0.5) * L);
  return out;
}

// point on the cambered deck at hull param t, lateral fraction s in [-1,1]
function deckPoint(t, s, out) {
  const L = KAYAK.length;
  const sn = Math.sin(Math.PI * t);
  const bw = 0.335 * Math.pow(Math.max(sn, 0), 0.72);
  const eh = 0.155 * (0.45 + 0.55 * Math.pow(Math.max(sn, 0), 0.5));
  const yc = freeboard(t); // matches hullPoint freeboard
  const c = THREE.MathUtils.clamp(s * 0.94, -1, 1);
  out.set(bw * c, yc + 0.62 * eh * Math.sqrt(1 - c * c) + 0.006, (t - 0.5) * L);
  return out;
}

function buildHullGeometry() {
  const N = 84, M = 34; // dense enough that the hull reads smooth at 2 m
  const verts = [], idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    for (let j = 0; j < M; j++) {
      const a = (j / M) * Math.PI * 2;
      hullPoint(t, a, p);
      verts.push(p.x, p.y, p.z);
    }
  }
  // cockpit opening footprint (kayak-local): lateral rx, longitudinal rz
  const zc = (KAYAK.seatT - 0.5) * KAYAK.length;
  const RX = 0.17, RZ = 0.26;
  for (let i = 0; i < N; i++) {
    const yc = freeboard((i + 0.5) / N);
    for (let j = 0; j < M; j++) {
      // skip deck quads inside the cockpit footprint so the dark interior
      // disc shows through; jagged edges stay hidden under the rim torus
      const ia = (i * M + j) * 3, ib = (i * M + ((j + 1) % M)) * 3;
      const ic = ((i + 1) * M + j) * 3, id = ((i + 1) * M + ((j + 1) % M)) * 3;
      const cx = (verts[ia] + verts[ib] + verts[ic] + verts[id]) * 0.25;
      const cy = (verts[ia + 1] + verts[ib + 1] + verts[ic + 1] + verts[id + 1]) * 0.25;
      const cz = (verts[ia + 2] + verts[ib + 2] + verts[ic + 2] + verts[id + 2]) * 0.25;
      if (cy > yc + 0.02) {
        const ex = cx / RX, ez = (cz - zc) / RZ;
        if (ex * ex + ez * ez < 1) continue;
      }
      const a = i * M + j;
      const b = i * M + ((j + 1) % M);
      const c = (i + 1) * M + j;
      const d = (i + 1) * M + ((j + 1) % M);
      // outward winding: (a,b,c) and (b,d,c) give normals pointing away from
      // the hull axis (stations run +Z, angles run CCW seen from the bow)
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tubeFromPoints(points, radius) {
  const curve = new THREE.CatmullRomCurve3(points);
  return new THREE.TubeGeometry(curve, 24, radius, 6, false);
}

export function createKayak() {
  const group = new THREE.Group();
  group.name = 'kayak';

  const hullMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4502e, roughness: 0.32, metalness: 0.0,
    clearcoat: 0.6, clearcoatRoughness: 0.25,
  });
  const hull = new THREE.Mesh(buildHullGeometry(), hullMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.7 });
  const tc = KAYAK.seatT;
  const deckY = deckPoint(tc, 0, new THREE.Vector3()).y;
  const seatZ = (tc - 0.5) * KAYAK.length;

  // cockpit rim (elliptical torus)
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.11, 8, 28), darkMat);
  rim.geometry.rotateX(Math.PI / 2);
  rim.scale.set(0.20, 1, 0.30);
  rim.position.set(0, deckY + 0.012, seatZ);
  rim.castShadow = true;
  group.add(rim);

  // dark cockpit interior
  const interior = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 0.95 }));
  interior.geometry.rotateX(-Math.PI / 2);
  interior.scale.set(0.195, 1, 0.295);
  interior.position.set(0, deckY - 0.05, seatZ);
  group.add(interior);

  // seat backrest (rises just above the rim behind the cockpit opening)
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.035), darkMat);
  back.position.set(0, deckY + 0.05, seatZ - 0.295);
  back.rotation.x = -0.18;
  group.add(back);

  // deck lines
  const p = new THREE.Vector3();
  const lineMat = new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.8 });
  // bungee rigging: zigzag cord with hardware clips at each vertex, fore and aft
  const bungee = (t0, t1) => {
    const pts = [];
    const n = 6;
    for (let k = 0; k <= n; k++) {
      const t = lerp(t0, t1, k / n);
      deckPoint(t, k % 2 ? 0.55 : -0.55, p);
      pts.push(new THREE.Vector3(p.x, p.y + 0.010, p.z));
    }
    const cord = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0045, 5, false);
    const clips = pts.map((q) => {
      const clip = new THREE.CylinderGeometry(0.011, 0.013, 0.014, 8);
      clip.translate(q.x, q.y - 0.004, q.z);
      return clip;
    });
    return mergeGeometries([cord, ...clips]);
  };
  group.add(new THREE.Mesh(bungee(0.78, 0.94), lineMat));
  group.add(new THREE.Mesh(bungee(0.06, 0.24), lineMat));
  // two thin longitudinal rigging curves flanking the foredeck
  for (const side of [-1, 1]) {
    const rigPts = [];
    for (let k = 0; k <= 6; k++) {
      deckPoint(0.66 + (k / 6) * 0.27, side * 0.42, p);
      rigPts.push(p.clone());
    }
    group.add(new THREE.Mesh(tubeFromPoints(rigPts, 0.006), lineMat));
  }
  for (const side of [-1, 1]) {
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      deckPoint(0.62 + (k / 6) * 0.30, side * 0.78, p);
      pts.push(p.clone());
    }
    group.add(new THREE.Mesh(tubeFromPoints(pts, 0.007), lineMat));
    const pts2 = [];
    for (let k = 0; k <= 6; k++) {
      deckPoint(0.08 + (k / 6) * 0.28, side * 0.78, p);
      pts2.push(p.clone());
    }
    group.add(new THREE.Mesh(tubeFromPoints(pts2, 0.007), lineMat));
  }

  // fore/aft deck hatches: lid + rim, aligned to the deck camber normal
  const hatchMat = new THREE.MeshStandardMaterial({ color: 0xb8431f, roughness: 0.4, metalness: 0.0 });
  const hatch = (t) => {
    const p0 = deckPoint(t - 0.04, 0, new THREE.Vector3());
    const p1 = deckPoint(t + 0.04, 0, new THREE.Vector3());
    const tan = p1.sub(p0).normalize();
    const nrm = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(1, 0, 0)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
    const at = deckPoint(t, 0, new THREE.Vector3()).addScaledVector(nrm, 0.002);
    const lid = new THREE.CylinderGeometry(0.080, 0.084, 0.014, 24);
    lid.translate(0, 0.007, 0);
    const rimT = new THREE.TorusGeometry(0.082, 0.007, 8, 28);
    rimT.rotateX(Math.PI / 2);
    rimT.translate(0, 0.004, 0);
    const grip = new THREE.BoxGeometry(0.05, 0.008, 0.012);
    grip.translate(0, 0.016, 0);
    const m = new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1.25));
    const geo = mergeGeometries([lid, rimT, grip]);
    geo.applyMatrix4(m);
    return geo;
  };
  group.add(new THREE.Mesh(mergeGeometries([hatch(0.72), hatch(0.32)]), hatchMat));

  // hull seam line along each side (chine/waterline joint), merged
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x8e2f16, roughness: 0.5 });
  const seam = (a) => {
    const pts = [];
    for (let k = 0; k <= 14; k++) hullPoint(lerp(0.04, 0.96, k / 14), a, p), pts.push(p.clone());
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.005, 5, false);
  };
  group.add(new THREE.Mesh(mergeGeometries([seam(0.10), seam(Math.PI - 0.10)]), seamMat));

  // skeg / rudder line under the stern: fin box hugging the keel + thin rudder
  // blade at the transom (mostly submerged, reads from low side angles)
  const skegMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.6 });
  const fin = new THREE.BoxGeometry(0.016, 0.10, 0.72);
  fin.translate(0, -0.055, (0.30 - 0.5) * KAYAK.length);
  const rudderPts = [];
  for (let k = 0; k <= 6; k++) {
    hullPoint(lerp(0.02, 0.30, k / 6), -Math.PI / 2, p);
    rudderPts.push(new THREE.Vector3(p.x, p.y - 0.002, p.z)); // keel strip, half-embedded
  }
  const rudderLine = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rudderPts), 20, 0.007, 5, false);
  // blade hangs where the stern keel meets the waterline (t~0.16), not at the
  // transom, which the rocker lifts clear of the water
  const rudder = new THREE.BoxGeometry(0.012, 0.11, 0.16);
  rudder.translate(0, -0.05, (0.16 - 0.5) * KAYAK.length);
  group.add(new THREE.Mesh(mergeGeometries([fin, rudderLine, rudder]), skegMat));

  // where the paddler sits (kayak-local)
  const seat = new THREE.Vector3(0, deckY - 0.06, seatZ + 0.02);

  return { group, seat, deckY };
}