// A song's and a verse's own look, one screen at a time, in the real app: what the full screen and the lower third show
// before and after each change, and whether every preview of them agrees (the Live monitor, the editors, the stream's
// lyric band, the Remote Output page). Same setup as text-check.mjs:  CUE_BENCH=~/cue-check node styles-check.mjs
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process';
import { Page, start, targets, wait } from './run.mjs';
import { screen } from './situations.mjs';
const PORT = Number(process.env.CUE_PORT) || 9391, OUT = process.env.CUE_BENCH;
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };

// ── What a screen shows, in its own 1920x1080, however small it is drawn ──
const SEE = `const P = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'color', 'textAlign', 'textDecorationLine', 'textTransform', 'letterSpacing', 'lineHeight', 'textShadow', 'webkitTextStroke'];
  const css = (e, more = []) => Object.fromEntries([...P, ...more].map((p) => [p, getComputedStyle(e)[p]]));
  const rows = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; let last = null;
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const k = g.getBoundingClientRect(); if (last === null || k.top > last + k.height * 0.4) { out.push(m[0]); last = k.top; } } return out.join('/'); };
  const bold = (el) => [...el.querySelectorAll('span')].filter((s) => +getComputedStyle(s).fontWeight > 600).map((s) => s.textContent).join();
  // Where the small print is and what it looks like. The previews place it another way, so go by where its letters are.
  const small = (e) => { const c = getComputedStyle(e), g = document.createRange(), k = e.getBoundingClientRect().width / e.offsetWidth; g.selectNodeContents(e); const r = g.getBoundingClientRect(), p = e.offsetParent.getBoundingClientRect(), at = (n) => Math.round(n / k);
    return { foot: [c.fontFamily.split(',')[0], c.fontSize, c.fontWeight, c.fontStyle, c.color, c.textTransform].join(' '), footX: at(r.left - p.left), footY: at(r.bottom - p.top), footWide: at(r.width) }; };
  const full = (el, foot) => el && { ...css(el), rows: rows(el), bold: bold(el), ...(foot && small(foot)) };
  const band = (b) => { if (!b) return null; const q = (n) => b.querySelector('[data-lt=' + n + ']'), t = q('text'), a = q('accent'), c = q('copy');
    return { ...css(t, ['backgroundImage', 'backgroundColor', 'padding']), rows: rows(t), bold: bold(t), wide: t.offsetWidth, tall: t.offsetHeight, list: !!t.querySelector('ul, ol'), bar: getComputedStyle(b).backgroundImage, place: getComputedStyle(b).justifyContent, high: b.offsetHeight, accent: getComputedStyle(a).display === 'none' ? '' : getComputedStyle(a).backgroundColor, foot: c.textContent && css(c) }; };
  const biggest = (all) => [...all].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  const hosts = (live) => [...document.querySelectorAll('[data-lower-third]')].filter((e) => !!e.closest('.monitor-live') === live && !e.closest('.monitor-preview, .monitor-idle'));
  const boxes = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.style.fontSize && /\\p{L}/u.test(e.textContent) && !e.querySelector('div[style*="font-size"]'));
  // The words come first in a monitor and the small print after them.
  const words = (sel) => { const all = boxes(sel); return full(all[0], all[1]); };`;
const see = (what) => `(() => { ${SEE} return ${what}; })()`;
const WINDOW = see(`full(document.getElementById('text'), document.getElementById('copyright').textContent ? document.getElementById('copyright') : null)`);
const BAND = see(`band(document.querySelector('[data-lt=band]'))`);
const MONITOR = { full: see(`words('.monitor-live div[style*="font-size"]')`), lt: see(`band(hosts(true)[0]?.shadowRoot.querySelector('[data-lt=band]'))`) };
const EDITOR = { full: see(`(() => { const t = biggest(document.querySelectorAll('[data-textbox]')); return full(t?.firstElementChild, t?.parentElement.lastElementChild); })()`), lt: see(`band(biggest(hosts(false))?.shadowRoot.querySelector('[data-lt=band]'))`) };

