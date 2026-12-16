// River water: custom ShaderMaterial with procedural scrolling normal detail,
// fresnel sky reflection, sun glint, depth-based colour, bank foam, kayak wake
// and expanding ripple rings. A tileable fBm noise texture is generated in
// code (no image files) and sampled for the detail normals.
import * as THREE from 'three';
import { WORLD, WAVES } from '../lib/noise.js';

const RIPPLES = 10;

// --- tileable procedural noise texture --------------------------------------

function pnoise(x, y, period) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const wrap = (i) => ((i % period) + period) % period;
  const h = (a, b) => {
    let n = (wrap(a) * 374761393 + wrap(b) * 668265263) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = (n * 1274126177) | 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function makeNoiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = i / size, y = j / size;
      // R: large soft blobs, G: medium, B: fine chop — each tileable
      let r = 0, amp = 0.55, per = 6;
      for (let o = 0; o < 3; o++) { r += amp * pnoise(x * per, y * per, per); amp *= 0.5; per *= 2; }
      let g = 0; amp = 0.55; per = 14;
      for (let o = 0; o < 3; o++) { g += amp * pnoise(x * per + 31.7, y * per + 11.3, per); amp *= 0.5; per *= 2; }
      let b = 0; amp = 0.6; per = 40;
      for (let o = 0; o < 2; o++) { b += amp * pnoise(x * per + 77.1, y * per + 53.9, per); amp *= 0.5; per *= 2; }
      const k = (j * size + i) * 4;
      data[k] = Math.max(0, Math.min(255, r * 255));
      data[k + 1] = Math.max(0, Math.min(255, g * 255));
      data[k + 2] = Math.max(0, Math.min(255, b * 255));
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// --- shaders ------------------------------------------------------------------

const WATER_VERT = /* glsl */`
uniform float uTime;
uniform vec4 uWaveA[3];      // xy: dir, z: amp, w: k
uniform float uWaveSpd[3];
uniform vec4 uKayak;         // x, z, dirX, dirZ
uniform float uKayakSpeed;
uniform vec4 uRipples[${RIPPLES}]; // x, z, t0, amp
uniform mat4 uTextureMatrix;      // mirror-cam projection (set by main.js)

varying vec3 vWorld;
varying vec4 vReflUv;

#include <fog_pars_vertex>

float surfaceWave(vec2 p) {
  float h = 0.0;
  for (int i = 0; i < 3; i++) {
    vec4 w = uWaveA[i];
    h += w.z * sin(w.w * dot(w.xy, p) - uWaveSpd[i] * uTime);
  }
  return h;
}

void main() {
  vec3 pos = position;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vec2 p = wp.xz;

  float h = surfaceWave(p);

  // expanding ripple rings (paddle splashes)
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w > 0.001 && age > 0.0 && age < 3.0) {
      float rad = age * 2.1;
      float d = distance(p, r.xy);
      float q = d - rad; // pow() with negative base is undefined on D3D
      float ring = exp(-q * q * 12.0) * exp(-age * 1.3) * r.w;
      h += ring * 0.05;
    }
  }

  // NOTE: the old wake dip (h -= 0.035 * ...) rendered as a dark ghost
  // silhouette under the stern; the wake is now foam-only in the fragment.

  wp.y += h;
  vWorld = wp.xyz;
  vReflUv = uTextureMatrix * vec4(pos, 1.0);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const WATER_FRAG = /* glsl */`
precision highp float;

#include <fog_pars_fragment>

uniform float uTime;
uniform sampler2D uNoise;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyColor;
uniform vec3 uDeepColor;
uniform vec3 uShallowColor;
uniform vec3 uFoamColor;
uniform vec4 uKayak;
uniform float uKayakSpeed;
uniform vec4 uRipples[${RIPPLES}];
uniform sampler2D uReflTex;   // half-res mirror RT (terrain+trees+sky+clouds)
uniform float uReflOn;        // 0 on low quality: fall back to uSkyColor
uniform float uReflBlur;      // 1: 5-tap tent blur on the mirror sample
uniform vec2 uReflTexel;      // 1 / RT size, for the tent taps
uniform vec4 uRockFoam[12];   // x, z, r, amp - contact lace around rocks
uniform vec3 uBedSand;
uniform vec3 uBedDeep;
// tree/rock/paddler shadows land on the water in chase framing; the chase
// camera puts the sun behind-right, so cast shadows fall across the channel
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform vec2 uShadowTexel;   // 1 / shadow map size, for the 4-tap PCF offsets
uniform float uShadowOn;
uniform float uShadowZAdd;   // bias sign follows the renderer's reversed-depth flag

varying vec3 vWorld;
varying vec4 vReflUv;

float meanderF(float z) {
  return 22.0 * sin(0.014 * z) + 11.0 * sin(0.036 * z + 1.7) + 4.5 * sin(0.075 * z + 0.6);
}

// cheap analytic terrain height (mirrors lib/noise.js) for depth colouring
float terrainApprox(vec2 p) {
  float d = abs(p.x - meanderF(p.y));
  float W = 11.0;
  float h;
  if (d < W) {
    float t = d / W;
    h = -2.6 * (1.0 - t * t);
  } else if (d < W + 6.5) {
    float t = (d - W) / 6.5;
    h = 1.5 * t * t * (3.0 - 2.0 * t);
  } else {
    h = 1.5 + (d - W - 6.5) * 0.22;
  }
  float mask = smoothstep(W + 2.0, W + 34.0, d);
  vec3 nt = texture2D(uNoise, p * 0.013).rgb;
  h += mask * (nt.r - 0.5) * 16.0;
  return h;
}

vec2 flowDir(vec2 p) {
  float m = 22.0 * 0.014 * cos(0.014 * p.y)
          + 11.0 * 0.036 * cos(0.036 * p.y + 1.7)
          + 4.5 * 0.075 * cos(0.075 * p.y + 0.6);
  return normalize(vec2(m, 1.0));
}

// hardware-PCF shadow lookup mirroring three's shadowmap chunk: same matrix,
// same normal-bias lift along the water normal, same reversed-depth bias sign.
// 4-tap PCF at +-1.5 shadow texels softens the hard single-tap tree/paddler
// smears on the water
float waterShadow(vec3 wp) {
  vec4 sc = uShadowMatrix * vec4(wp + vec3(0.0, 0.06, 0.0), 1.0);
  sc.xyz /= sc.w;
  sc.z += uShadowZAdd;
  if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 1.0;
  vec2 t = uShadowTexel * 1.5;
  float s = texture(uShadowMap, vec3(sc.xy + vec2(t.x, t.y), sc.z));
  s += texture(uShadowMap, vec3(sc.xy + vec2(-t.x, t.y), sc.z));
  s += texture(uShadowMap, vec3(sc.xy + vec2(t.x, -t.y), sc.z));
  s += texture(uShadowMap, vec3(sc.xy + vec2(-t.x, -t.y), sc.z));
  return s * 0.25;
}

// scrolling detail height field; anisotropic so streaks stretch downstream
float detailH(vec2 p, vec2 fu, vec2 fv) {
  float sA = dot(p, fu);
  float sB = dot(p, fv);
  vec2 uv1 = vec2(sA * 0.16 - uTime * 0.20, sB * 0.42);
  vec2 uv2 = vec2(sA * 0.34 - uTime * 0.41 + 7.31, sB * 0.85 + 2.17);
  vec3 t1 = texture2D(uNoise, uv1).rgb;
  vec3 t2 = texture2D(uNoise, uv2).rgb;
  // the finest octave (t2.b) aliased into white speckle; dropped on purpose
  return t1.r + 0.55 * t1.g + 0.5 * t2.g;
}

void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec2 p = vWorld.xz;
  vec2 fu = flowDir(p);
  vec2 fv = vec2(-fu.y, fu.x);

  // --- normal from scrolling noise -----------------------------------------
  // wider finite-difference step + weaker tilt: high-frequency normals alias
  // into per-pixel sparkle ("snow") once the sun specular is applied
  float e = 0.16;
  float h0 = detailH(p, fu, fv);
  float hA = detailH(p + fu * e, fu, fv);
  float hB = detailH(p + fv * e, fu, fv);
  vec2 grad = vec2(hA - h0, hB - h0) / e;
  // chop clusters in drifting patches over glassy calm: a slow noise mask
  // (range 0.45..1.55) swells the detail normals where it is high, so the
  // surface breaks the uniform "brushed metal" fibre look
  grad *= 0.45 + 1.1 * smoothstep(0.35, 0.75, texture2D(uNoise, p * 0.018 + fu * uTime * 0.015).g);
  // fade detail normals with distance so the far surface stays glassy
  grad *= 1.0 - smoothstep(15.0, 95.0, distance(cameraPosition, vWorld));
  vec3 N = normalize(vec3(-(fu.x * grad.x + fv.x * grad.y) * 0.06,
                          1.0,
                          -(fu.y * grad.x + fv.y * grad.y) * 0.06));

  // --- depth colour ----------------------------------------------------------
  float depth = max(0.0, -terrainApprox(p));
  vec3 waterCol = mix(uShallowColor, uDeepColor, smoothstep(0.35, 2.1, depth));
  // wet-sand darkening on the water side of the shoreline (softens the cut)
  waterCol *= mix(0.82, 1.0, smoothstep(0.0, 0.5, depth));

  // --- fresnel + reflection ---------------------------------------------------
  // Schlick fresnel; mirror RT where available, analytic sky otherwise
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  float sunHalo = pow(max(dot(R, uSunDir), 0.0), 10.0);
  vec3 skyRefl = uSkyColor + uSunColor * sunHalo * 0.55;
  vec3 reflCol = skyRefl;
  if (uReflOn > 0.5) {
    // perspective-divide the mirror coords, distort by the surface normal
    // (stronger distortion at grazing angles where fresnel is high)
    vec2 ruv = vReflUv.xy / max(vReflUv.w, 1e-4);
    ruv += N.xz * (0.35 + 0.65 * fres) * 0.06;
    vec2 uv0 = clamp(ruv, vec2(0.002), vec2(0.998));
    vec3 rt;
    if (uReflBlur > 0.5) {
      // 5-tap tent (center + 4 diagonal neighbours at +-1.5 texel): the
      // half-res RT's stair-step jaggies on reflected tree lines smear out
      vec2 t = uReflTexel * 1.5;
      rt = texture2D(uReflTex, uv0).rgb * 0.40;
      rt += texture2D(uReflTex, clamp(uv0 + vec2(t.x, t.y), vec2(0.002), vec2(0.998))).rgb * 0.15;
      rt += texture2D(uReflTex, clamp(uv0 + vec2(-t.x, t.y), vec2(0.002), vec2(0.998))).rgb * 0.15;
      rt += texture2D(uReflTex, clamp(uv0 + vec2(t.x, -t.y), vec2(0.002), vec2(0.998))).rgb * 0.15;
      rt += texture2D(uReflTex, clamp(uv0 + vec2(-t.x, -t.y), vec2(0.002), vec2(0.998))).rgb * 0.15;
    } else {
      rt = texture2D(uReflTex, uv0).rgb;
    }
    // warm sun-path tint laid over the mirror image, then pulled cool: the
    // mirror RT can catch the horizon haze band at grazing fresnel and would
    // otherwise paint a tan smear down the whole river
    reflCol = rt * (0.9 + 0.25 * uSunColor) + uSunColor * sunHalo * 0.35;
    reflCol *= vec3(0.88, 0.96, 1.08);
  }
  vec3 col = mix(waterCol, reflCol, fres * 0.85);

  // --- shallow transparency: the analytic riverbed shows through -----------
  vec3 bed = mix(uBedSand, uBedDeep, smoothstep(0.25, 1.6, depth));
  // wider blend band: the waterline cut starts fading earlier into the sand
  // narrow teal shallows: the bed shows only right at the waterline, with a
  // muted sand tint (no cream bathtub ring)
  float bedMix = (1.0 - smoothstep(0.05, 0.75, depth)) * 0.5 * (1.0 - fres * 0.7);
  col = mix(col, bed * vec3(0.70, 0.64, 0.50), bedMix);

  // --- sun glint: one tight warm path, not surface-wide glitter --------------
  // the reflection-direction mask confines glitter to the path where R points
  // at the sun; without it, perturbed normals sparkle over the whole channel
  vec3 H = normalize(V + uSunDir);
  float spec = pow(max(dot(N, H), 0.0), 450.0);
  spec *= pow(max(dot(R, uSunDir), 0.0), 48.0);
  float chop = texture2D(uNoise, p * 0.10 + vec2(uTime * 0.06)).b;
  spec *= 0.85 + 0.3 * chop;
  col += uSunColor * spec * 1.15;

  // --- kayak grounding: tight dark ellipse so the hull sits in the water ----
  vec2 grel = p - uKayak.xy;
  float glon = dot(grel, uKayak.zw);
  float glat = dot(grel, vec2(-uKayak.zw.y, uKayak.zw.x));
  float gell = length(vec2(glon / 1.15, glat / 0.62));
  col *= 1.0 - 0.30 * exp(-gell * gell * 1.6);

  // --- foam ---------------------------------------------------------------------
  float foam = 0.0;
  // bank foam: wide broken lace band. The boundary is offset by slow streak
  // noise so it wiggles instead of tracing the exact intersection line
  float wob = texture2D(uNoise, p * 0.21 + fu * uTime * 0.05).g;
  float shore = 1.0 - smoothstep(0.0, 0.55, depth + (wob - 0.5) * 0.55);
  // anisotropic flow coords (0.30 along-stream, 0.06 across) stretch the lace
  // noise into thin connected bands at the waterline instead of dot spatter
  vec2 fuvA = vec2(dot(p, fu) * 0.30 - uTime * 0.12, dot(p, fv) * 0.06);
  float streak = texture2D(uNoise, fuvA).g;
  float thr = 0.52 + 0.18 * sin(uTime * 0.55 + streak * 6.0 + p.y * 0.03);
  float laceMask = smoothstep(thr, thr + 0.30, streak);
  // second, slower lace octave on top for the broken-lace look; widened so
  // the lace reads as continuous bands, not isolated dots
  vec2 fuvB = vec2(dot(p, fu) * 0.22 - uTime * 0.045, dot(p, fv) * 0.05);
  float streakSlow = texture2D(uNoise, fuvB).g;
  float lace2 = smoothstep(thr - 0.05, thr + 0.5, streakSlow);
  foam += shore * (0.45 + 0.55 * streak) * laceMask * 1.1;
  foam += shore * lace2 * 0.38;
  // mid-channel flow streaks (very subtle)
  foam += smoothstep(0.78, 0.95, texture2D(uNoise, vec2(dot(p, fu) * 0.13 - uTime * 0.30, dot(p, fv) * 0.5)).r) * 0.04;

  // rock contact foam: collar hugging each in-channel rock + short
  // downstream-biased wake tail (flow-aligned gaussian streak)
  for (int i = 0; i < 12; i++) {
    vec4 rk = uRockFoam[i];
    if (rk.w <= 0.001) continue;
    vec2 rrel = p - rk.xy;
    float d = length(rrel);
    if (d > rk.z * 2.0 + 1.5) continue; // collar + tail decay well inside this
    float lace = texture2D(uNoise, p * 0.8 + vec2(uTime * 0.12, 0.0)).r;
    float ring = 1.0 - smoothstep(rk.z * 0.8, rk.z * 1.6, d);
    foam += ring * (0.25 + 0.75 * lace) * rk.w * 0.5 * (0.7 + 0.3 * sin(uTime * 2.3 + d * 5.0));
    vec2 rflow = flowDir(rk.xy);
    float along = dot(rrel, rflow);
    float lat = dot(rrel, vec2(-rflow.y, rflow.x));
    float lw = 0.22 * rk.z * rk.z + 0.05;
    float tail = exp(-lat * lat / lw) * smoothstep(rk.z * 0.3, rk.z * 1.1, along)
               * exp(-max(along, 0.0) / (rk.z * 2.6));
    foam += tail * (0.35 + 0.65 * lace) * rk.w * 0.9;
  }

  // kayak wake
  vec2 rel = p - uKayak.xy;
  float behind = -dot(rel, uKayak.zw);
  float lat = dot(rel, vec2(-uKayak.w, uKayak.z));
  float spd = clamp(uKayakSpeed, 0.0, 1.4);
  if (behind > -0.6) {
    float s = max(behind, 0.0);
    float w = exp(-s * 0.45) * exp(-lat * lat / (0.22 + 0.10 * s)) * spd;
    foam += w * (0.75 + 0.25 * sin(s * 6.5 - uTime * 8.0)) * 0.22;
  }

  // ripple rings
  for (int i = 0; i < ${RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w > 0.001 && age > 0.0 && age < 3.0) {
      float rad = age * 2.1;
      float d = distance(p, r.xy);
      float q = d - rad; // pow() with negative base is undefined on D3D
      foam += exp(-q * q * 10.0) * exp(-age * 2.2) * r.w * 0.22;
    }
  }

  // water-only gate: the wobble offset can push the shore lace a metre past
  // the intersection line, dotting dry sand; kill foam wherever there is no
  // water depth
  foam *= smoothstep(-0.02, 0.12, depth);
  // hull contact meniscus: the kayak sits in a wet ring while it moves
  foam += exp(-gell * gell * 3.5) * 0.22 * clamp(uKayakSpeed, 0.0, 1.2);

  foam = clamp(foam, 0.0, 1.0);
  col = mix(col, uFoamColor, foam);

  // cast shadows (trees, rocks, paddler) darken the water body, foam and glint
  if (uShadowOn > 0.5) col *= mix(0.60, 1.0, waterShadow(vWorld));

  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`;

export function createWater(scene) {
  const noiseTex = makeNoiseTexture(256);

  const waveA = WAVES.map((w) => new THREE.Vector4(w.dx, w.dz, w.amp, (Math.PI * 2) / w.len));
  const waveSpd = WAVES.map((w) => w.spd);

  const ripples = [];
  for (let i = 0; i < RIPPLES; i++) ripples.push(new THREE.Vector4(0, 0, -100, 0));

  const uniforms = {
    uTime: { value: 0 },
    uNoise: { value: noiseTex },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(1.0, 0.82, 0.6) },
    uSkyColor: { value: new THREE.Color(0.55, 0.65, 0.78) },
    uDeepColor: { value: new THREE.Color(0.010, 0.075, 0.085) },
    uShallowColor: { value: new THREE.Color(0.025, 0.20, 0.185) },
    uFoamColor: { value: new THREE.Color(0.92, 0.96, 0.97) },
    // scene fog (refreshed from scene.fog each frame; shader uses fog:true)
    fogColor: { value: new THREE.Color(0.60, 0.68, 0.78) },
    fogNear: { value: 130 },
    fogFar: { value: 620 },
    uKayak: { value: new THREE.Vector4(0, 0, 0, 1) },
    uKayakSpeed: { value: 0 },
    uWaveA: { value: waveA },
    uWaveSpd: { value: waveSpd },
    uRipples: { value: ripples },
    // mirror-RT reflection (fed by main.js); falls back to uSkyColor at 0
    uReflTex: { value: null },
    uReflOn: { value: 1 },
    uReflBlur: { value: 1 },
    uReflTexel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
    uTextureMatrix: { value: new THREE.Matrix4() },
    uRockFoam: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uBedSand: { value: new THREE.Color(0x9c8a62) },
    uBedDeep: { value: new THREE.Color(0x27403c) },
    // shadow reception (fed from the sky rig's sun each frame)
    uShadowMap: { value: null },
    uShadowMatrix: { value: new THREE.Matrix4() },
    uShadowTexel: { value: new THREE.Vector2(1 / 2048, 1 / 2048) },
    uShadowOn: { value: 0 },
    uShadowZAdd: { value: -0.0004 },
  };

  // the shadow-casting directional light is created by the sky rig before the
  // water; grab it once so update() can feed matrix/depth texture per frame
  let sunLight = null;
  scene.traverse((o) => {
    if (!sunLight && o.isDirectionalLight && o.castShadow) sunLight = o;
  });

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    fog: true,
  });

  // oversized plane so the far edge sits deep in fog instead of showing a
  // pale gap against the sky horizon
  const geo = new THREE.PlaneGeometry(WORLD.size * 2.5, WORLD.size * 2.5, 300, 300);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  mesh.name = 'water';
  mesh.renderOrder = 1;
  scene.add(mesh);

  let rippleSlot = 0;
  const api = {
    mesh,
    uniforms,
    update(t) {
      uniforms.uTime.value = t;
      // r187 only re-uploads ShaderMaterial uniforms on program switch;
      // flag it so the per-frame uRockFoam/uKayak/uTime feed always lands
      mat.uniformsNeedUpdate = true;
      // keep water haze in sync with the scene fog (set by sky.js)
      if (scene.fog) {
        uniforms.fogColor.value.copy(scene.fog.color);
        uniforms.fogNear.value = scene.fog.near;
        uniforms.fogFar.value = scene.fog.far;
      }
      // feed the shadow map: matrix + depth texture change on quality toggle
      const sh = sunLight && sunLight.shadow;
      if (sh && sh.map) {
        uniforms.uShadowOn.value = 1;
        uniforms.uShadowMap.value = sh.map.depthTexture;
        uniforms.uShadowMatrix.value.copy(sh.matrix);
        // texel size follows the G-toggle shadow map resize (2048 <-> 1024)
        uniforms.uShadowTexel.value.set(1 / sh.map.width, 1 / sh.map.height);
        const rev = window.__post && window.__post.renderer
          ? window.__post.renderer.state.buffers.depth.getReversed() : false;
        uniforms.uShadowZAdd.value = rev ? -sh.bias : sh.bias;
      } else {
        uniforms.uShadowOn.value = 0;
      }
    },
    setKayak(x, z, dx, dz, speed) {
      uniforms.uKayak.value.set(x, z, dx, dz);
      uniforms.uKayakSpeed.value = speed;
    },
    addRipple(x, z, amp) {
      const r = ripples[rippleSlot];
      r.set(x, z, uniforms.uTime.value, amp);
      rippleSlot = (rippleSlot + 1) % RIPPLES;
    },
  };
  return api;
}