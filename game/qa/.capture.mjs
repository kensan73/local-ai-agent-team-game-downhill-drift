import http from 'http';
import fs from 'fs';

function req(path, body, method = 'POST') {
  return new Promise((res) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: 4444, path, method,
      headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
    }, (resp) => {
      let d = ''; resp.on('data', (c) => (d += c));
      resp.on('end', () => res({ status: resp.statusCode, body: d }));
    });
    r.on('error', (e) => res({ status: 'ERR', body: e.code }));
    r.setTimeout(30000, () => { r.destroy(); res({ status: 'TIMEOUT', body: '' }); });
    if (data) r.write(data);
    r.end();
  });
}

const SID = process.argv[2];
const html = fs.readFileSync('index.html', 'utf8');

// Build the capture script: document.write the exact index.html into a fresh
// same-origin iframe, with error listeners attached to the (persistent) window.
const cap = `
window.__cap = [];
window.__capDone = false;
const f = document.createElement('iframe');
f.style.cssText = 'width:640px;height:400px';
document.body.appendChild(f);
const w = f.contentWindow;
w.addEventListener('error', (e) => { window.__cap.push('ERR: ' + (e.message || '?') + ' @ ' + (e.filename || '?') + ':' + (e.lineno || '?')); }, true);
w.addEventListener('unhandledrejection', (e) => { window.__cap.push('REJ: ' + ((e.reason && (e.reason.stack || e.reason.message)) || String(e.reason))); });
const doc = ${JSON.stringify(html)}.replace('<head>', '<head><base href="http://127.0.0.1:8000/">');
w.document.open();
w.document.write(doc);
w.document.close();
setTimeout(() => { window.__capDone = true; }, 6000);
return 'capturing';
`;

await req('/session/' + SID + '/url', { url: 'http://127.0.0.1:8000/qa/errtrap.html' });
await new Promise((r) => setTimeout(r, 1500));
console.log('start:', (await req('/session/' + SID + '/execute/sync', { script: cap, args: [] })).body.slice(0, 120));
for (let i = 0; i < 12; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const d = await req('/session/' + SID + '/execute/sync', { script: 'return window.__capDone === true', args: [] });
  if (d.body.includes('true')) break;
}
const c = await req('/session/' + SID + '/execute/sync', { script: 'return JSON.stringify(window.__cap)', args: [] });
console.log('captured errors:', c.body.slice(0, 1500));
// Also check if the iframe game actually booted
const s = await req('/session/' + SID + '/execute/sync', {
  script: 'const f=document.querySelector("iframe"); const w=f.contentWindow; return JSON.stringify({ready:w.__ready===true, drift:!!w.__drift, canvases:w.document.querySelectorAll("canvas").length})',
  args: [],
});
console.log('iframe boot state:', s.body.slice(0, 250));