// NDI goes out at its full size, and at full speed when someone connects. --4k tries a 4K one. CUE_BENCH=~/cue-check node ndi-check.mjs
import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { start, wait } from './run.mjs'; import { live } from './situations.mjs';
const cue = await start(); let bad = 0; const said = [];
try {
  await live(cue, 'songVideo'); const big = process.argv.includes('--4k'), size = big ? '3840 2160' : '1920 1080'; await cue.do(`await window.cue.output.channels.create({ name: 'Bench', type: 'ndi', template: 'fullscreen'${big ? ', ndi_width: 3840, ndi_height: 2160' : ''} });`); await wait(4000);
  const c = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'ndi-viewer.cjs'), 'Cue - Bench'], { stdio: ['ignore', 'pipe', 'inherit'] }); cue.extra.push(c);
  c.stdout.on('data', (d) => said.push(...d.toString().trim().split(/\r?\n/))); await wait(16000);
  const fps = said.filter((x) => /fps/.test(x)).map(parseFloat).slice(2); bad = said[0] !== size || !fps.length || (!big && Math.min(...fps) < 24);
  console.log(bad ? 'FAILED' : 'ok    ', `NDI at ${size}, full speed when watched:`, said.join(', '));
} finally { await cue.stop(); } process.exit(bad ? 1 : 0);
