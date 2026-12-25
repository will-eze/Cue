// The stage display in the real app: the stage window, the operator's Live monitor and the Stage layout
// editor must draw every element at the same size with the same line breaks. Uses the benchmark's copy of Cue:
//   CUE_APP=<new build> CUE_BENCH=~/cue-check node run.mjs setup && CUE_BENCH=~/cue-check node stage-check.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { start, wait } from './run.mjs';
import { live, screen, tab, ROW } from './situations.mjs';

const READ = `[...document.querySelectorAll('*')].filter((e) => e.shadowRoot?.querySelector('#frame') && e.offsetWidth).map((e) => {
  const f = e.shadowRoot.querySelector('#frame');
  return { muted: f.className, els: [...f.querySelectorAll('.current-text,.next-text,.el-value,.el-static span,.msg-alert-text,.msg-empty')].map((x) =>
    [x.className.split(' ')[0], parseFloat(getComputedStyle(x).fontSize).toFixed(1), x.offsetHeight, x.classList.contains('el-value') && x.closest('.el-clock') ? 'time' : x.textContent].join('|')), video: !!f.querySelector('video') };
})`;
const cue = await start();
let failed = 0;
const page = async (match) => {
  const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(match));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0;
  const send = (method, params) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  return { eval: async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value,
    shot: async (n) => fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')) };
};
try {
  await screen(cue, 3, 'stage'); await live(cue, 'song'); await wait(2500);
  const real = await page('stage.html'), op = await page('main_window/index.html');
  const same = async (name) => {
    await wait(900);
    const [a] = await real.eval(READ), b = await op.eval(READ);
    const m = b.at(-1); // the Live monitor, or the editor's canvas
    try { assert.ok(a && m, `stage window ${!!a}, operator ${b.length}`); assert.deepEqual(m, a); console.log('same  ', name, a.els.map((e) => e.split('|').slice(0, 2).join(' ')).join(', ')); }
    catch (e) { failed++; console.log('DIFFER', name, '\n  screen  ', JSON.stringify(a), '\n  operator', JSON.stringify(m), a && m ? '' : e.message); }
  };
  await same('song live');
  await cue.do(`await window.cue.output.stage.message('Please wrap up in two minutes'); await window.cue.output.stage.timer('set', 300);`);
  await same('message and timer'); await real.shot('stage-window'); await op.shot('stage-operator');
  await cue.do('await window.cue.output.clear();'); await same('Clear');
  await live(cue, 'song'); await cue.do('await window.cue.output.logo();'); await same('Logo'); await cue.do('await window.cue.output.logo();');
  await live(cue, 'photo1080'); await same('picture');
  await live(cue, 'video1080'); await wait(1500); await same('video'); await op.shot('stage-operator-video');
  await live(cue, 'song');
  await cue.do(`const c = (await window.cue.output.channels.list()).find((x) => x.template === 'stage'); const l = await window.cue.output.stage.getLayout(c.id);
    await window.cue.output.stage.setLayout(c.id, { elements: l.elements.map((e) => ({ ...e, fit: 'fixed', fontPx: 60 })) });`);
  await same('fixed sizes'); await tab(cue, 'Stage layout'); await wait(1200); await same('editor, fixed sizes'); await op.shot('stage-editor');
  const kept = await cue.do(`const c = (await window.cue.output.channels.list()).find((x) => x.template === 'stage'); return (await window.cue.output.stage.getLayout(c.id)).elements.filter((e) => e.fontPx !== 60 || (e.type !== 'message' && e.fit !== 'fixed')).length`);
  assert.equal(kept, 0, 'sizes lost on save'); console.log('sizes kept after saving');
} finally { await cue.stop(); }
process.exit(failed ? 1 : 0);
