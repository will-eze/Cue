// One service from start to finish in the real app, looking at what reaches the screens. Then quit, reopen, look again.
//   CUE_BENCH=~/cue-check node sweep-check.mjs [--online]     --online also tries the parts that need the internet
import fs from 'node:fs'; import path from 'node:path';
import { start, wait } from './run.mjs'; import { screen, tab, live, ROW } from './situations.mjs';
let bad = 0, cue; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, v ? '' : x); };
const part = async (n, f) => { try { await f(); } catch (e) { bad++; console.log('FAILED', n, e.message.slice(0, 300)); } };
const errors = [];
const listen = async () => { cue.op.ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300)); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300)); }); await cue.op.send('Runtime.enable'); };
const page = async (match) => { const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(match)); if (!t) throw new Error(`no ${match} window`);
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0;
  return { eval: (e) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result.result?.value ?? d.result.exceptionDetails?.exception?.description); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: e, returnByValue: true, awaitPromise: true } })); }) }; };
const until = async (f, ms = 5000) => { let v; for (let t = 0; t < ms; t += 200) { v = await f(); if (v) return v; await wait(200); } return v; };
const key = (k, o = {}) => cue.do(`document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${o.code || k}', bubbles: true, cancelable: true, ${o.mods || ''} })); await wait(500);`);
const api = (e) => cue.do(`return await (async (c) => { ${e} })(window.cue);`);
const show = async (type, content, ref_id = null) => { // adds one to the rundown and puts it live the way an operator would
  const n = await api(`const [s] = await c.services.list(); const id = await c.services.addItem(s.id, ${JSON.stringify({ item_type: type, content, ref_id })}); return id;`);
  await cue.op.send('Page.reload'); await wait(2500); await tab(cue, 'Operator');
  await cue.do(`for (let i = 0; i < 30 && !document.querySelector('[data-item-id="${n}"]'); i++) await wait(200); document.querySelector('[data-item-id="${n}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(700);`); return n; };
const TEXT = `document.getElementById('text').innerText.replace(/\\s+/g, ' ')`;

