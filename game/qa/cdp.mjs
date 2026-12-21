// Minimal Chrome DevTools Protocol client over --remote-debugging-pipe
// (null-delimited JSON on fd 3/4), for Node 18 without extra dependencies.

import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const CHROME = '/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';

export class CDP {
  constructor(child) {
    this.child = child;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = [];
    this._buf = Buffer.alloc(0);

    const reader = child.stdio[4];
    reader.on('data', (d) => {
      this._buf = Buffer.concat([this._buf, d]);
      let idx;
      while ((idx = this._buf.indexOf(0)) !== -1) {
        const text = this._buf.subarray(0, idx).toString('utf8');
        this._buf = this._buf.subarray(idx + 1);
        this._handle(text);
      }
    });
  }

  _handle(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const h of this.eventHandlers) h(msg);
    }
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 60000);
    });
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    this.child.stdio[3].write(JSON.stringify(msg) + '\0');
    return p;
  }

  onEvent(fn) { this.eventHandlers.push(fn); }
  dispose() { try { this.child.kill('SIGKILL'); } catch {} }
}

export function launchBrowser(extraArgs = []) {
  const userData = path.join(__dirname, '.chromeprofile');
  fs.rmSync(userData, { recursive: true, force: true });
  fs.mkdirSync(userData, { recursive: true });
  const child = spawn(CHROME, [
    '--headless',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--remote-debugging-pipe',
    `--user-data-dir=${userData}`,
    '--window-size=1280,720',
    '--hide-scrollbars',
    '--mute-audio',
    ...extraArgs,
  ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => {
    stderr += d.toString();
    if (stderr.length > 20000) stderr = stderr.slice(-10000);
  });
  return { child, getStderr: () => stderr };
}

// Create a page target and attach a flattened session for page-level commands.
export async function openPage(cdp, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  await cdp.send('Page.enable', {}, sessionId);
  await cdp.send('Runtime.enable', {}, sessionId);
  await cdp.send('Page.navigate', { url }, sessionId);
  return sessionId;
}

export async function screenshot(cdp, file, sessionId) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
  fs.writeFileSync(file, Buffer.from(data, 'base64'));
}

export async function evaluate(cdp, expression, sessionId) {
  const r = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  }, sessionId);
  if (r.exceptionDetails) {
    throw new Error('Page exception: ' +
      JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

// Key codes for Input.dispatchKeyEvent.
const KEYDEFS = {
  KeyW: { key: 'w', code: 'KeyW', vk: 87 },
  KeyA: { key: 'a', code: 'KeyA', vk: 65 },
  KeyS: { key: 's', code: 'KeyS', vk: 83 },
  KeyD: { key: 'd', code: 'KeyD', vk: 68 },
  KeyG: { key: 'g', code: 'KeyG', vk: 71 },
  KeyH: { key: 'h', code: 'KeyH', vk: 72 },
  KeyR: { key: 'r', code: 'KeyR', vk: 82 },
  Space: { key: ' ', code: 'Space', vk: 32 },
};

export async function keyDown(cdp, code, sessionId) {
  const k = KEYDEFS[code];
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key: k.key, code: k.code,
    windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk,
  }, sessionId);
}

export async function keyUp(cdp, code, sessionId) {
  const k = KEYDEFS[code];
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key: k.key, code: k.code,
    windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk,
  }, sessionId);
}

export async function tapKey(cdp, code, sessionId) {
  await keyDown(cdp, code, sessionId);
  await new Promise((r) => setTimeout(r, 60));
  await keyUp(cdp, code, sessionId);
}