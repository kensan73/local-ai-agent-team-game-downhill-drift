// Bisect the black-tree defect: toggle shadows / dump material state.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
const outDir = path.resolve('qa/out', 'fx-sc-diag');
fs.mkdirSync(outDir, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', e => console.log('[pageerror]', String(e).slice(0, 300)));
await p.goto('http://127.0.0.1:8000/?shot=tree-close', { waitUntil: 'load' });
await p.waitForFunction(() => window.__ready === true, null, { timeout: 90000 }).catch(() => {});
await sleep(2000);
await p.screenshot({ path: path.join(outDir, 'a-base.png') });

console.log(await p.evaluate(() => {
  const S = window.__scatter;
  const ic = S.cards.instanceColor;
  const m = S.leafMat;
  return JSON.stringify({
    cardCount: S.cards.count,
    ic0: ic ? [ic.array[0], ic.array[1], ic.array[2]] : null,
    matColor: m.color.getHexString(),
    map: m.map ? { cs: m.map.colorSpace, w: m.map.image && m.map.image.width } : null,
    alphaTest: m.alphaTest,
    shadowEnabled: window.__post.renderer.shadowMap.enabled,
  });
}));

await p.evaluate(() => {
  const S = window.__scatter;
  [S.cards, S.needles, S.farBL, S.farBI, S.farCO, S.trunksBL, S.trunksBI, S.cones].forEach(o => { o.receiveShadow = false; }); [S.cards,S.needles].forEach(o=>{o.material.needsUpdate=true;});
});
await sleep(600);
await p.screenshot({ path: path.join(outDir, 'b-norecv.png') });

await p.evaluate(() => {
  const S = window.__scatter;
  [S.cards, S.needles, S.farBL, S.farBI, S.farCO, S.trunksBL, S.trunksBI, S.cones].forEach(o => { o.castShadow = false; });
});
await sleep(600);
await p.screenshot({ path: path.join(outDir, 'b-nocast.png') });
await b.close();
console.log('done');