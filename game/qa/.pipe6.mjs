import { spawn } from 'child_process';
const CHROME='/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--remote-debugging-pipe', `--user-data-dir=${process.cwd()}/qa/.ps`, 'about:blank',
], { stdio: ['ignore','ignore','ignore','pipe','pipe'] });
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const recv={fd3:'',fd4:''};
child.stdio[3].on('data',d=>recv.fd3+=d.toString());
child.stdio[4].on('data',d=>recv.fd4+=d.toString());
await sleep(6000);
for (const m of ['Browser.getVersion','Target.setDiscoverTargets','Target.getTargets']) {
  child.stdio[3].write(JSON.stringify({id:Math.floor(Math.random()*1e6),method:m})+'\0');
  await sleep(800);
}
await sleep(1500);
console.log('fd3 bytes:',recv.fd3.length,'| fd4 bytes:',recv.fd4.length);
console.log('fd3:',JSON.stringify(recv.fd3.slice(0,200)));
console.log('fd4:',JSON.stringify(recv.fd4.slice(0,400)));
child.kill('SIGKILL'); process.exit(0);
