// Paste song list, clicked through for real: songs the library lacks are found online, wait unticked, and are saved only on Add. Needs the internet.
//   CUE_BENCH=~/cue-check node paste-check.mjs
import fs from 'node:fs';
import { start, wait } from './run.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const cue = await start();
const until = async (js, n = 60) => { for (let i = 0; i < n; i++) { const v = await cue.do(js); if (v) return v; await wait(250); } return null; };
const BOX = `[...document.querySelectorAll('[role=dialog]')].find((d) => /Paste song list/.test(d.textContent))`;
const press = (words, inside = 'document') => `const b = [...(${inside})?.querySelectorAll('button') || []].find((x) => (x.title + x.textContent).includes('${words}') && !x.disabled); if (!b) return false; b.click(); return true;`;
const count = () => cue.do(`return (await window.cue.songs.listAll()).length;`);
const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${process.env.CUE_BENCH}/paste-${n}.jpg`, Buffer.from(s.data ?? s.result.data, 'base64')); };
try {
  const had = await count(), items = await cue.do(`const [s] = await window.cue.services.list(); return (await window.cue.services.get(s.id)).items.length;`);
  await until(press('Import songs')); ok('the window opens', await until(press('Paste'), 12)); await until(`return !!${BOX};`, 12);
  await cue.do(`const t = ${BOX}.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, '1. Way Maker - Mary (Key: E)\\n2. GHS 12\\n3. Oceans\\n4. Holy Spirit\\n5. Zzqx Vblorp Nonesuch'); t.dispatchEvent(new Event('input', { bubbles: true })); return true;`);
  await wait(900); await cue.do(press('Match songs', BOX)); await wait(300); await shot('looking');
  const t0 = Date.now(), text = await until(`const t = ${BOX}.innerText; return /found online/.test(t) && !/Looking online/.test(t) && t;`, 120);
  ok('three songs found online, the made-up one is not', /3 found online/.test(text) && /Not in library or online/.test(text), `${Date.now() - t0} ms`);
  const ticks = await cue.do(`return [...${BOX}.querySelectorAll('.space-y-xs input[type=checkbox]')].slice(1).map((c) => c.checked).join();`); ok('only the library song is ticked', ticks === 'false,true,false,false,false', ticks);
  await cue.do(`${BOX}.querySelectorAll('button[title="Preview lyrics"]')[2].click(); return true;`); await wait(400);
  const words = await cue.do(`return [...${BOX}.querySelectorAll('[data-sec-body]')].map((p) => p.textContent).join(' ').slice(0, 90);`); ok('its words can be read first', words.length > 40, words); await shot('found');
  ok('nothing is saved yet', await count() === had);
  await cue.do(`[...${BOX}.querySelectorAll('button[title^="Edit the words"]')].at(-1).click(); return true;`);
  const edit = await until(`const h = document.querySelectorAll('[data-head]').length; return h > 1 && { heads: h, title: [...document.querySelectorAll('input')].some((i) => i.value === 'Holy Spirit') };`, 24);
  ok('the pencil opens the words in the song editor, split up', edit?.title, JSON.stringify(edit)); await shot('edit');
  await cue.do(`const b = [...document.querySelectorAll('button')].filter((x) => x.offsetWidth && /^(close|cancel)$/i.test((x.title || x.textContent).trim())).at(-1); b.click(); return true;`); await until(`return !document.querySelector('[data-head]');`, 12);
  ok('closing it saves nothing', await count() === had && await cue.do(`return !!${BOX};`));
  await cue.do(`const c = [...${BOX}.querySelectorAll('.space-y-xs input[type=checkbox]')].slice(1); c[0].click(); return true;`); await cue.do(`const c = [...${BOX}.querySelectorAll('.space-y-xs input[type=checkbox]')].slice(1); c[2].click(); return true;`); await wait(200);
  await cue.do(press('to rundown', BOX)); await until(`return !${BOX};`, 40);
  const end = await cue.do(`const [s] = await window.cue.services.list(); const l = (await window.cue.services.get(s.id)).items.slice(-3); const f = await window.cue.songs.get(l[2].ref_id); return { n: (await window.cue.services.get(s.id)).items.length, titles: l.map((i) => i.song?.title || i.title), sections: f.sections.length };`);
  ok('Add saves the two ticked songs and puts all three in order', await count() === had + 2 && end.n === items + 3 && /way ?maker/i.test(end.titles[0]) && /^oceans/i.test(end.titles[2]) && end.sections > 1, JSON.stringify(end));
  const again = await cue.do(`return (await window.cue.songs.matchTitles('Way Maker\\nOceans')).map((r) => r.confidence).join();`); ok('next time the library has them', !/none/.test(again), again);
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'pasting a list works'); process.exit(bad ? 1 : 0);
