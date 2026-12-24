// A slide made from a moving theme gets the moving background. CUE_BENCH=~/cue-check node slides-check.mjs
import fs from 'node:fs'; import { start, wait } from './run.mjs'; import { tab } from './situations.mjs';
const cue = await start(); let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from(s.result.data, 'base64')); };
const click = (re) => cue.do(`const b = [...document.querySelectorAll('button, [role=button]')].filter((x) => x.offsetWidth && ${re}.test(x.textContent.trim())).pop(); if (!b) throw new Error('no button ${re}'); b.click(); await wait(900);`);
const errors = []; cue.op.ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 700)); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 700)); }); await cue.op.send('Runtime.enable');
try {
  await tab(cue, 'Presentations'); await click(/New Presentation/); await shot('slides-1');
  await click(/New Slide|Add Slide|^add\s*Slide/i); await wait(800); await shot('slides-2');
  await cue.do(`[...document.querySelectorAll('button')].find((b) => b.offsetWidth && b.textContent.trim() === 'TitleNorthlight Green').click(); await wait(800);`); await shot('slides-2');
  await cue.do(`[...document.querySelectorAll('[role=button], button')].filter((b) => b.offsetWidth > 100 && /Title \\+ Subtitle$/.test(b.textContent.trim())).pop().click(); await wait(2500);`); await shot('slides-3');
  ok('the slide has the moving background', await cue.do(`return [...document.querySelectorAll('canvas')].filter((c) => c.offsetWidth > 300).length > 0;`));
  ok('saved to the library once', (await cue.do(`return (await window.cue.media.listAll()).filter((m) => /\\.motion$/.test(m.path)).map((m) => m.filename).join();`)) === 'Northlight Green');
  ok('no errors', !errors.length, errors.slice(0, 2).join('\n   '));
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'slides from moving themes work'); process.exit(bad ? 1 : 0);
