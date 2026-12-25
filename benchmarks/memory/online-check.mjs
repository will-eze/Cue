// Online songs under the library's results, clicked through for real, with the network good, slow, half down and gone. Needs no internet.
//   CUE_BENCH=~/cue-check node online-check.mjs
import fs from 'node:fs';
import { start, wait } from './run.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const cue = await start();
const until = async (js, n = 40) => { for (let i = 0; i < n; i++) { const v = await cue.do(js); if (v) return v; await wait(150); } return null; };
const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(`${process.env.CUE_BENCH}/online-${n}.jpg`, Buffer.from(s.data ?? s.result.data, 'base64')); };
const BOX = `document.querySelector('input[placeholder="Search songs…"]')`, BAR = `document.querySelector('[data-online]')`, ROWS = `[...document.querySelectorAll('[data-online-song]')]`;
const type = async (t) => { await cue.do(`const i = ${BOX}; i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(t)}); i.dispatchEvent(new Event('input', { bubbles: true })); return 1;`); };
const press = (words, at = 'document') => cue.do(`const b = [...(${at})?.querySelectorAll('button') || []].find((x) => (x.title + x.textContent).includes(${JSON.stringify(words)}) && !x.disabled); if (!b) return false; b.click(); return true;`);
const phase = (p, n) => until(`return ${BAR}?.dataset.online === '${p}' && ${BAR}.innerText;`, n);
const key = async (k) => { for (const t of ['keyDown', 'keyUp']) await cue.op.send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: k === 'Enter' ? 13 : 27, ...(k === 'Enter' && t === 'keyDown' ? { text: '\r' } : {}) }); };
const songs = () => cue.do(`return (await window.cue.songs.listAll()).length;`);
const items = () => cue.do(`const [s] = await window.cue.services.list(); return (await window.cue.services.get(s.id)).items.length;`);
const v = (a) => { const w = (t) => t.split(' ').map((x) => `${a}${x}`).join(' '), top = `Zorvex ${a} river\n${w('morning light is shining')}`; return `${top}\n\n${w('every hill will answer')}\nHoly ${w('name of old')}\n\n${top}\n\n${w('last verse we sing')}\n${w('till the day has come')}`; }; // each its own words: songs that share them are one song
const lrc = (id, trackName, artistName, words) => ({ id, trackName, artistName, plainLyrics: words });
const post = (id, t, words) => ({ id, title: { rendered: t }, content: { rendered: words.split('\n\n').map((p) => `<p>${p.replace(/\n/g, '<br />\n')}</p>`).join('\n') } });
const good = { 'lrclib.net': { 'zorvex river': [lrc(1, 'Zorvex River', 'Ann', v('golden')), lrc(2, 'Zorvex River (Live)', 'Ben', v('golden')), lrc(3, 'Zorvex River', 'Cee', v('silver'))] }, 'gospellyricsng.com': { 'zorvex river': [post(9, 'Zorvex River &#8211; Dee', v('crimson'))] }, '*': [] };
try {
  await until(`return !!${BOX};`); const had = await songs(), rows0 = await items();
  // Everything answers
  await cue.set({ net: good }); await type('zorvex river'); await wait(300);
  ok('nobody is asked while you are still typing', (await cue.world()).asked.length === 0);
  await phase('done'); let text = await cue.do(`return ${ROWS}.map((r) => r.innerText.replace(/\\s+/g, ' ')).join(' | ');`);
  ok('songs from two sites, each once, with the singer and first line', (await cue.do(`return ${ROWS}.length;`)) === 3 && /Dee/.test(text) && /golden river/.test(text) && !/Ben/.test(text), text.slice(0, 120)); await shot('found');
  await cue.do(`${ROWS}[0].click(); return 1;`);
  const pop = await until(`const p = document.querySelector('.kit-window'); return p && p.querySelectorAll('[data-sec]').length > 1 && p.innerText;`);
  ok('a click shows the words, split up, and saves nothing', /Read the words/.test(pop || '') && /Chorus|Verse 2/.test(pop || '') && await songs() === had); await shot('preview');
  await press('Save to library', `document.querySelector('.kit-window')`); await until(`return /In your library/.test(${ROWS}[0]?.innerText);`);
  ok('Save keeps it, marks the row, and the rows stay put', await songs() === had + 1 && (await cue.do(`return ${ROWS}.length;`)) === 3);
  const lib = await until(`const t = [...document.querySelectorAll('.kit-window, [role=dialog]')].length === 0 && document.body.innerText; return t && (await window.cue.songs.search('zorvex river')).filter((s) => s.title === 'Zorvex River').length;`);
  ok('the library list still shows the search, now with the song in it', lib === 1 && !!(await until(`return [...document.querySelectorAll('[style*="46px"]')].some((r) => /Zorvex River/.test(r.innerText));`)));
  await cue.do(`${ROWS}[1].click(); ${ROWS}[1].click(); return 1;`); for (let i = 0; i < 30 && await items() === rows0; i++) await wait(150);
  ok('a double-click saves it and adds it to the rundown', await items() === rows0 + 1 && await songs() === had + 2);
  await cue.do(`${ROWS}[1].click(); ${ROWS}[1].click(); return 1;`); for (let i = 0; i < 30 && await items() === rows0 + 1; i++) await wait(150);
  const list = await cue.do(`const box = ${BAR}.parentElement, at = () => { const b = box.getBoundingClientRect(), o = ${BAR}.getBoundingClientRect(); return [Math.round(o.top - b.top), Math.round(b.bottom - o.bottom)]; };
    box.scrollTop = 0; await wait(100); const top = at(); box.scrollTop = 1e6; await wait(200); const end = at(), last = ${ROWS}.at(-1).getBoundingClientRect().bottom - box.getBoundingClientRect().bottom, inner = [...box.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)).length; box.scrollTop = 0;
    return { top, end, last: Math.round(last), inner };`);
  ok('one list, one scrollbar: the Online bar waits at the foot, then stays at the top', list.top[1] === 0 && list.end[0] === 0 && list.last <= 0 && list.inner === 0, JSON.stringify(list));
  ok('again adds it again, without a second copy of the song', await items() === rows0 + 2 && await songs() === had + 2); await shot('saved');

  // A title the library has
  let n = (await cue.world()).asked.length; await type('jesus'); await phase('ready');
  ok('ten or more in the library: it only looks when you ask', (await cue.world()).asked.length === n && /Search online for/.test(await cue.do(`return ${BAR}.innerText;`))); await shot('ready');
  await cue.set({ net: { 'lrclib.net': { jesus: [lrc(20, 'Jesus', 'Hal', v('ochre').replaceAll('Zorvex', 'Jesus'))] }, '*': [] } }); await press('Search online for', BAR); await until(`return ${ROWS}.length === 1;`); await wait(200);
  ok('and then it goes to what it found', await cue.do(`const r = ${ROWS}[0].getBoundingClientRect(), b = ${BAR}.parentElement.getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom + 1;`)); await shot('asked');
  await cue.set({ net: { 'lrclib.net': { 'it is well with my soul': [lrc(21, 'It Is Well With My Soul', 'Ivy', v('teal').replaceAll('Zorvex', 'Soul')), lrc(22, 'It Is Well With My Soul', 'Jon', v('mauve').replaceAll('Zorvex', 'Soul'))] }, '*': [] } });
  await type('it is well with my soul'); await phase('done', 60); const few = await cue.do(`return { lib: Number(/Songs · (\\d+)/.exec(document.body.innerText)?.[1]), online: ${ROWS}.length };`);
  ok('fewer than ten: it looks by itself, even for a title you have', few.lib < 10 ? few.online === 2 : few.online === 0, JSON.stringify(few));
  const lit = `[...document.querySelectorAll('[data-online-song]')].findIndex((r) => r.style.boxShadow)`; for (let i = 0; i < few.lib + 2; i++) { await cue.op.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }); await wait(40); }
  const seen = await cue.do(`const i = ${lit}, r = ${ROWS}[i]?.getBoundingClientRect(), b = ${BAR}.parentElement.getBoundingClientRect(); return { i, whole: !!r && r.top >= b.top + 35 && r.bottom <= b.bottom + 1 };`);
  ok('the arrow keys carry on into the online songs, in view', seen.i === few.online - 1 && seen.whole, JSON.stringify(seen)); await shot('keys');

  // One site never answers
  await cue.set({ net: { 'gospellyricsng.com': { 'marlow quench': [post(12, 'Marlow Quench &#8211; Gil', v('indigo').replaceAll('Zorvex', 'Marlow'))] }, '*': [], 'lrclib.net': 'hang' } }); let t0 = Date.now(); await type('marlow quench'); const first = await until(`return ${ROWS}.length > 0;`) && Date.now() - t0;
  const done = await phase('done') && Date.now() - t0; text = await cue.do(`return ${BAR}.innerText;`);
  ok('one site hangs: the others show in two seconds, and it says who didn’t answer', first < 2600 && done < 5600 && /LRCLIB didn’t answer/.test(text), `${first} ms, all done ${done} ms`); await shot('one-down');

  // The wifi is on and nothing answers
  await cue.set({ net: { '*': 'hang' } }); await type('well with my soul'); t0 = Date.now(); const listed = await until(`return document.querySelectorAll('[style*="46px"]').length > 3;`) && Date.now() - t0;
  const gave = await phase('offline') && Date.now() - t0; ok('nothing answers: the library shows at once, and it gives up in about four seconds', listed < 900 && gave && gave < 5600, `library ${listed} ms, gave up ${gave} ms`);
  text = await cue.do(`return ${BAR}.innerText;`); ok('one quiet line, no pop-up', /Your library still works/.test(text) && /Try again/.test(text) && !/SongSelect/.test(text) && await cue.do(`return !document.querySelector('[role=dialog], [role=alertdialog]');`)); await shot('offline');
  await cue.set({ net: { '*': 'portal' } }); await type('zorvex river two'); ok('a wifi login page is no network either', await phase('offline') && (await cue.do(`return ${ROWS}.length;`)) === 0);

  // The computer has no network, then it comes back
  const net = (offline) => cue.op.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await cue.op.send('Network.enable'); await net(true); n = (await cue.world()).asked.length; await type('zorvex river'); await wait(200); await type('zorvex river '); await type('zorvex rivers'); await phase('offline');
  ok('no network: it says so without trying', (await cue.world()).asked.length === n);
  await cue.set({ net: { ...good, 'lrclib.net': { 'zorvex rivers': [lrc(5, 'Zorvex Rivers', 'Eve', v('amber'))] } } }); await net(false);
  ok('the network comes back: it looks again by itself', /Online/.test(await phase('done', 30) || ''));

  // Not found: SongSelect in the browser, and back
  await cue.set({ net: { '*': [] }, copied: 'something else' }); await type('Qwyx Anthem'); ok('not found is said plainly', /Not found online/.test(await phase('done') || '')); await shot('none');
  await press('SongSelect', BAR); await wait(300); ok('SongSelect opens in the browser with the title', (await cue.world()).opened.at(-1) === 'https://songselect.ccli.com/search/results?search=Qwyx%20Anthem', (await cue.world()).opened.at(-1));
  ok('and Cue says what to do', /Copy the lyrics on SongSelect/.test(await cue.do(`return ${BAR}.innerText;`)));
  await cue.do(`window.dispatchEvent(new Event('focus')); return 1;`); await wait(300); ok('coming back with nothing new does nothing', await cue.do(`return !document.querySelector('[role=dialog]');`));
  await cue.set({ copied: 'Qwyx Anthem\n\nVerse 1\nWe sing the qwyx\nWe lift the anthem\n\nChorus 1\nQwyx oh qwyx\nForever sing\n\nJane Doe | John Roe\nCCLI Song # 7654321\n© 2020 Some Music' });
  await cue.do(`window.dispatchEvent(new Event('focus')); return 1;`); const words = await until(`return document.querySelector('[aria-label="Find Song Online"] textarea')?.value;`);
  ok('coming back with the lyrics opens them', /We lift the anthem/.test(words || '')); await shot('copied');
  await press('Add to Library', `document.querySelector('[aria-label="Find Song Online"]')`);
  const saved = await until(`const [s] = (await window.cue.songs.search('Qwyx Anthem')).filter((x) => x.title === 'Qwyx Anthem'); if (!s) return null; const f = await window.cue.songs.get(s.id); return { author: f.author, copyright: f.copyright, types: f.sections.map((x) => x.type).join() };`);
  ok('and saves them with the writer and CCLI number', saved?.types === 'verse,chorus' && /Jane Doe/.test(saved.author) && /7654321/.test(saved.copyright), JSON.stringify(saved));

  // Enter, with nothing in the library
  await cue.set({ net: { 'lrclib.net': { 'vantorish quillon': [lrc(8, 'Vantorish Quillon', 'Fay', v('violet').replaceAll('Zorvex', 'Vantorish'))] }, '*': [] } }); await until(`return !document.querySelector('[role=dialog]');`);
  await type('vantorish quillon'); await phase('done'); const before = await songs(); await key('Enter');
  ok('Enter opens the words first, it doesn’t add them unread', !!(await until(`return document.querySelector('.kit-window [data-sec]') && 1;`)) && await songs() === before && await items() === rows0 + 2);
  await key('Escape'); await wait(300); await type(''); await wait(200); ok('an empty search asks for nothing and shows no online section', await cue.do(`return !${BAR};`));
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'online songs work, with and without a network'); process.exit(bad ? 1 : 0);
