// Diagnostic probe: for the frozen ?shot= paddler presets, dumps hand/elbow
// world positions and the distance from each hand to the paddle shaft axis,
// plus screenshots at 1920x1080 into qa/out/<label>/.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const label = (process.argv[2] || 'anim-hand').replace(/[^\w.-]/g, '_');
const outDir = path.resolve('qa/out', label);
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  channel: 'msedge', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 800)));

const diag = () => page.evaluate(() => {
  const scene = window.__post.scene;
  const hands = [];
  let paddle = null;
  scene.traverse((o) => {
    if (o.isGroup && o.children.length === 1 && o.children[0].isMesh) hands.push(o);
    if (o.isGroup && o.children.some((c) => c.isMesh && c.geometry.parameters && c.geometry.parameters.radiusTop === 0.016)) paddle = o;
  });
  paddle.updateWorldMatrix(true, false);
  const V = paddle.position.constructor; // THREE.Vector3 class
  const q = paddle.getWorldQuaternion(new paddle.quaternion.constructor());
  const X = new V(1, 0, 0).applyQuaternion(q);
  const o = paddle.getWorldPosition(new V());
  const out = { paddleOrigin: { x: +o.x.toFixed(3), y: +o.y.toFixed(3), z: +o.z.toFixed(3) }, shaftDir: { x: +X.x.toFixed(3), y: +X.y.toFixed(3), z: +X.z.toFixed(3) }, hands: [] };
  for (const h of hands) {
    h.updateWorldMatrix(true, false);
    const hw = h.getWorldPosition(new V());
    const ew = h.parent.getWorldPosition(new V());
    const rel = hw.clone().sub(o);
    const t = rel.dot(X);
    const perp = rel.clone().addScaledVector(X, -t).length();
    out.hands.push({
      hand: { x: +hw.x.toFixed(3), y: +hw.y.toFixed(3), z: +hw.z.toFixed(3) },
      elbow: { x: +ew.x.toFixed(3), y: +ew.y.toFixed(3), z: +ew.z.toFixed(3) },
      alongShaft: +t.toFixed(3), distToShaft: +perp.toFixed(4),
    });
  }
  return out;
});

for (const preset of ['paddler-close', 'paddler-side', 'paddler-back']) {
  await page.goto(`http://127.0.0.1:8000/?shot=${preset}`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
  await sleep(1600);
  const d = await diag();
  console.log(preset, JSON.stringify(d));
  await page.screenshot({ path: path.join(outDir, `${preset}.png`) });
  // zoom clip around the paddler for hand forensics
  await page.screenshot({ path: path.join(outDir, `${preset}-clip.png`), clip: { x: 620, y: 420, width: 760, height: 520 } });
}

// color-coded forensics: hand meshes red, elbow blend spheres green
await page.goto('http://127.0.0.1:8000/?shot=paddler-close', { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(1200);
await page.evaluate(() => {
  const scene = window.__post.scene;
  const hands = [];
  scene.traverse((o) => {
    if (o.isGroup && o.children.length === 1 && o.children[0].isMesh) hands.push(o);
  });
  const M = Object.getPrototypeOf(hands[0].children[0].material).constructor;
  for (const h of hands) {
    h.children[0].material = new M({ color: 0xff0000 });
    const fore = h.parent;
    if (fore.children[0] && fore.children[0].isMesh) fore.children[0].material = new M({ color: 0x00ff00 });
  }
});
await sleep(400);
await page.screenshot({ path: path.join(outDir, 'paddler-close-redhand.png'), clip: { x: 620, y: 420, width: 760, height: 520 } });

console.log('errors', errors.length ? errors : 'none');
await browser.close();