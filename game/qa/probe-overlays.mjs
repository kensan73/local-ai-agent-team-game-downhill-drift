import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 200)));
await page.goto('http://127.0.0.1:8000/', { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await sleep(2500);
await page.screenshot({ path: 'qa/out/ov-title.png' });
// start, then pause
await page.keyboard.press('w');
await sleep(600);
await page.keyboard.press('Escape');
await sleep(400);
console.log('paused state', await page.evaluate(() => window.__kayak.state));
await page.screenshot({ path: 'qa/out/ov-pause.png' });
await page.keyboard.press('Escape');
await sleep(300);
// finish: teleport just upstream of the finish line and paddle across
const fz = await page.evaluate(() => window.__raceDebug.finishZ);
await page.evaluate(() => { const g = window.__raceDebug; g.teleport(0, 0, 0); }); // noop sanity
await page.evaluate((z) => { window.__raceDebug.teleport(-2, z - 3, 0); }, fz);
await page.keyboard.down('w');
await sleep(2500);
await page.keyboard.up('w');
await sleep(800);
console.log('state after finish cross', await page.evaluate(() => window.__kayak.state), 'total', await page.evaluate(() => JSON.stringify({ p: window.__kayak.gatesPassed, m: window.__kayak.gatesMissed, t: +window.__kayak.raceTime.toFixed(1) })));
await page.screenshot({ path: 'qa/out/ov-finish.png' });
await page.keyboard.press('r');
await sleep(500);
console.log('after R', await page.evaluate(() => window.__kayak.state), 'gates', await page.evaluate(() => window.__kayak.gatesPassed));
await browser.close();
