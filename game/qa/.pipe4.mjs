import { spawn } from 'child_process';
const CHROME='/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--remote-debugging-pipe',
  `--user-data-dir=${process.cwd()}/qa/.ps`,
  'about:blank',
], { stdio: ['ignore','ignore','pipe','pipe','pipe'] });
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const recv={fd3:'',fd4:''};
child.stdio[3].on('data',d=>recv.fd3+=d.toString());
child.stdio[4].on('data',d=>recv.fd4+=d.toString());
child.stdio[3].on('error',e=>console.log('fd3 stream err',e.code));
child.stdio[4].on('error',e=>console.log('fd4 stream err',e.code));
child.on('exit',(c,s)=>console.log('CHILD EXIT',c,s));
await sleep(3000);
const cmd=JSON.stringify({id:1,method:'Browser.getVersion'})+'\0';
console.log('--- attempt A: write fd3, read both ---');
child.stdio[3].write(cmd);
await sleep(2500);
console.log('fd3:',recv.fd3.length, JSON.stringify(recv.fd3.slice(0,150)));
console.log('fd4:',recv.fd4.length, JSON.stringify(recv.fd4.slice(0,150)));
if(!recv.fd3.length && !recv.fd4.length){
  console.log('--- attempt B: write fd4, read both ---');
  recv.fd3=''; recv.fd4='';
  child.stdio[4].write(cmd);
  await sleep(2500);
  console.log('fd3:',recv.fd3.length, JSON.stringify(recv.fd3.slice(0,150)));
  console.log('fd4:',recv.fd4.length, JSON.stringify(recv.fd4.slice(0,150)));
}
child.kill('SIGKILL');
process.exit(0);
