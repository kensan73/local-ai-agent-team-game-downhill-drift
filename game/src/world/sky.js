// Sky dome (three.js Sky addon), golden-hour sun, soft shadows that follow
// the player, hemisphere fill and atmospheric fog matched to the horizon.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export function createSkyAndLights(scene) {
  // Golden hour: ~14° elevation, azimuth -30° so the disc peeks over the
  // ridge in chase frames while shafts still silhouette through the canopies
  // (see camera.js framing yaw).
  const elevation = THREE.MathUtils.degToRad(14);
  const azimuth = THREE.MathUtils.degToRad(-30);
  const sunDir = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation)
  ).normalize();

  const sky = new Sky();
  sky.scale.setScalar(2800);
  const u = sky.material.uniforms;
  // golden-hour atmosphere: turbidity trimmed 5.0->3.2 so the sky stops
  // washing pale grey; mie back up to 0.0045/0.88 for a tighter forward-scatter
  // aureole, giving a warm golden gradient along the sun path instead of a
  // pinpoint disc in haze.
  u.turbidity.value = 3.2;
  u.rayleigh.value = 2.0;
  u.mieCoefficient.value = 0.0045;
  u.mieDirectionalG.value = 0.88;
  u.sunPosition.value.copy(sunDir).multiplyScalar(1000);
  // built-in clouds off: a dedicated dome band below renders the cloud layer
  u.cloudCoverage.value = 0.0;
  u.cloudDensity.value = 0.35;
  // tie the sub-horizon sky band to the scene fog colour so the horizon does
  // not clip to white outside the terrain silhouette (linear values, matched
  // to scene.fog below). Band mix trimmed 0.95->0.55 and HAZE warmed to
  // (0.42, 0.36, 0.31): the horizon keeps real sky colour with a warm tint
  // instead of a flat grey wall.
  const HAZE = new THREE.Color(0.42, 0.36, 0.31);
  sky.material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      'gl_FragColor = vec4( texColor, 1.0 );',
      `float hzBand = 1.0 - smoothstep( -0.05, 0.10, direction.y );
       texColor = mix( texColor, vec3( ${HAZE.r.toFixed(3)}, ${HAZE.g.toFixed(3)}, ${HAZE.b.toFixed(3)} ), hzBand * 0.55 );
       gl_FragColor = vec4( texColor, 1.0 );`
    );
  };
  scene.add(sky);

  const sun = new THREE.DirectionalLight(0xffc98a, 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -48; sc.right = 48; sc.top = 48; sc.bottom = -48;
  sc.near = 20; sc.far = 320;
  sun.shadow.bias = -0.0004;
  // 0.5 smeared every contact shadow off the ground; 0.06 keeps tree/rock/
  // paddler shadows legible with only minor acne on the grass cards
  sun.shadow.normalBias = 0.06;
  scene.add(sun);
  scene.add(sun.target);

  // hemi with a warm ground tint: shadowed banks read sky-lit. Trimmed
  // 1.22->0.80 so the key light separates sun-side from shade-side again
  // instead of washing out with fill.
  const hemi = new THREE.HemisphereLight(0xa9c2d8, 0x8a643c, 0.80);
  scene.add(hemi);

  // cool, shadowless fill from the opposite azimuth so shaded banks are not
  // black: the sun sits at -x, so the LEFT bank's inner face (+x normal) is
  // self-shadowed from it; this fill from +x lifts that bank
  const fillAz = azimuth + Math.PI;
  const fillDir = new THREE.Vector3(
    Math.sin(fillAz) * Math.cos(0.42),
    Math.sin(0.42),
    Math.cos(fillAz) * Math.cos(0.42)
  ).normalize();
  const fill = new THREE.DirectionalLight(0x9fc0dc, 0.40);
  fill.position.copy(fillDir).multiplyScalar(120);
  fill.castShadow = false;
  scene.add(fill);

  // cool bounce from the sun side at a low angle: lifts the faces turned
  // toward the sun without flattening the key light
  const bounceDir = new THREE.Vector3(
    Math.sin(azimuth - 0.55) * Math.cos(0.5),
    Math.sin(0.5),
    Math.cos(azimuth - 0.55) * Math.cos(0.5)
  ).normalize();
  const bounce = new THREE.DirectionalLight(0xa8c4d8, 0.45);
  bounce.position.copy(bounceDir).multiplyScalar(120);
  bounce.castShadow = false;
  scene.add(bounce);

  // linear, neutral warm haze: matched to HAZE above so distance fades into
  // the sky instead of clipping to white
  const fogColor = new THREE.Color(0.42, 0.36, 0.31);
  scene.fog = new THREE.Fog(fogColor, 180, 760);

  // --- cloud layer: one inverted dome band (r 1500) with cheap 3-octave fbm
  // alpha; undersides glow warm toward the low sun. Band sits at y 120-520
  // (elevation ~5-20°): the chase camera's sky window is only ~0-17°, so a
  // high band would never be seen.
  const TH0 = Math.acos(520 / 1500);   // band top (y=520)
  const TH1 = Math.acos(120 / 1500);   // band bottom (y=120)
  const cloudGeo = new THREE.SphereGeometry(1500, 48, 8, 0, Math.PI * 2, TH0, TH1 - TH0);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir },
      uHaze: { value: new THREE.Color(0.52, 0.46, 0.42) },
      uSunTint: { value: new THREE.Color(1.0, 0.72, 0.45) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      precision highp float;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uHaze;
      uniform vec3 uSunTint;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
                   mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float a = 0.55, s = 0.0;
        for (int i = 0; i < 3; i++) { s += a * noise(p); p *= 2.13; a *= 0.5; }
        return s;
      }

      void main() {
        vec3 dir = normalize(vDir);
        // seamless ring mapping: the fbm is sampled on the horizontal
        // direction (the ring becomes a circle in uv space, continuous at the
        // azimuth wrap) instead of atan(), which left a straight noise seam;
        // vertical detail and the slow scroll ride on top
        // 6.5x horizontal scale: distinct cloud shapes instead of one smudge
        vec2 uv = dir.xz * 6.5 + vec2(uTime * 0.012, dir.y * 9.0);
        float n = fbm(uv);
        // radial fade completes INSIDE the geometry band (dir.y spans
        // 0.08..0.347) so the band edges never show as a planar seam
        float band = smoothstep(0.10, 0.16, dir.y) * (1.0 - smoothstep(0.28, 0.34, dir.y));
        // threshold (0.34, 0.50): crisper cloud edges with gaps, a visible
        // band in the 0-17 deg chase window instead of wisps that never read
        float alpha = smoothstep(0.34, 0.50, n) * band * 0.9;
        if (alpha < 0.004) discard;
        vec3 viewDir = normalize(vDir - cameraPosition);
        float sunSide = pow(max(dot(viewDir, uSunDir), 0.0), 2.0);
        vec3 col = mix(uHaze, uSunTint, sunSide);
        // sun-lit rims: warm boost on the cloud side facing the sun
        col += uSunTint * pow(sunSide, 3.0) * 0.6;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const clouds = new THREE.Mesh(cloudGeo, cloudMat);
  clouds.name = 'clouds';
  clouds.renderOrder = -1; // behind terrain silhouettes, above the sky dome
  scene.add(clouds);

  const _v = new THREE.Vector3();
  const texel = () => (sc.right - sc.left) / sun.shadow.mapSize.x;

  // Keep the shadow frustum centred on the player, snapped to texel grid to
  // reduce shadow shimmer while moving.
  function follow(px, pz) {
    const t = texel();
    const sx = Math.round(px / t) * t;
    const sz = Math.round(pz / t) * t;
    sun.target.position.set(sx, 0, sz);
    _v.set(sx, 0, sz).addScaledVector(sunDir, 160);
    sun.position.copy(_v);
    sun.target.updateMatrixWorld();
  }

  function setShadowMapSize(size) {
    if (sun.shadow.mapSize.x === size) return;
    sun.shadow.mapSize.set(size, size);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }

  function updateClouds(t) {
    cloudMat.uniforms.uTime.value = t;
  }

  return {
    sky, sun, sunDir, hemi, fogColor, clouds,
    follow, setShadowMapSize, updateClouds,
    setClouds(on) { clouds.visible = on; },
    skyHorizonColor: new THREE.Color(0.52, 0.42, 0.36),
    sunTint: new THREE.Color(1.0, 0.72, 0.45),
  };
}