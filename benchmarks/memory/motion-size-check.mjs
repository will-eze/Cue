// Do the dearest motion backgrounds stay full HD on two screens at once? CUE_BENCH=~/cue-check node motion-size-check.mjs [--one] [ids]
// One that is too slow makes the ones after it fail too: the size never goes back up. Then try them one at a time.
// A slow chip draws them smaller to keep up (motion-bg.js tick()), which looks soft on a big screen.
import { start, wait } from './run.mjs'; import { live, screen } from './situations.mjs';
const one = process.argv.includes('--one'), ids = process.argv.slice(2).filter((a) => a !== '--one'), cue = await start(); let bad = 0;
const pages = async () => (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).filter((x) => x.url.includes('fullscreen.html'));
const look = (t) => new Promise((ok) => { const ws = new WebSocket(t.webSocketDebuggerUrl); ws.onmessage = (m) => { ws.close(); ok(JSON.parse(m.data).result.result.value); };
  ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { returnByValue: true, awaitPromise: true, expression: `new Promise((ok) => { let n = 0; const c = document.querySelector('#background canvas'), P = CanvasRenderingContext2D.prototype, real = P.drawImage; P.drawImage = function (...a) { n++; return real.apply(this, a); }; setTimeout(() => { P.drawImage = real; ok([c?.width, innerWidth * devicePixelRatio, Math.round(n / 3)]); }, 3000); })` } })); });
try {
  await screen(cue, 1); if (!one) await screen(cue, 2);
  for (const id of ids.length ? ids : ['northern-lights', 'candlelight', 'advent-star', 'empty-tomb', 'living-water']) {
    await cue.do(`const l = window.CueMotion.LOOKS.find((x) => x.id === '${id}'), a = await window.cue.media.saveMotion({ name: l.name, settings: l.settings }), [s] = await window.cue.services.list(), f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, a.id);`);
    await cue.op.eval('location.reload()'); await wait(3000); await live(cue, 'song'); await wait(8000);
    for (const [w, full, fps] of await Promise.all((await pages()).map(look))) { const ok = w === full && fps >= 27; if (!ok) bad++; console.log(ok ? 'ok    ' : 'FAILED', id, `${w} wide on a ${full} screen, ${fps} frames a second`); }
  }
} finally { await cue.stop(); }
console.log(bad ? `${bad} failed` : 'motion backgrounds stay full HD'); process.exit(bad ? 1 : 0);
