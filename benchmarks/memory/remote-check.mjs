// The Remote Output web page: words and a motion background arrive, and nothing it asks for is missing.
//   CUE_BENCH=~/cue-check node remote-check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { start, wait } from './run.mjs'; import { live } from './situations.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
let cue = await start(), chrome;
try {
  await cue.do(`const a = await window.cue.media.saveMotion({ name: 'Remote test', settings: { design: 'aurora' } }); const [s] = await window.cue.services.list(); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, a.id); await window.cue.remote.setConfig({ enabled: true, outputEnabled: true, port: 9477 });`);
  await cue.stop(); cue = await start({ fresh: false }); await wait(2000); await live(cue, 'song');
  const c = await cue.do(`return window.cue.remote.getConfig();`); const url = `http://127.0.0.1:${c.port}/output?vt=${c.viewToken}`;
  chrome = spawn((process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'), ['--headless=new', '--remote-debugging-port=9478', `--user-data-dir=${fs.mkdtempSync(path.join(os.tmpdir(), 'cue-rc-'))}`, '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
  let t; for (let i = 0; i < 40 && !t; i++) { await wait(250); try { t = (await (await fetch('http://127.0.0.1:9478/json')).json()).find((x) => x.type === 'page'); } catch {} }
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0; const wrong = [];
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) wrong.push(`${d.params.response.status} ${d.params.response.url.split('?')[0]}`); if (d.method === 'Runtime.exceptionThrown') wrong.push(d.params.exceptionDetails.exception?.description?.slice(0, 200)); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Network.enable'); await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url }); await wait(2000); await send('Runtime.evaluate', { userGesture: true, expression: `document.getElementById('cue-gate-btn').click()` }); await wait(2500);
  const v = (await send('Runtime.evaluate', { returnByValue: true, expression: `({ text: document.getElementById('text')?.textContent.slice(0, 30), px: document.getElementById('text')?.style.fontSize, canvas: !!document.querySelector('#background canvas') })` })).result.value;
  if (process.env.DEBUG) console.log(JSON.stringify((await send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `(async () => { const vt = new URLSearchParams(location.search).get('vt'); const r = (await fetch('/output/stream?vt=' + vt)).body.getReader(); const f = new TextDecoder().decode((await r.read()).value).slice(0, 900); return { motion: !!window.CueMotion, fit: !!window.CueTextFit, token: window.__cueHasToken, frame: f, bg: document.getElementById('background').innerHTML.slice(0, 200) }; })()` })).result.value));
  ok('words', /Praise/.test(v.text), JSON.stringify(v)); ok('motion background', v.canvas); ok('nothing missing', !wrong.filter((w) => !/favicon/.test(w)).length, wrong.join(' | ').slice(0, 400));
  fs.writeFileSync(`${process.env.CUE_BENCH}/remote.jpg`, Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64')); ws.close();
} finally { chrome?.kill(); await cue.stop(); } console.log(bad ? `${bad} failed` : 'remote output works'); process.exit(bad ? 1 : 0);
