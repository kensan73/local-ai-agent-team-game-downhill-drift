// probe: why doesn't the teleported kayak register a gate pass?
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text().slice(0, 300)); });
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(1000);
await page.mouse.click(400, 250);
await sleep(500);
console.log('state', await page.evaluate(() => window.__kayak.state));
console.log('debug keys', await page.evaluate(() => Object.keys(window.__raceDebug || {})));
console.log('gate0', await page.evaluate(() => JSON.stringify(window.__raceDebug.gates[0])));
await page.evaluate(() => { const g = window.__raceDebug.gates[0]; window.__raceDebug.teleport(g.x, g.z - 6, 0); });
await sleep(300);
console.log('after teleport', await page.evaluate(() => JSON.stringify({ x: window.__kayak.position.x, z: window.__kayak.position.z, passed: window.__kayak.gatesPassed })));
await page.keyboard.down('w');
for (let i = 0; i < 10; i++) {
  await sleep(500);
  console.log(i, await page.evaluate(() => JSON.stringify({ x: +window.__kayak.position.x.toFixed(2), gx: +window.__raceDebug.gates[0].x.toFixed(2), z: +window.__kayak.position.z.toFixed(2), gz: +window.__raceDebug.gates[0].z.toFixed(2), passed: window.__kayak.gatesPassed, missed: window.__kayak.gatesMissed })));
}
await page.keyboard.up('w');
await browser.close();