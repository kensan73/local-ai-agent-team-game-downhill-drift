// Sky dome, late-afternoon sun, shadow-casting directional light, hemisphere
// fill and valley haze fog.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CONFIG } from '../config.js';

export function buildSky(scene, renderer) {
  const sky = new Sky();
  sky.scale.setScalar(20000);
  const u = sky.material.uniforms;
  u.turbidity.value = CONFIG.sky.turbidity;
  u.rayleigh.value = CONFIG.sky.rayleigh;
  u.mieCoefficient.value = CONFIG.sky.mieCoefficient;
  u.mieDirectionalG.value = CONFIG.sky.mieDirectionalG;

  const phi = THREE.MathUtils.degToRad(90 - CONFIG.sky.elevation);
  const theta = THREE.MathUtils.degToRad(CONFIG.sky.azimuth);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
  u.sunPosition.value.copy(sunDir);
  scene.add(sky);

  const sun = new THREE.DirectionalLight(CONFIG.sky.sunColor, CONFIG.sky.sunIntensity);
  sun.castShadow = true;
  sun.shadow.camera.left = -90;
  sun.shadow.camera.right = 90;
  sun.shadow.camera.top = 90;
  sun.shadow.camera.bottom = -90;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 520;
  sun.shadow.bias = -0.00008;
  sun.shadow.normalBias = 0.25;
  scene.add(sun);
  scene.add(sun.target);

  const hemi = new THREE.HemisphereLight(
    CONFIG.sky.hemiSky, CONFIG.sky.hemiGround, CONFIG.sky.hemiIntensity
  );
  scene.add(hemi);

  // ~4.5x the CONFIG density: the nearest ridge mesh (~1.9-3.8 km) and the terrain
  // mesh boundary read as hard beige slabs at 0.00022; this dissolves them
  // into horizon haze while the midground (<300 m) stays clear.
  scene.fog = new THREE.FogExp2(CONFIG.sky.fogColor, CONFIG.sky.fogDensity * 4.5);
  // Fog colour = sky-horizon tone (linear >1 so ACES lands ~[236,236,228],
  // matching the Sky shader horizon): fully fogged distant geometry (ridge
  // bands, terrain far dissolve, floor haze bake) then meets the sky with no
  // tonal step, which is what left a hard straight edge on the valley horizon.
  // Near-neutral cool tone: the Sky shader's horizon is a pale blue-white, so
  // a warm beige haze met it as a visible tonal seam wherever the band or the
  // terrain's far dissolve touched the sky (r5 QA slab contrast).
  const HAZE = new THREE.Color().setRGB(1.30, 1.32, 1.36);
  scene.fog.color.copy(HAZE);
  // Materials compiled before this line (scenery builds first) baked their
  // programs without the FOG chunk, so fog density changes never reach them.
  // Bump every material once at boot so all programs include fog.
  scene.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m) m.needsUpdate = true;
    }
  });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = CONFIG.sky.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Image-based lighting: prefilter the sky itself into scene.environment
  // (built once; the sun position is static). Captured to a render target, so
  // no tone mapping is applied -> linear HDR values, correct for IBL.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(1000);
  const eu = envSky.material.uniforms;
  eu.turbidity.value = CONFIG.sky.turbidity;
  eu.rayleigh.value = CONFIG.sky.rayleigh;
  eu.mieCoefficient.value = CONFIG.sky.mieCoefficient;
  eu.mieDirectionalG.value = CONFIG.sky.mieDirectionalG;
  eu.sunPosition.value.copy(sunDir);
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0, 0.1, 5000);
  scene.environment = envRT.texture;
  // Kept low so the low late-afternoon sun casts readable shadows instead of
  // the sky IBL washing them out.
  scene.environmentIntensity = 0.33;
  pmrem.dispose();

  // Horizon dissolve: inside-out cylinder painted in fog colour that covers
  // every hard geometric horizon (terrain rim silhouette, ridge cut edges,
  // valley-floor boundary) and fades out upward, so no straight mesh edge
  // can silhouette against the sky from any camera.
  // Radius 3000 and a tall span: the terrain grid reaches ~1 km past the
  // course bbox, so its rim silhouette (seen as a straight fog-coloured
  // seam) can sit 1.5-2.5 km from the camera and ABOVE the old 1500 m band
  // radius - the band then rendered behind the seam and the seam stayed
  // visible (r5 QA white slab). The opaque zone now spans -4..+14 deg as
  // seen from a ~300 m camera, i.e. across the whole seam elevation, with
  // long gradients at both ends so nothing silhouettes.
  const HAZE_R = 3000;
  const HAZE_Y = 996;  // cylinder centre: geometry spans y -129..2121
  const hazeGeo = new THREE.CylinderGeometry(HAZE_R, HAZE_R, 2250, 64, 32, true);
  {
    const hp = hazeGeo.attributes.position;
    const hc = new Float32Array(hp.count * 4);
    for (let i = 0; i < hp.count; i++) {
      const ly = hp.getY(i);
      const yw = ly + HAZE_Y;  // world Y of the vertex (mesh at y HAZE_Y)
      const a = Math.max(0, yw < -129 ? 0 : yw < 50 ? (yw + 129) / 179
              : yw < 1000 ? 1 : 1 - (yw - 1000) / 1100);
      hc[i * 4] = 1; hc[i * 4 + 1] = 1; hc[i * 4 + 2] = 1; hc[i * 4 + 3] = a;
    }
    hazeGeo.setAttribute('color', new THREE.BufferAttribute(hc, 4));
  }
  // Brightened fog colour: after ACES the fog beige renders ~[198,195,185]
  // while the Sky shader horizon reads ~[236,236,228]; the x1.45 linear lift
  // makes the band match the sky horizon so veiled ridge lids vanish into it.
  const hazeCol = HAZE;
  const hazeBand = new THREE.Mesh(hazeGeo, new THREE.MeshBasicMaterial({
    color: hazeCol, vertexColors: true, transparent: true,
    depthWrite: false, side: THREE.BackSide, fog: false,
  }));
  hazeBand.position.y = HAZE_Y;  // spans y -129..2121
  hazeBand.frustumCulled = false;
  hazeBand.renderOrder = 2;
  hazeBand.name = 'hazeBand';
  scene.add(hazeBand);

  // Sun disc structure: the Sky addon's disc is a featureless clipped white
  // blob. Add an additive warm glow plus a soft-edged normal-blended core
  // along sunDir (inside camera far 9000; the Sky shader writes depth 1 via
  // pos.xyww, so sprites nearer than that draw over it). Kept modest so the
  // bloom pass picks up a gentle halo instead of a blowout.
  const radialTex = (stops) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const g = cv.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [t, c] of stops) grad.addColorStop(t, c);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTex([
      [0, 'rgba(255,224,178,0.85)'], [0.3, 'rgba(255,204,150,0.38)'],
      [0.65, 'rgba(255,182,122,0.12)'], [1, 'rgba(255,170,110,0)'],
    ]),
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true,
  }));
  sunGlow.position.copy(sunDir).multiplyScalar(4000);
  sunGlow.scale.setScalar(400);
  sunGlow.renderOrder = 1;
  scene.add(sunGlow);
  const sunCore = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTex([
      [0, 'rgba(255,246,226,0.95)'], [0.5, 'rgba(255,236,202,0.75)'],
      [0.78, 'rgba(255,218,168,0.28)'], [1, 'rgba(255,208,158,0)'],
    ]),
    depthWrite: false, fog: false, transparent: true,
  }));
  sunCore.position.copy(sunDir).multiplyScalar(3980);
  sunCore.scale.setScalar(95);
  sunCore.renderOrder = 2;
  scene.add(sunCore);

  return { sky, sun, sunDir, hemi, hazeBand, hazeY: HAZE_Y };
}

// Keep the shadow frustum centred on the player.
export function updateSun(sun, sunDir, carPos) {
  sun.position.set(
    carPos.x + sunDir.x * 260,
    carPos.y + sunDir.y * 260,
    carPos.z + sunDir.z * 260
  );
  sun.target.position.copy(carPos);
  sun.target.updateMatrixWorld();
}