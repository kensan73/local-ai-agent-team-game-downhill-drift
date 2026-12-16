// Scratch probe (ANIM-D): renders src/game/race.js in an isolated scene on the
// served page (import map applies) and screenshots it. Does not touch the game.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve('qa/out', 'd-race-visual');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });

await page.evaluate(async () => {
  const THREE = await import('three');
  const { createRace } = await import('/src/game/race.js');
  const { meander } = await import('/src/lib/noise.js');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9db8cf);
  scene.fog = new THREE.Fog(0x9db8cf, 60, 400);
  const sun = new THREE.DirectionalLight(0xfff2df, 2.4);
  sun.position.set(-40, 60, 30);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0xcfe4f5, 0x39463a, 1.0));

  const race = createRace(scene, { z: -60 });
  scene.add(race.group);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 900),
    new THREE.MeshStandardMaterial({ color: 0x2c6b74, roughness: 0.35, metalness: 0.1 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.02, 150);
  scene.add(water);

  const cam = new THREE.PerspectiveCamera(55, 1280 / 720, 0.1, 1000);
  const canvas = document.createElement('canvas');
  canvas.id = 'd-probe';
  canvas.width = 1280; canvas.height = 720;
  document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(1280, 720, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const g0 = race.gates[0];
  const fz = race.finishZ;
  const fx = meander(fz);
  const views = {
    gates: [ [meander(0) + 14, 7, -52], [meander(70), 1.2, 70] ],
    close: [ [g0.x + 5, 1.7, g0.z - 7], [g0.x, 1.1, g0.z] ],
    finish: [ [fx + 3, 4.5, fz - 20], [fx, 2.2, fz] ],
  };
  window.__dprobe = {
    race,
    render(view) {
      const v = views[view];
      cam.position.set(v[0][0], v[0][1], v[0][2]);
      cam.lookAt(v[1][0], v[1][1], v[1][2]);
      renderer.render(scene, cam);
      return canvas.toDataURL('image/png'); // same task: buffer still valid
    },
  };
});

for (const view of ['gates', 'close', 'finish']) {
  const dataUrl = await page.evaluate((v) => window.__dprobe.render(v), view);
  fs.writeFileSync(path.join(outDir, `${view}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
}

// quick functional check: teleport + simulated update sequence through the API
const fn = await page.evaluate(() => {
  const r = window.__dprobe.race;
  const events = [];
  r.onEvent = (t, d) => events.push([t, d.index ?? d.total ?? null]);
  const g0 = r.gates[0];
  window.__raceDebug.teleport(g0.x, g0.z - 3, 0);
  // fake a downstream pass straight through the middle
  const st = { position: { x: g0.x, z: g0.z - 3 } };
  for (let i = 1; i <= 30; i++) r.update(0.05, { position: { x: g0.x, z: g0.z - 3 + i * 0.25 } });
  return { events, gatesPassed: r.gatesPassed, raceTime: r.raceTime.toFixed(2), finished: r.finished };
});
console.log('functional:', JSON.stringify(fn));

await browser.close();
console.log('shots:', fs.readdirSync(outDir).join(', '));