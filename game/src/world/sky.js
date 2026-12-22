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
  const HAZE = new THREE.Color().setRGB(1.32, 1.29, 1.22);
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
  const hazeGeo = new THREE.CylinderGeometry(1500, 1500, 1200, 64, 10, true);
  {
    const hp = hazeGeo.attributes.position;
    const hc = new Float32Array(hp.count * 4);
    for (let i = 0; i < hp.count; i++) {
      const ly = hp.getY(i);
      const yw = ly + 520;  // world Y of the vertex (mesh at y 520)
      // Camera ~300 m up, band at r 1500 (in front of every ridge band).
      // Alpha 1 across the horizon +/- a few deg so the ridge bodies and the
      // ground/sky boundary are painted in the sky-horizon tone (the fog-beige
      // ridge fill was the hard straight slab edge); fades to 0 by -8 deg onto
      // the partially-hazed floor and by +18 deg into the sky glow, so both
      // ends blend as gradients and never silhouette.
      const a = yw < 90 ? 0 : yw < 190 ? (yw - 90) / 100
              : yw < 500 ? 1 : yw < 800 ? 1 - (yw - 500) / 300 : 0;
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
  hazeBand.position.y = 520;  // spans y -80..1120: below the valley floor line up to ~12 deg
  hazeBand.frustumCulled = false;
  hazeBand.renderOrder = 2;
  hazeBand.name = 'hazeBand';
  scene.add(hazeBand);

  return { sky, sun, sunDir, hemi };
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