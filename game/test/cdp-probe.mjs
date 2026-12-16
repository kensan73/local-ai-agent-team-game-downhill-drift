// One-shot CDP probe: spawns headless chrome with a fresh profile, loads
// index.html, waits for window.__ready, drives strokes via synthetic key
// events, reports state/errors and writes a screenshot. Kills chrome on exit.
// Usage: node test/cdp-probe.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PORT = 9333;
const GAME_DIR = fileURLToPath(new URL('..', import.meta.url)); // .../game/
const URL_GAME = 'file:///' + GAME_DIR.replace(/\\/g, '/').replace(/^\//, '') + 'index.html';
const PROFILE = fileURLToPath(new URL('./.chrome-profile-run/', import.meta.url));
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(PROFILE, { recursive: true });

const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  '--disable-gpu',
  '--enable-unsafe-swiftshader',
  '--allow-file-access-from-files',
  `--user-data-dir=${PROFILE}`,
  '--window-size=1280,720',
  'about:blank',
], { stdio: 'ignore' });

process.on('exit', () => { try { chrome.kill('SIGKILL'); } catch {} });

async function waitForVersion() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return res.json();
    } catch {}
    await sleep(500);
  }
  throw new Error('chrome devtools not reachable');
}

const version = await waitForVersion();
console.log('chrome:', version['Browser']);

const newRes = await fetch(`http://127.0.0.1:${PORT}/json/new?url=${encodeURIComponent(URL_GAME)}`, { method: 'PUT' });
const target = await newRes.json();
const ws = await new Promise((resolve, reject) => {
  const w = new WebSocket(target.webSocketDebuggerUrl);
  w.onopen = () => resolve(w);
  w.onerror = reject;
});

let msgId = 0;
const pending = new Map();
const consoleErrors = [];
const exceptions = [];

function send(method, params = {}) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error('timeout ' + method)); }
    }, 30000);
  });
}

ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
  } else if (m.method === 'Runtime.consoleAPICalled') {
    const text = (m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    if (m.params.type === 'error' || m.params.type === 'warning') consoleErrors.push(m.params.type + ': ' + text);
  } else if (m.method === 'Runtime.exceptionThrown') {
    const d = m.params.exceptionDetails;
    exceptions.push((d.exception && d.exception.description) || d.text);
  }
};

const evalJs = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;

await send('Runtime.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL_GAME });
await sleep(4000);

let ready = false;
for (let i = 0; i < 60; i++) {
  if (await evalJs('window.__ready === true')) { ready = true; break; }
  await sleep(1000);
}
console.log('__ready:', ready);

// drive strokes: hold W, then A (left stroke). Headless swiftshader is slow,
// so hold keys long enough for game-time to advance; verify registration.
console.log('raw listener check:', await evalJs(`
  (() => {
    let got = 'none';
    const h = (e) => { got = e.code; };
    window.addEventListener('keydown', h);
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ProbeKey', bubbles: true }));
    window.removeEventListener('keydown', h);
    return got;
  })()
`));

async function key(down, code) {
  // cancelable:true => dispatchEvent returns false when the game calls
  // preventDefault, which for movement keys means the listener DID run
  const ret = await evalJs(`window.dispatchEvent(new KeyboardEvent('${down ? 'keydown' : 'keyup'}', { code: '${code}', bubbles: true, cancelable: true }))`);
  await sleep(400);
  const registered = await evalJs(`window.__debug.keys.has('${code}')`);
  console.log(`key ${down ? 'down' : 'up'} ${code}: dispatched=${ret} registered=${registered}`);
}

await key(true, 'KeyW');
await sleep(14000);
await key(false, 'KeyW');
await key(true, 'KeyA');
await sleep(9000);
await key(false, 'KeyA');
await sleep(2000);

const probe = await evalJs(`JSON.stringify({
  kayak: window.__kayak,
  fps: document.getElementById('fps').textContent,
  compass: document.getElementById('compass').textContent,
  speed: document.getElementById('speedtext').textContent
})`);
console.log('probe:', probe);

const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(new URL('./shot.png', import.meta.url), Buffer.from(shot.data, 'base64'));
console.log('screenshot written');

console.log('consoleErrors:', JSON.stringify(consoleErrors.slice(0, 10)));
console.log('exceptions:', JSON.stringify(exceptions.slice(0, 5)));
ws.close();
chrome.kill('SIGKILL');
process.exit(0);