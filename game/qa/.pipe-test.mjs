import { spawn } from 'child_process';
const CHROME='/home/ken/.cache/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-linux64/chrome-headless-shell';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--remote-debugging-pipe',
  `--user-data-dir=${process.cwd()}/qa/.chromeprofile`,
  'about:blank',
], { stdio: ['ignore','ignore','pipe','pipe','pipe'] });
child.on('exit',(c,s)=>console.log('CHILD EXIT',c,s));
child.stdio[3].on('error',e=>console.log('fd3 err',e.code));
child.stdio[4].on('error',e=>console.log('fd4 err',e.code));
let raw='';
child.stdio[4].on('data',d=>{ raw+=d.toString(); console.log('GOT', JSON.stringify(raw.slice(0,200))); raw=''; });
await new Promise(r=>setTimeout(r,1500));
console.log('sending Browser.getVersion');
child.stdio[3].write(JSON.stringify({id:1,method:'Browser.getVersion'})+'\0');
await new Promise(r=>setTimeout(r,3000));
child.kill('SIGKILL');
process.exit(0);