cue = await start(); await listen();
try {
  await part('every tab and settings page', async () => {
    const seen = [];
    for (const t of ['Media', 'Scripture', 'Presentations', 'Graphics', 'Scenes', 'Themes', 'Songs', 'Multiview', 'Stream', 'Stage layout', 'Settings']) { await tab(cue, t); await wait(500); seen.push(t); }
    const pages = await cue.do(`const out = []; for (const l of ['Channels','Logo','Themes','Motion','Lower Third','Bible','Tags','Fonts','Media','Shortcuts','CCLI','Remote','Detect','Packages','Data','Danger']) { const b = [...document.querySelectorAll('button')].find((x) => x.offsetWidth && x.textContent.trim().endsWith(l) && !x.classList.contains('tab')); if (!b) { out.push('missing ' + l); continue; } b.click(); await wait(350); if (/Something went wrong/.test(document.body.innerText)) out.push('crashed ' + l); } return out.join(', ');`);
    ok(`${seen.length} tabs and 16 settings pages open`, !pages, pages); await tab(cue, 'Operator');
  });
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await screen(cue, 3, 'stage'); await wait(1500);
  let S = await page('fullscreen.html'), L = await page('lowerthird.html'), G = await page('stage.html');
  await part('songs live', async () => {
    await live(cue, 'song'); const one = await until(() => S.eval(TEXT)); ok('song words on the screen', /\w/.test(one), one); ok('and on the lower third', /\w/.test(await until(() => L.eval(`document.body.innerText.trim()`))));
    ok('and on the stage display', (await until(() => G.eval(`document.getElementById('stage-root').shadowRoot.textContent.length`))) > 20);
    await key(' ', { code: 'Space' }); const two = await S.eval(TEXT); ok('Space moves on', two && two !== one, `${one} / ${two}`);
    await key('Escape'); ok('Esc clears', (await until(async () => (await api(`return (await c.output.getState()).displayMode;`)) !== 'content')) && (await S.eval(`getComputedStyle(document.getElementById('content')).opacity === '0' || !document.getElementById('text').innerText.trim()`)), await S.eval(TEXT));
    await key('l'); ok('L shows the logo', (await api(`return (await c.output.getState()).displayMode;`)) === 'logo'); await key('l');
    ok('CCLI use is counted', (await api(`return (await c.songs.usageReport('2020-01-01', '2100-01-01')).total;`)) >= 1);
  });
  await part('song library', async () => {
    const r = await api(`const id = await c.songs.create({ title: 'Sweep Song', author: 'Nobody', sections: [{ type: 'verse', content: 'Zebra lantern river\\nSecond line' }, { type: 'chorus', content: 'Copper morning' }] });
      const found = (await c.songs.search('zebra lantern')).some((s) => s.id === id); const g = await c.songs.get(id); await c.songs.update(id, { title: 'Sweep Song 2', sections: g.sections }); const kept = (await c.songs.get(id)).sections.length;
      const list = await c.songs.matchTitles('1. Sweep Song 2\\n2. GHS 12'); await c.songs.delete(id); const gone = !(await c.songs.search('zebra lantern')).some((s) => s.id === id); return { found, kept, gone, match: list.length, list: JSON.stringify(list).slice(0, 200) };`);
    ok('add, search by lyric, edit, delete', r.found && r.kept === 2 && r.gone, JSON.stringify(r)); ok('paste a set list', r.match === 2, r.list);
    const f = path.join(process.env.CUE_BENCH, 'sweep.txt'); fs.writeFileSync(f, 'Import Me\n\nVerse 1\nOne two three\n\nChorus\nFour five six\n'); const p = await api(`const r = await c.songs.importParse([${JSON.stringify(f)}]); return JSON.stringify(r).slice(0, 400);`); ok('read a song file', /Four five six/.test(p), p);
  });
  await part('scripture', async () => {
    const v = await api(`const [b] = await c.bible.versions(); return { v: b.id, p: await c.bible.resolve(b.id, 'John 3:16'), hits: (await c.bible.search(b.id, 'only begotten')).length };`); ok('look up and search', v.p && v.hits > 0, JSON.stringify(v).slice(0, 200));
    await show('scripture', JSON.stringify(v.p), v.v); S = await page('fullscreen.html'); const t = await until(async () => { const x = await S.eval(TEXT); return /God so loved/.test(x) && x; }); ok('John 3:16 on the screen', !!t, await S.eval(TEXT)); ok('with its reference', /John 3:16/.test(await S.eval(`document.getElementById('copyright').innerText`)));
  });
  await part('slides', async () => {
    const id = await api(`return await c.presentations.create({ title: 'Sweep deck', slides: [{ label: 'One', elements: [{ id: 'a', type: 'text', x: 10, y: 40, w: 80, h: 20, text: 'Welcome everyone', style: { fontSize: 90, color: '#ffffff' } }] }] });`);
    await show('presentation', null, id); S = await page('fullscreen.html'); ok('a slide on the screen', /Welcome everyone/.test(await until(() => S.eval(`document.getElementById('slide-elements').innerText`))), await S.eval(`document.getElementById('stage').innerText.slice(0, 200)`));
    await show('slide', 'Wi-Fi: Guest'); S = await page('fullscreen.html'); ok('quick text on the screen', /Wi-Fi/.test(await until(async () => { const x = await S.eval(TEXT); return /Wi-Fi/.test(x) && x; })));
  });
  await part('media', async () => {
    await live(cue, 'photo1080'); ok('a photo fills the screen', await until(() => S.eval(`[...document.querySelectorAll('img')].some((i) => i.naturalWidth > 600 && i.offsetWidth > 1000)`)));
    await live(cue, 'video1080'); const at = `Math.max(0, ...[...document.querySelectorAll('video')].map((v) => v.currentTime || 0))`; await wait(1500); const a = await S.eval(at); await wait(1000); const b = await S.eval(at); ok('a video plays', b > a + 0.4, `${a} ${b}`);
    await api(`await c.output.media.control('pause');`); await wait(700); const p = await S.eval(at); await wait(700); ok('pause', Math.abs(await S.eval(at) - p) < 0.1); await api(`await c.output.media.seek(20);`); await wait(900); ok('jump to 20 s', Math.abs(await S.eval(at) - 20) < 1.5, await S.eval(at)); await api(`await c.output.media.control('play');`);
    const f = await api(`const id = await c.media.folders.create('Sweep', null); await c.media.folders.rename(id.id ?? id, 'Sweep 2'); const n = JSON.stringify(await c.media.folders.tree()).includes('Sweep 2'); await c.media.folders.delete(id.id ?? id); return n && Array.isArray(await c.media.findUnused());`); ok('folders and the unused list', f);
  });
  await part('graphics', async () => {
    await live(cue, 'song'); S = await page('fullscreen.html'); const vis = (id) => `(() => { const e = document.getElementById('${id}'); const r = e.getBoundingClientRect(); return e.innerText.trim() && getComputedStyle(e).display !== 'none' && getComputedStyle(e).opacity !== '0' && r.width ? e.innerText.trim() : ''; })()`;
    await api(`await c.output.graphic.show({ id: 1, name: 'Ruth Adeyemi', title: 'Welcome team', target: 'all' }); await c.output.ticker.show({ id: 2, text: 'Tea after the service', speed: 100, target: 'all' }); await c.output.countdown.show({ id: 3, mode: 'countdown', source: 'duration', durationSec: 300, format: 'mm:ss', label: 'Starting soon', target: 'all' });`);
    await wait(1200); ok('name and title', /Ruth Adeyemi/.test(await S.eval(vis('lt-namebar')))); ok('ticker', /Tea after/.test(await S.eval(vis('lt-ticker')))); const c1 = await S.eval(vis('lt-countdown')); await wait(2100); const c2 = await S.eval(vis('lt-countdown')); ok('countdown counts', /\d/.test(c1) && c1 !== c2, `${c1} / ${c2}`);
    await api(`await c.output.countdown.pause('all');`); await wait(300); const p1 = await S.eval(vis('lt-countdown')); await wait(1500); ok('countdown pauses', p1 === await S.eval(vis('lt-countdown')));
    const id = await api(`const o = await c.output.overlay.get(), r = await c.scenes.create({ name: 'Sweep scene', overlay: o, program: 'none' }); return r.id ?? r;`); await key('Escape', { mods: 'shiftKey: true' }); await wait(900); ok('Shift+Esc clears every graphic', !(await S.eval(vis('lt-namebar'))) && !(await S.eval(vis('lt-countdown'))), await S.eval(vis('lt-namebar')));
    await api(`await c.scenes.apply(await c.scenes.get(${id}));`); await wait(1200); ok('a scene brings them back', /Ruth Adeyemi/.test(await S.eval(vis('lt-namebar')))); await key('Escape', { mods: 'shiftKey: true' });
  });
  await part('stage display', async () => {
    G = await page('stage.html'); const t = `document.getElementById('stage-root').shadowRoot.getElementById('frame').innerText`; await api(`await c.output.stage.message('Wrap up please'); await c.output.stage.timer('set', 120); await c.output.stage.timer('start');`); await wait(1500);
    const a = await G.eval(t); ok('message to the stage', /Wrap up please/i.test(a), a); ok('stage timer runs', /1:5\d/.test(a), a); await api(`await c.output.stage.message(''); await c.output.stage.timer('reset');`);
  });
  await part('themes', async () => {
    const r = await api(`const l = (await c.themes.list()).filter((t) => t.category !== 'graphic'); const pick = l.find((t) => t.name === 'Northlight Green'), [s] = await c.services.list(); await c.services.setServiceTheme(s.id, pick.id); const made = await c.themes.create({ name: 'Mine', style: { color: '#ffcc00' }, style_json: '{"color":"#ffcc00"}', category: 'song' }); const id = made.id ?? made; const g = await c.themes.get(id); await c.themes.delete(id); return { n: l.length, made: !!g };`); ok('a rundown theme, and making your own', r.made && r.n > 80, JSON.stringify(r));
  });
  await part('remote control', async () => {
    const c = await api(`return await c.remote.setConfig({ enabled: true, outputEnabled: true, port: 9477 }), await c.remote.getConfig();`); const u = `http://127.0.0.1:9477`; await live(cue, 'song'); const before = await S.eval(TEXT);
    ok('refuses without its code', (await fetch(`${u}/api/state`)).status === 401); ok('view code cannot control', (await fetch(`${u}/api/next?token=${c.viewToken}`)).status === 401); ok('answers with it', (await fetch(`${u}/api/state?token=${c.token}`)).status === 200);
    await fetch(`${u}/api/next?token=${c.token}`, { method: 'POST' }); await wait(900); await fetch(`${u}/api/go?token=${c.token}`, { method: 'POST' }); await wait(900); ok('Next and GO from a phone', (await S.eval(TEXT)) !== before, before); await api(`await c.remote.setConfig({ enabled: false, outputEnabled: false });`);
  });
  await part('rundown', async () => {
    const r = await api(`const [s] = await c.services.list(); const f = await c.services.get(s.id); const ids = f.items.map((i) => i.id); await c.services.reorderItems(s.id, [...ids].reverse()); const rev = (await c.services.get(s.id)).items[0].id === ids.at(-1); await c.services.reorderItems(s.id, ids); const d = await c.services.duplicate(s.id); const did = d.id ?? d; const n = (await c.services.get(did)).items.length; await c.services.delete(did); return { rev, same: n === ids.length, n: ids.length };`); ok('reorder, copy, delete', r.rev && r.same, JSON.stringify(r));
  });
  if (process.argv.includes('--online')) await part('online', async () => {
    const tries = { 'update check': `const r = await c.settings.checkForUpdate(); return !!r && !r.error;`, 'Bible list': `const r = await c.bible.onlineList(); return r.ok && r.versions.length > 3 ? true : { error: r.error, n: r.versions?.length };`, 'song finder': `const r = await c.songs.scrapeSearch('Amazing Grace'); return r.ok && r.results.length > 0 ? true : r;`, 'a theme font': `return !!(await c.fonts.download('Jost'));`, 'a background': `const l = await c.backgrounds.list(); return !!(await c.backgrounds.download(l.find((b) => b.type !== 'video').id));` };
    await Promise.all(Object.entries(tries).map(async ([n, e]) => { let v, why = ''; try { v = await api(e); } catch (x) { why = x.message.slice(0, 200); } ok(n, v === true, why || JSON.stringify(v)); }));
  });
  const count = await api(`const [s] = await c.services.list(); return (await c.services.get(s.id)).items.length;`);
  await cue.stop(); cue = await start({ fresh: false }); await listen(); await wait(1500);
  ok('everything is there after quitting', (await api(`const [s] = await c.services.list(); return (await c.services.get(s.id)).items.length;`)) === count); ok('a backup was made on quitting', fs.readdirSync(path.join(process.env.CUE_BENCH, 'library/backups')).length > 0);
  const real = errors.filter((e) => e && !/ResizeObserver|Autofill/.test(e)); ok('no errors in the operator window', !real.length, [...new Set(real)].slice(0, 4).join('\n   '));
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'full sweep passes'); process.exit(bad ? 1 : 0);
