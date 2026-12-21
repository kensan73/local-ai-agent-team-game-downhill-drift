import { spawn } from 'child_process';
import fs from 'fs';
const CHROME='/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--remote-debugging-pipe',
  `--user-data-dir=${process.cwd()}/qa/.ps`,
  'about:blank',
], { stdio: ['ignore','ignore','pipe','pipe','pipe'] });
child.on('exit',(c,s)=>console.log('CHILD EXIT',c,s));
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
await sleep(1200);
// inspect live fds of the browser process
for (const fd of [3,4]) {
  try { console.log(`pid ${child.pid} fd ${fd} ->`, fs.readlinkSync(`/proc/${child.pid}/fd/${fd}`)); }
  catch(e){ console.log(`pid ${child.pid} fd ${fd} -> MISSING (${e.code})`); }
}
const recv={fd3:'',fd4:''};
child.stdio[3].on('data',d=>recv.fd3+=d.toString());
child.stdio[4].on('data',d=>recv.fd4+=d.toString());
child.stdio[3].on('error',e=>console.log('fd3 err',e.code));
child.stdio[4].on('error',e=>console.log('fd4 err',e.code));
console.log('send Browser.getVersion -> fd3');
child.stdio[3].write(JSON.stringify({id:1,method:'Browser.getVersion'})+'\0');
await sleep(4000);
console.log('fd3 bytes:', recv.fd3.length, JSON.stringify(recv.fd3.slice(0,200)));
console.log('fd4 bytes:', recv.fd4.length, JSON.stringify(recv.fd4.slice(0,300)));
child.kill('SIGKILL');
process.exit(0);