// A pixel either way is rounding: the small copies and the 720p stream are scaled.
const near = (a, b) => JSON.stringify(a) === JSON.stringify(b) || (typeof a === 'number' && Math.abs(a - b) <= 1);
const differ = (a, b, not = []) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((k) => !not.includes(k) && !near(a?.[k], b?.[k])).map((k) => `${k}: ${JSON.stringify(a?.[k])} / ${JSON.stringify(b?.[k])}`);
const same = (n, a, b, not) => { const d = a && b ? differ(a, b, not) : [`nothing there: ${!!a} ${!!b}`]; ok(n, !d.length, d.join('  ')); };
const changed = (n, a, b, keys) => { const d = differ(a, b).map((x) => x.split(':')[0]); ok(n, keys.every((k) => d.includes(k)) , `${d.join(' ')}`); };

const D = { fontFamily: null, fontSize: null, color: null, bold: false, italic: false, underline: false, strikethrough: false, uppercase: false, align: 'center', verticalAlign: 'center', lineSpacing: null, letterSpacing: null, textShadow: null, textStroke: null, textBox: null, boxFill: null, ltBar: null, lt: null, accent: null, listStyle: null, bulletSpacing: null, paragraphSpacing: null };
const WORDS = 'Morning comes with mercy new\nEvery promise standing true';
const OLD = { ...D, fontFamily: 'Oswald', fontSize: 88, color: '#ffd27a', uppercase: true, align: 'left', listStyle: 'disc', ltBar: { color: '#102a43', opacity: 0.9, solid: true } };
let cue = await start(), chrome, prof;
process.once('SIGTERM', () => { chrome?.kill(); cue.child.kill(); process.exit(1); });
try {
  // Everything that has to be there when Cue opens. Made-up words.
  const made = await cue.do(`const c = window.cue, T = await c.themes.list(), theme = (n) => T.find((t) => t.name === n).id, W = ${JSON.stringify(WORDS)}, D = ${JSON.stringify(D)}, OLD = ${JSON.stringify(OLD)};
    const song = async (title, style) => { const r = await c.songs.create({ title, copyright: '© Made Up Music', sections: [W, W.split('\\n').reverse().join('\\n')].map((content) => ({ type: 'verse', content, style_json: style && JSON.stringify(style) })) }); return r?.id ?? r; };
    const songs = [await song('Plain'), await song('One bold word', { ...D, runs: [{ start: 0, end: 7, bold: true }] }), await song('Old look', OLD)];
    const a = await c.services.create({ title: 'Songs', date: '2026-12-27', theme_id: theme('Reverence') });
    const items = await c.services.addItems(a, songs.map((ref_id) => ({ item_type: 'song', ref_id })));
    const b = await c.services.create({ title: 'Verses', date: '2026-12-28', theme_id: null });
    const passage = { reference: 'Made Up 1:1', bookName: 'Made Up', versionAbbrev: 'TEST', versesPerSlide: 1, verses: [{ chapter: 1, verse: 1, text: 'In the morning the light came over the hill and every window in the town was gold.' }] };
    const [verse] = await c.services.addItems(b, [{ item_type: 'scripture', content: JSON.stringify(passage) }]);
    await c.settings.set('scripture_style_json', null); await c.settings.set('scripture_ref_style_json', null); await c.settings.set('lowerthird_font_scale', 100);
    await c.remote.setConfig({ enabled: true, outputEnabled: true, port: ${PORT + 6} });
    return { a, b, items, verse, songs, parchment: theme('Parchment'), reverence: theme('Reverence') };`);
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await cue.stop(); cue = await start({ fresh: false }); await wait(1500);
  const errors = []; cue.op.on['Runtime.exceptionThrown'] = (p) => errors.push(p.exceptionDetails.exception?.description?.slice(0, 200)); await cue.op.send('Runtime.enable');
  const list = await Promise.all((await targets()).filter((t) => /(fullscreen|lowerthird)\.html/.test(t.url)).map(async (t) => [t.url, await Page.open(t.webSocketDebuggerUrl)]));
  const FS = list.find(([u]) => u.includes('fullscreen'))[1], LT = list.find(([u]) => u.includes('lowerthird'))[1];
  const shot = async (p, n) => fs.writeFileSync(`${OUT}/${n}.png`, Buffer.from((await p.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
  const op = (e) => cue.op.eval(e);
  const until = async (read, good, ms = 2500) => { const t = Date.now(); let v = await read(); while (!good(v) && Date.now() - t < ms) { await wait(100); v = await read(); } return v; };
  const steady = async (read) => { let was = await read(); for (let i = 0; i < 20; i++) { await wait(200); const v = await read(); if (v && JSON.stringify(v) === JSON.stringify(was)) return v; was = v; } return was; };
  const rundown = (id) => cue.do(`const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '${id}')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${id}'); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(900);`);
  const view = (n) => cue.do(`document.querySelector('[title^="View ${n}"]').click(); await wait(250);`);
  // Puts an item on, checks the operator's monitors against both windows, and gives back what each window shows.
  const go = async (id, name) => {
    await cue.do(`for (let i = 0; i < 50 && !document.querySelector('[data-item-id="${id}"]'); i++) await wait(100); document.querySelector('[data-item-id="${id}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(700);`);
    const f = await steady(() => FS.eval(WINDOW)), l = await steady(() => LT.eval(BAND));
    await view('fullscreen'); const m = await until(() => op(MONITOR.full), (v) => v && !differ(f, v).length); await view('lowerthird'); const n = await until(() => op(MONITOR.lt), (v) => v && !differ(l, v).length);
    same(`${name}: full screen and its monitor`, f, m); same(`${name}: lower third and its monitor`, l, n);
    return { f, l };
  };
  const press = (title, ms = 250) => cue.do(`const b = [...document.querySelectorAll('button[title=${JSON.stringify(title)}]')].at(-1); if (!b) throw new Error('no button: ' + ${JSON.stringify(title)}); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); b.click(); await wait(${ms});`);
  const named = (label, ms = 300) => cue.do(`const b = [...document.querySelectorAll('button')].filter((x) => x.innerText.trim() === ${JSON.stringify(label)} || x.innerText.trim().startsWith(${JSON.stringify(label + '\n')})).at(-1); if (!b) throw new Error('no button: ' + ${JSON.stringify(label)}); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); b.click(); await wait(${ms});`);
  const font = (v) => cue.do(`const s = [...document.querySelectorAll('select[title="Font"]')].at(-1); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(v)}); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(300);`);
  const edit = (id) => cue.do(`document.querySelector('[data-item-id="${id}"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 250 })); await wait(300); [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.innerText.trim().endsWith('Edit')).click(); await wait(1500);`);
  const previews = async (name, s) => { await named('Full screen'); same(`${name}: the editor's full screen`, s.f, await until(() => op(EDITOR.full), (v) => v && !differ(s.f, v).length)); await named('Lower third'); same(`${name}: the editor's lower third`, s.l, await until(() => op(EDITOR.lt), (v) => v && !differ(s.l, v).length)); };
  const [plain, bold, old] = made.items;

  await rundown(made.a);
  // The theme on its own, then the two kinds of song an older Cue left behind.
  const theme = await go(plain, 'theme'); ok('the theme is on both', /Marcellus/.test(theme.f.fontFamily) && /Marcellus/.test(theme.l.fontFamily) && theme.l.fontSize === '58px' && theme.l.bar.includes('gradient'), `${theme.f.fontSize} ${theme.l.fontSize}`);
  const word = await go(bold, 'one bold word'); same('one bold word keeps the theme, full screen', theme.f, word.f, ['bold', 'rows']); same('and on the lower third', theme.l, word.l, ['bold']); ok('the word is bold on both', word.f.bold === 'Morning' && word.l.bold === 'Morning', `${word.f.bold} ${word.l.bold}`);
  const was = await go(old, 'old look'); ok('an old look comes out as it was', [was.f, was.l].every((s) => /Oswald/.test(s.fontFamily) && s.color === 'rgb(255, 210, 122)' && s.textTransform === 'uppercase' && s.textAlign === 'left') && was.l.fontSize === '88px' && !was.l.list && was.l.bar.includes('none'), `${was.l.fontSize} list ${was.l.list}`);

  // Only the lower third changes.
  await go(plain, 'before the change'); await edit(plain); await previews('untouched', theme); await shot(cue.op, 'styles-editor-before');
  await font('Oswald'); await press('Align left'); await press('All caps'); await press('Bulleted list'); const lt = await steady(() => op(EDITOR.lt)); await shot(cue.op, 'styles-editor-lt'); await named('Full screen'); const fe = await until(() => op(EDITOR.full), (v) => v && !differ(theme.f, v).length); same('the editor leaves the full screen alone', theme.f, fe);
  await named('Save song', 1500); const one = await go(plain, 'own lower third'); same('the full screen is exactly as it was', theme.f, one.f); same('the lower third is what the editor showed', lt, one.l); changed('and it has the changes', theme.l, one.l, ['fontFamily', 'textAlign', 'textTransform', 'list']);
  const stored = async () => cue.do(`return (await window.cue.songs.get(${made.songs[0]})).sections.map((s) => s.style_json);`); let kept = await stored(); ok('only the changes are stored, on every section', kept.every((s) => s === kept[0]) && Object.keys(JSON.parse(kept[0])).sort().join() === 'follow,lt', kept[0]);

  // Only the full screen changes.
  await edit(plain); await named('Full screen'); await press('Italic'); await press('Align right'); await named('Save song', 1500); const two = await go(plain, 'own full screen too'); same('the lower third is exactly as it was', one.l, two.l); changed('the full screen has the changes', one.f, two.f, ['fontStyle', 'textAlign']);
  await shot(FS, 'styles-full'); await shot(LT, 'styles-lower'); await edit(plain); await previews('both changed', two); await shot(cue.op, 'styles-editor'); await named('Cancel');

  // Another theme: whatever wasn't changed follows it.
  await cue.do(`await window.cue.services.setServiceTheme(${made.a}, ${made.parchment});`); await rundown(made.b); await rundown(made.a); const three = await go(plain, 'another theme'); ok('the rest follows another theme', /Garamond/.test(three.f.fontFamily) && three.f.fontStyle === 'italic' && three.f.color === 'rgb(42, 33, 24)' && /Oswald/.test(three.l.fontFamily) && three.l.color === 'rgb(42, 33, 24)' && three.l.fontSize === '62px', `${three.f.fontFamily} ${three.l.fontFamily} ${three.l.color} ${three.l.fontSize}`);
  const still = await go(old, 'old look, another theme'); same('the old look ignores it, full screen', was.f, still.f); same('and on the lower third', was.l, still.l);
  await cue.do(`await window.cue.services.setServiceTheme(${made.a}, ${made.reverence});`); await rundown(made.b); await rundown(made.a);

  // The Lower Third size in Settings.
  await cue.do(`await window.cue.output.lowerthird.setFontScale(60);`); await wait(400); const small = await go(plain, 'Settings at 60%'); ok('Settings makes the lower third smaller', parseFloat(small.l.fontSize) === 58 * 0.6, small.l.fontSize); same('and leaves the full screen', two.f, small.f); await edit(plain); await previews('Settings at 60%', small); await named('Cancel');

  // The stream's lyric band, and the Remote Output page.
  await cue.do(`await window.cue.output.stream.setStudio({ layout: { feed: { visible: false }, program: { visible: false, x: 0, y: 0, w: 100, h: 100 }, front: 'program', lyricsOverFeed: true } }); await window.cue.output.stream.setConfig({ width: 1280, height: 720 }); await window.cue.output.stream.open(); await wait(1500);`);
  let stream; for (const t of await targets()) if (t.url.includes('fullscreen') ) { const p = await Page.open(t.webSocketDebuggerUrl); if (await p.eval(`!!document.getElementById('cue-stream-lt')`)) stream = p; else p.close(); }
  await go(plain, 'streaming at 720p'); same('the stream’s full screen words', two.f, stream && await until(() => stream.eval(WINDOW), (v) => v && !differ(two.f, v).length)); same('the stream’s lower third', small.l, stream && await until(() => stream.eval(BAND), (v) => v && !differ(small.l, v).length)); await cue.do(`await window.cue.output.stream.close();`);
  const conf = await cue.do(`return window.cue.remote.getConfig();`); prof = fs.mkdtempSync(path.join(OUT, 'chrome-'));
  chrome = spawn(process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT + 7}`, `--user-data-dir=${prof}`, '--window-size=1280,800', '--disable-features=MacAppCodeSignClone', '--disable-audio-output', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  let v; for (let i = 0; i < 60 && !v; i++) { await wait(250); try { v = (await (await fetch(`http://127.0.0.1:${PORT + 7}/json`)).json()).find((x) => x.type === 'page'); } catch {} }
  const web = await Page.open(v.webSocketDebuggerUrl); await web.send('Page.navigate', { url: `http://127.0.0.1:${conf.port}/output?vt=${conf.viewToken}` }); await wait(1500); await web.eval(`document.getElementById('cue-gate-btn').click()`); same('the Remote Output page', two.f, await until(() => web.eval(WINDOW), (x) => x && !differ(two.f, x).length));
  const browser = await Page.open((await (await fetch(`http://127.0.0.1:${PORT + 7}/json/version`)).json()).webSocketDebuggerUrl); browser.send('Browser.close');
  await cue.do(`await window.cue.output.lowerthird.setFontScale(100);`);

  // Back to the theme, one screen at a time.
  await edit(plain); await named('Lower third'); await named('Reset to theme'); await named('Save song', 1500); const back = await go(plain, 'lower third reset'); same('the lower third is the theme’s again', theme.l, back.l); same('the full screen keeps its own', two.f, back.f);
  await edit(plain); await named('Full screen'); await named('Reset to theme'); await named('Save song', 1500); const clean = await go(plain, 'both reset'); same('the full screen is the theme’s again', theme.f, clean.f); await edit(plain); await named('Lower third'); await cue.do(`document.querySelector('[role="switch"][aria-label="Match full screen"]').click(); await wait(300);`); await named('Save song', 1500); kept = await stored(); ok('nothing is left in the song', kept.every((s) => s === null), kept.join());

  // Verses, and their reference line, with no theme on the rundown.
  await rundown(made.b); const verse = await go(made.verse, 'verse');
  const looks = () => cue.do(`[...document.querySelectorAll('button.tab')].find((x) => x.textContent.trim().startsWith('Scripture')).click(); await wait(600); document.querySelector('[title="Scripture appearance"]').click(); await wait(1200);`);
  await looks(); await named('Lower third'); await press('Align left'); await named('Reference'); await press('Italic'); await press('Align centre'); await shot(cue.op, 'styles-verse'); await named('Save appearance', 1200);
  const ref = await go(made.verse, 'verse, own lower third'); same('the full screen verse is as it was', verse.f, ref.f); changed('the lower third has its own', verse.l, ref.l, ['textAlign', 'foot']); ok('and its own reference line', ref.l.foot.fontStyle === 'italic' && ref.l.foot.textAlign === 'center' && verse.l.foot.textAlign === 'right', `${ref.l.foot.fontStyle} ${ref.l.foot.textAlign}`);
  await looks(); await named('Full screen'); await named('Reference'); await press('All caps'); await press('Bold'); await named('Save appearance', 1200); const cap = await go(made.verse, 'verse, own full screen reference'); same('the lower third is as it was', ref.l, cap.l); ok('nothing went wrong in the window', !errors.length, errors.join(' | '));
  await shot(FS, 'styles-verse-full'); await shot(LT, 'styles-verse-lower');
} catch (e) { bad++; console.log('FAILED', e.stack); try { fs.writeFileSync(`${OUT}/styles-stopped.png`, Buffer.from((await cue.op.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } catch {} }
finally { await cue.stop(); if (chrome && chrome.exitCode == null) { await wait(1500); if (chrome.exitCode == null) chrome.kill(); } if (prof) fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5 }); }
console.log(bad ? `${bad} failed` : 'each screen has its own look, and every preview agrees'); process.exit(bad ? 1 : 0);
