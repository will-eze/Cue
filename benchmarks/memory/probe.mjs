// Is the wrapper honest? One hidden screen, a video background live: takes a picture of each
// window and checks its size, drawing rate and that nothing sits on the visible desktop.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { start, measure, wait } from './run.mjs';
import { live, screen } from './situations.mjs';
const cue = await start();
try {
  await screen(cue, 1); await wait(1500); await live(cue, 'songVideo'); await wait(4000);
  for (const t of (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).filter((x) => x.type === 'page')) {
    const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
    let id = 0; const send = (method, params) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
    const r = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : r({ url: location.pathname.split('/').pop(), w: innerWidth, h: innerHeight, dpr: devicePixelRatio, x: screenX, rafPerSec: n / 2, visible: document.visibilityState }); }; f(); })` });
    console.log(JSON.stringify(r.result.value));
    const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
    fs.writeFileSync(`${process.env.CUE_BENCH}/probe-${r.result.value.url}.jpg`, Buffer.from(s.data, 'base64')); ws.close();
  }
  console.log(JSON.stringify(await measure(cue)));
  try { console.log(execFileSync('lsappinfo', ['front']).toString().trim(), '| Cue is', cue.child.pid, execFileSync('lsappinfo', ['info', '-only', 'pid', execFileSync('lsappinfo', ['front']).toString().trim()]).toString().trim()); } catch {}
} finally { await cue.stop(); }
