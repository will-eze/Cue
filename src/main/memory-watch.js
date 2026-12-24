import os from 'node:os';
import { execFile } from 'node:child_process';

// Is the computer itself short of memory? macOS keeps "free" near zero on purpose, so ask for its own pressure level
// (1 fine, 2 low, 4 critical). Windows counts what it can hand out as free.
const isLow = () => (process.platform === 'darwin'
  ? new Promise((done) => { execFile('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], (e, out) => done(!e && Number(out) >= 2)); })
  : Promise.resolve(os.freemem() / os.totalmem() < 0.1));

// Calls tell() once per run of Cue, when memory has been low for a minute and canHelp() says Lighter mode would free some.
export function watchMemory({ canHelp, tell, low = isLow, every = 30000 }) {
  let times = 0;
  const id = setInterval(async () => {
    times = canHelp() && (await low()) ? times + 1 : 0;
    if (times >= 2) { clearInterval(id); tell(); }
  }, every);
  id.unref();
}
