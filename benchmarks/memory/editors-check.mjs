// Every control in the song and scripture editors, set one after another in the real app, on both tabs: the screen being
// edited must change and the other one must stay exactly as it was, and nothing may reach the library before Save. Then
// Match full screen, Reset, Undo, Cancel, and the words that say who decides. The screens are compared as pictures.
// Same setup as text-check.mjs:  CUE_BENCH=~/cue-check node editors-check.mjs [song | verse | reference | rules]
import fs from 'node:fs';
import { Page, start, targets, wait } from './run.mjs';
import { screen } from './situations.mjs';
const OUT = process.env.CUE_BENCH, only = process.argv[2], doing = (n) => !only || only === n;
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };

// ── What a user does, in the operator window ──
const TOOLS = `window.T = { wait: (ms) => new Promise((r) => setTimeout(r, ms)), all: (s) => [...document.querySelectorAll(s)].filter((e) => e.offsetWidth > 0),
  find: (n) => T.all('button').filter((b) => b.title === n || b.getAttribute('aria-label') === n || b.innerText.trim() === n || b.innerText.trim().split('\\n').includes(n)).at(-1),
  btn(n) { const b = T.find(n); if (!b) throw new Error('no button: ' + n); if (b.disabled) throw new Error('disabled: ' + n); return b; },
  async press(n) { const b = typeof n === 'string' ? T.btn(n) : n; b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); b.click(); await T.wait(90); },
  row(l) { const s = T.all('span, div').filter((e) => !e.children.length && e.textContent.trim() === l).at(-1); if (!s) throw new Error('no row: ' + l); return s.parentElement; },
  set(e, v) { Object.getOwnPropertyDescriptor((e.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement).prototype, 'value').set.call(e, v); for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return T.wait(90); },
  num: (l, v, n = 0) => T.set(T.row(l).querySelectorAll('input')[n], v), pick: (l, n) => T.press([...T.row(l).querySelectorAll('button')].find((b) => b.innerText.trim() === n)),
  async menu(n, then) { await T.press(n); await then(); }, away: () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return T.wait(60); },
};`;
// [name, what to do]. Each starts from where the one before left off.
const text = [
  ['Font', `T.set(T.all('select[title="Font"]').at(-1), 'Oswald')`], ['Text colour', `T.set(T.all('[title="Text colour"] input').at(-1), '#ffee33')`],
  ...['Bold', 'Italic', 'Underline', 'Strikethrough', 'All caps', 'Align left', 'Align right'].map((n) => [n, `T.press('${n}')`]),
];
const lines = [['Justify', `T.press('Justify')`], ['Align centre', `T.press('Align centre')`], ['Line height', `T.menu('Spacing', () => T.num('Line height', 1.7))`]];
const words = (usual) => [
  ['Between letters', `T.menu('Spacing', () => T.num('Between letters (em)', 0.08))`],
  ...(usual ? [['Shadow off', `T.menu('Text shadow', () => T.press('Shadow on or off'))`]] : []),
  ['Shadow: Glow', `T.menu('Text shadow', () => T.press('Glow shadow'))`], ['Shadow: Hard', `T.menu('Text shadow', () => T.press('Hard shadow'))`], ['Shadow: Soft', `T.menu('Text shadow', () => T.press('Soft shadow'))`],
  ['Shadow colour', `T.menu('Text shadow', () => T.num('Colour', '#ff0000'))`], ['Shadow blur', `T.menu('Text shadow', () => T.num('Blur', 2))`], ['Shadow across', `T.menu('Text shadow', () => T.num('Across / down', 12))`], ['Shadow down', `T.menu('Text shadow', () => T.num('Across / down', 14, 1))`],
  ...(usual ? [['Shadow: Usual', `T.menu('Text shadow', () => T.press('Usual shadow'))`]] : [['Shadow off', `T.menu('Text shadow', () => T.press('Shadow on or off'))`]]),
  ['Outline on', `T.menu('Text outline', () => T.press('Outline on or off'))`], ['Outline colour', `T.menu('Text outline', () => T.num('Colour', '#00aaff'))`], ['Outline width', `T.menu('Text outline', () => T.num('Width', 5))`], ['Outline off', `T.menu('Text outline', () => T.press('Outline on or off'))`],
];
const lists = [['At blank lines', `T.menu('Spacing', () => T.num('At blank lines (em)', 2))`], ['Bulleted list', `T.press('Bulleted list')`], ['Between list items', `T.menu('Spacing', () => T.num('Between list items (em)', 0.5))`], ['Numbered list', `T.press('Numbered list')`], ['List off', `T.press('Numbered list')`]];
const box = [
  ['Text at top', `T.press('Text at top of box')`], ['Text at bottom', `T.press('Text at bottom of box')`], ['Text in middle', `T.press('Text in middle of box')`],
  ['Darken background', `T.set(T.all('input[title="Darken background"]').at(-1), 0.7)`],
  ['Panel on', `T.menu('Text box', () => T.press('Panel on or off'))`], ['Panel colour', `T.menu('Text box', () => T.num('Colour', '#884400'))`], ['Panel opacity', `T.menu('Text box', () => T.num('Opacity', 0.9))`], ['Panel corners', `T.menu('Text box', () => T.num('Corner radius (px)', 90))`], ['Panel padding', `T.menu('Text box', () => T.num('Padding (px)', 90))`],
  ['Box width', `T.menu('Text box', () => T.num('W / H (%)', 60))`], ['Box height', `T.menu('Text box', () => T.num('W / H (%)', 50, 1))`], ['Box X', `T.menu('Text box', () => T.num('X / Y (%)', 20))`], ['Box Y', `T.menu('Text box', () => T.num('X / Y (%)', 20, 1))`],
  ...['Align box left', 'Align box right', 'Centre box horizontally', 'Align box top', 'Align box bottom', 'Centre box vertically'].map((n) => [n, `T.menu('Text box', () => T.press('${n}'))`]),
  ['Whole slide', `T.menu('Text box', () => T.press('Back to the whole slide'))`], ['Panel off', `T.menu('Text box', () => T.press('Panel on or off'))`],
];
const bar = 'Bar behind the words', place = 'Position, entrance and lines';
const band = [
  ['Bar: None', `T.menu('${bar}', () => T.press('None'))`], ['Bar: Solid', `T.menu('${bar}', () => T.press('Solid')).then(() => T.set(T.all('input[aria-label="Bar colour"]').at(-1), '#2255aa'))`], ['Bar colour', `T.menu('${bar}', () => T.set(T.all('input[aria-label="Bar colour"]').at(-1), '#aa3322'))`], ['Bar: Gradient', `T.menu('${bar}', () => T.press('Gradient'))`],
  ['Bar: how solid', `T.menu('${bar}', () => T.set(T.all('input[aria-label="How solid"]').at(-1), 40))`], ['Accent line', `T.menu('${bar}', () => T.press('Accent line'))`], ['Accent line again', `T.menu('${bar}', () => T.press('Accent line'))`], ['Accent line colour', `T.menu('${bar}', async () => { if (T.btn('Accent line').getAttribute('aria-checked') === 'false') await T.press('Accent line'); await T.set(T.all('input[aria-label="Accent line colour"]').at(-1), '#22ff88'); })`],
  ['Shape: Box', `T.menu('${bar}', () => T.press('Box'))`], ['Shape: Pill', `T.menu('${bar}', () => T.press('Pill'))`], ['Shape: Band', `T.menu('${bar}', () => T.press('Band'))`],
  ['Position: Top', `T.menu('${place}', () => T.press('Top'))`], ['Position: Middle', `T.menu('${place}', () => T.press('Middle'))`], ['Position: Bottom', `T.menu('${place}', () => T.pick('Position', 'Bottom'))`],
  ['Max lines', `T.menu('${place}', async () => { await T.press('Max lines same as full screen'); await T.set(T.all('input[aria-label="Lower third max lines"]').at(-1), 1); })`],
];
const size = (n) => [['Size', `T.set(T.all('input[title="Font size"]').at(-1), ${n})`]];
const spot = [['Place: Anywhere', `T.menu('Reference position', () => T.press('Anywhere: drag it in the preview'))`], ['Place X', `T.menu('Reference position', () => T.num('X / Y (%)', 15))`], ['Place Y', `T.menu('Reference position', () => T.num('X / Y (%)', 40, 1))`], ['Place: Bottom', `T.menu('Reference position', () => T.press('At the bottom'))`]];
const CONTROLS = {
  song: { 'Full screen': [...text, ...lines, ...words(true), ...lists, ...box], 'Lower third': [...size(50), ...text, ...lines, ...words(true), ...lists, ...band] },
  verse: { 'Full screen': [...text, ...lines, ...words(true), ...box], 'Lower third': [...size(50), ...text, ...lines, ...words(true), ...band] },
  reference: { 'Full screen': [...size(44), ...text, ...words(false), ...spot], 'Lower third': [...size(44), ...text, ...words(false)] },
};

