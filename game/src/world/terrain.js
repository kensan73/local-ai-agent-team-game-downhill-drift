// Heightfield terrain around the course: road bench, hillside, cliff and
// valley floor, coloured per-vertex with procedural fragment noise.

import * as THREE from 'three';
import { clamp, lerp, smoothstep, fbm2, valueNoise2 } from '../utils.js';
import { GLSL_NOISE } from '../shaders/common.js';
import { CONFIG } from '../config.js';

const RES = 3.2;      // metres per vertex
// 1000 m (was 430): from the road/close-up cameras the old grid boundary
// silhouetted as a hard straight edge against the sky. The far band now
// reaches past the haze horizon and is faded into fog colour in-shader.
const MARGIN = 1000;  // metres beyond the course bounding box

// 3-octave fbm for the macro colour layers: one octave (4 hash21 evals)
// cheaper than the shared 4-octave fbm and visually indistinguishable at
// this very low frequency. Appended after GLSL_NOISE so vnoise is defined.
const GLSL_FBM3 = /* glsl */ `
float fbm3(vec2 p) {
  float s = 0.0, a = 0.5, n = 0.0;
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    n += a;
    p = p * 2.03 + vec2(17.3, -9.1);
    a *= 0.5;
  }
  return s / n;
}
`;

export function buildTerrain(track) {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of track.points) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
  }
  minX -= MARGIN; maxX += MARGIN; minZ -= MARGIN; maxZ += MARGIN;

  const nx = Math.round((maxX - minX) / RES) + 1;
  const nz = Math.round((maxZ - minZ) / RES) + 1;
  const count = nx * nz;

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const cGrass = new THREE.Color(0x4e6b34);
  const cDry = new THREE.Color(0x9a8a54);
  const cRock = new THREE.Color(0x8a8177);
  const cRockDark = new THREE.Color(0x6b635a);
  const cGravel = new THREE.Color(0x6f6c66);
  const cValley = new THREE.Color(0x49523a);
  const tmp = new THREE.Color();

  let vi = 0;
  for (let iz = 0; iz < nz; iz++) {
    const z = minZ + iz * RES;
    for (let ix = 0; ix < nx; ix++) {
      const x = minX + ix * RES;
      const h = track.terrainHeight(x, z);
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = h;
      positions[vi * 3 + 2] = z;

      // Colour by side, slope and distance from the road.
      const near = track.nearest(x, z);
      const ad = Math.abs(near.d);
      const sd = near.d * track.hillSide[near.i];
      const gx = (track.terrainHeight(x + RES, z) - track.terrainHeight(x - RES, z)) / (2 * RES);
      const gz = (track.terrainHeight(x, z + RES) - track.terrainHeight(x, z - RES)) / (2 * RES);
      const slope = Math.abs(gx) + Math.abs(gz);

      // Steep-aware noise coordinates: XZ-only noise is constant down a
      // vertical cliff face, so the baked vertex colours streaked into
      // vertical wood grain. On steep verts blend the sample coords toward
      // (height, along-face) - the horizontal face axis is the gradient's
      // XZ direction - so cliffs get mottled rock instead of corduroy.
      const steepW = smoothstep(0.5, 1.2, slope);
      let cx = x, cz = z;
      if (steepW > 0.001) {
        const gl = Math.hypot(gx, gz);
        const along = (x * -gz + z * gx) / (gl > 1e-4 ? gl : 1);
        cx = x + (h - x) * steepW;
        cz = z + (along - z) * steepW;
      }

      const n1 = fbm2(cx * 0.02, cz * 0.02, 3);
      const n2 = valueNoise2(cx * 0.11 + 7, cz * 0.11 - 3);

      if (ad < 6.5) {
        // Grey gravel shoulder, strong noise variation.
        tmp.copy(cGravel).lerp(cRock, 0.25 + n2 * 0.5);
      } else if (sd > 0) {
        tmp.copy(cGrass).lerp(cDry, smoothstep(0.35, 0.75, n1));
        tmp.lerp(cRock, smoothstep(0.55, 1.1, slope) * 0.85);
        if (ad > 120) tmp.lerp(cRockDark, smoothstep(120, 320, ad) * 0.4);
      } else {
        tmp.copy(cRock).lerp(cRockDark, 0.35 + 0.3 * n1);
        // Horizontal rock strata on the cliff face (soft; the fragment shader
        // adds the distance-faded, warped detail on top).
        const strata = 0.5 + 0.5 * Math.sin(h * 0.35 + n1 * 3.0);
        tmp.lerp(cRockDark, strata * 0.32);
        tmp.lerp(cRockDark, smoothstep(0.9, 1.6, slope) * 0.5);
        if (ad > 320) tmp.lerp(cValley, smoothstep(320, 430, ad) * 0.8);
      }
      // Macro-scale dirt/rock patches so hillsides are not flat sheets.
      const n3 = fbm2(x * 0.006, z * 0.006, 3);
      tmp.lerp(cDry, smoothstep(0.55, 0.85, n3) * 0.45);
      tmp.lerp(cGravel, smoothstep(0.62, 0.3, n3) * 0.18);
      // Patchy variation everywhere.
      const v = 0.9 + 0.2 * n2;
      colors[vi * 3] = tmp.r * v;
      colors[vi * 3 + 1] = tmp.g * v;
      colors[vi * 3 + 2] = tmp.b * v;
      vi++;
    }
  }

  const indices = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let ii = 0;
  for (let iz = 0; iz < nz - 1; iz++) {
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix, b = a + 1, c = a + nx, d = c + 1;
      indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
      indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.96,
    metalness: 0.0,
  });
  // Sun direction (same spherical convention as sky.js) for the ambient
  // bounce lift on faces turned away from the sun.
  const phi = THREE.MathUtils.degToRad(90 - CONFIG.sky.elevation);
  const theta = THREE.MathUtils.degToRad(CONFIG.sky.azimuth);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
  // Break up the vertex colours with procedural noise in the fragment stage.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunDir = { value: sunDir };
    // sky-horizon tone (matches scene.fog.color in sky.js)
    shader.uniforms.uFog = { value: new THREE.Color().setRGB(1.30, 1.32, 1.36) };
    shader.vertexShader = 'varying vec3 vWPos;\nvarying vec3 vWNormal;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vWNormal = normalize(mat3(modelMatrix) * normal);`
    );
    shader.fragmentShader =
      'uniform vec3 uSunDir;\nuniform vec3 uFog;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;\n' + GLSL_NOISE + GLSL_FBM3 + '\n' + shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float distToCamera = length(vWPos - cameraPosition);
        float slopeUp = clamp(vWNormal.y, 0.0, 1.0);
        float steepness = 1.0 - slopeUp;
        // Pure XZ noise is constant down a vertical face, which read as
        // vertical wood-grain streaks on cliffs. On steep faces sample the
        // noise in (height, along-face) space instead - the face's horizontal
        // axis is the normal's XZ direction - so cliffs get mottled rock;
        // flat ground keeps plain XZ noise.
        vec2 nXZ = vWNormal.xz;
        float nL = length(nXZ);
        vec2 npSteep = vec2(vWPos.y * 0.31,
                            dot(vWPos.xz, nL > 0.001 ? nXZ / nL : vec2(0.0)) * 0.31);
        vec2 np = mix(npSteep, vWPos.xz * 0.31, smoothstep(0.0, 0.45, slopeUp));
        float tn = fbm(np * 0.35);
        float tn2 = vnoise(np * 2.2);
        // High-frequency noise aliases into stripes at range, so fade it out;
        // the macro patches below carry the mid-distance variation instead.
        float midFade = 1.0 - smoothstep(140.0, 300.0, distToCamera);
        diffuseColor.rgb *= mix(1.0, 0.82 + 0.36 * tn + 0.10 * tn2,
                                mix(0.30, 1.0, slopeUp) * midFade);
        // Macro-scale dirt/rock patches (~0.007 scale) so hillside and valley
        // walls are not flat colour sheets. 3-octave fbm and gated behind a
        // distance fade: the patches are invisible at range, so distant
        // fragments skip the fbm cost entirely (the branch is coherent -
        // distance varies smoothly across the screen).
        float macroFade = 1.0 - smoothstep(240.0, 420.0, distToCamera);
        float macro = 0.0, macro2 = 0.0;
        if (macroFade > 0.0) {
          macro = fbm3(vWPos.xz * 0.007);
          macro2 = fbm3(vWPos.xz * 0.0035 + 13.7);
          diffuseColor.rgb *= mix(1.0, 0.82 + 0.38 * macro, macroFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.04, 0.74), smoothstep(0.58, 0.82, macro2) * macroFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.76, 0.79, 0.86), (1.0 - smoothstep(0.24, 0.48, macro)) * macroFade);
        }
        // Fine detail octave, faded out with distance to avoid shimmer.
        float detailFade = 1.0 - smoothstep(60.0, 200.0, distToCamera);
        float tn3 = vnoise(np * 8.0);
        diffuseColor.rgb *= 1.0 + (tn3 - 0.5) * 0.24 * detailFade;
        // Height-based strata masked to steep faces (cliffs). Warped by the
        // already-computed macro noises (reused instead of a third fbm; the
        // strata fade below reaches 0 before the macro gate does), frequency
        // varies with slope, and everything fades out with distance so far
        // walls do not read as striped tarp.
        float strataFade = steepness * (1.0 - smoothstep(70.0, 230.0, distToCamera));
        float warp = macro * 7.0 + macro2 * 5.0;
        float str = 0.5 + 0.5 * sin(vWPos.y * mix(0.55, 1.45, steepness * steepness) + warp);
        diffuseColor.rgb *= mix(1.0, 0.80 + 0.40 * str, strataFade * 0.8);
        // One low-frequency noise on far slopes only: relief so the extended
        // terrain does not read as a flat slab, at 4 hashes per far fragment.
        // Reach full fog colour before the mesh boundary (~1.5 km from the
        // road) so the terrain edge silhouette melts into haze with no hard
        // straight top edge left on the horizon.
        // Aerial-perspective dissolve completes by ~320 m: the valley side
        // slope at ~400 m was the hard straight horizon edge (only ~80%
        // dissolved with the old 120-600 ramp, leaving a 9-level step against
        // the fully-hazed band above). Road-side terrain (<80 m) stays crisp.
        float far = smoothstep(80.0, 320.0, distToCamera);
        float farN = vnoise(np * 0.012 + vec2(vWPos.y * 0.02, -vWPos.y * 0.013));
        diffuseColor.rgb *= mix(1.0, 0.86 + 0.28 * farN, far);
        // Aerial perspective: haze rises toward the valley floor and with
        // range, so the cliff/valley side reads as sunlit depth and the far
        // mesh edge melts into the horizon haze instead of a hard line.
        float below = smoothstep(4.0, 110.0, cameraPosition.y - vWPos.y);
        float valleyHaze = below * smoothstep(90.0, 600.0, distToCamera);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.55, 0.47), valleyHaze * 0.45);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.67, 0.60, 0.51), far);
        // Darken steep slopes (less ambient bounce, exposed rock).
        diffuseColor.rgb *= mix(0.85, 1.0, slopeUp);`,
      ).replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Ambient bounce / rim lift: steep faces turned away from the sun get
        // almost no direct light and the hemisphere fill is weak, so cliffs
        // used to read as black slabs on the horizon. Lift them toward
        // sunlit warm rock; the scene fog applied later adds aerial haze.
        float steepB = 1.0 - clamp(vWNormal.y, 0.0, 1.0);
        float sunFace = dot(vWNormal, uSunDir);
        float backB = 1.0 - smoothstep(-0.30, 0.12, sunFace);
        float lift = steepB * backB;
        if (lift > 0.002) {
          reflectedLight.indirectDiffuse +=
            (diffuseColor.rgb * vec3(1.05, 0.86, 0.66) * 1.25 + vec3(0.045, 0.040, 0.034)) * lift;
        }
        // Sky-dome fill for faces the sun misses (shadowed cliffs, valley
        // floor): the weak hemisphere light alone left them flat unlit walls.
        float skyMiss = 1.0 - smoothstep(-0.05, 0.40, sunFace);
        if (skyMiss > 0.002) {
          reflectedLight.indirectDiffuse +=
            diffuseColor.rgb * vec3(0.30, 0.36, 0.46) * (skyMiss * 0.85);
        }`
      ).replace(
        // Post-lighting dissolve: the diffuse-stage fade cannot remove the
        // rim silhouette because sun/hemi/IBL still modulate it; mix the
        // composited colour to fog so the terrain edge matches the haze
        // band behind it exactly (far reaches 1 before the mesh boundary).
        // (Hook is on tonemapping_fragment below - linear mix, same ACES
        // path as the band.)
        // Mix in linear radiance BEFORE tone mapping so the dissolve goes
        // through the same ACES path as the haze band (matching pixel tone);
        // mixing after opaque_fragment would clamp uFog>1 to white instead.
        '#include <tonemapping_fragment>',
        `gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, far);
        #include <tonemapping_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'terrain';

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}