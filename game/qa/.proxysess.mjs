import http from 'http';

function req(path, body, method = 'POST', port = 4444) {
  return new Promise((res) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port, path, method,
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

const s = await req('/session', {
  capabilities: {
    alwaysMatch: {
      browserName: 'firefox',
      'moz:firefoxOptions': {
        binary: '/snap/firefox/8863/usr/lib/firefox/firefox',
        args: ['-headless', '--no-remote'],
        prefs: {
          'network.proxy.type': 1,
          'network.proxy.http': '127.0.0.1',
          'network.proxy.http_port': 8899,
          'network.proxy.ssl': '127.0.0.1',
          'network.proxy.ssl_port': 8899,
          'network.proxy.no_proxies_on': '',
          'network.proxy.share_proxy_settings': true,
        },
      },
    },
  },
});
if (s.status !== 200) { console.log('SESSION FAIL', s.status, s.body.slice(0, 300)); process.exit(1); }
const SID = JSON.parse(s.body).value.sessionId;
console.log('SID', SID);

await req('/session/' + SID + '/url', { url: 'http://127.0.0.1:8000/' });
await new Promise((r) => setTimeout(r, 8000));
const st = await req('/session/' + SID + '/execute/sync', {
  script: 'return JSON.stringify({ready: window.__ready === true, drift: !!window.__drift, canvases: document.querySelectorAll("canvas").length})',
  args: [],
});
console.log('state:', st.body.slice(0, 200));
console.log('SID_FOR_CLEANUP', SID);
// keep session alive briefly for screenshot debugging if needed
await new Promise((r) => setTimeout(r, 1000));
await req('/session/' + SID, null, 'DELETE');
console.log('session deleted');