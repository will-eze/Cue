// Motion backgrounds in the real app: choose, change, save, use behind a song on two screens. CUE_BENCH=~/cue-check node motion-check.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { start, wait, measure } from './run.mjs';
import { live, screen, tab } from './situations.mjs';
const sharp = createRequire(import.meta.url)('sharp'); let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
let cue = await start(); const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from(s.result.data, 'base64')); };
const pages = async (match) => Promise.all((await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).filter((x) => x.type === 'page' && x.url.includes(match)).map(async (t) => {
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0; const errors = [];
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value).join(' ')); }); await send('Runtime.enable');
  return { errors, eval: async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value, shot: async () => Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })).data, 'base64') };
}));
const px = (b) => sharp(b).resize(96, 54, { fit: 'fill' }).removeAlpha().raw().toBuffer(), diff = (p, q) => p.reduce((t, v, i) => t + Math.abs(v - q[i]), 0) / p.length, mean = (p) => p.reduce((t, v) => t + v, 0) / p.length;
try {
  const button = (re) => `[...document.querySelectorAll('button')].find((b) => ${re}.test(b.textContent.trim()))`, openIt = async () => cue.do(`${button('/Motion$/')}.click(); await wait(900);`);
  await cue.do(`window.setIt = (e, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    window.key = (e, key, more) => e.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
    window.give = (label, file) => { const i = document.querySelector('input[aria-label="' + label + '"]'), d = new DataTransfer(); d.items.add(file); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); };`);
  const number = (id) => cue.do(`return document.querySelector('button[data-motion-number="${id}"]').textContent;`);
  await tab(cue, 'Media'); await openIt(); await wait(900);
  const looks = await cue.do(`return [window.CueMotion.LOOKS.length, document.querySelectorAll('[data-motion-look]').length];`); ok('every background in the chooser', looks[0] === looks[1], looks[1]); await shot('motion-gallery');
  ok('by kind', await cue.do(`document.querySelector('[data-motion-group="Church"]').click(); await wait(200); const n = document.querySelectorAll('[data-motion-look]').length; document.querySelector('[data-motion-group="All"]').click(); await wait(100); return n > 0 && n < ${looks[0]};`));
  await cue.do(`document.querySelector('[data-motion-look="neon-cross"]').click(); await wait(1200);`); await shot('motion-editor');
  await cue.do(`document.querySelectorAll('details[data-fold]:not([open]) > summary').forEach((s) => s.click()); await wait(300);`); ok('folds open, and stay open', await cue.do(`return [...document.querySelectorAll('details[data-fold]')].every((d) => d.open);`)); await shot('motion-editor-open');
  // The numbers: type one, drag across it, step it with the arrows, cancel, reset.
  await cue.do(`document.querySelector('button[data-motion-number="scale"]').focus(); key(document.activeElement, 'Enter'); await wait(80); setIt(document.querySelector('input[data-motion-number="scale"]'), '142,5'); await wait(50); key(document.querySelector('input[data-motion-number="scale"]'), 'Enter'); await wait(150);`);
  ok('type a number', await number('scale') === '142.5%', await number('scale'));
  await cue.do(`const b = document.querySelector('button[data-motion-number="scale"]'); b.setPointerCapture = () => {}; const at = (t, x) => b.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: x, pointerId: 1 })); at('pointerdown', 100); at('pointermove', 60); at('pointermove', 40); at('pointerup', 40); await wait(150);`);
  const dragged = parseFloat(await number('scale')); ok('drag across a number', dragged < 142, dragged);
  await cue.do(`key(document.querySelector('button[data-motion-number="scale"]'), 'ArrowUp', { shiftKey: true }); await wait(100);`); ok('arrow keys', Math.abs(parseFloat(await number('scale')) - dragged - 10) < 0.11, await number('scale'));
  const kept = await number('scale'); await cue.do(`key(document.querySelector('button[data-motion-number="scale"]'), 'Enter'); await wait(80); const i = document.querySelector('input[data-motion-number="scale"]'); setIt(i, '7'); await wait(50); key(i, 'Escape'); await wait(150);`);
  ok('Esc keeps the old number, and the window', await number('scale') === kept && await cue.do(`return !document.querySelector('[role=alertdialog]');`), await number('scale'));
  await cue.do(`await wait(700); document.querySelector('[aria-label="Reset Size"], [aria-label="Reset Scale"]').click(); await wait(100);`); ok('reset', await number('scale') === '100%', await number('scale'));
  // Undo everything, then build: a second layer, a filter, hide, move, remove.
  await cue.do(`key(document.body, 'z', { metaKey: true }); await wait(150);`); ok('undo', await number('scale') === kept, await number('scale')); await cue.do(`key(document.body, 'z', { metaKey: true, shiftKey: true }); await wait(100);`); ok('redo', await number('scale') === '100%');
  const layers = () => cue.do(`return [...document.querySelectorAll('[data-motion-layer]')].map((e) => e.dataset.motionLayer).join();`), was = await layers();
  await cue.do(`document.querySelector('[data-motion-open="Add a layer"]').click(); await wait(900);`); await shot('motion-add-layer');
  await cue.do(`document.querySelector('[data-motion-group="Fire and particles"]').click(); await wait(300); document.querySelector('[data-motion-add="embers"]').click(); await wait(400);`); ok('add a layer', await layers() === `${was},embers`, await layers());
  await cue.do(`document.querySelector('[aria-label="Move back"]').click(); await wait(200);`); ok('move it', (await layers()).split(',').at(-2) === 'embers', await layers());
  await cue.do(`document.querySelector('[data-motion-eye]').click(); await wait(100); document.querySelector('[data-motion-eye]').click(); document.querySelector('[data-motion-tint="1"]').click(); await wait(100); setIt(document.querySelector('[data-motion-choice="Blend"]'), 'screen'); await wait(200);
    document.querySelector('[data-motion-open="Add a filter"]').click(); await wait(900);`); await shot('motion-add-filter'); await cue.do(`document.querySelector('[data-motion-add="ribbed"]').click(); await wait(500);`); await shot('motion-filter');
  ok('add a filter', await cue.do(`return !!document.querySelector('[data-motion-filter="ribbed"]');`));
  // The same controls on a right-click of a picture in the strip, with a real mouse. Esc shuts the menu, not the editor.
  const right = async (css) => { const [x, y] = await cue.do(`const r = [...document.querySelectorAll('${css}')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2, r.y + 20];`); for (const type of ['mousePressed', 'mouseReleased']) await cue.op.send('Input.dispatchMouseEvent', { type, x, y, button: 'right', clickCount: 1 }); await wait(250); return cue.do(`return [...document.querySelectorAll('[role=menu] button')].map((b) => b.textContent + (b.disabled ? ' (off)' : '')).join();`); };
  const choose = (word) => cue.do(`[...document.querySelectorAll('[role=menu] button')].find((b) => b.textContent === '${word}').click(); await wait(300);`), ribbed = '[data-motion-filter="ribbed"]', count = () => cue.do(`return document.querySelectorAll('${ribbed}').length;`), dim = () => cue.do(`return !!document.querySelector('${ribbed} .opacity-30');`);
  const offered = await right('[data-motion-layer]'); ok('right-click a layer', /^Hide,Move back,Bring forward \(off\),Duplicate,Remove$/.test(offered), offered); await shot('motion-right-click');
  for (const type of ['keyDown', 'keyUp']) await cue.op.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wait(300);
  ok('Esc shuts only the menu', await cue.do(`return !document.querySelector('[role=menu]') && !!document.querySelector('${ribbed}') && !document.querySelector('[role=alertdialog]');`));
  await right(ribbed); await choose('Duplicate'); const two = await count(); await right(ribbed); await choose('Remove'); ok('duplicate and remove', two === 2 && await count() === 1, `${two} then ${await count()}`);
  await right(ribbed); await choose('Hide'); const hidden = await dim(); await right(ribbed); await choose('Show'); ok('hide and show', hidden && !await dim());
  // Too bright for words, and the way out of it.
  await cue.do(`document.querySelector('[data-motion-remove]').click(); await wait(100); document.querySelector('[data-motion-part="finish"]').click(); await wait(150); setIt(document.querySelector('[data-motion-slider="bright"]'), 100); setIt(document.querySelector('[data-motion-slider="glow"]'), 100); await wait(50); document.querySelector('[data-motion-part="colour"]').click(); await wait(100); document.querySelector('[data-motion-open="Add a layer"]').click(); await wait(300); document.querySelector('[data-motion-group="Sky and water"]').click(); await wait(200); document.querySelector('[data-motion-add="clouds"]').click(); await wait(200); setIt(document.querySelector('[data-motion-slider="level"]'), 200); await wait(2500);`); await shot('motion-bright');
  ok('warns when it is too bright', await cue.do(`return !!document.querySelector('[data-motion-darken]');`)); await cue.do(`document.querySelector('[data-motion-darken]')?.click(); await wait(2500);`); ok('Darken fixes it', await cue.do(`return !document.querySelector('[data-motion-darken]');`));
  await cue.do(`${button('/More like this/')}.click(); for (let i = 0; i < 100 && document.querySelectorAll('[data-motion-like]').length < 9; i++) await wait(100); await wait(400);`); ok('nine more like it', await cue.do(`return document.querySelectorAll('[data-motion-like]').length;`) === 9); await shot('motion-nine');
  await cue.do(`document.querySelector('[data-motion-like="3"]').click(); await wait(400); document.querySelector('[data-motion-part="colour"]').click(); await wait(200);
    const c = document.createElement('canvas'); c.width = c.height = 60; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 60, 60); x.fillStyle = '#d62832'; x.fillRect(5, 5, 30, 30); x.fillStyle = '#143c8c'; x.fillRect(30, 30, 25, 25); const blob = await new Promise((r) => c.toBlob(r));
    give('From a logo or photo', new File([blob], 'logo.png', { type: 'image/png' })); await wait(1000);`); await shot('motion-colour');
  ok('colours from a logo', await cue.do(`return [...document.querySelectorAll('input[type=color]')].some((i) => i.value === '#d62832');`));
  await cue.do(`${button('/Save to Media/')}.click(); await wait(1300);`);
  const made = await cue.do(`return (await window.cue.media.listAll()).filter((m) => /\\.motion$/.test(m.path)).sort((a, b) => b.id - a.id)[0];`), file = made && JSON.parse(fs.readFileSync(made.path, 'utf8'));
  ok('saved with its layers', made?.filename === 'Cross of light' && file.layers.length >= 3, JSON.stringify(file)?.length + ' characters'); await shot('motion-library');
  // Send it to someone: the save box is skipped, the file is read back.
  const sent = await cue.do(`let got = null; const real = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { got = { name: this.download, text: fetch(this.href).then((r) => r.text()) }; };
    [...document.querySelectorAll('button, [role=button], div')].filter((e) => e.textContent.trim() === ${JSON.stringify(made?.filename)}).at(-1)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 })); await wait(300);
    ${button('/^Export$/')}?.click(); await wait(500); HTMLAnchorElement.prototype.click = real; return got && { name: got.name, text: await got.text };`);
  ok('exports', sent?.name === `${made?.filename}.motion` && JSON.parse(sent.text).name === made.filename, sent?.name);
  await openIt(); await cue.do(`give('Open a file', new File(['{"hello":1}'], 'notes.motion')); await wait(400);`);
  ok('refuses another file', await cue.do(`return !!document.querySelector('[data-motion-look]') && /isn.t a motion background/.test(document.body.textContent);`));
  await cue.do(`give('Open a file', new File([${JSON.stringify(sent?.text || '')}], 'x.motion')); await wait(900);`); ok('opens one from a file', (await layers()).split(',').length === file?.layers.length && await cue.do(`return [...document.querySelectorAll('input')].some((i) => i.value === 'Cross of light');`), await layers());
  await cue.do(`setIt(document.querySelector('[data-motion-slider="opacity"]'), 33); await wait(200); document.querySelector('.kit-window [aria-label="Close"]').click(); await wait(200);`); ok('asks before losing changes', await cue.do(`return !!document.querySelector('[role=alertdialog]') && !!document.querySelector('[data-motion-layer]');`));
  await cue.do(`[...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent === 'Discard').click(); await wait(200);`); await openIt();
  // One made with the version before this, and one with words.
  await cue.do(`give('Open a file', new File([JSON.stringify({ design: 'aurora', colors: ['#050b18', '#1fa37a', '#2b7fb0'], speed: 1, scale: 1 })], 'Old one.motion')); await wait(900);`); ok('opens one from 37.9', /aurora/.test(await layers()), await layers()); await cue.do(`document.querySelector('.kit-window [aria-label="Close"]').click(); await wait(300);`); await openIt();
  await cue.do(`document.querySelector('[data-motion-look="jesus"]').click(); await wait(500); const t = document.querySelector('[data-motion-words]'); setIt(t, 'EMMANUEL, GOD WITH US'); await wait(150); setIt(document.querySelector('[data-motion-choice="Letters"]'), 'classic'); await wait(1200);`); await shot('motion-words');
  ok('your own words', await cue.do(`return document.querySelector('[data-motion-words]').value;`) === 'EMMANUEL, GOD WITH US');
  // A small laptop window: nothing may be out of reach.
  await cue.op.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 680, deviceScaleFactor: 1, mobile: false }); await wait(700); await shot('motion-small');
  const out = await cue.do(`const w = document.querySelector('.kit-window-full'); return [...w.querySelectorAll('button, input:not([type=file]), select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1) && !e.closest('.overflow-x-auto'); }).map((e) => e.title || e.textContent || e.ariaLabel);`); ok('nothing off the side of a small window', !out.length, out.join(' | ')); await cue.op.send('Emulation.clearDeviceMetricsOverride'); await wait(300);
  await cue.do(`document.querySelector('.kit-window [aria-label="Close"]').click(); await wait(200); [...document.querySelectorAll('[role=alertdialog] button')].find((b) => b.textContent === 'Discard')?.click(); const [s] = await window.cue.services.list(); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, ${made?.id});`);
  await cue.stop(); cue = await start({ fresh: false });
  await screen(cue, 1); await screen(cue, 2); await live(cue, 'song'); await wait(2500);
  const S = await pages('fullscreen.html'); ok('two screens', S.length === 2);
  const [p, q] = await Promise.all(S.map(async (s) => px(await s.shot()))); await wait(1500); const r = await px(await S[0].shot());
  ok('moving', diff(p, r) > 0.4, diff(p, r).toFixed(2)); ok('screens in step', diff(p, q) < Math.max(diff(p, r) / 2, 0.3), diff(p, q).toFixed(2)); await shot('motion-live');
  fs.writeFileSync(`${process.env.CUE_BENCH}/motion-screen.jpg`, await S[0].shot());
  const usual = mean(r); await cue.do(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));`);
  const during = []; for (let i = 0; i < 6; i++) during.push(mean(await px(await S[0].shot()))); ok('no dip to black between verses', Math.min(...during) > usual * 0.8, `${usual.toFixed(0)} then ${during.map((v) => v.toFixed(0)).join(' ')}`);
  await cue.do(`await window.cue.output.clear();`); await wait(900); ok('Clear keeps it', await S[0].eval(`!!document.querySelector('#background canvas')`)); await live(cue, 'song'); await wait(600);
  ok('no errors', S.every((s) => !s.errors.length), S.flatMap((s) => s.errors).join(' | ').slice(0, 300));
  const m = await measure(cue); console.log(`two screens: ${m.total} MB, processor ${m.cpu}% of a core  [${m.procs.filter((x) => x.mb > 20).map((x) => `${x.name} ${x.mb} MB ${x.cpu}%`).join(', ')}]`);
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'motion backgrounds work'); process.exit(bad ? 1 : 0);
