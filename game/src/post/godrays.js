// Screen-space god rays: radial blur from the sun's screen position, masked by
// scene luminance so only the sun disc / glints emit rays and dark geometry
// occludes them. Runs after bloom, before tone mapping.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GodRayShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0.0 },
    // smear reach scales as R/(1-density): the old 0.9 smeared a solid wedge
    // ~10x the sun skirt, 0.5 reaches only ~2x (rays never leave the disc).
    // 0.85 lands thin discrete shafts ~5x the skirt
    uDensity: { value: 0.85 },
    uDecay: { value: 0.955 },
    // the buffer is hue-preserving clamped by the HDR clamp pass; the near-sun
    // mie aureole sits at ~5-20 (probed), the clamped disc + bloom halo at 35+.
    // Threshold 24 sits above the aureole and below the disc so only the
    // disc/glints emit: shafts stay discrete, no frame-wide veil (round-4's 30
    // left only a soft glow in 06)
    uThreshold: { value: 24.0 },
    // acc is hit-weighted normalised and the source radiance is capped, so
    // uWeight sets the shaft gain. Raised 0.10->0.17 so the shafts read as
    // warm golden crepuscular rays, not pale white fans; the base-luma gate
    // + angular streak multiplier keep them discrete, not one solid wedge
    uWeight: { value: 0.17 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uSunPos;
    uniform float uStrength;
    uniform float uDensity;
    uniform float uDecay;
    uniform float uThreshold;
    uniform float uWeight;
    varying vec2 vUv;

    const int SAMPLES = 18;

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) { gl_FragColor = base; return; }

      // per-pixel jitter to break up banding
      float jitter = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453);
      vec2 delta = (uSunPos - vUv) * (uDensity / float(SAMPLES));
      vec2 uv = vUv + delta * jitter;

      vec3 acc = vec3(0.0);
      float illum = 1.0;
      float wsum = 0.0;
      for (int i = 0; i < SAMPLES; i++) {
        uv += delta;
        // cap radiance: the Sky sun disc is ~1e4 linear; uncapped it would
        // turn the shafts into a white blast
        vec3 s = min(texture2D(tDiffuse, uv).rgb, vec3(300.0));
        float m = smoothstep(uThreshold, uThreshold + 0.55, luma(s));
        acc += s * m * illum;
        wsum += m * illum;
        illum *= uDecay;
      }
      // hit-weighted normalisation: divide by the mask-weighted sample count,
      // not SAMPLES. A sample line that never crosses the disc gets acc=0
      // (no veil from the aureole, which sits under threshold); a line that
      // grazes it gets the disc's radiance back, so the tiny disc can drive
      // discrete shafts instead of a soft glow (round-4's /SAMPLES left acc
      // ~0.5 and only a glow showed in 06)
      acc /= max(wsum, 1e-3);

      // mask by BASE luminance with a soft gate: rays brighten sky gaps and
      // disc glow (luma ~2+). The gate starts above the sunlit-bank band
      // (~0.3-1.5) so sun-facing slopes never receive the veil, and the soft
      // 1.2-2.4 ramp leaves no hard iso-luma contour
      float baseL = luma(base.rgb);
      float mBase = smoothstep(0.9, 2.0, baseL);
      // angular streak multiplier: breaks the radial smear into discrete
      // shafts. The phase is quantised to angular cells (coherent stripes)
      // plus a small per-pixel jitter so the shaft EDGES wiggle instead of
      // the whole smear turning into snow
      float ang = atan(vUv.y - uSunPos.y, vUv.x - uSunPos.x);
      float cell = floor(ang * 24.0);
      float ch = fract(sin(cell * 91.7) * 43758.5453);
      // clamped: 0.30-0.70*ch*sin goes negative for half the cells, which
      // subtracted warm light from the sky and left cyan/magenta streaks
      float streak = clamp(0.30 + 0.70 * ch * sin(ang * 90.0 + ch * 6.28 + jitter * 0.25), 0.0, 1.0);
      // warm tint: crepuscular shafts read golden over the blue-white sky
      vec3 add = acc * uWeight * uStrength * mBase * streak * vec3(1.0, 0.74, 0.45);
      // cap the added radiance relative to base so the smear cannot wash out;
      // 0.9->0.35 keeps the tinted shafts under the ACES white clip so the
      // fan reads golden instead of a solid white wedge over the bloom halo
      float addL = luma(add);
      add *= min(1.0, (0.35 * (0.25 + baseL)) / max(addL, 1e-4));

      gl_FragColor = vec4(base.rgb + add, base.a);
    }
  `,
};

export function createGodRayPass() {
  const pass = new ShaderPass(GodRayShader);
  const u = pass.material.uniforms;

  const sunWorld = new THREE.Vector3();
  const ndc = new THREE.Vector3();
  const camFwd = new THREE.Vector3();

  return {
    pass,
    // sunDir: world direction to the sun; anchorPos defines the ray origin;
    // dt drives the frame-rate-independent strength smoothing
    update(camera, anchorPos, sunDir, time, dt) {
      // project() needs this frame's matrices; the chase camera moves earlier
      camera.updateMatrixWorld();
      camera.getWorldDirection(camFwd);
      sunWorld.copy(anchorPos).addScaledVector(sunDir, 900);
      ndc.copy(sunWorld).project(camera);
      const facing = camFwd.dot(sunDir);
      const onScreen = facing > 0.1 && ndc.z < 1 && Math.abs(ndc.x) < 1.6 && Math.abs(ndc.y) < 1.6;
      u.uSunPos.value.set(ndc.x * 0.5 + 0.5, ndc.y * 0.5 + 0.5);
      // fade when the sun is behind the camera or far off-screen
      let strength = 0;
      if (onScreen) {
        const edge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
        strength = 0.7 * clamp01(1.25 - edge * 0.55);
      }
      // subtle breathing so rays feel alive
      strength *= 0.9 + 0.1 * Math.sin(time * 0.7);
      // frame-rate independent smoothing: 1-exp(-dt*k) (k=9 -> ~0.86s time const)
      const k = 1 - Math.exp(-Math.min(Math.max(dt, 0), 0.1) * 9);
      u.uStrength.value += (strength - u.uStrength.value) * k;
    },
    setEnabled(on) { pass.enabled = on; },
  };
}

function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }