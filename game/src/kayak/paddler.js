// Articulated high-fidelity paddler: anatomically sculpted torso, head/face/hair,
// modern molded kayak helmet, wraparound sunglasses, contoured closed-foam PFD,
// neoprene spray skirt, sculpted arms with natural elbow hinge, mirrored anatomical
// hands gripping a double-bladed wooden kayak paddle, and collision-free 2-bone IK.
// Physics owns the stroke phase; this module poses the rig and guarantees that
// neither hands nor paddle shaft clip through the torso, PFD, or head.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep, fbm2 } from '../lib/noise.js';

const UPPER_LEN = 0.31;
const FORE_LEN = 0.29;
const GRIP = 0.70; // realistic kayak paddle hand spacing along the shaft
const X_AXIS = new THREE.Vector3(1, 0, 0);

function bezier3(p0, c, p1, t, out) {
  const it = 1 - t;
  out.set(
    it * it * p0.x + 2 * it * t * c.x + t * t * p1.x,
    it * it * p0.y + 2 * it * t * c.y + t * t * p1.y,
    it * it * p0.z + 2 * it * t * c.z + t * t * p1.z
  );
  return out;
}

// Ensure geometries merged via mergeGeometries share identical non-indexed
// attributes (position, normal, uv) so merging never fails or drops attributes.
function prepMerge(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // drop any extra attributes (e.g. tangent/color) to keep layouts identical
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  return g;
}

function safeMerge(geos) {
  return mergeGeometries(geos.map(prepMerge), false);
}

// --- procedural PBR textures -------------------------------------------------
function makeRipstopMaps() {
  const S = 128;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      // fine ripstop grid + organic cloth micro-noise
      const gx = (x % 8 === 0) ? 0.24 : 0;
      const gy = (y % 8 === 0) ? 0.24 : 0;
      const weave = ((x + y) & 1) ? 0.08 : -0.08;
      h[y * S + x] = fbm2(x * 0.22, y * 0.22, 3) * 0.55 + weave + Math.max(gx, gy);
    }
  }
  const nrm = new Uint8Array(S * S * 4);
  const rgh = new Uint8Array(S * S * 4);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.4;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.4;
      const inv = 1 / Math.hypot(dx, dy, 1);
      nrm[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      nrm[i + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
      const r = clamp((195 + at(x, y) * 52) | 0, 155, 250);
      rgh[i] = rgh[i + 1] = rgh[i + 2] = r;
      rgh[i + 3] = 255;
    }
  }
  const mk = (data, rep) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rep, rep);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  return { normalMap: mk(nrm, 4), roughnessMap: mk(rgh, 4) };
}

