// Post-processing: render -> bloom -> screen-space god rays -> tone-mapped
// output. God rays radially blur the bright sky mask toward the sun's screen
// position; dark geometry (trees, ridges) naturally occludes the shafts.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { clamp } from '../utils.js';

const GodRaysShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSunPos: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0.16 },
    uVisible: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunPos;
    uniform float uStrength;
    uniform float uVisible;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      vec3 outCol = c;
      if (uVisible > 0.001) {
        vec2 dir = uSunPos - vUv;
        float d = length(dir);
        const int N = 22;
        vec2 stepv = dir * (0.85 / float(N));
        vec2 uv = vUv + stepv * 0.5;
        vec3 rays = vec3(0.0);
        float decay = 1.0;
        for (int i = 0; i < N; i++) {
          uv += stepv;
          vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
          float l = dot(s, vec3(0.2126, 0.7152, 0.0722));
          // Only the sun disc itself should feed the shafts; a lower threshold
          // picked up bright haze/sky and smeared discrete warm wedges over
          // dark asphalt (r5 QA). Normalise each tap to chromaticity so raw
          // HDR luma cannot blow the frame out.
          float m = smoothstep(60.0, 160.0, l);
          rays += (s / max(l, 1.0)) * m * decay;
          decay *= 0.90;
        }
        rays *= uStrength * uVisible / float(N);
        rays *= vec3(1.0, 0.92, 0.78);      // warm ray tint
        // Fade shafts close to the sun disc itself, and radially with distance.
        rays *= smoothstep(0.015, 0.12, d) * exp(-d * 5.5);
        outCol += rays;
      }
      gl_FragColor = vec4(outCol, 1.0);
    }
  `,
};

export function buildPost(renderer, scene, camera) {
  const size = renderer.getSize(new THREE.Vector2());
  const pr = renderer.getPixelRatio();
  // Half-float HDR target with MSAA (EffectComposer's default RT has none, so
  // renderer antialias:true would do nothing on the post-processed path).
  const rt = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(size.x * pr)),
    Math.max(1, Math.floor(size.y * pr)),
    { type: THREE.HalfFloatType, samples: 4 }
  );
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, size.x / 2), Math.max(1, size.y / 2)),
    0.26, 0.35, 2.4
  );
  composer.addPass(bloom);

  const godRays = new ShaderPass(GodRaysShader);
  composer.addPass(godRays);

  composer.addPass(new OutputPass());

  return { composer, bloom, godRays };
}

const _v = new THREE.Vector3();
export function updateGodRays(godRays, camera, sunDir, sunVisibleAboveHill, dt = 1 / 60) {
  // Test "behind" in view space before projecting: project() flips NDC for
  // points behind the camera (w < 0), so _v.z > 1 after project is invalid.
  camera.updateMatrixWorld();
  _v.copy(camera.position).addScaledVector(sunDir, 4000);
  _v.applyMatrix4(camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
  const behind = _v.z > 0; // camera looks down -z
  _v.applyMatrix4(camera.projectionMatrix);
  const x = _v.x * 0.5 + 0.5;
  const y = _v.y * 0.5 + 0.5;
  godRays.uniforms.uSunPos.value.set(x, y);
  const onScreen = x > -0.4 && x < 1.4 && y > -0.4 && y < 1.4 && !behind;
  // Ramp with proximity to the screen edge so shafts fade before the sun
  // leaves the view instead of popping.
  const proximity = clamp(Math.min(x + 0.4, 1.4 - x, y + 0.4, 1.4 - y) / 0.3, 0, 1);
  const target = onScreen && sunVisibleAboveHill ? proximity : 0;
  const u = godRays.uniforms.uVisible;
  // Frame-rate independent approach (0.12/frame @ 60fps ~ k = 7.7).
  u.value += (target - u.value) * (1 - Math.exp(-7.7 * dt));
}