import { spawn } from 'child_process';
// Trivial child that lists its own fds, spawned with pipe stdio at index 3 and 4.
const child = spawn('sh', ['-c', 'echo CHILD_PID=$$; ls /proc/$$/fd/ 2>&1'], {
  stdio: ['ignore','pipe','pipe','pipe','pipe'],
});
let out='';
child.stdout.on('data',d=>out+=d);
child.stderr.on('data',d=>out+=d);
child.on('exit',()=>{ console.log(out); process.exit(0); });