let cue = await start();
process.once('SIGTERM', () => { cue.child.kill(); process.exit(1); });
try {
  // Made-up words. The verse is long, so lines and justify have something to do.
  const made = await cue.do(`const c = window.cue, L = await c.themes.list(), theme = (n) => L.find((t) => t.name === n).id;
    const words = 'Morning comes with mercy new\\nEvery promise standing true\\n\\nHills are singing back the sound\\nLost and weary ones are found and carried home again';
    const r = await c.songs.create({ title: 'Plain', copyright: '© Made Up Music', sections: [{ type: 'verse', content: words, style_json: null }] }), song = r?.id ?? r;
    const songs = await c.services.create({ title: 'Songs', date: '2026-12-27', theme_id: theme('Reverence') }), verses = await c.services.create({ title: 'Verses', date: '2026-12-28', theme_id: null });
    const passage = { reference: 'Made Up 1:1', bookName: 'Made Up', versionAbbrev: 'TEST', versesPerSlide: 1, verses: [{ chapter: 1, verse: 1, text: 'In the morning the light came over the hill and every window in the town was gold, and the people came out to see it.' }] };
    const [item] = await c.services.addItems(songs, [{ item_type: 'song', ref_id: song }]), [verse] = await c.services.addItems(verses, [{ item_type: 'scripture', content: JSON.stringify(passage) }]);
    await c.settings.set('scripture_style_json', null); await c.settings.set('scripture_ref_style_json', null); await c.settings.set('lowerthird_font_scale', 100); await c.settings.set('output_transitions', { slide: { type: 'none' }, logo: { type: 'none' }, clear: { type: 'none' } });
    return { song, item, verse, songs, verses, parchment: theme('Parchment'), reverence: theme('Reverence') };`);
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await cue.stop(); cue = await start({ fresh: false }); await wait(1200);
  const errors = []; cue.op.on['Runtime.exceptionThrown'] = (p) => errors.push(p.exceptionDetails.exception?.description?.slice(0, 200)); await cue.op.send('Runtime.enable'); await cue.op.eval(TOOLS);
  const outs = await Promise.all((await targets()).filter((t) => /(fullscreen|lowerthird)\.html/.test(t.url)).map(async (t) => [t.url, await Page.open(t.webSocketDebuggerUrl)]));
  const FS = outs.find(([u]) => u.includes('fullscreen'))[1], LT = outs.find(([u]) => u.includes('lowerthird'))[1];
  await LT.eval(`document.documentElement.style.background = '#4a6b52'`); // a black bar has to show against something
  const picture = async (p, format = 'jpeg') => (await p.send('Page.captureScreenshot', { format, quality: format === 'jpeg' ? 92 : undefined, optimizeForSpeed: true })).result.data;
  // Two captures of an unchanged screen can differ by a rounding in the file, so it is the pixels that count, and a few hundred values of eight million are the edges of letters. A small shift over much of the screen, such as a darker background, is a change.
  const same = async (a, b) => a === b || cue.op.eval(`(async () => { const read = async (d) => { const m = await createImageBitmap(new Blob([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], { type: 'image/jpeg' })), c = new OffscreenCanvas(m.width, m.height).getContext('2d'); c.drawImage(m, 0, 0); return c.getImageData(0, 0, m.width, m.height).data; }; const [a, b] = [await read('${a}'), await read('${b}')]; let far = 0, near = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); if (d > 15) far++; if (d > 4) near++; } return a.length === b.length && far < 300 && near < 40000; })()`);
  const still = async (p) => { let was = await picture(p); for (let i = 0; i < 20; i++) { await wait(60); const v = await picture(p); if (v === was) return v; was = v; } return was; };
  const shot = async (p, n) => fs.writeFileSync(`${OUT}/editors-${n}.png`, Buffer.from(await picture(p, 'png'), 'base64'));
  const rundown = (id) => cue.do(`const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '${id}')); await T.set(s, '${id}'); await wait(700);`);
  // Puts the item on. was: what was there, to go on as soon as the screen that should change has.
  const go = async (id, was, lower) => {
    await cue.do(`for (let i = 0; i < 50 && !document.querySelector('[data-item-id="${id}"]'); i++) await wait(100); document.querySelector('[data-item-id="${id}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(${was ? 200 : 500});`);
    for (let i = 0; was && i < 12 && (lower ? await picture(LT) === was.l : await picture(FS) === was.f); i++) await wait(80);
    const [f, l] = await Promise.all([still(FS), still(LT)]); return { f, l };
  };
  const opened = `for (let i = 0; i < 40 && !T.find('Lower third'); i++) await wait(30); await wait(120);`;
  const edit = { song: `document.querySelector('[data-item-id="${made.item}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 250 })); await wait(80); [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.innerText.trim().endsWith('Edit')).click(); ${opened}` };
  edit.verse = `[...document.querySelectorAll('button.tab')].find((x) => x.textContent.trim().startsWith('Scripture')).click(); await wait(150); document.querySelector('[title="Scripture appearance"]').click(); ${opened}`;
  edit.reference = `${edit.verse} await T.press(T.all('button[aria-pressed]').find((b) => b.innerText.startsWith('Reference')));`;
  const save = (what) => cue.do(`await T.away(); await T.press('${what === 'song' ? 'Save song' : 'Save appearance'}'); for (let i = 0; i < 40 && document.querySelector('[role=dialog]'); i++) await wait(30); await wait(180);`);
  const stored = () => cue.do(`return JSON.stringify([(await window.cue.songs.get(${made.song})), await window.cue.settings.get('scripture_style_json'), await window.cue.settings.get('scripture_ref_style_json'), await window.cue.settings.get('global_bg_scripture_id'), (await window.cue.tags.list()).length]);`);
  const says = (sel = '[data-look-status]') => cue.do(`return T.all('${sel}').at(-1)?.innerText.trim() ?? '';`);
  const cancel = () => cue.do(`await T.away(); await T.press('Cancel'); await wait(150); if (T.find('Discard')) await T.press('Discard'); await wait(250);`);

  for (const what of ['song', 'verse', 'reference'].filter(doing)) {
    const item = what === 'song' ? made.item : made.verse; await rundown(what === 'song' ? made.songs : made.verses);
    // Apart from the start, so each tab is alone.
    await cue.do(`${edit[what]} await T.press('Lower third'); await T.press('Match full screen');`); await save(what);
    let was = await go(item);
    for (const [tab, list] of Object.entries(CONTROLS[what])) {
      let failed = 0;
      for (const [name, js] of list) {
        const before = await stored(); let why = '';
        try { await cue.do(`${edit[what]} await T.press('${tab}'); await ${js}; await T.away();`); } catch (e) { why = e.message.split('\n')[0]; }
        if (why) { ok(`${what}, ${tab}: ${name}`, false, why); failed++; await cancel(); continue; }
        const early = await stored() !== before; await save(what); const lower = tab === 'Lower third', now = await go(item, was, lower);
        const full = await same(now.f, was.f), low = await same(now.l, was.l), good = !early && (lower ? full && !low : low && !full);
        if (!good) { failed++; ok(`${what}, ${tab}: ${name}`, false, `full screen ${full ? 'the same' : 'changed'}, lower third ${low ? 'the same' : 'changed'}${early ? ', written before Save' : ''}`); }
        was = now;
      }
      ok(`${what}, ${tab}: ${list.length} controls each change this screen and not the other`, !failed);
      await cue.do(`${edit[what]} await T.press('${tab}');`); await shot(cue.op, `${what}-${tab.split(' ')[0].toLowerCase()}`);
      await cancel();
    }
    // The entrance plays when the band comes up, after Clear.
    if (what !== 'reference') { await cue.do(`${edit[what]} await T.press('Lower third'); await T.menu('${place}', () => T.press('Up')); await T.away();`); await save(what); await go(item); await cue.do(`await window.cue.output.clear({ force: true }); await wait(400);`); await LT.eval(`window.__in = ''; document.addEventListener('animationstart', (e) => { window.__in += e.animationName; }, { once: true })`); await go(item); ok(`${what}, Lower third: Entrance`, (await LT.eval('window.__in')) === 'ltin-up'); }
    // Reset, one tab at a time, then match again.
    if (what === 'reference') continue;
    const mine = await go(item);
    await cue.do(`${edit[what]} await T.press('Lower third'); await T.press('Reset to theme');`); await save(what); const half = await go(item); const kept = await same(half.f, mine.f), moved = !await same(half.l, mine.l); ok(`${what}: Reset to theme on the lower third leaves the full screen`, kept && moved, `full screen ${kept ? 'the same' : 'changed'}, lower third ${moved ? 'changed' : 'the same'}`); if (!(kept && moved)) for (const [n, d] of Object.entries({ mineF: mine.f, halfF: half.f, mineL: mine.l, halfL: half.l })) fs.writeFileSync(`${OUT}/reset-${n}.jpg`, Buffer.from(d, 'base64'));
    await cue.do(`${edit[what]} await T.press('Lower third'); if (T.btn('Match full screen').getAttribute('aria-checked') === 'false') await T.press('Match full screen'); await T.press('Full screen'); await T.press('Reset to theme');`); await save(what);
    const clean = JSON.parse(await stored()); ok(`${what}: matching and reset, nothing is left`, what === 'song' ? clean[0].sections.every((s) => s.style_json === null) : clean[1] === null, JSON.stringify(what === 'song' ? clean[0].sections[0].style_json : clean[1]));
  }

  if (doing('rules')) {
    await rundown(made.songs); const theme = await go(made.item);
    // Matching: a change on the full screen is on both. Then the lower third goes its own way, and comes back.
    await cue.do(`${edit.song} await T.press('All caps');`); await save('song'); const both = await go(made.item); ok('matching: a full screen change is on both', !await same(both.f, theme.f) && !await same(both.l, theme.l));
    await cue.do(`${edit.song} await T.press('Lower third');`); ok('the switch starts on', await cue.do(`return T.btn('Match full screen').getAttribute('aria-checked') === 'true';`));
    await cue.do(`await T.set(T.all('[title="Text colour"] input').at(-1), '#ffee33');`); ok('changing the lower third turns it off', await cue.do(`return T.btn('Match full screen').getAttribute('aria-checked') === 'false';`));
    await cue.do(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', [window.cue.platform === 'darwin' ? 'metaKey' : 'ctrlKey']: true, bubbles: true })); await wait(150);`); ok('one Undo takes back both', await cue.do(`return T.btn('Match full screen').getAttribute('aria-checked') === 'true' && T.all('[title="Text colour"] input').at(-1).value !== '#ffee33';`));
    await cue.do(`await T.set(T.all('[title="Text colour"] input').at(-1), '#ffee33');`); await save('song'); const own = await go(made.item); ok('the lower third is its own, with what it had', await same(own.f, both.f) && !await same(own.l, both.l));
    await cue.do(`${edit.song} await T.press('Lower third'); await T.press('Match full screen');`); await save('song'); const back = await go(made.item); ok('Match full screen brings it back', await same(back.f, both.f) && await same(back.l, both.l));
    // Cancel.
    const before = await stored(); await cue.do(`${edit.song} await T.press('Italic'); await T.press('New'); const i = T.all('input[placeholder^="tag name"]').at(-1); await T.set(i, 'Made up tag'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await wait(150); await T.press('Lock background').catch(() => {});`); await cancel(); ok('Cancel leaves the library as it was', await stored() === before);
    // Who decides.
    await cue.do(`${edit.song}`); ok('a song’s own look is named', await says() === 'Own look'); await cue.do(`await T.press('Reset to theme');`); ok('and the theme, after Reset', (await says()) === 'Theme: Reverence'); await save('song');
    await cue.do(`await window.cue.services.setItemTheme(${made.item}, ${made.parchment});`); await rundown(made.verses); await rundown(made.songs); await cue.do(edit.song); ok('an item’s own theme is named', /own theme, Parchment/.test(await cue.do(`return document.querySelector('[role=dialog]').innerText;`))); await shot(cue.op, 'song-item-theme');
    await cue.do(`await T.press("Edit the song's look");`); ok('its look can still be edited', /Reverence.*not used in this rundown item/.test(await says()), await says()); await cancel(); await cue.do(`await window.cue.services.setItemTheme(${made.item}, null);`);
    await cue.do(edit.verse); ok('verses in a themed rundown say so', /follow its theme, Reverence/.test(await cue.do(`return document.querySelector('[role=dialog]').innerText;`))); await shot(cue.op, 'verse-rundown-theme');
    await cue.do(`await T.press('Change theme…'); await wait(700);`); ok('Change theme… opens the rundown’s theme window', /This rundown.s theme/.test(await cue.do(`return document.body.innerText;`))); await cue.do(`await T.press('Close'); await wait(300);`); await cancel();
  }
  ok('nothing went wrong in the window', !errors.length, errors.join(' | '));
} catch (e) { bad++; console.log('FAILED', e.stack); try { fs.writeFileSync(`${OUT}/editors-stopped.png`, Buffer.from((await cue.op.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } catch {} }
finally { await cue.stop(); }
console.log(bad ? `${bad} failed` : 'every control does what it says, on its own screen'); process.exit(bad ? 1 : 0);
