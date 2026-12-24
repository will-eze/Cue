// Motion backgrounds in the real app: choose, change, save, use behind a song on two screens. CUE_BENCH=~/cue-check node motion-check.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { start, wait, measure } from './run.mjs';
import { live, screen, tab } from './situations.mjs';
const sharp = createRequire(import.meta.url)('sharp'); let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
let cue = await start(); const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from(s.result.data, 'base64')); };
const pages = async (match) => Promise.all((await (await fetch('http://127.0.0.1:9391/json')).json()).filter((x) => x.type === 'page' && x.url.includes(match)).map(async (t) => {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0; const errors = [];
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value).join(' ')); }); await send('Runtime.enable');
  return { errors, eval: async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value, shot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64') };
}));
const px = (b) => sharp(b).resize(96, 54, { fit: 'fill' }).removeAlpha().raw().toBuffer(), diff = (p, q) => p.reduce((t, v, i) => t + Math.abs(v - q[i]), 0) / p.length, mean = (p) => p.reduce((t, v) => t + v, 0) / p.length;
try {
  await tab(cue, 'Media'); await cue.do(`[...document.querySelectorAll('button')].find((b) => /Motion$/.test(b.textContent.trim())).click(); await wait(1500);`);
  ok('24 designs in the chooser', await cue.do(`return document.querySelectorAll('[data-motion-design]').length;`) === 24); await shot('motion-gallery');
  await cue.do(`document.querySelector('[data-motion-design="waves"]').click(); await wait(900);`); await shot('motion-editor');
  await cue.do(`const r = document.querySelector('[data-motion-slider="scale"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, 1.4); r.dispatchEvent(new Event('input', { bubbles: true })); await wait(300); [...document.querySelectorAll('button')].find((b) => /Save to Media/.test(b.textContent)).click(); await wait(1200);`);
  const a = await cue.do(`return (await window.cue.media.listAll()).find((m) => /\\.motion$/.test(m.path));`);
  ok('saved to the library', a?.filename === 'Waves', JSON.stringify(a && fs.readFileSync(a.path, 'utf8')).slice(0, 170)); await shot('motion-library');
  await cue.do(`const [s] = await window.cue.services.list(); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, ${a.id});`);
  await cue.stop(); cue = await start({ fresh: false });
  await screen(cue, 1); await screen(cue, 2); await live(cue, 'song'); await wait(2500);
  const S = await pages('fullscreen.html'); ok('two screens', S.length === 2);
  const [p, q] = await Promise.all(S.map(async (s) => px(await s.shot()))); await wait(1500); const r = await px(await S[0].shot());
  ok('moving', diff(p, r) > 0.4, diff(p, r).toFixed(2)); ok('screens in step', diff(p, q) < diff(p, r) / 2, diff(p, q).toFixed(2)); await shot('motion-live');
  fs.writeFileSync(`${process.env.CUE_BENCH}/motion-screen.jpg`, await S[0].shot());
  const usual = mean(r); await cue.do(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));`);
  const during = []; for (let i = 0; i < 6; i++) during.push(mean(await px(await S[0].shot()))); ok('no dip to black between verses', Math.min(...during) > usual * 0.8, `${usual.toFixed(0)} then ${during.map((v) => v.toFixed(0)).join(' ')}`);
  await cue.do(`await window.cue.output.clear();`); await wait(900); ok('Clear keeps it', await S[0].eval(`!!document.querySelector('#background canvas')`)); await live(cue, 'song'); await wait(600);
  ok('no errors', S.every((s) => !s.errors.length), S.flatMap((s) => s.errors).join(' | ').slice(0, 300));
  const m = await measure(cue); console.log(`two screens: ${m.total} MB, processor ${m.cpu}% of a core  [${m.procs.filter((x) => x.mb > 20).map((x) => `${x.name} ${x.mb} MB ${x.cpu}%`).join(', ')}]`);
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'motion backgrounds work'); process.exit(bad ? 1 : 0);
