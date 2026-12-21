import { spawn } from 'child_process';
const CHROME='/home/ken/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome';
const child = spawn(CHROME, [
  '--headless','--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader',
  '--remote-debugging-pipe',
  `--user-data-dir=${process.cwd()}/qa/.pp`,
  'about:blank',
], { stdio: ['ignore','ignore','ignore','pipe','pipe'] });
child.on('exit',(c,s)=>{ console.log('CHILD EXIT',c,s); });
child.stdio[3].on('error',e=>console.log('fd3 stream err',e.code));
child.stdio[4].on('error',e=>console.log('fd4 stream err',e.code));
const log={fd3:[],fd4:[]};
child.stdio[3].on('data',d=>log.fd3.push(d.toString()));
child.stdio[4].on('data',d=>log.fd4.push(d.toString()));
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
await sleep(2500);
console.log('send Browser.getVersion to fd3');
child.stdio[3].write(JSON.stringify({id:1,method:'Browser.getVersion'})+'\0');
await sleep(3000);
console.log('fd3 received bytes:', log.fd3.join('').length, JSON.stringify(log.fd3.join('').slice(0,200)));
console.log('fd4 received bytes:', log.fd4.join('').length, JSON.stringify(log.fd4.join('').slice(0,300)));
child.kill('SIGKILL');
process.exit(0);
