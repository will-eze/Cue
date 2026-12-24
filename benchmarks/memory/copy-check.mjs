// Preview and Live on the same video background: one decoder, both moving, and the copy takes over when the player goes.
import { createRequire } from 'node:module';
import { start, wait } from './run.mjs';
const sharp = createRequire(import.meta.url)('sharp');
import { live, preview } from './situations.mjs';
const cue = await start(); let bad = 0; const ok = (n, v) => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n); };
const shot = async (q) => {
  const r = await cue.do(`const e = document.querySelector('${q}'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + 4, y: b.y + 4, width: b.width - 8, height: b.height - 8 };`);
  if (!r) return null;
  const s = await cue.op.send('Page.captureScreenshot', { format: 'png', clip: { ...r, scale: 0.3 } });
  return sharp(Buffer.from(s.result.data, 'base64')).resize(64, 36, { fit: 'fill' }).removeAlpha().raw().toBuffer();
};
const diff = (p, q) => (p && q ? p.reduce((t, v, i) => t + Math.abs(v - q[i]), 0) / p.length : -1);
const look = async () => {
  const M = ['.monitor-preview', '.monitor-live'], a = [await shot(M[0]), await shot(M[1])]; await wait(1500); const b = [await shot(M[0]), await shot(M[1])];
  const tags = await cue.do(`return ['.monitor-preview', '.monitor-live'].map((q) => document.querySelector(q)?.querySelector('video, canvas')?.tagName);`);
  return { tags, videos: await cue.do(`return document.querySelectorAll('video').length;`), moved: a.map((p, i) => +diff(p, b[i]).toFixed(2)), apart: +diff(b[0], b[1]).toFixed(2) };
};
try {
  await live(cue, 'songVideo'); await wait(2500);
  let r = await look(); console.log(JSON.stringify(r)); ok('one video, one copy', r.videos === 1 && r.tags.includes('CANVAS')); ok('both moving', r.moved.every((m) => m > 0.3)); ok('same picture', r.apart >= 0 && r.apart < r.moved[0] / 2); // the clip moves between the two screenshots
  await preview(cue, 'songVideo4k'); await wait(2500); r = await look(); console.log(JSON.stringify(r)); ok('different clips: two videos', r.videos === 2 && r.moved.every((m) => m > 0.2));
  await preview(cue, 'songVideo'); await wait(2000); await live(cue, 'song'); await wait(800); await preview(cue, 'songVideo'); await wait(2000);
  r = await look(); console.log(JSON.stringify(r)); ok('still playing after the other goes', r.videos === 1 && r.moved[0] > 0.3);
} finally { await cue.stop(); } process.exit(bad ? 1 : 0);
