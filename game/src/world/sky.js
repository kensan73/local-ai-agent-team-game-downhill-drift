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

  scene.fog = new THREE.FogExp2(CONFIG.sky.fogColor, CONFIG.sky.fogDensity);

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