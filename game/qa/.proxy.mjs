// Diagnostic forwarding proxy: logs every browser request, forwards to origin, logs status.
import http from 'http';
import net from 'net';

const PORT = 8899;
const log = [];

const server = http.createServer((req, res) => {
  const url = new URL(req.url);
  const target = { host: url.hostname, port: url.port || 80, path: url.pathname + url.search, method: req.method, headers: { ...req.headers, host: url.host } };
  const upstream = http.request(target, (ures) => {
    log.push(`${req.method} ${req.url} -> ${ures.statusCode} ${ures.headers['content-type'] || ''} ${ures.headers['content-length'] || ''}`);
    res.writeHead(ures.statusCode, ures.headers);
    ures.pipe(res);
  });
  upstream.on('error', (e) => {
    log.push(`${req.method} ${req.url} -> UPSTREAM-ERR ${e.code}`);
    res.writeHead(502); res.end('proxy error');
  });
  req.pipe(upstream);
});

server.on('connect', (req, cl, hdr) => {
  log.push(`CONNECT ${req.url} (not handled)`);
  cl.end();
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('proxy listening on', PORT);
  // dump log on SIGINT/SIGTERM or after timeout
  const dump = () => { console.log(log.join('\n')); process.exit(0); };
  process.on('SIGINT', dump); process.on('SIGTERM', dump);
  setTimeout(dump, 45000);
});