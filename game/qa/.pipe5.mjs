import { spawn } from 'child_process';
const CHROME='/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--enable-logging=stderr','--v=0','--remote-debugging-pipe',
  `--user-data-dir=${process.cwd()}/qa/.ps`,
  'about:blank',
], { stdio: ['ignore','ignore','pipe','pipe','pipe'] });
let err='';
child.stdio[2].on('data',d=>{ err+=d.toString(); });
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const recv={fd3:'',fd4:''};
child.stdio[3].on('data',d=>recv.fd3+=d.toString());
child.stdio[4].on('data',d=>recv.fd4+=d.toString());
await sleep(2000);
console.log('--- stderr after 2s ---'); console.log(err.trim()||'(empty)');
console.log('send Browser.getVersion -> fd3');
child.stdio[3].write(JSON.stringify({id:1,method:'Browser.getVersion'})+'\0');
await sleep(2500);
console.log('--- stderr after send ---'); console.log(err.trim()||'(empty)');
console.log('fd3 bytes:',recv.fd3.length,'fd4 bytes:',recv.fd4.length);
console.log('fd4:',JSON.stringify(recv.fd4.slice(0,300)));
child.kill('SIGKILL');
process.exit(0);
