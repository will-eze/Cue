// File import knows what the library has, and a pasted list survives the network going. Needs no internet.
//   CUE_BENCH=~/cue-check node import-check.mjs
import fs from 'node:fs'; import path from 'node:path';
import { start, wait } from './run.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const cue = await start(), W = process.env.CUE_BENCH;
const until = async (js, n = 40) => { for (let i = 0; i < n; i++) { const v = await cue.do(js); if (v) return v; await wait(150); } return null; };
const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${W}/import-${n}.jpg`, Buffer.from(s.data ?? s.result.data, 'base64')); };
const press = (words, at = 'document') => until(`const b = [...(${at})?.querySelectorAll('button') || []].find((x) => (x.title + x.textContent).includes(${JSON.stringify(words)}) && !x.disabled); if (!b) return false; b.click(); return true;`, 12);
const songs = () => cue.do(`return (await window.cue.songs.listAll()).length;`);
const BOX = `document.querySelector('[aria-label="Import songs"]')`, LIST = `[...document.querySelectorAll('[role=dialog]')].find((d) => /Paste song list/.test(d.textContent))`;
const states = () => cue.do(`return [...${BOX}.querySelectorAll('[data-import]')].map((r) => r.dataset.import + ':' + (r.querySelector('input[type=checkbox]')?.checked ?? '-')).join();`);
try {
  const mine = await cue.do(`const tag = (await window.cue.tags.list())[0]; const id = await window.cue.songs.create({ title: 'Brimfold Song', author: 'Me', copyright: null, tagIds: tag ? [tag.id] : [], arrangement: [0, 1, 0], sections: [{ type: 'verse', content: 'Brimfold in the morning\\nWe sing to You' }, { type: 'chorus', content: 'My own chorus here\\nSung our way' }] });
    await window.cue.songs.create({ title: 'Tarnwick Hymn', sections: [{ type: 'verse', content: 'Tarnwick bells are ringing\\nOver all the land\\nCome and join the singing' }] }); return id;`);
  const dir = path.join(W, 'songs-in'); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  const files = { 'Brimfold Song': 'Verse 1\nBrimfold in the morning\nWe sing to You\n\nChorus\nThe proper chorus words\nAs they were written', 'Bells': 'Verse 1\nTarnwick bells are ringing\nOver all the land\nCome and join the singing', 'Plennor Praise': 'Verse 1\nPlennor praise is rising\nLike the morning sun\n\nChorus\nPraise Him all creation\nEvery tribe and tongue', 'Broken': '\0\0' };
  for (const [t, w] of Object.entries(files)) fs.writeFileSync(path.join(dir, `${t}.txt`), w);
  await cue.set({ files: Object.keys(files).map((t) => path.join(dir, `${t}.txt`)), net: { '*': [] } });
  const had = await songs(), open = async () => { await press('Import songs'); await press('Import from File'); return until(`return !!${BOX}?.querySelector('[data-import]');`); };
  await open(); let s = await states();
  ok('each song is marked, and only the new one is ticked', s === 'different:-,new:true,failed:-,same:false', s);
  let text = await cue.do(`return ${BOX}.innerText;`); ok('it says which song you have it as', /Already have, as “Tarnwick Hymn”/.test(text) && /1 with different words/.test(text));
  await press('Compare', BOX); const cmp = await until(`const g = ${BOX}.querySelector('.grid-cols-2'); return g && { text: g.innerText, marked: g.querySelectorAll('.bg-primary\\\\/20').length };`);
  ok('Compare shows both, with the lines that differ marked', /My own chorus/.test(cmp?.text) && /proper chorus/.test(cmp?.text) && cmp.marked === 4, String(cmp?.marked)); await shot('compare');
  await press('Use the new one', BOX); await press('Import 2 Songs', BOX); await until(`return !${BOX};`);
  let now = await cue.do(`return window.cue.songs.get(${mine});`);
  ok('the new words go into your song, which keeps its name and folder', await songs() === had + 1 && /proper chorus/.test(now.sections[1].content) && now.title === 'Brimfold Song' && now.author === 'Me' && now.tags.length > 0);
  await press('Undo the replaced'); now = await until(`const s = await window.cue.songs.get(${mine}); return /My own/.test(s.sections[1].content) && s;`);
  ok('Undo puts your words and order back', now?.arrangement_json === '[0,1,0]', now?.arrangement_json);
  await open(); s = await states(); ok('the same files again: nothing is ticked', s === 'different:-,failed:-,same:false,same:false', s); await press('Cancel', BOX);
  await until(`return !${BOX};`);
  await press('Import songs'); await press('Import GHS Hymnal'); await until(`return ${BOX}?.querySelectorAll('[data-import]').length > 200;`); s = await cue.do(`return ${BOX}.innerText.split('\\n').find((l) => /already have/.test(l));`);
  ok('the whole hymnal again: already have', /25\d|26\d/.test(s || ''), s); await press('Cancel', BOX); await until(`return !${BOX};`);

  // A pasted list, and the network goes half way
  const w = (a) => `${a} first line of the song\nLord we sing it ${a}\n\nThen the ${a} chorus rises\nHoly holy ${a}`;
  const net = { 'lrclib.net': Object.fromEntries(['Aldren', 'Bexley', 'Corvin'].map((a, i) => [`${a} psalm`.toLowerCase(), [{ id: i + 1, trackName: `${a} Psalm`, artistName: 'X', plainLyrics: w(a) }]])), '*': [] };
  await cue.set({ net }); await press('Import songs'); await press('Paste'); await until(`return !!${LIST};`);
  await cue.do(`const t = ${LIST}.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'Aldren Psalm\\nBexley Psalm\\nCorvin Psalm\\nDwerry Psalm'); t.dispatchEvent(new Event('input', { bubbles: true })); return 1;`);
  await wait(700); await press('Match songs', LIST); await until(`return /1 found online/.test(${LIST}.innerText);`, 60); await cue.set({ net: { '*': 'off' } });
  text = await until(`const t = ${LIST}.innerText; return /not checked/i.test(t) && !/Looking/.test(t) && t;`, 60);
  const found = Number(/(\d) found online/.exec(text || '')?.[1]); ok('the network goes: what was found stays, the rest is "not checked", not "not found"', found >= 1 && found < 4 && /Can’t search online right now/.test(text) && !/Not in library or online|Not found/.test(text), `${found} found`); await shot('list-offline');
  await cue.set({ net, copied: 'x' }); await press('Try again', LIST); text = await until(`const t = ${LIST}.innerText; return /3 found online/.test(t) && !/Looking/.test(t) && t;`, 60);
  ok('Try again checks only the rest', /Not in library or online/.test(text || '') && !/not checked/i.test(text || ''));
  await cue.set({ net: { ...net, 'hymnpod.com': 'off' } }); await press('arrow_back', LIST);
  await cue.do(`const t = ${LIST}.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, t.value + '\\nFennick Psalm'); t.dispatchEvent(new Event('input', { bubbles: true })); return 1;`); await wait(700); await press('Match songs', LIST);
  text = await until(`const t = ${LIST}.innerText; return /some sites didn’t answer/.test(t) && !/Looking/.test(t) && t;`, 60); const asked = (await cue.world()).asked.filter((u) => /hymnpod/.test(u) && /Fennick/i.test(u)).length;
  ok('one site down: the others still find songs, the missing one is asked for twice, and says why', /3 found online/.test(text || '') && asked >= 2, `asked ${asked}`); await shot('list-partly');
  await press('SongSelect', LIST); await wait(300); await cue.set({ copied: 'Dwerry Psalm\n\nVerse 1\nDwerry in the evening\nWe wait for You\n\nChorus\nCome Lord come\nDwerry psalm' }); await cue.do(`window.dispatchEvent(new Event('focus')); return 1;`);
  ok('lyrics copied on SongSelect go into that row, ticked', !!(await until(`const t = ${LIST}.innerText; return /1 selected/.test(t) && /Dwerry in the evening/.test(t);`))); await shot('list-copied');
  const n = await songs(); await press('to rundown', LIST); await until(`return !${LIST};`, 60); ok('Add saves it', await songs() === n + 1 && await cue.do(`return (await window.cue.songs.search('Dwerry Psalm')).length > 0;`));
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'imports know what you have, and lists survive the network'); process.exit(bad ? 1 : 0);
