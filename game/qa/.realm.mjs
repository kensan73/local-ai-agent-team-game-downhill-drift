import http from 'http';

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

// 1) Inject a module script into the page realm and try importing 'three'.
const inject = `
window.__t = 'PENDING';
const s = document.createElement('script');
s.type = 'module';
s.textContent = 'import("three").then(m => window.__t = "OK rev=" + m.REVISION).catch(e => window.__t = "ERR " + e.message)';
document.head.appendChild(s);
return 'injected';
`;
console.log('inject:', JSON.stringify((await req('/session/' + SID + '/execute/sync', { script: inject, args: [] })).body.slice(0, 120)));
await new Promise((r) => setTimeout(r, 2500));
const t = await req('/session/' + SID + '/execute/sync', { script: 'return window.__t', args: [] });
console.log('page-realm import three:', t.body.slice(0, 300));

// 2) srcdoc iframe at root base with './node_modules' relative map.
const srcdoc = `
const f = document.createElement('iframe');
f.srcdoc = '<!DOCTYPE html><html><head><meta charset="utf-8"><script type="importmap">{"imports":{"three":"./node_modules/three/build/three.module.js","three/addons/":"./node_modules/three/examples/jsm/"}}<\\/script><\\/head><body><script type="module">import * as T from "three"; window.__r = "OK " + T.REVISION;<\\/script><\\/body></html>';
document.body.appendChild(f);
return 'srcdoc-added';
`;
console.log('srcdoc:', JSON.stringify((await req('/session/' + SID + '/execute/sync', { script: srcdoc, args: [] })).body.slice(0, 120)));
await new Promise((r) => setTimeout(r, 2500));
const s = await req('/session/' + SID + '/execute/sync', {
  script: 'const f = document.querySelector("iframe[srcdoc]"); return f && f.contentWindow ? (f.contentWindow.__r || "PENDING") : "NO-IFRAME";',
  args: [],
});
console.log('srcdoc relative map:', s.body.slice(0, 300));