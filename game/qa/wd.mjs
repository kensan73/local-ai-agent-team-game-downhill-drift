// Minimal W3C WebDriver client for geckodriver (headless Firefox).
// geckodriver must already be running at HOST:PORT (it is, externally).
// Only one session at a time: always DELETE the session when done.

import http from 'http';
import fs from 'fs';

const HOST = '127.0.0.1';
// geckodriver holds ONE session; parallel agents use WD_PORT to get their own.
const PORT = Number(process.env.WD_PORT || 4444);
const FIREFOX = '/snap/firefox/8863/usr/lib/firefox/firefox';

function req(path, body, method = 'POST', timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined && body !== null ? JSON.stringify(body) : null;
    const r = http.request(
      {
        host: HOST, port: PORT, path, method,
        headers: data
          ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }
          : {},
      },
      (resp) => {
        let d = '';
        resp.on('data', (c) => (d += c));
        resp.on('end', () => resolve({ status: resp.statusCode, body: d }));
      }
    );
    r.on('error', reject);
    r.setTimeout(timeoutMs, () => { r.destroy(); reject(new Error('WD timeout ' + path)); });
    if (data) r.write(data);
    r.end();
  });
}

function val(r) {
  const j = JSON.parse(r.body);
  if (r.status >= 400 || j.error) {
    throw new Error(`WD ${j.error || 'http ' + r.status}: ${j.message || r.body.slice(0, 200)}`);
  }
  return j.value;
}

export async function createSession() {
  const r = await req('/session', {
    capabilities: {
      alwaysMatch: {
        browserName: 'firefox',
        'moz:firefoxOptions': { binary: FIREFOX, args: ['-headless', '--no-remote'] },
      },
    },
  });
  return val(r).sessionId;
}

export async function deleteSession(id) {
  try { await req('/session/' + id, null, 'DELETE', 15000); } catch {}
}

export async function navigate(id, url) {
  val(await req('/session/' + id + '/url', { url }));
}

export async function setWindowSize(id, width, height) {
  try { val(await req('/session/' + id + '/window/rect', { width, height })); } catch {}
}

export async function evaluate(id, script) {
  const v = val(await req('/session/' + id + '/execute/sync', { script, args: [] }));
  return v;
}

export async function screenshot(id, file) {
  const b64 = val(await req('/session/' + id + '/screenshot', null, 'GET'));
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
}

// Synthetic key events: input.js reads e.code from window keydown/keyup.
const KEYCHARS = {
  KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd',
  KeyG: 'g', KeyH: 'h', KeyR: 'r', Space: ' ',
};

export async function keyDown(id, code) {
  await evaluate(id,
    `window.dispatchEvent(new KeyboardEvent('keydown', {code:${JSON.stringify(code)}, key:${JSON.stringify(KEYCHARS[code] || code)}, bubbles:true, cancelable:true})); return true;`);
}

export async function keyUp(id, code) {
  await evaluate(id,
    `window.dispatchEvent(new KeyboardEvent('keyup', {code:${JSON.stringify(code)}, key:${JSON.stringify(KEYCHARS[code] || code)}, bubbles:true, cancelable:true})); return true;`);
}

export async function tapKey(id, code) {
  await keyDown(id, code);
  await new Promise((r) => setTimeout(r, 80));
  await keyUp(id, code);
}