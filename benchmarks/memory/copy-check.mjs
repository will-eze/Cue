// Preview is a still picture and Live plays. A 4K clip gets a full HD copy, and a full HD screen plays it. Lighter mode picks the smaller speech model.
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path';
import { start, wait } from './run.mjs';
const sharp = createRequire(import.meta.url)('sharp');
import { live, preview, screen } from './situations.mjs';
let cue = await start(); let bad = 0; const ok = (n, v) => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n); };
const shot = async (q) => {
  const r = await cue.do(`const e = document.querySelector('${q}'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + 4, y: b.y + 4, width: b.width - 8, height: b.height - 8 };`);
  if (!r) return null;
  const s = await cue.op.send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 0.3 } });
  return sharp(Buffer.from(s.result.data, 'base64')).resize(64, 36, { fit: 'fill' }).removeAlpha().raw().toBuffer();
};
const diff = (p, q) => (p && q ? p.reduce((t, v, i) => t + Math.abs(v - q[i]), 0) / p.length : -1);
const look = async () => {
  const M = ['.monitor-preview', '.monitor-live'], a = [await shot(M[0]), await shot(M[1])]; await wait(1500); const b = [await shot(M[0]), await shot(M[1])];
  const r = { videos: await cue.do(`return document.querySelectorAll('video').length;`), moved: a.map((p, i) => +diff(p, b[i]).toFixed(2)), light: b[0] ? +(b[0].reduce((t, v) => t + v, 0) / b[0].length).toFixed(1) : -1 };
  console.log(JSON.stringify(r)); return r;
};
const page = async (expression) => { // in the first screen
  const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.url.includes('fullscreen.html')), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const out = new Promise((r) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d.result.result.value); }; }); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); const v = await out; ws.close(); return v;
};
const thumbs = path.join(process.env.CUE_BENCH, 'library', 'thumbnails'), copies = () => (fs.existsSync(thumbs) ? fs.readdirSync(thumbs) : []).filter((f) => /-1920x1080\.(mp4|want|skip|part)$/.test(f));
for (const f of copies()) fs.rmSync(path.join(thumbs, f));
const wide = `Math.max(0, ...[...document.querySelectorAll('video')].map((v) => v.videoWidth))`;
try {
  await preview(cue, 'songVideo4k'); await wait(2500);
  let r = await look(); ok('Preview is a still picture, with no video behind it', r.videos === 0 && r.moved[0] < 0.05 && r.light > 5); ok('the 4K clip is noted', copies().some((f) => f.endsWith('.want')));
  const t0 = Date.now(); while (!copies().some((f) => f.endsWith('.mp4')) && Date.now() - t0 < 150000) await wait(1000);
  ok(`a full HD copy is made in the background (${Math.round((Date.now() - t0) / 1000)} s)`, copies().length === 1 && copies()[0].endsWith('.mp4'));
  await live(cue, 'songVideo4k'); await screen(cue, 1); await wait(2500);
  r = await look(); ok('Live plays and Preview is still', r.videos === 1 && r.moved[1] > 0.2 && r.moved[0] < 0.05);
  ok('Live and the full HD screen play the copy', (await cue.do(`return ${wide};`)) === 1920 && (await page(wide)) === 1920);
  const model = async (on) => (await cue.do(`return await window.cue.scriptureDetect.setConfig({ asrModel: 'small.en', lighter: ${on} });`)).ready.asr.modelName;
  const first = (await cue.do(`return await window.cue.scriptureDetect.getConfig();`)).lighter, off = await model(false); ok('Lighter mode is off to begin with, and picks the smaller speech model when on', first === false && off === 'small.en' && (await model(true)) === 'base.en' && (await model(false)) === 'small.en');
} finally { await cue.stop(); } process.exit(bad ? 1 : 0);