function makeSkinNormalMap() {
  const S = 128;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      h[y * S + x] = fbm2(x * 0.45, y * 0.45, 3) * 0.65 + fbm2(x * 1.4, y * 1.4, 2) * 0.35;
    }
  }
  const nrm = new Uint8Array(S * S * 4);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.2;
      const inv = 1 / Math.hypot(dx, dy, 1);
      nrm[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      nrm[i + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(nrm, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function makeHairTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#3b291e';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 680; i++) {
    const x = (i * 37) % 256;
    const tone = 42 + ((i * 19) % 44);
    ctx.strokeStyle = `rgb(${tone + 26}, ${tone + 10}, ${tone - 2})`;
    ctx.lineWidth = 1 + (i % 2);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + Math.sin(i * 1.7) * 5, 85,
      x - Math.cos(i * 1.3) * 5, 170,
      x + Math.sin(i * 0.9) * 3, 256
    );
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

// Facial skin map aligned to head UV: u=0.5 front centerline, v=0.0 bottom (chin),
// v=1.0 top (crown). Adds subtle realism: warm cheek/ear blush, orbital & under-jaw
// shading, natural brows, muted lips, and subtle jawline warmth.
function makeHeadTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // warm natural sunlit outdoor skin gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, 512);
  baseGrad.addColorStop(0.0, '#c68964'); // scalp/forehead
  baseGrad.addColorStop(0.45, '#d39772'); // mid-face
  baseGrad.addColorStop(0.75, '#ca8c67'); // jaw
  baseGrad.addColorStop(1.0, '#b77956'); // under-chin / neck blend
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  // subtle skin mottling
  for (let i = 0; i < 240; i++) {
    const x = ((i * 131) % 512);
    const y = ((i * 89) % 512);
    const r = 10 + (i % 24);
    ctx.fillStyle = i % 2 ? 'rgba(225, 165, 130, 0.045)' : 'rgba(145, 84, 54, 0.045)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Note: Canvas y=0 corresponds to UV v=1 (top/crown), y=512 to UV v=0 (chin/neck).
  // Equator (y=256, phi=pi/2) sits right around nose bridge / eyes.
  const radBlob = (cx, cy, rx, ry, color) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // warm cheek + nose-bridge sun-kissed tint
  radBlob(215, 292, 34, 22, 'rgba(196, 98, 74, 0.22)');
  radBlob(297, 292, 34, 22, 'rgba(196, 98, 74, 0.22)');
  radBlob(256, 276, 16, 20, 'rgba(198, 106, 78, 0.16)');

  // subtle orbital hollows (behind sunglasses / around eyes)
  radBlob(224, 250, 22, 14, 'rgba(110, 62, 42, 0.28)');
  radBlob(288, 250, 22, 14, 'rgba(110, 62, 42, 0.28)');

  // natural eyes (subtle if glimpsed past frame edges)
  for (const sx of [-1, 1]) {
    const ex = 256 + sx * 30;
    ctx.fillStyle = '#e7dfd7';
    ctx.beginPath();
    ctx.ellipse(ex, 252, 9, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#473326';
    ctx.beginPath();
    ctx.arc(ex, 252, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#151210';
    ctx.beginPath();
    ctx.arc(ex, 252, 2.0, 0, Math.PI * 2);
    ctx.fill();
    // upper lash line
    ctx.strokeStyle = 'rgba(42, 26, 18, 0.72)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(ex, 253, 8.5, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    // sculpted eyebrow
    ctx.strokeStyle = 'rgba(54, 37, 26, 0.85)';
    ctx.lineWidth = 5.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(256 + sx * 13, 234);
    ctx.quadraticCurveTo(256 + sx * 30, 228, 256 + sx * 46, 235);
    ctx.stroke();
  }

  // subtle shadow under nose & nostril accents
  radBlob(256, 304, 15, 7, 'rgba(115, 62, 42, 0.30)');
  radBlob(248, 302, 4.5, 3.2, 'rgba(85, 42, 28, 0.42)');
  radBlob(264, 302, 4.5, 3.2, 'rgba(85, 42, 28, 0.42)');

  // natural muted lips (upper + lower + subtle mouth crease)
  radBlob(256, 336, 22, 8.5, 'rgba(166, 90, 74, 0.48)');
  ctx.strokeStyle = 'rgba(105, 50, 40, 0.55)';
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(237, 336);
  ctx.quadraticCurveTo(256, 339, 275, 336);
  ctx.stroke();
  // subtle highlight on lower lip + shadow under lower lip
  radBlob(256, 342, 13, 3.5, 'rgba(230, 168, 146, 0.25)');
  radBlob(256, 353, 14, 5, 'rgba(115, 62, 42, 0.26)');

  // subtle athletic stubble / jaw contour shadow along lower jaw
  radBlob(256, 372, 62, 26, 'rgba(92, 64, 48, 0.14)');
  // subtle hairline shading at back/top under helmet
  const topShade = ctx.createLinearGradient(0, 0, 0, 175);
  topShade.addColorStop(0.0, 'rgba(48, 34, 25, 0.92)');
  topShade.addColorStop(0.7, 'rgba(48, 34, 25, 0.45)');
  topShade.addColorStop(1.0, 'rgba(48, 34, 25, 0.0)');
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, 512, 175);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Technical paddling drytop / rashguard texture: steel-slate body with darker
// charcoal-navy raglan shoulder panels, flatlock athletic seams, subtle shading.
// Torso UV: u in [0,1] wraps around (0.25=front, 0.5=right, 0.75=back, 0/1=left),
// v in [0,1] runs bottom (waist) to top (neck).
function makeShirtTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // primary athletic steel-blue/slate drytop fabric (readable in both sun and shadow)
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#3e5568');
  g.addColorStop(0.28, '#5e7d94');
  g.addColorStop(0.85, '#68889e');
  g.addColorStop(1.0, '#4c677c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // darker charcoal-slate raglan yoke over shoulders/upper back (y=0..165 is top)
  ctx.fillStyle = '#3c5061';
  ctx.fillRect(0, 0, 512, 118);
  // curved raglan shoulder panels centered around left (x=0,512) and right (x=256)
  for (const cx of [0, 256, 512]) {
    ctx.beginPath();
    ctx.ellipse(cx, 128, 86, 98, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // subtle athletic flatlock stitch lines along raglan seams + spine + flanks
  ctx.strokeStyle = 'rgba(200, 218, 232, 0.24)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 4]);
  for (const cx of [0, 256, 512]) {
    ctx.beginPath();
    ctx.ellipse(cx, 128, 86, 98, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // back center seam (u = 0.75 => x = 384)
  ctx.beginPath();
  ctx.moveTo(384, 30);
  ctx.lineTo(384, 512);
  ctx.stroke();
  ctx.setLineDash([]);

  // subtle fabric crease shading near lower waist & armpits
  for (let i = 0; i < 6; i++) {
    const y = 390 + i * 18;
    ctx.strokeStyle = 'rgba(20, 30, 38, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + 6, 340, y - 6, 512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

// Technical PFD panel texture: rich safety orange ripstop nylon with subtle
// quilted foam channel shadows, dark charcoal Cordura trim border, and a crisp
// reflective safety band across the upper panel.
function makePfdTexture(isBack) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  // rich safety burnt-tangerine base
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.0, '#e87128');
  g.addColorStop(0.5, '#dd611d');
  g.addColorStop(1.0, '#c45116');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // subtle ripstop crosshatch micro-pattern
  ctx.strokeStyle = 'rgba(65, 22, 6, 0.10)';
  ctx.lineWidth = 1;
  for (let p = 0; p < 512; p += 12) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
  }

  // ergonomic foam quilting / center channel shading
  const cg = ctx.createLinearGradient(232, 0, 280, 0);
  cg.addColorStop(0.0, 'rgba(0,0,0,0)');
  cg.addColorStop(0.5, isBack ? 'rgba(60, 20, 6, 0.36)' : 'rgba(22, 24, 28, 0.55)');
  cg.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = cg;
  ctx.fillRect(232, 0, 48, 512);

  // horizontal sculpted panel seam lines (gives realistic multi-baffle look)
  for (const sy of [155, 330]) {
    ctx.strokeStyle = 'rgba(72, 24, 6, 0.38)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(28, sy);
    ctx.quadraticCurveTo(256, sy + 14, 484, sy);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 175, 115, 0.20)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(28, sy + 4);
    ctx.quadraticCurveTo(256, sy + 18, 484, sy + 4);
    ctx.stroke();
  }

  if (isBack) {
    // high-vis silver-grey reflective safety strip on upper back (authentic kayak PFD)
    ctx.fillStyle = '#25292f';
    ctx.fillRect(108, 92, 296, 30);
    ctx.fillStyle = '#d3dae0';
    ctx.fillRect(118, 100, 276, 14);
    // subtle center rescue webbing badge detail
    ctx.fillStyle = '#1f2328';
    ctx.fillRect(244, 86, 24, 42);
  } else {
    // front center zipper track + dark trim placket
    ctx.fillStyle = '#1e2126';
    ctx.fillRect(250, 20, 12, 472);
    ctx.strokeStyle = '#666c75';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(256, 24); ctx.lineTo(256, 488); ctx.stroke();
    ctx.setLineDash([]);
    // small subtle reflective piping strips flanking chest
    ctx.fillStyle = '#cfd6dc';
    ctx.fillRect(88, 118, 72, 8);
    ctx.fillRect(352, 118, 72, 8);
  }

  // dark charcoal Cordura nylon binding around perimeter edges
  ctx.strokeStyle = '#22262b';
  ctx.lineWidth = 36;
  ctx.strokeRect(0, 0, 512, 512);

  // subtle edge topstitching inside the dark binding
  ctx.strokeStyle = 'rgba(235, 130, 58, 0.45)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.strokeRect(22, 22, 468, 468);
  ctx.setLineDash([]);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// wood grain normal map for the paddle blades
function grainNormalMap() {
  const S = 64;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) h[y * S + x] = fbm2(x * 0.12, y * 1.9, 3);
  const nrm = new Uint8Array(S * S * 4);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 3.0;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 0.8;
      const inv = 1 / Math.hypot(dx, dy, 1);
      nrm[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nrm[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      nrm[i + 2] = (inv * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(nrm, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// --- parametric geometry helpers ---------------------------------------------

// Loft a smooth tapered tube along an ordered list of 3D control points with
// per-point radius (or function) and closed rounded endcaps.
function buildTaperedTube(ctrlPts, radFn, segs = 16, radialSegs = 10, capStart = true, capEnd = true) {
  const curve = new THREE.CatmullRomCurve3(ctrlPts);
  const pts = curve.getPoints(segs);
  const tangents = [];
  for (let i = 0; i <= segs; i++) {
    tangents.push(curve.getTangent(i / segs).normalize());
  }
  // parallel-transport (Bishop) frames to avoid twist artifacts
  const N = [], B = [];
  const t0 = tangents[0];
  const ref = Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  let n = new THREE.Vector3().crossVectors(t0, ref).normalize();
  let b = new THREE.Vector3().crossVectors(t0, n).normalize();
  // Ensure N x B = T
  if (new THREE.Vector3().crossVectors(n, b).dot(t0) < 0) b.negate();
  N.push(n); B.push(b);
  const rotQ = new THREE.Quaternion();
  for (let i = 1; i <= segs; i++) {
    rotQ.setFromUnitVectors(tangents[i - 1], tangents[i]);
    n = n.clone().applyQuaternion(rotQ).normalize();
    b = new THREE.Vector3().crossVectors(tangents[i], n).normalize();
    if (new THREE.Vector3().crossVectors(n, b).dot(tangents[i]) < 0) b.negate();
    N.push(n); B.push(b);
  }

  const pos = [], uvs = [], idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const r = typeof radFn === 'function' ? radFn(u) : radFn;
    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      p.copy(pts[i]).addScaledVector(N[i], r * ca).addScaledVector(B[i], r * sa);
      pos.push(p.x, p.y, p.z);
      uvs.push(j / radialSegs, u);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * (radialSegs + 1) + j;
      const b0 = a + 1;
      const c = a + radialSegs + 1;
      const d = c + 1;
      // N x B = T => (b0-a) x (c-a) = (+B) x (+T) = +N (outward)
      idx.push(a, b0, c, b0, d, c);
    }
  }
  // rounded hemisphere-like end caps
  if (capStart) {
    const r0 = typeof radFn === 'function' ? radFn(0) : radFn;
    const tipIdx = pos.length / 3;
    const tip = pts[0].clone().addScaledVector(tangents[0], -r0 * 0.72);
    pos.push(tip.x, tip.y, tip.z);
    uvs.push(0.5, 0);
    for (let j = 0; j < radialSegs; j++) {
      idx.push(j + 1, j, tipIdx);
    }
  }
  if (capEnd) {
    const r1 = typeof radFn === 'function' ? radFn(1) : radFn;
    const base = segs * (radialSegs + 1);
    const tipIdx = pos.length / 3;
    const tip = pts[segs].clone().addScaledVector(tangents[segs], r1 * 0.85);
    pos.push(tip.x, tip.y, tip.z);
    uvs.push(0.5, 1);
    for (let j = 0; j < radialSegs; j++) {
      idx.push(base + j, base + j + 1, tipIdx);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Build a flat solid strap ribbon (thickness `thick`, width `width`) following a
// 3D curve with outward surface normals provided at each control point.
function buildStrapRibbon(points, normals, width, thick, segs = 22) {
  const pCurve = new THREE.CatmullRomCurve3(points);
  const nCurve = new THREE.CatmullRomCurve3(normals);
  const pos = [], uvs = [], idx = [];
  // 4-point cross-section (rect with subtle bevel feel) repeated along length
  const hw = width * 0.5, ht = thick * 0.5;
  const profile = [
    [-hw, -ht], [hw, -ht], [hw, ht], [-hw, ht], [-hw, -ht],
  ];
  const p = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), s = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    pCurve.getPoint(u, p);
    pCurve.getTangent(u, t).normalize();
    nCurve.getPoint(u, n).normalize();
    s.crossVectors(t, n).normalize();
    n.crossVectors(s, t).normalize(); // re-orthogonalise: s x n = t? check: t x n = s => s x t = n => (s, n, t) -> s x n = -t
    for (let j = 0; j < profile.length; j++) {
      const [px, py] = profile[j];
      v.copy(p).addScaledVector(s, px).addScaledVector(n, py);
      pos.push(v.x, v.y, v.z);
      uvs.push(j / 4, u);
    }
  }
  const stride = profile.length;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < stride - 1; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // profile goes -hw,-ht -> +hw,-ht (+s), i goes +t, s x t = +n (inward on bottom face -> flip!)
      // Check bottom edge: (b-a)=+s, (c-a)=+t, (+t)x(+s) = -n (outward for bottom face!)
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createPaddler(kayakGroup, seat) {
  const root = new THREE.Group();
  root.position.copy(seat);
  kayakGroup.add(root);

  // --- materials -------------------------------------------------------------
  const rip = makeRipstopMaps();
  const skinNormal = makeSkinNormalMap();
  const headTex = makeHeadTexture();
  const shirtTex = makeShirtTexture();
  const pfdFrontTex = makePfdTexture(false);
  const pfdBackTex = makePfdTexture(true);
  const hairTex = makeHairTexture();

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xd0926c,
    roughness: 0.62,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffe0c8),
    normalMap: skinNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
  });
  const headSkinMat = new THREE.MeshPhysicalMaterial({
    map: headTex,
    roughness: 0.60,
    metalness: 0.0,
    sheen: 0.24,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffe0c8),
    normalMap: skinNormal,
    normalScale: new THREE.Vector2(0.16, 0.16),
  });
  const hairMat = new THREE.MeshStandardMaterial({
    map: hairTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    map: shirtTex,
    roughness: 0.86,
    normalMap: rip.normalMap,
    roughnessMap: rip.roughnessMap,
    normalScale: new THREE.Vector2(0.32, 0.32),
  });
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: 0x486277,
    roughness: 0.86,
    normalMap: rip.normalMap,
    roughnessMap: rip.roughnessMap,
    normalScale: new THREE.Vector2(0.38, 0.38),
  });
  const sleeveCuffMat = new THREE.MeshStandardMaterial({
    color: 0x314354,
    roughness: 0.84,
    normalMap: rip.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
  });
  const pfdFrontMat = new THREE.MeshStandardMaterial({
    map: pfdFrontTex,
    roughness: 0.80,
    normalMap: rip.normalMap,
    roughnessMap: rip.roughnessMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
  });
  const pfdBackMat = new THREE.MeshStandardMaterial({
    map: pfdBackTex,
    roughness: 0.80,
    normalMap: rip.normalMap,
    roughnessMap: rip.roughnessMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
  });
  const pfdTrimMat = new THREE.MeshStandardMaterial({
    color: 0x24282e,
    roughness: 0.82,
    normalMap: rip.normalMap,
    normalScale: new THREE.Vector2(0.30, 0.30),
  });
  const pfdOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xd45b1c,
    roughness: 0.78,
    normalMap: rip.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.85 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0x131518, roughness: 0.42, metalness: 0.1 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: 0xeeebe2,
    roughness: 0.20,
    metalness: 0.02,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
  });
  const helmetLinerMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.88 });
  const helmetAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0xd65b1c,
    roughness: 0.28,
    clearcoat: 0.55,
    clearcoatRoughness: 0.18,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x171a1f, roughness: 0.35, metalness: 0.2 });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1724,
    roughness: 0.08,
    metalness: 0.28,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x23272c,
    roughness: 0.88,
    normalMap: rip.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    side: THREE.DoubleSide,
  });

  const cast = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
  const xf = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz)
    );
    g.applyMatrix4(m);
    return g;
  };

  // --- spray skirt (anchored to kayak cockpit coaming, child of root) --------
  function buildSpraySkirtGeometry() {
    const NR = 14, NS = 32;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      // Smooth curved transition from outer cockpit coaming lip into waist tunnel
      const deckBlend = smoothstep(0.0, 0.55, t);
      const tunnelBlend = smoothstep(0.45, 1.0, t);
      const rx = lerp(0.214, 0.146, Math.pow(deckBlend, 0.85)) - 0.006 * tunnelBlend;
      const rz = lerp(0.304, 0.120, Math.pow(deckBlend, 0.72)) - 0.004 * tunnelBlend;
      const zc = lerp(-0.020, -0.014, deckBlend);
      const y = lerp(0.068, 0.102, deckBlend) + 0.082 * tunnelBlend;
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        // subtle radial neoprene tension ripples along deck slope
        const pleat = 0.0028 * Math.sin(a * 7 + t * 2) * Math.sin(t * Math.PI);
        pos.push((rx + pleat) * c, y + pleat * 0.4, zc + (rz + pleat) * s);
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  root.add(cast(new THREE.Mesh(buildSpraySkirtGeometry(), skirtMat)));
  // Front safety grab-loop webbing on spray skirt bow rim
  const grabLoop = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.036, 0.082, 0.270),
      new THREE.Vector3(-0.026, 0.095, 0.322),
      new THREE.Vector3(0.0, 0.098, 0.336),
      new THREE.Vector3(0.026, 0.095, 0.322),
      new THREE.Vector3(0.036, 0.082, 0.270),
    ]), 16, 0.006, 6, false
  );
  root.add(cast(new THREE.Mesh(grabLoop, pfdOrangeMat)));

  // --- anatomically sculpted torso -------------------------------------------
  const torso = new THREE.Group();
  torso.position.set(0, 0.085, -0.015);
  root.add(torso);

  // Parametric anatomical torso surface: v in [0..1] maps y from 0.0 (waist) to 0.455 (neck base)
  // a=0 is +X (left), a=pi/2 is +Z (front), a=pi is -X (right), a=-pi/2 is -Z (back).
  function torsoPoint(v, a, out = new THREE.Vector3()) {
    const y = v * 0.455;
    // Athletic V-taper waist -> lats -> broad shoulders -> sloped trapezius -> neck
    const wWaist = 0.136;
    const wLat = 0.044 * smoothstep(0.10, 0.56, v);
    const wShoulder = 0.026 * smoothstep(0.54, 0.80, v);
    const wTrapDrop = -0.144 * smoothstep(0.81, 0.99, v);
    const rx = wWaist + wLat + wShoulder + wTrapDrop;

    // Depth profile (anterior-posterior)
    const dBase = 0.106 + 0.024 * smoothstep(0.15, 0.62, v) - 0.068 * smoothstep(0.82, 0.99, v);

    // Subtle seated anatomical spine S-curve
    const spineZ =
      -0.008 * Math.sin(v * Math.PI) +
      0.016 * smoothstep(0.25, 0.82, v) +
      0.008 * smoothstep(0.82, 1.0, v);

    const c = Math.cos(a), s = Math.sin(a);
    // Superellipse shaping: broader flatter chest/back, rounded flanks
    const sq = 1 + 0.065 * Math.pow(Math.abs(c * s), 1.2);

    // Front pectoral fullness + subtle sternum valley + clavicle shelf
    let frontMod = 0;
    if (s > 0) {
      const pecV = Math.exp(-Math.pow((v - 0.67) / 0.15, 2));
      const pecX = Math.exp(-Math.pow((Math.abs(c) - 0.46) / 0.34, 2));
      const sternDip = -0.008 * Math.exp(-Math.pow(c / 0.16, 2)) * pecV;
      const ribFlat = -0.005 * smoothstep(0.12, 0.36, v) * (1 - smoothstep(0.36, 0.58, v));
      frontMod = s * (0.020 * pecV * pecX + sternDip + ribFlat);
    }

    // Back spinal groove + scapulae fullness + lumbar curve + trapezius ridge
    let backMod = 0;
    if (s < 0) {
      const absS = -s;
      const spineGroove = -0.011 * Math.exp(-Math.pow(c / 0.17, 2)) * smoothstep(0.08, 0.28, v) * (1 - smoothstep(0.80, 0.96, v));
      const scapV = Math.exp(-Math.pow((v - 0.72) / 0.15, 2));
      const scapX = Math.exp(-Math.pow((Math.abs(c) - 0.45) / 0.30, 2));
      const lumbarIn = -0.010 * Math.exp(-Math.pow((v - 0.24) / 0.14, 2));
      const trapBack = 0.009 * Math.exp(-Math.pow((v - 0.88) / 0.08, 2)) * Math.exp(-Math.pow(c / 0.55, 2));
      backMod = absS * (spineGroove + 0.014 * scapV * scapX + lumbarIn + trapBack);
    }

    // Slight trapezius elevation near neck-to-shoulder transition
    const trapLift = 0.012 * Math.exp(-Math.pow((v - 0.87) / 0.09, 2)) * Math.pow(Math.abs(c), 1.4);

    const x = rx * sq * c;
    const z = spineZ + (dBase * sq + frontMod + backMod) * s;
    return out.set(x, y + trapLift, z);
  }

  function torsoOutwardNormal(v, a, out = new THREE.Vector3()) {
    const epsV = 0.008, epsA = 0.02;
    const p0 = torsoPoint(clamp(v - epsV, 0, 1), a, new THREE.Vector3());
    const p1 = torsoPoint(clamp(v + epsV, 0, 1), a, new THREE.Vector3());
    const q0 = torsoPoint(v, a - epsA, new THREE.Vector3());
    const q1 = torsoPoint(v, a + epsA, new THREE.Vector3());
    const dv = p1.sub(p0);
    const da = q1.sub(q0);
    return out.crossVectors(dv, da).normalize();
  }

  function buildTorsoGeometry() {
    const NR = 34, NS = 36;
    const pos = [], uvs = [], idx = [];
    const p = new THREE.Vector3();
    for (let i = 0; i <= NR; i++) {
      const v = i / NR;
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        torsoPoint(v, a, p);
        pos.push(p.x, p.y, p.z);
        uvs.push(j / NS, v);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // close neck-base cap
    const topRing = NR * (NS + 1);
    const centreIdx = pos.length / 3;
    pos.push(0, 0.460, 0.016);
    uvs.push(0.5, 1.0);
    for (let j = 0; j < NS; j++) idx.push(topRing + j, centreIdx, topRing + j + 1);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  torso.add(cast(new THREE.Mesh(buildTorsoGeometry(), shirtMat)));

  // --- modern contoured closed-foam kayaking PFD -----------------------------
  // Closed solid shell (outer sculpted foam + inner hugging face + beveled perimeter)
  // so it reads as real padded gear from every angle, never an open hollow bucket.
  function buildPfdPanel(v0, v1, a0, a1, innerOff, maxThick, nv, na, isBack) {
    const pos = [], uvs = [], idx = [];
    const p = new THREE.Vector3(), n = new THREE.Vector3();

    const sample = (i, j, isOuter) => {
      const sv = i / nv;
      const sa = j / na;
      const v = lerp(v0, v1, sv);
      // Taper width slightly at the upper armholes (athletic cut for free arm movement!)
      const armCut = isBack
        ? 1 - 0.24 * smoothstep(0.58, 1.0, sv)
        : 1 - 0.30 * smoothstep(0.52, 1.0, sv);
      const aMid = (a0 + a1) * 0.5;
      const aHalf = (a1 - a0) * 0.5 * armCut;
      const a = lerp(aMid - aHalf, aMid + aHalf, sa);

      torsoPoint(v, a, p);
      torsoOutwardNormal(v, a, n);

      let offset = innerOff;
      if (isOuter) {
        // Soft plump foam edge bevel around perimeter
        const edgeV = smoothstep(0.0, 0.14, sv) * smoothstep(0.0, 0.14, 1 - sv);
        const edgeA = smoothstep(0.0, 0.14, sa) * smoothstep(0.0, 0.14, 1 - sa);
        const bevel = 0.28 + 0.72 * Math.pow(edgeV * edgeA, 0.45);
        // Subtle twin ergonomic vertical foam pillows with a center seam dip
        const centerDist = Math.abs(sa - 0.5) * 2;
        const centerGroove = 1 - (isBack ? 0.22 : 0.30) * Math.exp(-Math.pow(centerDist / 0.14, 2));
        // Subtle upper-chest / upper-back baffle contour
        const baffle = 1 + 0.08 * Math.sin(sv * Math.PI * 2.5);
        offset = innerOff + maxThick * bevel * centerGroove * baffle;
      }
      p.addScaledVector(n, offset);
      return p.clone();
    };

    const stride = na + 1;
    const gridCount = (nv + 1) * stride;
    // Outer vertices: 0 .. gridCount - 1
    for (let i = 0; i <= nv; i++) {
      for (let j = 0; j <= na; j++) {
        const pt = sample(i, j, true);
        pos.push(pt.x, pt.y, pt.z);
        uvs.push(j / na, i / nv);
      }
    }
    // Inner vertices: gridCount .. 2*gridCount - 1
    for (let i = 0; i <= nv; i++) {
      for (let j = 0; j <= na; j++) {
        const pt = sample(i, j, false);
        pos.push(pt.x, pt.y, pt.z);
        uvs.push(j / na, i / nv);
      }
    }

    // Outer face quads (outward normals)
    for (let i = 0; i < nv; i++) {
      for (let j = 0; j < na; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // Inner face quads (reversed winding)
    for (let i = 0; i < nv; i++) {
      for (let j = 0; j < na; j++) {
        const a = gridCount + i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    // Perimeter edge walls (watertight closed thickness)
    // Bottom edge (i = 0)
    for (let j = 0; j < na; j++) {
      const o0 = j, o1 = j + 1, i0 = gridCount + o0, i1 = gridCount + o1;
      idx.push(o0, o1, i0, o1, i1, i0);
    }
    // Top edge (i = nv)
    for (let j = 0; j < na; j++) {
      const o0 = nv * stride + j, o1 = o0 + 1, i0 = gridCount + o0, i1 = gridCount + o1;
      idx.push(o0, i0, o1, o1, i0, i1);
    }
    // Start side edge (j = 0)
    for (let i = 0; i < nv; i++) {
      const o0 = i * stride, o1 = (i + 1) * stride, i0 = gridCount + o0, i1 = gridCount + o1;
      idx.push(o0, i0, o1, o1, i0, i1);
    }
    // End side edge (j = na)
    for (let i = 0; i < nv; i++) {
      const o0 = i * stride + na, o1 = (i + 1) * stride + na, i0 = gridCount + o0, i1 = gridCount + o1;
      idx.push(o0, o1, i0, o1, i1, i0);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  const FA = Math.PI / 2;
  const BA = -Math.PI / 2;
  const frontPfd = cast(new THREE.Mesh(
    buildPfdPanel(0.15, 0.77, FA - 1.12, FA + 1.12, 0.006, 0.029, 18, 22, false),
    pfdFrontMat
  ));
  const backPfd = cast(new THREE.Mesh(
    buildPfdPanel(0.15, 0.80, BA - 1.18, BA + 1.18, 0.006, 0.027, 18, 22, true),
    pfdBackMat
  ));
  torso.add(frontPfd, backPfd);

  // Sculpted front zippered chest pocket + lash tab (authentic whitewater PFD detail)
  const pocketBase = torsoPoint(0.46, FA, new THREE.Vector3());
  const pocketGeo = safeMerge([
    xf(new THREE.BoxGeometry(0.118, 0.095, 0.022), 0, pocketBase.y, pocketBase.z + 0.036, 0.08, 0, 0),
    xf(new THREE.BoxGeometry(0.114, 0.012, 0.024), 0, pocketBase.y + 0.030, pocketBase.z + 0.038, 0.08, 0, 0),
  ]);
  torso.add(cast(new THREE.Mesh(pocketGeo, pfdTrimMat)));
  // Orange lash tab + pocket face inset
  const pocketFace = xf(new THREE.BoxGeometry(0.104, 0.072, 0.008), 0, pocketBase.y - 0.006, pocketBase.z + 0.045, 0.08, 0, 0);
  torso.add(cast(new THREE.Mesh(pocketFace, pfdOrangeMat)));
  // Black square lash tab on left chest
  const lashPt = torsoPoint(0.64, FA - 0.42, new THREE.Vector3());
  const lashN = torsoOutwardNormal(0.64, FA - 0.42, new THREE.Vector3());
  const lashTab = xf(
    new THREE.BoxGeometry(0.028, 0.028, 0.008),
    lashPt.x + lashN.x * 0.034, lashPt.y + lashN.y * 0.034, lashPt.z + lashN.z * 0.034,
    0.05, Math.atan2(lashN.x, lashN.z), 0
  );
  torso.add(cast(new THREE.Mesh(lashTab, buckleMat)));

  // Padded contoured flat shoulder straps seated flush over the trapezius
  const shoulderPadGeos = [];
  const shoulderWebGeos = [];
  const buckleGeos = [];
  for (const sx of [-1, 1]) {
    const padPts = [], padNrms = [];
    const webPts = [], webNrms = [];
    // Smooth curve tucked cleanly into front panel -> hugging trapezius -> tucked into back panel
    const spec = [
      { v: 0.72, a: FA - sx * 0.56, off: 0.014 },
      { v: 0.78, a: FA - sx * 0.62, off: 0.010 },
      { v: 0.84, a: sx > 0 ? 0.42 : Math.PI - 0.42, off: 0.006 },
      { v: 0.88, a: sx > 0 ? 0.06 : Math.PI - 0.06, off: 0.006 },
      { v: 0.85, a: sx > 0 ? -0.38 : -Math.PI + 0.38, off: 0.007 },
      { v: 0.80, a: BA + sx * 0.58, off: 0.011 },
      { v: 0.74, a: BA + sx * 0.52, off: 0.014 },
    ];
    for (const s of spec) {
      const pt = torsoPoint(s.v, s.a, new THREE.Vector3());
      const nm = torsoOutwardNormal(s.v, s.a, new THREE.Vector3());
      if (s.v >= 0.84) nm.set(nm.x * 0.45, 0.94, nm.z * 0.35).normalize();
      padPts.push(pt.clone().addScaledVector(nm, s.off));
      padNrms.push(nm.clone());
      webPts.push(pt.clone().addScaledVector(nm, s.off + 0.0035));
      webNrms.push(nm.clone());
    }
    shoulderPadGeos.push(buildStrapRibbon(padPts, padNrms, 0.042, 0.0075, 22));
    shoulderWebGeos.push(buildStrapRibbon(webPts, webNrms, 0.025, 0.0045, 22));

    // Shoulder adjuster buckle seated flush on front strap
    const bp = padPts[1].clone().addScaledVector(padNrms[1], 0.006);
    const bn = padNrms[1];
    buckleGeos.push(xf(
      new THREE.BoxGeometry(0.032, 0.020, 0.009),
      bp.x, bp.y, bp.z,
      -0.32, Math.atan2(bn.x, bn.z), 0
    ));
  }

  // Side neoprene gussets + dual horizontal tension straps & ladder buckles (closes side gap!)
  const sideStrapGeos = [];
  for (const sx of [-1, 1]) {
    const aSide = sx > 0 ? 0 : Math.PI;
    // Lower and mid side adjustment straps wrapping around the ribs
    for (const sv of [0.24, 0.44]) {
      const pts = [], nrms = [];
      for (let k = 0; k <= 8; k++) {
        const a = lerp(aSide - 0.72, aSide + 0.72, k / 8);
        const pt = torsoPoint(sv, a, new THREE.Vector3());
        const nm = torsoOutwardNormal(sv, a, new THREE.Vector3());
        pts.push(pt.addScaledVector(nm, 0.016));
        nrms.push(nm);
      }
      sideStrapGeos.push(buildStrapRibbon(pts, nrms, 0.026, 0.006, 12));
      const midPt = pts[4].clone().addScaledVector(nrms[4], 0.005);
      buckleGeos.push(xf(
        new THREE.BoxGeometry(0.012, 0.030, 0.022),
        midPt.x, midPt.y, midPt.z,
        0, Math.atan2(nrms[4].x, nrms[4].z) - Math.PI / 2, 0
      ));
    }
  }

  // Waist cinch webbing belt around lower hem of PFD + front quick-release buckle
  const beltPts = [], beltNrms = [];
  for (let k = 0; k <= 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const pt = torsoPoint(0.175, a, new THREE.Vector3());
    const nm = torsoOutwardNormal(0.175, a, new THREE.Vector3());
    const extra = Math.abs(Math.sin(a)) > 0.35 ? 0.024 : 0.016;
    beltPts.push(pt.addScaledVector(nm, extra));
    beltNrms.push(nm);
  }
  sideStrapGeos.push(buildStrapRibbon(beltPts, beltNrms, 0.030, 0.007, 32));
  const frontBeltPt = torsoPoint(0.175, FA, new THREE.Vector3());
  buckleGeos.push(xf(new THREE.BoxGeometry(0.044, 0.032, 0.014), 0, frontBeltPt.y, frontBeltPt.z + 0.030));

  torso.add(cast(new THREE.Mesh(safeMerge(shoulderPadGeos), pfdTrimMat)));
  torso.add(cast(new THREE.Mesh(safeMerge([...shoulderWebGeos, ...sideStrapGeos]), strapMat)));
  torso.add(cast(new THREE.Mesh(safeMerge(buckleGeos), buckleMat)));

  // --- head, neck, hair, sunglasses & modern molded kayak helmet -------------
  const head = new THREE.Group();
  head.position.set(0, 0.452, 0.014);
  torso.add(head);

  // Snug technical mock-neck drytop collar (replaces old oversized orange neck donut)
  function buildCollarGeometry() {
    const NR = 10, NS = 24;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      const y = lerp(-0.042, 0.016, t);
      const rx = lerp(0.072, 0.056, t);
      const rz = lerp(0.072, 0.058, t);
      const zOff = lerp(0.0, 0.004, t);
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        pos.push(rx * Math.cos(a), y, zOff + rz * Math.sin(a));
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  head.add(cast(new THREE.Mesh(buildCollarGeometry(), sleeveCuffMat)));

  // Anatomically sculpted neck with sternocleidomastoid contour & cervical lean
  function buildNeckGeometry() {
    const NR = 12, NS = 22;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      const y = lerp(-0.025, 0.088, t);
      const rx = lerp(0.054, 0.046, smoothstep(0, 0.65, t)) + 0.005 * smoothstep(0.75, 1.0, t);
      const rz = lerp(0.056, 0.048, smoothstep(0, 0.65, t)) + 0.006 * smoothstep(0.75, 1.0, t);
      const zc = lerp(-0.006, 0.001, t);
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        // subtle sternocleidomastoid V-muscles on front-sides + nape tendon hollow
        const scm = s > 0 ? 0.003 * Math.exp(-Math.pow((Math.abs(c) - 0.55) / 0.25, 2)) * Math.sin(t * Math.PI) : 0;
        const napeHollow = s < 0 ? -0.0035 * Math.exp(-Math.pow(c / 0.22, 2)) * Math.sin(t * Math.PI) : 0;
        pos.push((rx + scm) * c, y, zc + (rz + scm + napeHollow) * s);
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  head.add(cast(new THREE.Mesh(buildNeckGeometry(), skinMat)));

  // Continuous anatomically sculpted human head (cranium, jawline, chin, cheeks,
  // brow ridge, orbital recesses, nose bridge/tip, mouth/lips, occipital curve)
  function buildHeadGeometry() {
    const NP = 38, NT = 44;
    const pos = [], uvs = [], idx = [];
    const cy = 0.136;
    for (let i = 0; i <= NP; i++) {
      const phi = (i / NP) * Math.PI; // 0 = crown (+Y), pi = under-chin (-Y)
      const sp = Math.sin(phi), cp = Math.cos(phi);
      for (let j = 0; j <= NT; j++) {
        const theta = lerp(-Math.PI, Math.PI, j / NT); // 0 = front (+Z), +-pi = back (-Z)
        const st = Math.sin(theta), ct = Math.cos(theta);
        const absT = Math.abs(theta);

        // Base realistic adult head proportions (~15.2 cm wide x 22.0 cm tall x 19.0 cm deep)
        let rx = 0.077;
        let ry = 0.110;
        let rz = 0.092;

        // Cranial / temporal narrowing & athletic lower jaw taper toward chin
        const jawT = smoothstep(1.62, 2.80, phi);
        rx *= 1 - 0.21 * jawT + 0.05 * Math.exp(-Math.pow((phi - 1.05) / 0.45, 2));
        // Defined mandibular angle (jaw corners) for realistic profile silhouette
        const jawCorner = Math.exp(-Math.pow((phi - 2.15) / 0.30, 2)) * Math.exp(-Math.pow((absT - 1.08) / 0.44, 2));
        rx += 0.009 * jawCorner;

        // Occiput (back of skull curves fuller at upper-back, tucks cleanly into nape below)
        const backMask = smoothstep(1.4, 2.4, absT);
        rz += 0.011 * backMask * Math.exp(-Math.pow((phi - 1.38) / 0.48, 2));
        rz -= 0.018 * backMask * smoothstep(1.85, 2.70, phi);

        // Slight flattening of face plane & chin projection forward
        let x = rx * sp * st;
        let y = cy + ry * cp;
        let z = rz * sp * ct;

        if (ct > 0) {
          // Brow ridge across forehead
          const brow = Math.exp(-Math.pow((phi - 1.32) / 0.13, 2)) * Math.exp(-Math.pow(absT / 0.72, 2));
          z += 0.006 * brow;

          // Eye sockets (gentle orbital recesses)
          const eye = Math.exp(-Math.pow((phi - 1.50) / 0.12, 2)) * Math.exp(-Math.pow((absT - 0.36) / 0.18, 2));
          z -= 0.0070 * eye;

          // Cheekbones (zygomatic fullness)
          const cheek = Math.exp(-Math.pow((phi - 1.72) / 0.18, 2)) * Math.exp(-Math.pow((absT - 0.62) / 0.26, 2));
          z += 0.006 * cheek;
          x += Math.sign(st) * 0.0045 * cheek;

          // Sculpted nose bridge, tip & subtle alae (nostril wings)
          const noseBridge = Math.exp(-Math.pow((phi - 1.66) / 0.20, 2)) * Math.exp(-Math.pow(absT / 0.14, 2));
          const noseTip = Math.exp(-Math.pow((phi - 1.80) / 0.095, 2)) * Math.exp(-Math.pow(absT / 0.16, 2));
          const nostril = Math.exp(-Math.pow((phi - 1.84) / 0.065, 2)) * Math.exp(-Math.pow((absT - 0.14) / 0.08, 2));
          z += 0.013 * noseBridge + 0.015 * noseTip + 0.004 * nostril;
          y -= 0.003 * noseTip;

          // Upper & lower lips + mentolabial hollow + strong athletic chin & jawline
          const muzzle = Math.exp(-Math.pow((phi - 2.12) / 0.32, 2)) * Math.exp(-Math.pow(absT / 0.62, 2));
          const lipUp = Math.exp(-Math.pow((phi - 2.02) / 0.055, 2)) * Math.exp(-Math.pow(absT / 0.26, 2));
          const lipLo = Math.exp(-Math.pow((phi - 2.12) / 0.06, 2)) * Math.exp(-Math.pow(absT / 0.24, 2));
          const lipCrease = -0.0030 * Math.exp(-Math.pow((phi - 2.07) / 0.025, 2)) * Math.exp(-Math.pow(absT / 0.23, 2));
          const chinHollow = -0.0038 * Math.exp(-Math.pow((phi - 2.22) / 0.06, 2)) * Math.exp(-Math.pow(absT / 0.25, 2));
          const chin = Math.exp(-Math.pow((phi - 2.38) / 0.22, 2)) * Math.exp(-Math.pow(absT / 0.42, 2));
          z += 0.008 * muzzle + 0.006 * lipUp + 0.0065 * lipLo + lipCrease + chinHollow + 0.019 * chin;
          y -= 0.006 * chin;
        }

        pos.push(x, y, z);
        uvs.push(j / NT, 1 - i / NP);
      }
    }
    for (let i = 0; i < NP; i++) {
      for (let j = 0; j < NT; j++) {
        const a = i * (NT + 1) + j, b = a + 1, c = a + NT + 1, d = c + 1;
        // x = sin(phi)sin(theta), y = cos(phi), z = sin(phi)cos(theta):
        // (c-a) x (b-a) = (-Y) x (+X) = +Z (outward)
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  head.add(cast(new THREE.Mesh(buildHeadGeometry(), headSkinMat)));

  // Sculpted ears (outer helix rim + inner concha lobe, slightly swept back)
  const earGeos = [];
  for (const sx of [-1, 1]) {
    const helix = buildTaperedTube([
      new THREE.Vector3(sx * 0.072, 0.132, 0.004),
      new THREE.Vector3(sx * 0.081, 0.139, -0.008),
      new THREE.Vector3(sx * 0.083, 0.124, -0.022),
      new THREE.Vector3(sx * 0.080, 0.104, -0.019),
      new THREE.Vector3(sx * 0.073, 0.095, -0.006),
    ], (u) => lerp(0.0042, 0.0055, Math.sin(u * Math.PI)), 12, 7, true, true);
    const bowl = xf(
      new THREE.SphereGeometry(0.015, 10, 8),
      sx * 0.074, 0.116, -0.008, 0, sx * -0.25, 0, 0.42, 1.25, 0.72
    );
    earGeos.push(helix, bowl);
  }
  head.add(cast(new THREE.Mesh(safeMerge(earGeos), skinMat)));

  // Natural layered hair peeking beneath the helmet at nape, behind ears & temples
  // (hugely elevates realism from the primary behind/chase camera!)
  function buildHairGeometry() {
    const parts = [];
    // Nape + back scalp layered shell dipping cleanly onto the back of the neck
    const NP = 18, NT = 26;
    const pos = [], uvs = [], idx = [];
    const cy = 0.136;
    for (let i = 0; i <= NP; i++) {
      const sv = i / NP;
      for (let j = 0; j <= NT; j++) {
        const su = j / NT;
        // theta wraps around the back of the head from left temple (+1.12) through pi to right temple (-1.12)
        const theta = lerp(1.12, Math.PI * 2 - 1.12, su);
        const st = Math.sin(theta), ct = Math.cos(theta);
        const backness = smoothstep(-0.2, -0.85, ct);
        // Hairline dips lower at back nape & slightly at sideburns, cuts arches over ears
        const earArch = Math.exp(-Math.pow((Math.abs(Math.sin(theta)) - 0.98) / 0.14, 2)) * (1 - backness);
        const sideburn = Math.exp(-Math.pow((Math.abs(theta - Math.PI) - 1.85) / 0.22, 2));
        const phiTop = 0.72;
        const phiBot = 1.82 + 0.56 * backness + 0.26 * sideburn - 0.24 * earArch;
        const phi = lerp(phiTop, phiBot, sv);
        const sp = Math.sin(phi), cp = Math.cos(phi);
        // Subtle organic layered hair volume + tufted lower edge
        const tuft = 0.0038 * Math.sin(su * Math.PI * 15) * smoothstep(0.55, 1.0, sv);
        const volume = 0.0065 * smoothstep(0.0, 0.4, sv) * (1 - 0.6 * smoothstep(0.82, 1.0, sv));
        const rx = 0.079 + volume + tuft;
        const ry = 0.111 + volume * 0.5;
        const rz = (0.095 + 0.010 * backness * Math.exp(-Math.pow((phi - 1.45) / 0.55, 2)) - 0.015 * backness * smoothstep(1.9, 2.5, phi)) + volume + tuft;
        pos.push(rx * sp * st, cy + ry * cp, rz * sp * ct);
        uvs.push(su, sv);
      }
    }
    for (let i = 0; i < NP; i++) {
      for (let j = 0; j < NT; j++) {
        const a = i * (NT + 1) + j, b = a + 1, c = a + NT + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const nape = new THREE.BufferGeometry();
    nape.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    nape.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    nape.setIndex(idx);
    nape.computeVertexNormals();
    parts.push(nape);

    // Sculpted layered hair locks along the nape rim for natural silhouette breakup
    for (let k = -4; k <= 4; k++) {
      const ang = Math.PI + k * 0.20;
      const sx = Math.sin(ang), cz = Math.cos(ang);
      const drop = 0.056 + (Math.abs(k) % 2) * 0.007 + Math.abs(k) * 0.004;
      parts.push(buildTaperedTube([
        new THREE.Vector3(sx * 0.074, 0.112, cz * 0.088),
        new THREE.Vector3(sx * 0.068, 0.086, cz * 0.081),
        new THREE.Vector3(sx * 0.056, drop, cz * 0.065),
      ], (u) => lerp(0.012, 0.004, u), 6, 6, true, true));
    }
    return safeMerge(parts);
  }
  head.add(cast(new THREE.Mesh(buildHairGeometry(), hairMat)));

  // Sleek wraparound sport sunglasses (curved polarized lenses + contour frame + temples)
  function buildSunglasses() {
    const lensParts = [];
    const frameParts = [];
    const buildCurvedLens = (sx) => {
      const nw = 10, nh = 6;
      const pos = [], uvs = [], idx = [];
      for (let i = 0; i <= nh; i++) {
        const fv = i / nh; // 0 = bottom, 1 = top
        for (let j = 0; j <= nw; j++) {
          const fu = j / nw; // 0 = nose side, 1 = temple side
          const a = sx * lerp(0.11, 0.72, fu);
          // Sport wrap teardrop profile (positioned cleanly below the sculpted brow)
          const halfH = 0.0148 * (0.78 + 0.34 * Math.sin(fu * Math.PI));
          const yMid = 0.1285 - 0.002 * fu;
          const y = yMid + lerp(-halfH, halfH, fv);
          const rX = 0.084, rZ = 0.097;
          const x = rX * Math.sin(a);
          const z = rZ * Math.cos(a) + 0.002 * (1 - Math.abs(fv - 0.5) * 2);
          pos.push(x, y, z);
          uvs.push(fu, fv);
        }
      }
      for (let i = 0; i < nh; i++) {
        for (let j = 0; j < nw; j++) {
          const a = i * (nw + 1) + j, b = a + 1, c = a + nw + 1, d = c + 1;
          if (sx > 0) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    };
    lensParts.push(buildCurvedLens(+1), buildCurvedLens(-1));

    // Curved brow bar frame hugging both lenses + nose bridge
    const browPts = [];
    for (let k = 0; k <= 16; k++) {
      const a = lerp(-0.76, 0.76, k / 16);
      browPts.push(new THREE.Vector3(0.085 * Math.sin(a), 0.1425 - 0.003 * Math.abs(a), 0.098 * Math.cos(a)));
    }
    frameParts.push(buildTaperedTube(browPts, 0.0034, 20, 6, true, true));

    // Lower rim accents + curved ergonomic temple arms resting over ears
    for (const sx of [-1, 1]) {
      const botPts = [];
      for (let k = 0; k <= 8; k++) {
        const a = sx * lerp(0.11, 0.74, k / 8);
        const dip = -0.0148 * (0.78 + 0.34 * Math.sin((k / 8) * Math.PI));
        botPts.push(new THREE.Vector3(0.085 * Math.sin(a), 0.1275 + dip, 0.098 * Math.cos(a)));
      }
      frameParts.push(buildTaperedTube(botPts, 0.0022, 10, 5, true, true));

      // Temple arm curving smoothly back over ear helix
      frameParts.push(buildTaperedTube([
        new THREE.Vector3(sx * 0.060, 0.138, 0.072),
        new THREE.Vector3(sx * 0.078, 0.139, 0.036),
        new THREE.Vector3(sx * 0.083, 0.139, 0.002),
        new THREE.Vector3(sx * 0.082, 0.132, -0.022),
        new THREE.Vector3(sx * 0.078, 0.118, -0.032),
      ], (u) => lerp(0.0038, 0.0025, u), 12, 6, true, true));
    }
    // Bridge
    frameParts.push(xf(new THREE.BoxGeometry(0.020, 0.007, 0.008), 0, 0.1325, 0.098));

    return {
      lenses: cast(new THREE.Mesh(safeMerge(lensParts), lensMat)),
      frame: cast(new THREE.Mesh(safeMerge(frameParts), frameMat)),
    };
  }
  const shades = buildSunglasses();
  head.add(shades.lenses, shades.frame);

  // Modern low-profile molded whitewater kayak helmet (solid dual-wall shell +
  // integrated sculpted bill/visor + recessed dark vents + rear retention dial)
  function buildHelmetShell(thick) {
    const NP = 22, NT = 40;
    const pos = [], uvs = [], idx = [];
    const cy = 0.142;

    const sample = (i, j, isOuter) => {
      const sv = i / NP; // 0 = crown, 1 = bottom rim
      const su = j / NT;
      const theta = lerp(-Math.PI, Math.PI, su);
      const st = Math.sin(theta), ct = Math.cos(theta);
      const absT = Math.abs(theta);

      // Authentic kayak helmet rim contour:
      // high enough over brows in front, curved ear arches on sides, low occiput protection in back!
      const backDrop = smoothstep(1.35, 2.35, absT);
      const earArch = Math.exp(-Math.pow((absT - 1.50) / 0.34, 2));
      const phiMax = 1.24 + 0.50 * backDrop - 0.14 * earArch;
      const phi = sv * phiMax;
      const sp = Math.sin(phi), cp = Math.cos(phi);

      const tOff = isOuter ? thick : 0;
      let rx = 0.088 + tOff;
      let ry = 0.104 + tOff * 0.9;
      let rz = 0.104 + tOff + 0.009 * backDrop * smoothstep(0.3, 1.0, sv);

      // Subtle central aerodynamic spine rib along top
      const rib = isOuter ? 0.0045 * Math.exp(-Math.pow(absT / 0.22, 2)) * Math.sin(sv * Math.PI) : 0;
      ry += rib;
      rz += rib * Math.max(0, ct);

      // Smoothly integrated molded short duckbill visor on the front brim!
      const visorMask = smoothstep(0.66, 1.0, sv) * Math.exp(-Math.pow(absT / 0.62, 2)) * (ct > 0 ? 1 : 0);
      const visorExtend = 0.028 * visorMask;
      const visorDrop = -0.005 * visorMask;

      const x = rx * sp * st;
      const y = cy + ry * cp + visorDrop;
      const z = -0.006 + (rz + visorExtend) * sp * ct;
      return new THREE.Vector3(x, y, z);
    };

    const stride = NT + 1;
    const gridN = (NP + 1) * stride;
    for (let i = 0; i <= NP; i++) {
      for (let j = 0; j <= NT; j++) {
        const p = sample(i, j, true);
        pos.push(p.x, p.y, p.z);
        uvs.push(j / NT, i / NP);
      }
    }
    for (let i = 0; i <= NP; i++) {
      for (let j = 0; j <= NT; j++) {
        const p = sample(i, j, false);
        pos.push(p.x, p.y, p.z);
        uvs.push(j / NT, i / NP);
      }
    }
    // Outer shell
    for (let i = 0; i < NP; i++) {
      for (let j = 0; j < NT; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // Inner shell
    for (let i = 0; i < NP; i++) {
      for (let j = 0; j < NT; j++) {
        const a = gridN + i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    // Bottom rim lip bridging outer & inner shell
    for (let j = 0; j < NT; j++) {
      const o0 = NP * stride + j, o1 = o0 + 1, i0 = gridN + o0, i1 = gridN + o1;
      idx.push(o0, i0, o1, o1, i0, i1);
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  head.add(cast(new THREE.Mesh(buildHelmetShell(0.0085), helmetMat)));

  // Recessed dark vent ports hugging the sculpted helmet shell + dark inner liner rim
  const ventGeos = [];
  const ventSlot = (phi, theta, len, w) => {
    const sp = Math.sin(phi), cp = Math.cos(phi);
    const st = Math.sin(theta), ct = Math.cos(theta);
    const pt = new THREE.Vector3(0.0955 * sp * st, 0.142 + 0.111 * cp, -0.006 + 0.1115 * sp * ct);
    const nrm = new THREE.Vector3(pt.x / 0.095, (pt.y - 0.142) / 0.111, (pt.z + 0.006) / 0.111).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm);
    const g = new THREE.BoxGeometry(w, 0.004, len);
    g.applyMatrix4(new THREE.Matrix4().compose(pt, q, new THREE.Vector3(1, 1, 1)));
    return g;
  };
  ventGeos.push(
    ventSlot(0.55, 0.44, 0.044, 0.013),
    ventSlot(0.55, -0.44, 0.044, 0.013),
    ventSlot(0.64, 2.55, 0.040, 0.013),
    ventSlot(0.64, -2.55, 0.040, 0.013),
    // Rear occipital retention cradle & adjustment dial (authentic detail from chase cam!)
    xf(new THREE.CylinderGeometry(0.014, 0.014, 0.010, 14), 0, 0.092, -0.096, Math.PI / 2 - 0.22, 0, 0),
    buildTaperedTube([
      new THREE.Vector3(-0.056, 0.104, -0.068),
      new THREE.Vector3(-0.026, 0.093, -0.092),
      new THREE.Vector3(0.0, 0.091, -0.095),
      new THREE.Vector3(0.026, 0.093, -0.092),
      new THREE.Vector3(0.056, 0.104, -0.068),
    ], 0.0055, 12, 6, true, true)
  );
  head.add(cast(new THREE.Mesh(safeMerge(ventGeos), helmetLinerMat)));

  // Subtle burnt-orange racing crest stripe hugging the helmet centerline (stops flush before visor)
  const crestPts = [], crestNrms = [];
  for (let k = 0; k <= 14; k++) {
    const a = lerp(-0.92, 0.84, k / 14); // back to brow, cleanly inside shell dome
    const pt = new THREE.Vector3(0, 0.142 + Math.cos(a) * 0.1162, -0.006 + Math.sin(a) * 0.1138);
    crestPts.push(pt);
    crestNrms.push(new THREE.Vector3(0, Math.cos(a), Math.sin(a)).normalize());
  }
  head.add(cast(new THREE.Mesh(buildStrapRibbon(crestPts, crestNrms, 0.015, 0.0036, 18), helmetAccentMat)));

  // Snug Y-webbing chin straps hugging the cheeks & jaw with zero floating air gap
  const chinStraps = [];
  for (const sx of [-1, 1]) {
    // Front cheek strap
    chinStraps.push(buildTaperedTube([
      new THREE.Vector3(sx * 0.080, 0.138, 0.022),
      new THREE.Vector3(sx * 0.068, 0.094, 0.026),
      new THREE.Vector3(sx * 0.049, 0.052, 0.042),
      new THREE.Vector3(sx * 0.013, 0.026, 0.054),
    ], 0.0038, 10, 5, true, true));
    // Rear Y-branch tucking smoothly behind ear into cheek strap
    chinStraps.push(buildTaperedTube([
      new THREE.Vector3(sx * 0.078, 0.126, -0.034),
      new THREE.Vector3(sx * 0.068, 0.090, -0.008),
      new THREE.Vector3(sx * 0.049, 0.052, 0.042),
    ], 0.0034, 8, 5, true, true));
  }
  head.add(cast(new THREE.Mesh(safeMerge(chinStraps), strapMat)));
  head.add(cast(new THREE.Mesh(xf(new THREE.BoxGeometry(0.020, 0.010, 0.010), 0, 0.026, 0.057), buckleMat)));

  // --- anatomically sculpted arms & mirrored gripping hands ------------------
  // Upper arm: sleeve (deltoid cap -> mid-bicep with sculpted hem cuff) + exposed
  // muscular lower arm & smooth rounded elbow condyles.
  function buildSleeveGeometry(sideSign) {
    const NR = 18, NS = 24;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= NR; i++) {
      const t = i / NR; // 0 = top of deltoid (+0.048), 1 = mid-bicep sleeve cuff (-0.178)
      const y = lerp(0.052, -0.178, t);
      // Smooth rounded deltoid cap tapering cleanly into athletic sleeve fullness
      const cap = smoothstep(0.0, 0.24, t);
      const rCap = Math.sin(clamp(t / 0.24, 0, 1) * Math.PI * 0.5);
      let rx = t < 0.24 ? 0.057 * rCap : lerp(0.057, 0.050, (t - 0.24) / 0.76);
      let rz = t < 0.24 ? 0.055 * rCap : lerp(0.056, 0.049, (t - 0.24) / 0.76);
      // Subtle cloth folds near bicep/cuff
      const fold = (0.0022 * Math.sin(t * 24) + 0.0025 * smoothstep(0.86, 1.0, t)) * cap;
      rx += fold;
      rz += fold;
      const xOff = -sideSign * 0.008 * (1 - smoothstep(0.0, 0.35, t));
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        // Deltoid fullness on outboard side, natural slight bicep curve on +Z
        const delt = 0.004 * Math.exp(-Math.pow((t - 0.28) / 0.16, 2)) * (c * sideSign > 0 ? c * sideSign : 0);
        const crease = 0.0018 * Math.sin(a * 3 + t * 8) * smoothstep(0.35, 0.9, t);
        pos.push(xOff + (rx + delt + crease) * c, y, (rz + crease) * s);
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        // y decreases with i => outward normals use (a, b, c), (b, d, c)
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  function buildUpperSkinGeometry() {
    // Runs from tucked inside sleeve (-0.155) smoothly down into a full hemispherical
    // elbow cap centered at y = -UPPER_LEN (-0.310) so 0..130 deg elbow bends never crease!
    const NR = 22, NS = 24;
    const pos = [], uvs = [], idx = [];
    const rElbow = 0.0395;
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      let y, rx, rz;
      if (t <= 0.72) {
        const u = t / 0.72;
        y = lerp(-0.155, -UPPER_LEN, u);
        const r = lerp(0.0445, rElbow, u);
        rx = r * 0.96;
        rz = r * 1.04;
      } else {
        // Exact hemisphere centered at y = -UPPER_LEN with radius rElbow
        const aCap = ((t - 0.72) / 0.28) * (Math.PI * 0.5);
        y = -UPPER_LEN - Math.sin(aCap) * rElbow;
        const r = Math.max(0.002, Math.cos(aCap) * rElbow);
        rx = r * 0.96;
        rz = r * 1.04;
      }
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        const musc = t <= 0.72
          ? (s > 0 ? 0.0038 * s : 0.0020 * (-s)) * Math.sin((t / 0.72) * Math.PI)
          : 0;
        pos.push(rx * c, y, (rz + musc) * s);
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Anatomically sculpted forearm: matching full hemispherical elbow cap centered at
  // y = 0 (seamlessly joins upper arm at every bend angle!), muscular brachioradialis
  // belly below elbow, tapering smoothly into a flattened oval wrist meeting the palm.
  function buildForearmGeometry() {
    const NR = 26, NS = 24;
    const pos = [], uvs = [], idx = [];
    const rElbow = 0.0405;
    const yEnd = -(FORE_LEN - 0.056); // -0.234, overlaps hand wrist cleanly!
    for (let i = 0; i <= NR; i++) {
      const t = i / NR;
      let y, rx, rz, olec = 0;
      if (t < 0.20) {
        // Exact hemisphere centered at y = 0 (matches upper arm distal hemisphere!)
        const aCap = (1 - t / 0.20) * (Math.PI * 0.5);
        y = Math.sin(aCap) * rElbow;
        const r = Math.max(0.002, Math.cos(aCap) * rElbow);
        rx = r * 0.96;
        rz = r * 1.03;
      } else {
        const u = (t - 0.20) / 0.80; // 0 = elbow pivot, 1 = distal wrist
        y = lerp(0, yEnd, u);
        const belly = Math.exp(-Math.pow((u - 0.20) / 0.24, 2));
        rx = lerp(rElbow * 0.96, 0.0295, smoothstep(0.0, 0.95, u)) + 0.0065 * belly;
        rz = lerp(rElbow * 1.03, 0.0225, smoothstep(0.0, 0.95, u)) + 0.0045 * belly;
        olec = -0.0035 * Math.exp(-Math.pow(u / 0.14, 2));
      }
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        pos.push(rx * Math.cos(a), y, olec + rz * Math.sin(a));
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // True 1:1 scale, anatomically mirrored gripping hand around the paddle shaft!
  // Local axes (set cleanly in update()):
  //   +X = shaft axis toward kayak LEFT (so outSign = +1 for left hand -> +X is pinky, -X is thumb;
  //        outSign = -1 for right hand -> -X is pinky, +X is thumb!)
  //   -Y = toward wrist/elbow; +Y = forward across shaft
  //   -Z = dorsal (knuckles / back of hand, facing UP); +Z = palmar (underside of shaft)
  function buildHandGeometry(sideSign) {
    const out = sideSign; // +1 = left hand (pinky on +X, thumb on -X), -1 = right hand
    const parts = [];

    // 1. Sculpted wrist-to-metacarpal palm loft (curves smoothly from forearm wrist
    //    at y = -0.068 up over the back of the paddle shaft to knuckles at y = -0.004, z = -0.020)
    const NR = 10, NS = 16;
    const pos = [], uvs = [], idx = [];
    for (let i = 0; i <= NR; i++) {
      const t = i / NR; // 0 = wrist, 1 = knuckle ridge
      const y = lerp(-0.068, -0.004, t);
      const zc = lerp(0.000, -0.013, smoothstep(0.15, 1.0, t)) - 0.004 * Math.sin(t * Math.PI);
      const rx = lerp(0.029, 0.041, smoothstep(0.08, 0.88, t)) * (t > 0.92 ? 0.94 : 1);
      const rz = lerp(0.022, 0.0145, smoothstep(0.10, 0.90, t));
      const xShift = -out * 0.003 * (1 - t);
      for (let j = 0; j <= NS; j++) {
        const a = (j / NS) * Math.PI * 2;
        const c = Math.cos(a), s = Math.sin(a);
        // Flatten dorsal back slightly (-Z), plump palm pad on +Z
        const palmPad = s > 0 ? 0.0035 * Math.sin(t * Math.PI) * s : 0;
        pos.push(xShift + rx * c, y, zc + (rz + palmPad) * s);
        uvs.push(j / NS, t);
      }
    }
    for (let i = 0; i < NR; i++) {
      for (let j = 0; j < NS; j++) {
        const a = i * (NS + 1) + j, b = a + 1, c = a + NS + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // Cap wrist & knuckle ends cleanly
    const capStart = pos.length / 3;
    pos.push(-out * 0.003, -0.072, 0); uvs.push(0.5, 0);
    for (let j = 0; j < NS; j++) idx.push(j, j + 1, capStart);
    const topBase = NR * (NS + 1);
    const capEnd = pos.length / 3;
    pos.push(0, 0.001, -0.015); uvs.push(0.5, 1);
    for (let j = 0; j < NS; j++) idx.push(topBase + j, capEnd, topBase + j + 1);

    const palmGeo = new THREE.BufferGeometry();
    palmGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    palmGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    palmGeo.setIndex(idx);
    palmGeo.computeVertexNormals();
    parts.push(palmGeo);

    // Thenar eminence (fleshy thumb pad on inboard palm side)
    parts.push(xf(
      new THREE.SphereGeometry(0.019, 10, 8),
      -out * 0.025, -0.032, 0.008, 0.2, 0, out * 0.35, 0.85, 1.35, 0.78
    ));

    // 2. Four individually proportioned, 3-knuckle tapered fingers gripping the r=0.016 shaft!
    // Ordered from index (inboard, -out) to pinky (outboard, +out)
    const fingerSpecs = [
      { x: -out * 0.029, r0: 0.0096, r1: 0.0070, reach: 0.98, yOff: -0.002 }, // index
      { x: -out * 0.009, r0: 0.0099, r1: 0.0072, reach: 1.04, yOff: 0.001 },  // middle
      { x: out * 0.011, r0: 0.0091, r1: 0.0067, reach: 0.99, yOff: -0.002 },  // ring
      { x: out * 0.029, r0: 0.0079, r1: 0.0058, reach: 0.88, yOff: -0.007 },  // pinky
    ];
    for (const f of fingerSpecs) {
      const rOrbit = 0.016 + f.r0 * 0.76; // hugs the 16 mm shaft tightly!
      const pts = [
        new THREE.Vector3(f.x, -0.008 + f.yOff, -rOrbit * 0.88),                   // MCP knuckle (dorsal)
        new THREE.Vector3(f.x, 0.016 + f.yOff * 0.5, -rOrbit * 0.86),              // proximal phalanx over top
        new THREE.Vector3(f.x * 0.98, rOrbit * 1.04 * f.reach, -0.002),            // PIP knuckle on front of shaft
        new THREE.Vector3(f.x * 0.96, rOrbit * 0.82 * f.reach, rOrbit * 0.84),     // middle phalanx curling under
        new THREE.Vector3(f.x * 0.94, 0.002, rOrbit * 0.96),                       // DIP knuckle beneath shaft
        new THREE.Vector3(f.x * 0.93, -0.014, rOrbit * 0.72),                      // fingertip tucked to palm
      ];
      parts.push(buildTaperedTube(pts, (u) => {
        const base = lerp(f.r0, f.r1, u);
        // subtle anatomical knuckle swells at MCP/PIP/DIP
        const knuck = 0.0008 * (
          Math.exp(-Math.pow((u - 0.05) / 0.07, 2)) +
          Math.exp(-Math.pow((u - 0.42) / 0.07, 2)) +
          Math.exp(-Math.pow((u - 0.75) / 0.07, 2))
        );
        return base + knuck;
      }, 14, 8, true, true));
    }

    // 3. Opposable anatomical thumb on the INBOARD (-out) side wrapping underneath & opposing fingers
    const thumbPts = [
      new THREE.Vector3(-out * 0.027, -0.044, 0.006),  // CMC base at inboard wrist
      new THREE.Vector3(-out * 0.041, -0.016, 0.015),  // MCP joint angling inboard-palmar
      new THREE.Vector3(-out * 0.039, 0.006, 0.022),   // proximal phalanx under shaft
      new THREE.Vector3(-out * 0.026, 0.020, 0.016),   // IP joint curving forward over index/middle
      new THREE.Vector3(-out * 0.011, 0.023, 0.007),   // thumb tip opposing index fingertip
    ];
    parts.push(buildTaperedTube(thumbPts, (u) => lerp(0.0112, 0.0078, u), 12, 8, true, true));

    return safeMerge(parts);
  }

  function makeArm(sideSign) {
    const shoulder = new THREE.Group();
    const basePos = new THREE.Vector3(sideSign * 0.192, 0.372, 0.006);
    shoulder.position.copy(basePos);
    torso.add(shoulder);

    const upper = new THREE.Group();
    shoulder.add(upper);
    upper.add(cast(new THREE.Mesh(buildSleeveGeometry(sideSign), sleeveMat)));
    // Crisp stitched elastic cuff band at bottom of short sleeve
    const cuff = xf(new THREE.TorusGeometry(0.0485, 0.0042, 8, 22), 0, -0.175, 0, Math.PI / 2, 0, 0);
    upper.add(cast(new THREE.Mesh(cuff, sleeveCuffMat)));
    upper.add(cast(new THREE.Mesh(buildUpperSkinGeometry(), skinMat)));

    const fore = new THREE.Group();
    fore.position.set(0, -UPPER_LEN, 0);
    upper.add(fore);
    fore.add(cast(new THREE.Mesh(buildForearmGeometry(), skinMat)));

    // Subtle sport watch on the left wrist for human detail (sits flush on strap)
    if (sideSign > 0) {
      const watchParts = [
        xf(new THREE.TorusGeometry(0.0285, 0.0038, 6, 18), 0, -(FORE_LEN - 0.068), 0, Math.PI / 2, 0, 0, 1.07, 0.84, 1),
        xf(new THREE.CylinderGeometry(0.013, 0.014, 0.0055, 16), 0, -(FORE_LEN - 0.068), -0.023, Math.PI / 2, 0, 0),
      ];
      fore.add(cast(new THREE.Mesh(safeMerge(watchParts), frameMat)));
    }

    const hand = new THREE.Group();
    hand.position.set(0, -FORE_LEN, 0);
    fore.add(hand);
    const handMesh = cast(new THREE.Mesh(buildHandGeometry(sideSign), skinMat));
    hand.add(handMesh);

    return { shoulder, basePos, upper, fore, hand, sideSign };
  }

  const armL = makeArm(+1); // left = +X
  const armR = makeArm(-1); // right = -X

  // --- double-bladed wooden kayak paddle (child of kayakGroup) ---------------
  const paddle = new THREE.Group();
  kayakGroup.add(paddle);
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x202327, roughness: 0.36, metalness: 0.48 });
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x9a6c34,
    roughness: 0.34,
    metalness: 0.05,
    normalMap: grainNormalMap(),
    normalScale: new THREE.Vector2(0.4, 0.4),
  });
  const bladeRimMat = new THREE.MeshStandardMaterial({ color: 0x5c3f1a, roughness: 0.58 });
  const ferruleMat = new THREE.MeshStandardMaterial({ color: 0x1b1e22, roughness: 0.85 });

  // Keep radiusTop === 0.016 for probe-anim-hand.mjs shaft detection
  const shaft = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.54, 12), shaftMat));
  shaft.geometry.rotateZ(Math.PI / 2); // along X
  paddle.add(shaft);

  // Drip rings just inboard of each blade + subtle rubber grip tape collars
  const rings = [];
  for (const side of [-1, 1]) {
    rings.push(xf(new THREE.TorusGeometry(0.021, 0.0045, 6, 14), side * 0.67, 0, 0, 0, Math.PI / 2, 0));
    rings.push(xf(new THREE.TorusGeometry(0.021, 0.0045, 6, 14), side * 0.71, 0, 0, 0, Math.PI / 2, 0));
  }
  paddle.add(cast(new THREE.Mesh(safeMerge(rings), ferruleMat)));

  const ferrule = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.0205, 0.0205, 0.14, 12), ferruleMat));
  ferrule.geometry.rotateZ(Math.PI / 2);
  paddle.add(ferrule);

  const BL = 0.21, BHW = 0.075;
  function buildBladeGeometry() {
    const s = new THREE.Shape();
    s.moveTo(-BL, 0);
    s.quadraticCurveTo(-0.13, 0.055, -0.04, 0.075);
    s.quadraticCurveTo(0.10, 0.070, 0.21, 0.034);
    s.quadraticCurveTo(0.225, 0.004, 0.21, -0.026);
    s.quadraticCurveTo(0.09, -0.058, -0.05, -0.068);
    s.quadraticCurveTo(-0.14, -0.050, -BL, 0);
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 0.015, bevelEnabled: true, bevelThickness: 0.004,
      bevelSize: 0.0035, bevelSegments: 1, curveSegments: 14, steps: 1,
    });
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    geo.translate(0, 0, -(bb.min.z + bb.max.z) / 2);
    geo.rotateX(Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const sy = y >= 0 ? 1 : -1;
      const cup = 0.011 * (z / BHW) * (z / BHW) + 0.005 * (x / BL) * (x / BL);
      pos.setY(i, y + sy * cup);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }
  const bladeGeo = buildBladeGeometry();
  const FEATHER = THREE.MathUtils.degToRad(36);
  for (const side of [-1, 1]) {
    // Left blade (+1) and Right blade (-1) are feathered relative to each other
    const rotX = side > 0 ? FEATHER * 0.5 : -FEATHER * 0.5;
    const rim = cast(new THREE.Mesh(bladeGeo, bladeRimMat));
    rim.scale.set(1.055, 0.72, 1.075);
    rim.position.set(side * 0.90, 0, 0);
    rim.rotation.set(rotX, side > 0 ? Math.PI : 0, 0);
    paddle.add(rim);
    const blade = cast(new THREE.Mesh(bladeGeo, bladeMat));
    blade.position.set(side * 0.90, 0, 0);
    blade.rotation.set(rotX, side > 0 ? Math.PI : 0, 0);
    paddle.add(blade);
  }

  // --- stroke pose authoring & zero-clipping kinematics ----------------------
  const CATCH = new THREE.Vector3(), MID = new THREE.Vector3(), EXIT = new THREE.Vector3();
  const REC_C = new THREE.Vector3();
  const waterHand = new THREE.Vector3(), topHand = new THREE.Vector3();
  const rawL = new THREE.Vector3(), rawR = new THREE.Vector3();
  const smoothL = new THREE.Vector3(), smoothR = new THREE.Vector3();
  // Comfortable rest pose: paddle held well in front of the chest/lap, both blades clear of water
  const REST_L = new THREE.Vector3(GRIP * 0.5, 0.49, 0.45);
  const REST_R = new THREE.Vector3(-GRIP * 0.5, 0.49, 0.45);

  const shaftDir = new THREE.Vector3(), catchDir = new THREE.Vector3();
  const midDir = new THREE.Vector3(), exitDir = new THREE.Vector3(), recDir = new THREE.Vector3();
  const mid = new THREE.Vector3(), quat = new THREE.Quaternion(), qtwist = new THREE.Quaternion();

  let engage = 0;
  let poseInit = false;
  let smoothYaw = 0, smoothRoll = 0, smoothPitch = 0, smoothTorsoZ = -0.015;
  let bladePrevIn = false;
  let prevStrokeSide = 0;
  const prevTip = new THREE.Vector3();
  let havePrevTip = false;

  // Reusable scratch vectors & matrices (zero per-frame GC allocations)
  const _s = new THREE.Vector3(), _h = new THREE.Vector3(), _e = new THREE.Vector3();
  const _d = new THREE.Vector3(), _pole = new THREE.Vector3();
  const _dirSE = new THREE.Vector3(), _dirEH = new THREE.Vector3();
  const _xU = new THREE.Vector3(), _yU = new THREE.Vector3(), _zU = new THREE.Vector3();
  const _xF = new THREE.Vector3(), _yF = new THREE.Vector3(), _zF = new THREE.Vector3();
  const _mU = new THREE.Matrix4(), _mF = new THREE.Matrix4();
  const _qU = new THREE.Quaternion(), _qF = new THREE.Quaternion(), _qUInv = new THREE.Quaternion();
  const _qp = new THREE.Quaternion();
  const _tmp = new THREE.Vector3(), _tmp2 = new THREE.Vector3();
  const _tL = new THREE.Vector3(), _tR = new THREE.Vector3(), _segPt = new THREE.Vector3();
  const _segDir = new THREE.Vector3();

  // Enforce strict torso + PFD + head clearance in TORSO-LOCAL space so neither
  // hand nor the paddle shaft can EVER cut through the body at any stroke phase.
  function enforceBodyClearance(handLK, handRK) {
    // Convert kayak-local hands -> world -> torso-local
    kayakGroup.localToWorld(_tL.copy(handLK));
    torso.worldToLocal(_tL);
    kayakGroup.localToWorld(_tR.copy(handRK));
    torso.worldToLocal(_tR);

    // Keep-out semi-axes in torso-local space at a given height y
    const keepOutRadii = (y, extra) => {
      const headBlend = smoothstep(0.41, 0.51, y);
      const rx = lerp(0.242, 0.155, headBlend) + extra;
      const rz = lerp(0.195, 0.192, headBlend) + extra;
      const zc = lerp(0.018, 0.028, headBlend);
      return { rx, rz, zc };
    };

    const pushPointClear = (pt, extra) => {
      if (pt.y < -0.14 || pt.y > 0.78) return;
      const { rx, rz, zc } = keepOutRadii(pt.y, extra);
      const nx = pt.x / rx;
      const nz = (pt.z - zc) / rz;
      // If horizontally within the body silhouette, keep strictly IN FRONT of torso/head!
      if (Math.abs(nx) < 1.0) {
        const minFrontZ = zc + rz * Math.sqrt(Math.max(0.04, 1 - nx * nx));
        if (pt.z < minFrontZ) {
          // If very close to the flank (|nx| > 0.88) and near side, push cleanly outward+forward
          if (Math.abs(nx) > 0.88 && nz > -0.25) {
            const len = Math.hypot(nx, Math.max(0, nz)) || 1;
            pt.x = (nx / len) * rx;
            pt.z = zc + (Math.max(0, nz) / len) * rz;
          } else {
            pt.z = minFrontZ;
          }
        }
      }
    };

    // 1. Push each hand cleanly outside the torso + PFD + head keep-out envelope
    pushPointClear(_tL, 0.052);
    pushPointClear(_tR, 0.052);

    // 2. Check the entire shaft segment between hands (and slight margin beyond wrists)
    //    so the shaft never slices across the chest, neck, or helmet.
    for (let iter = 0; iter < 3; iter++) {
      let maxPushZ = 0;
      let worstT = 0.5;
      for (let k = 0; k <= 12; k++) {
        const u = lerp(-0.10, 1.10, k / 12);
        _segPt.lerpVectors(_tL, _tR, u);
        if (_segPt.y < -0.12 || _segPt.y > 0.78) continue;
        const { rx, rz, zc } = keepOutRadii(_segPt.y, 0.032);
        const nx = _segPt.x / rx;
        if (Math.abs(nx) < 1.0) {
          const minZ = zc + rz * Math.sqrt(Math.max(0.02, 1 - nx * nx));
          const pen = minZ - _segPt.z;
          if (pen > maxPushZ) {
            maxPushZ = pen;
            worstT = clamp(u, 0, 1);
          }
        }
      }
      if (maxPushZ <= 1e-4) break;
      // Weight the forward push toward the hand nearest the penetration
      const wL = lerp(1.0, 0.45, worstT);
      const wR = lerp(0.45, 1.0, worstT);
      const denom = (1 - worstT) * wL + worstT * wR;
      const scale = (maxPushZ + 0.004) / denom;
      _tL.z += scale * wL;
      _tR.z += scale * wR;
      // Re-normalize grip spacing cleanly along shaft direction
      _segDir.copy(_tL).sub(_tR);
      const curD = _segDir.length();
      if (curD > 1e-4) {
        const halfDelta = (GRIP - curD) * 0.5;
        _segDir.multiplyScalar(halfDelta / curD);
        _tL.add(_segDir);
        _tR.sub(_segDir);
      }
      pushPointClear(_tL, 0.050);
      pushPointClear(_tR, 0.050);
    }

    // Write back to kayak-local space
    torso.localToWorld(_tL);
    kayakGroup.worldToLocal(handLK.copy(_tL));
    torso.localToWorld(_tR);
    kayakGroup.worldToLocal(handRK.copy(_tR));
  }

  // Mathematically exact 2-bone IK directly in the (S->H, pole) plane with a
  // pure single-axis anatomical elbow hinge (zero twist flip, symmetric L/R).
  function solveArm(arm, targetWorld, poleDirWorld, outHandWorld) {
    const parent = arm.shoulder.parent; // torso
    parent.updateWorldMatrix(true, false);

    // Subtle dynamic clavicle/scapula protraction & elevation toward the reach target
    parent.worldToLocal(_h.copy(targetWorld));
    const dx = _h.x - arm.basePos.x;
    const dy = _h.y - arm.basePos.y;
    const dz = _h.z - arm.basePos.z;
    arm.shoulder.position.set(
      arm.basePos.x + clamp(dx * 0.04, -0.010, 0.010),
      arm.basePos.y + clamp(dy * 0.06, -0.012, 0.018),
      arm.basePos.z + clamp(dz * 0.08, -0.012, 0.026)
    );

    _s.copy(arm.shoulder.position);
    _d.copy(_h).sub(_s);
    let dist = _d.length();
    const maxD = (UPPER_LEN + FORE_LEN) * 0.985;
    const minD = 0.23; // realistic minimum elbow flexion distance
    dist = clamp(dist, minD, maxD);
    if (dist > 1e-5) _d.normalize();
    else _d.set(0, -1, 0);
    _h.copy(_s).addScaledVector(_d, dist);

    // Bring world pole direction into torso space & orthogonalise to S->H
    _pole.copy(poleDirWorld);
    _qp.setFromRotationMatrix(parent.matrixWorld).invert();
    _pole.applyQuaternion(_qp);
    _pole.addScaledVector(_d, -_pole.dot(_d));
    if (_pole.lengthSq() < 1e-6) {
      _pole.set(arm.sideSign * 0.8, -0.45, -0.4);
      _pole.addScaledVector(_d, -_pole.dot(_d));
    }
    _pole.normalize();

    // Direct planar triangle law: dirSE ALWAYS bends strictly toward +_pole!
    const cosA = clamp(
      (UPPER_LEN * UPPER_LEN + dist * dist - FORE_LEN * FORE_LEN) / (2 * UPPER_LEN * dist),
      -1, 1
    );
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _dirSE.copy(_d).multiplyScalar(cosA).addScaledVector(_pole, sinA).normalize();
    _e.copy(_s).addScaledVector(_dirSE, UPPER_LEN);

    // Guard against elbow grazing the side of the PFD: bias elbow outboard if ever too close
    const minElbowX = 0.245;
    if (_e.y < 0.44 && _e.y > -0.05 && _e.x * arm.sideSign < minElbowX && Math.abs(_e.z) < 0.18) {
      _pole.set(arm.sideSign * 0.96, -0.22, -0.18);
      _pole.addScaledVector(_d, -_pole.dot(_d));
      if (_pole.lengthSq() > 1e-6) {
        _pole.normalize();
        _dirSE.copy(_d).multiplyScalar(cosA).addScaledVector(_pole, sinA).normalize();
        _e.copy(_s).addScaledVector(_dirSE, UPPER_LEN);
      }
    }

    _dirEH.copy(_h).sub(_e).normalize();

    // Anatomical elbow-plane orthonormal basis:
    //   upper -Y = dirSE, +Z = inside of elbow crease (bicep), -Z = tricep/olecranon
    //   fore  -Y = dirEH, +Z = inside of elbow crease (flexors), -Z = olecranon point
    // Both share the EXACT same X hinge axis (zero twist jump across the elbow!).
    _yU.copy(_dirSE).negate();
    _zU.copy(_dirEH).addScaledVector(_yU, -_dirEH.dot(_yU));
    if (_zU.lengthSq() < 1e-6) {
      _zU.copy(_pole).negate();
      _zU.addScaledVector(_yU, -_zU.dot(_yU));
    }
    _zU.normalize();
    _xU.crossVectors(_yU, _zU).normalize();
    _mU.makeBasis(_xU, _yU, _zU);
    _qU.setFromRotationMatrix(_mU);
    arm.upper.quaternion.copy(_qU);

    _yF.copy(_dirEH).negate();
    _zF.copy(_yU).addScaledVector(_yF, -_yU.dot(_yF)); // points along -dirSE projected perp to dirEH
    if (_zF.lengthSq() < 1e-6) _zF.copy(_zU);
    _zF.normalize();
    _xF.crossVectors(_yF, _zF).normalize();
    _mF.makeBasis(_xF, _yF, _zF);
    _qF.setFromRotationMatrix(_mF);
    _qUInv.copy(_qU).invert();
    arm.fore.quaternion.copy(_qUInv).multiply(_qF);

    outHandWorld.copy(_h);
    parent.localToWorld(outHandWorld);
  }

  // World-space helpers reused per frame
  const fwdW = new THREE.Vector3(), leftW = new THREE.Vector3(), upW = new THREE.Vector3();
  const hLw = new THREE.Vector3(), hRw = new THREE.Vector3();
  const cwL = new THREE.Vector3(), cwR = new THREE.Vector3();
  const _la = new THREE.Vector3(), _lb = new THREE.Vector3();
  const _qfw = new THREE.Quaternion(), _qB = new THREE.Quaternion();
  const _shaftW = new THREE.Vector3(), _hw = new THREE.Vector3(), _ew = new THREE.Vector3();
  const _wd = new THREE.Vector3(), _yA = new THREE.Vector3(), _zA = new THREE.Vector3();
  const _mA = new THREE.Matrix4();

  let onSplash = null;
  const bladeState = {
    inWater: false,
    worldPos: new THREE.Vector3(),
    oppPos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    side: 0,
    phase: 0,
    entries: 0,
  };

  function update(stroke, dt, time) {
    // stroke: { active, side (+1 left / -1 right), phase 0..1, type, power }
    const targetEngage = stroke.active ? 1 : 0;
    if (!poseInit) {
      engage = targetEngage;
    } else {
      const rate = targetEngage > engage ? 12.0 : 6.5;
      engage += (targetEngage - engage) * Math.min(1, dt * rate);
    }

    const s = stroke.side >= 0 ? 1 : -1;
    const sx = s; // boat LEFT = +X, boat RIGHT = -X
    const p = stroke.type === 'back' ? 1 - stroke.phase : stroke.phase;
    const isSweep = stroke.type === 'sweep';
    const powerBoost = stroke.power ? 1.12 : 1.0;

    // --- 1. Author canonical active-side stroke curve (always IN FRONT of torso) ---
    // Catch (p=0) -> Mid-pull (p=0.25) -> Exit beside hip (p=0.50) -> Recovery (p=0.50..1.0)
    const sweepOut = isSweep ? 0.08 : 0.0;
    const sweepLow = isSweep ? -0.14 : 0.0;

    CATCH.set(sx * (0.37 + sweepOut * 0.5), 0.27, 0.57);
    MID.set(sx * (0.48 + sweepOut), 0.20, 0.32);
    EXIT.set(sx * (0.46 + sweepOut * 0.7), 0.40, 0.10);
    REC_C.set(sx * 0.41, 0.53, 0.39);

    catchDir.set(-sx * 0.70, 0.65 + sweepLow, -0.10).normalize();
    midDir.set(-sx * 0.69, 0.62 + sweepLow, 0.30).normalize();
    exitDir.set(-sx * 0.78, 0.33 + sweepLow * 0.4, 0.54).normalize();
    recDir.set(-sx * 0.94, 0.26, 0.18).normalize();

    if (p < 0.5) {
      const t = p / 0.5;
      bezier3(CATCH, MID, EXIT, t, waterHand);
      if (t < 0.5) {
        shaftDir.copy(catchDir).lerp(midDir, smoothstep(0, 1, t * 2)).normalize();
      } else {
        shaftDir.copy(midDir).lerp(exitDir, smoothstep(0, 1, (t - 0.5) * 2)).normalize();
      }
    } else {
      const t = smoothstep(0, 1, (p - 0.5) / 0.5);
      bezier3(EXIT, REC_C, CATCH, t, waterHand);
      if (t < 0.5) {
        shaftDir.copy(exitDir).lerp(recDir, smoothstep(0, 1, t * 2)).normalize();
      } else {
        shaftDir.copy(recDir).lerp(catchDir, smoothstep(0, 1, (t - 0.5) * 2)).normalize();
      }
    }
    topHand.copy(waterHand).addScaledVector(shaftDir, GRIP);

    // Map strictly to LEFT (+X) and RIGHT (-X) hands so left/right NEVER swap!
    if (sx > 0) {
      rawL.copy(waterHand);
      rawR.copy(topHand);
    } else {
      rawL.copy(topHand);
      rawR.copy(waterHand);
    }

    // Subtle idle breathing float when resting
    const idleBob = Math.sin(time * 1.9) * 0.008;
    if (engage < 1) {
      rawL.lerp(_tmp.set(REST_L.x, REST_L.y + idleBob, REST_L.z), 1 - engage);
      rawR.lerp(_tmp2.set(REST_R.x, REST_R.y + idleBob, REST_R.z), 1 - engage);
    }

    // --- 2. Core torso rotation & athletic posture ---
    // Authentic kayaking biomechanics:
    // At LEFT catch (sx=+1, p=0), left shoulder reaches FORWARD -> torsoYaw < 0 (-sx * 0.26)!
    // During pull (p: 0 -> 0.5), torso unwinds so left shoulder drives BACK -> torsoYaw > 0 (+sx * 0.22)!
    let targetYaw;
    if (p < 0.5) {
      targetYaw = lerp(-sx * 0.26, sx * 0.22, smoothstep(0, 1, p / 0.5));
    } else {
      targetYaw = lerp(sx * 0.22, -sx * 0.26, smoothstep(0, 1, (p - 0.5) / 0.5));
    }
    targetYaw *= engage * powerBoost;

    const pullWeight = p < 0.5 ? Math.sin((p / 0.5) * Math.PI) : 0;
    const targetRoll = -sx * (0.045 + 0.035 * pullWeight) * engage;
    const targetPitch = 0.05 + (0.11 + 0.05 * pullWeight) * engage * powerBoost;
    const targetTorsoZ = -0.015 + (0.038 + 0.022 * pullWeight) * engage;

    // Smooth hand & torso pose transitions across side switches (W alternating strokes)
    // while snapping cleanly on the very first frame (keeps ?shot= presets crisp!).
    const kSmooth = poseInit ? 1 - Math.exp(-Math.max(dt, 1e-4) * 16) : 1;
    if (!poseInit) {
      smoothL.copy(rawL);
      smoothR.copy(rawR);
      smoothYaw = targetYaw;
      smoothRoll = targetRoll;
      smoothPitch = targetPitch;
      smoothTorsoZ = targetTorsoZ;
      poseInit = true;
    } else {
      smoothL.lerp(rawL, kSmooth);
      smoothR.lerp(rawR, kSmooth);
      smoothYaw = lerp(smoothYaw, targetYaw, kSmooth);
      smoothRoll = lerp(smoothRoll, targetRoll, kSmooth);
      smoothPitch = lerp(smoothPitch, targetPitch, kSmooth);
      smoothTorsoZ = lerp(smoothTorsoZ, targetTorsoZ, kSmooth);
    }

    // Preserve exact grip length after lerp (prevents momentary contraction during side switch)
    _segDir.copy(smoothL).sub(smoothR);
    const curGrip = _segDir.length();
    if (curGrip > 1e-4 && Math.abs(curGrip - GRIP) > 1e-4) {
      const half = (GRIP - curGrip) * 0.5;
      _segDir.multiplyScalar(half / curGrip);
      smoothL.add(_segDir);
      smoothR.sub(_segDir);
    }

    torso.rotation.y = smoothYaw;
    torso.rotation.z = smoothRoll;
    torso.rotation.x = smoothPitch;
    torso.position.z = smoothTorsoZ;
    // Eyes stay focused forward down the river (counter-rotates against torso twist!)
    head.rotation.y = -smoothYaw * 0.58;
    head.rotation.x = -smoothPitch * 0.45 + 0.04 + Math.sin(time * 1.1) * 0.012;
    head.rotation.z = -smoothRoll * 0.4;

    kayakGroup.updateMatrixWorld(true);

    // --- 3. Hard geometric clearance against torso, PFD & head ---
    enforceBodyClearance(smoothL, smoothR);

    // --- 4. Two-bone arm IK (always L -> armL, R -> armR!) ---
    fwdW.set(0, 0, 1).applyQuaternion(kayakGroup.quaternion);
    leftW.set(1, 0, 0).applyQuaternion(kayakGroup.quaternion);
    upW.set(0, 1, 0).applyQuaternion(kayakGroup.quaternion);

    kayakGroup.localToWorld(hLw.copy(smoothL));
    kayakGroup.localToWorld(hRw.copy(smoothR));

    // Anatomical pole vectors: elbows bend OUTWARD, naturally DOWN-AND-BACK
    // (lower water-side elbow lifts subtly outward/back near exit like a real stroke)
    for (const [arm, targetW] of [[armL, hLw], [armR, hRw]]) {
      const isActiveSide = arm.sideSign === sx && engage > 0.25;
      const exitLift = isActiveSide ? smoothstep(0.28, 0.52, p) * (1 - smoothstep(0.58, 0.85, p)) : 0;
      _pole
        .copy(leftW).multiplyScalar(arm.sideSign * 0.80)
        .addScaledVector(upW, lerp(-0.50, -0.10, exitLift))
        .addScaledVector(fwdW, lerp(-0.36, -0.58, exitLift))
        .normalize();
      solveArm(arm, targetW, _pole, arm.sideSign > 0 ? cwL : cwR);
    }

    // --- 5. Place paddle cleanly through the exact IK-clamped hands ---
    // +X along paddle ALWAYS points from right hand (cwR) toward left hand (cwL)!
    kayakGroup.worldToLocal(_la.copy(cwR));
    kayakGroup.worldToLocal(_lb.copy(cwL));
    mid.copy(_la).add(_lb).multiplyScalar(0.5);
    paddle.position.copy(mid);
    _tmp.copy(_lb).sub(_la).normalize();
    quat.setFromUnitVectors(X_AXIS, _tmp);
    // Subtle wrist feather roll so the active blade slices cleanly perpendicular through the water
    const featherRoll = -sx * 0.28 * engage + Math.sin(p * Math.PI * 2) * 0.10 * engage;
    qtwist.setFromAxisAngle(X_AXIS, featherRoll);
    paddle.quaternion.copy(quat).multiply(qtwist);
    paddle.updateMatrixWorld(true);

    // --- 6. Snap each hand to its OWN wrist/grip point & align fingers around shaft ---
    _shaftW.copy(cwL).sub(cwR).normalize(); // world +X along shaft (right -> left)
    for (const [arm, gripW] of [[armL, cwL], [armR, cwR]]) {
      arm.fore.updateWorldMatrix(true, false);
      arm.hand.position.copy(arm.fore.worldToLocal(_tmp.copy(gripW)));
      arm.fore.getWorldQuaternion(_qfw).invert();
      arm.hand.getWorldPosition(_hw);
      arm.fore.getWorldPosition(_ew);

      // -Y of hand points straight back to elbow (projected perpendicular to shaft)
      _wd.copy(_ew).sub(_hw);
      _wd.addScaledVector(_shaftW, -_wd.dot(_shaftW));
      if (_wd.lengthSq() < 1e-8) {
        _wd.copy(fwdW).negate();
        _wd.addScaledVector(_shaftW, -_wd.dot(_shaftW));
      }
      _wd.normalize();
      _yA.copy(_wd).negate(); // +Y points forward away from elbow
      // Right-handed basis: +X = shaft (right->left), +Y = forward, +Z = palm/down, -Z = knuckles/up!
      _zA.crossVectors(_shaftW, _yA).normalize();
      _mA.makeBasis(_shaftW, _yA, _zA);
      _qB.setFromRotationMatrix(_mA);
      arm.hand.quaternion.copy(_qfw).multiply(_qB);
    }

    // --- 7. Blade water-crossing detection -> splash & ripple callback ---
    // Left blade lives at +X (+1.08), right blade lives at -X (-1.08)
    if (prevStrokeSide !== 0 && prevStrokeSide !== s) {
      havePrevTip = false;
      bladePrevIn = false;
    }
    prevStrokeSide = s;

    _tmp.set(sx * 1.08, 0, 0);
    paddle.localToWorld(_tmp);
    _tmp2.set(-sx * 1.08, 0, 0);
    paddle.localToWorld(_tmp2);

    if (havePrevTip && dt > 1e-6) {
      bladeState.vel.set(
        (_tmp.x - prevTip.x) / dt,
        (_tmp.y - prevTip.y) / dt,
        (_tmp.z - prevTip.z) / dt
      );
      const vm = bladeState.vel.length();
      if (vm > 12) bladeState.vel.multiplyScalar(12 / vm);
    } else {
      bladeState.vel.set(0, 0, 0);
    }
    prevTip.copy(_tmp);
    havePrevTip = true;

    const inWater = _tmp.y < 0.0;
    if (inWater !== bladePrevIn && onSplash) {
      onSplash(_tmp, inWater ? 'entry' : 'exit', stroke);
    }
    if (inWater && !bladePrevIn) bladeState.entries++;
    bladePrevIn = inWater;
    bladeState.inWater = inWater;
    bladeState.worldPos.copy(_tmp);
    bladeState.oppPos.copy(_tmp2);
    bladeState.side = s;
    bladeState.phase = p;
  }

  if (typeof window !== 'undefined') window.__kayakBlade = bladeState;

  return {
    root,
    paddle,
    bladeState,
    setSplashCallback(fn) { onSplash = fn; },
    update,
  };
}
