// A video plays at once on GO: with its full HD copy, without one, and while one is being made. Copies start on import.
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process';
import { start, wait } from './run.mjs'; import { live, screen, ROW } from './situations.mjs';
let bad = 0; const ok = (n, v) => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n); };
const thumbs = path.join(process.env.CUE_BENCH, 'library', 'thumbnails'), files = (ext) => (fs.existsSync(thumbs) ? fs.readdirSync(thumbs) : []).filter((f) => f.endsWith(`-1920x1080.${ext}`)); // the notes live with the thumbnails
const making = () => { try { return (process.platform === 'win32' ? /ffmpeg/i.test(execSync('tasklist /fi "imagename eq ffmpeg.exe"', { encoding: 'utf8' })) : execSync('pgrep -f "force_original_aspect_ratio=increase"', { encoding: 'utf8' }).trim() !== ''); } catch { return false; } };
const until = async (f, ms) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await wait(100); return f(); };
const onScreen = async (expression) => {
  const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.url.includes('fullscreen.html')), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const out = new Promise((r) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id === 1) r(d.result.result.value); }; }); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); const v = await out; ws.close(); return v;
};
// Milliseconds from the double click to the first frame of the new video, and how wide that video is.
async function go(cue, k) {
  const seen = onScreen(`new Promise((done) => { const old = new Set(document.querySelectorAll('video')); const look = () => { const v = [...document.querySelectorAll('video')].find((x) => !old.has(x)); if (!v) return requestAnimationFrame(look); v.requestVideoFrameCallback(() => done({ at: Date.now(), wide: v.videoWidth })); }; look(); setTimeout(() => done(null), 8000); })`);
  await wait(300);
  const t = await cue.do(`const t = Date.now(); document.querySelectorAll('[data-item-id]')[${ROW[k]}].dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return t;`);
  const r = await seen; return r ? { ms: r.at - t, wide: r.wide } : { ms: 1e9, wide: 0 };
}
if (fs.existsSync(thumbs)) for (const e of ['mp4', 'want', 'skip', 'part']) for (const f of files(e)) fs.rmSync(path.join(thumbs, f));
let cue = await start();
try {
  await screen(cue, 1); await live(cue, 'song'); await wait(1500);
  const hd = await go(cue, 'songVideo'); console.log('       full HD clip', hd.ms, 'ms'); await live(cue, 'song'); await wait(800);
  const plain = await go(cue, 'songVideo4k'); ok(`4K clip, no copy yet: first frame after ${plain.ms} ms, the original`, plain.ms < 1000 && plain.wide === 3840);
  await cue.do(`await window.cue.output.logo();`); await wait(500);
  const before = files('want'); const [a] = await cue.do(`return await window.cue.media.import([${JSON.stringify(path.join(process.env.CUE_BENCH, 'media', 'video4k.mp4'))}]);`);
  ok(`import saves the clip's length (${a.duration_ms} ms) and notes that it is 4K`, a.duration_ms === 60000 && files('want').length === before.length + 1);
  ok('the copy starts by itself', await until(making, 45000)); await wait(2000);
  const during = await go(cue, 'songVideo'); const t = Date.now(); await until(() => !making(), 5000); const left = Date.now() - t;
  ok(`GO while a copy is being made: first frame after ${during.ms} ms, copying stopped within ${left} ms`, during.ms < 1000 && left < 1000 && !making());
  await wait(300); ok('it is still on the list for later, with nothing half-made left', files('want').length === before.length + 1 && !files('skip').length && !files('part').length && !files('mp4').length);
} finally { await cue.stop(); } process.exit(bad ? 1 : 0);
