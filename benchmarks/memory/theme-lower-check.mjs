// A theme whose lower third looks nothing like its full screen, made in the theme editor and checked on both windows:
// a red screen with no bar, then a gold one, and words of its own. CUE_BENCH=~/cue-check node theme-lower-check.mjs
import fs from 'node:fs';
import { start, wait, targets, Page } from './run.mjs';
import { screen, tab } from './situations.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
const WORDS = 'Morning comes with mercy new';
let cue = await start();
const shot = async (n, p = cue.op) => fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from((await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })).result.data, 'base64'));
const click = (css, ms = 500) => cue.do(`const e = [...document.querySelectorAll(${JSON.stringify(css)})].at(-1); if (!e) throw new Error('nothing at ' + ${JSON.stringify(css)}); e.click(); await wait(${ms});`);
const press = (name, nth = 0, ms = 250) => cue.do(`const e = [...document.querySelectorAll('.kit-window aside button')].filter((b) => b.title === ${JSON.stringify(name)} || b.getAttribute('aria-label') === ${JSON.stringify(name)} || b.textContent.trim() === ${JSON.stringify(name)})[${nth}]; if (!e) throw new Error('no button ' + ${JSON.stringify(name)}); e.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); e.click(); await wait(${ms});`);
const put = (css, v) => cue.do(`const e = [...document.querySelectorAll(${JSON.stringify(css)})].at(-1); if (!e) throw new Error('nothing at ' + ${JSON.stringify(css)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); await wait(250);`);
const matching = () => cue.do(`return document.querySelector('.kit-window [aria-label="Match full screen"]').getAttribute('aria-checked');`);
const editor = async (id) => { await tab(cue, 'Themes'); await wait(900); await click(`[data-theme-id="${id}"]`, 1000); await click('[data-theme-edit]', 1200); await click('[data-theme-part="lowerthird"]', 500); };
try {
  const made = await cue.do(`const c = window.cue, s = await c.songs.create({ title: 'Made up', sections: [{ type: 'verse', content: ${JSON.stringify(WORDS)} }] });
    const theme = await c.themes.create({ name: 'Red service', style_json: JSON.stringify({ bgCss: 'linear-gradient(120deg, #4a0505, #a01818)', color: '#ffffff', align: 'center' }), background_id: null, category: 'song' });
    const id = await c.services.create({ title: 'Red', date: '2026-12-28', theme_id: Number(theme) }); const [item] = await c.services.addItems(id, [{ item_type: 'song', ref_id: s?.id ?? s }]); return { theme: Number(theme), id, item };`);
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await cue.stop(); cue = await start({ fresh: false }); await wait(1500);
  const errors = []; cue.op.on['Runtime.exceptionThrown'] = (p) => errors.push(p.exceptionDetails.exception?.description?.slice(0, 200)); await cue.op.send('Runtime.enable');
  const at = async (n) => Page.open((await targets()).find((t) => t.url.includes(`${n}.html`)).webSocketDebuggerUrl), FS = await at('fullscreen'), LT = await at('lowerthird');
  const saved = () => cue.do(`return JSON.parse((await window.cue.themes.get(${made.theme})).style_json);`);
  const go = () => cue.do(`const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '${made.id}')); if (s && s.value !== '${made.id}') { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${made.id}'); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(900); }
    for (let i = 0; i < 40 && !document.querySelector('[data-item-id="${made.item}"]'); i++) await wait(100); document.querySelector('[data-item-id="${made.item}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(1200);`);
  const full = () => FS.eval(`(() => { const t = document.getElementById('text'), s = getComputedStyle(t); return { words: t.textContent, color: s.color, align: s.textAlign, red: [document.body, ...document.querySelectorAll('*')].some((e) => getComputedStyle(e).backgroundImage.includes('160, 24, 24')) }; })()`);
  const band = () => LT.eval(`(() => { const b = document.querySelector('[data-lt=band]'), all = [b, ...b.querySelectorAll('*')], t = all.findLast((e) => e.textContent.includes('Morning')), s = getComputedStyle(t); return { words: b.textContent, color: s.color, italic: s.fontStyle, page: getComputedStyle(document.body).backgroundColor, bars: all.map((e) => getComputedStyle(e)).map((c) => c.backgroundImage + c.backgroundColor).filter((x) => x !== 'nonergba(0, 0, 0, 0)').join(' ') }; })()`);
  await go(); const before = await full(); ok('the red theme is up', before.red && before.words.includes('Morning'), JSON.stringify(before));

  await editor(made.theme); ok('it starts matching the full screen', await matching() === 'true');
  await press('None'); await put('.kit-window aside [title="Text colour"] input, .kit-window aside input[title="Text colour"]', '#ffcc00'); await press('Italic'); await shot('lower-editor');
  ok('the first change makes the words its own', await matching() === 'false');
  await click('[data-theme-save]', 1500); let s = await saved(); ok('the full screen’s words are left alone', s.color === '#ffffff' && !s.italic && s.lt?.color === '#ffcc00' && s.lt?.italic === true && !s.ltBar, JSON.stringify(s.lt)); await go();
  let f = await full(), b = await band(); await shot('lower-none', LT); await shot('lower-full', FS);
  ok('full screen: still red, still white', f.red && f.color === before.color, JSON.stringify(f)); ok('lower third: gold italic words with nothing behind them', b.color === 'rgb(255, 204, 0)' && b.italic === 'italic' && !b.bars && /rgba\(0, 0, 0, 0\)|transparent/.test(b.page), JSON.stringify(b));

  await editor(made.theme); await press('Solid'); await put('.kit-window aside input[aria-label="Bar colour"]', '#0a3d62'); await press('Match full screen'); ok('Match full screen gives its words back', await matching() === 'true');
  await click('[data-theme-save]', 1500); await go(); f = await full(); b = await band(); await shot('lower-bar', LT);
  ok('a blue bar under a red screen', f.red && b.bars.includes('10, 61, 98'), b.bars); ok('and the words match again', b.color === before.color && b.italic === 'normal', b.color);
  ok('no errors', !errors.length, errors.slice(0, 3).join(' | ')); FS.close(); LT.close();
} catch (e) { bad++; console.log('FAILED', e.message); await shot('lower-stuck').catch(() => {}); } finally { await cue.stop(); }
console.log(bad ? `${bad} failed` : 'the lower third is its own'); process.exit(bad ? 1 : 0);
