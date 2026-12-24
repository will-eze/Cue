// Find Song Online, clicked through for real: the best match opens by itself, split and labelled, and saves to the library. Needs the internet.
//   CUE_BENCH=~/cue-check node finder-check.mjs
import fs from 'node:fs';
import { start, wait } from './run.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const cue = await start();
const type = (label, text) => `{ const i = [...document.querySelectorAll('[aria-label="Find Song Online"] label')].find((l) => l.textContent.startsWith('${label}')).querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${text}'); i.dispatchEvent(new Event('input', { bubbles: true })); }`;
const until = async (js, n = 60) => { for (let i = 0; i < n; i++) { const v = await cue.do(js); if (v) return v; await wait(250); } return null; };
const press = (words) => `const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('${words}') && !x.disabled); if (!b) return false; b.click(); return true;`;
try {
  await until(`const b = document.querySelector('button[title="Import songs"]'); if (!b) return false; b.click(); return true;`);
  ok('the window opens', await until(press('Find Song Online'), 12));
  await wait(300);
  const t0 = Date.now(); await cue.do(`${type('Song title', 'Goodness of God')} ${type('Artist', 'Bethel')} return true;`); await wait(100);
  await cue.do(`[...document.querySelectorAll('[aria-label="Find Song Online"] button')].find((b) => b.textContent.includes('Search') && b.className.includes('btn-primary')).click(); return true;`);
  const words = await until(`const t = document.querySelector('[aria-label="Find Song Online"] textarea'); return t && t.value;`);
  ok('the best match opens by itself', /\[Chorus\]/.test(words || ''), `${Date.now() - t0} ms, ${(words || '').split('\n').length} lines`);
  const shot = (await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data ?? (await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).result.data;
  fs.writeFileSync(`${process.env.CUE_BENCH}/finder.jpg`, Buffer.from(shot, 'base64'));
  const find = `(await window.cue.songs.search('Goodness of God')).filter((x) => /^goodness of god/i.test(x.title))`;
  const had = await cue.do(`return ${find}.map((x) => x.id);`); await cue.do(press('Add to Library'));
  const song = await until(`const s = ${find}.find((x) => !${JSON.stringify('IDS')}.includes(x.id)); if (!s) return null; const f = await window.cue.songs.get(s.id); return { title: f.title, author: f.author, types: f.sections.map((x) => x.type), order: f.arrangement_json };`.replace('"IDS"', JSON.stringify(had)), 30);
  ok('it is saved with its verses, chorus and order', song && song.types.includes('chorus') && song.types.includes('verse') && song.order, JSON.stringify(song));
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'the song finder works'); process.exit(bad ? 1 : 0);
