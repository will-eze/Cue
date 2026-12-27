// No letter is cut at the edge of its text box: slanted ones, outlines and shadows, on every screen and in every preview.
// Each is photographed as it is, then with nothing clipped, and the two must be the same. Words too long for a fixed box
// must still be cut. Same setup as text-check.mjs:  CUE_BENCH=~/cue-check node clip-check.mjs [--keep: save the pictures]
import fs from 'node:fs';
import { Page, start, targets, wait } from './run.mjs';
import { screen } from './situations.mjs';
const OUT = `${process.env.CUE_BENCH}/clip`, keep = process.argv.includes('--keep'); if (keep) fs.mkdirSync(OUT, { recursive: true });
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
// Everything that clips the words, up to the edge of the screen or of the preview, opened (or put back).
const CLIP = `window.__open = (on) => { if (!on) { for (const e of window.__was || []) e.removeAttribute('data-open'); window.__was = null; return 0; }
  window.__was = []; const all = (r) => [...r.querySelectorAll('*')].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]);
  for (const e of all(document)) { if (![...e.childNodes].some((n) => n.nodeType === 3 && /Fjord|jiffy/i.test(n.data)) || e.closest('[contenteditable], button, input, textarea')) continue;
    for (let p = e; p; p = p.parentElement || p.getRootNode().host) { const c = getComputedStyle(p); if (p === document.body || c.aspectRatio !== 'auto' || c.transform !== 'none' || p.dataset?.lt === 'band' || p.id === 'frame') break;
      if (/hidden|clip/.test(c.overflow) && p.offsetWidth && !(c.position === 'absolute' && c.inset === '0px')) { const r = p.getRootNode(); if (!r.querySelector('style[data-opens]')) { const st = document.createElement('style'); st.dataset.opens = ''; st.textContent = '[data-open] { overflow: visible !important; }'; (r.head || r).append(st); } window.__was.push(p); p.dataset.open = ''; } } }
  return window.__was.length; }`;
const WORDS = 'Fjord of joy\nWhat a jiffy, wolf', outline = { enabled: true, color: '#ff3030', width: 12 }, shadow = { enabled: true, color: '#30a0ff', blur: 0, x: 26, y: 26 };
const box = { x: 20, y: 30, w: 32, h: 26 }, panel = { enabled: true, color: '#224466', opacity: 1, radius: 0, pad: 0 };
const CASES = {
  'italic right': { italic: true, align: 'right' }, 'italic left': { italic: true, align: 'left', fontFamily: 'Playfair Display' }, 'upright right': { align: 'right', bold: true },
  'wide outline left': { align: 'left', textStroke: outline }, 'hard shadow right': { align: 'right', textShadow: shadow },
  'a dragged box': { italic: true, align: 'right', textBox: box, textShadow: shadow }, 'a filled box': { italic: true, align: 'right', textBox: box, boxFill: panel, textStroke: outline },
  'tall and deep at the top': { align: 'left', verticalAlign: 'top', lineSpacing: 0.8, uppercase: true, textBox: { x: 10, y: 20, w: 80, h: 30 }, textStroke: outline }, 'deep letters at the bottom': { align: 'left', italic: true, verticalAlign: 'bottom', lineSpacing: 0.8, textBox: { x: 10, y: 50, w: 80, h: 30 } },
};
const cue = await start(); process.once('SIGTERM', () => { cue.child.kill(); process.exit(1); });
try {
  const made = await cue.do(`const c = window.cue, cases = ${JSON.stringify(CASES)}, words = ${JSON.stringify(WORDS)}, items = {};
    const base = { fontFamily: 'Montserrat', color: '#ffffff', fontSize: 72, lt: { fontSize: 72 } }, s = await c.services.create({ title: 'Edges', date: '2026-12-27', theme_id: null });
    for (const [n, style] of Object.entries(cases)) { const r = await c.songs.create({ title: n, sections: [{ type: 'verse', content: words, style_json: JSON.stringify({ ...base, ...style }) }] }); const [i] = await c.services.addItems(s, [{ item_type: 'song', ref_id: r?.id ?? r }]); items[n] = i; }
    const slide = (style, text, b) => ({ label: null, elements: [{ id: 't', type: 'text', x: 20, y: 30, w: 45, h: 30, z: 1, ...b, text, style: { fontFamily: 'Montserrat', color: '#ffffff', fontSize: 90, ...style } }] });
    const deck = async (n, ...a) => { const p = await c.presentations.create({ title: n, slides: [slide(...a)] }); const [i] = await c.services.addItems(s, [{ item_type: 'presentation', ref_id: p?.id ?? p }]); items[n] = i; };
    await deck('a slide', { italic: true, align: 'right', textShadow: ${JSON.stringify(shadow)} }, words); await deck('too long', { align: 'left' }, Array(6).fill(words).join('\\n'), { h: 20 });
    await c.settings.set('output_transitions', { slide: { type: 'none' }, logo: { type: 'none' }, clear: { type: 'none' } }); return { s, items };`);
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await screen(cue, 3, 'stage'); await cue.op.eval('location.reload()'); await wait(3500);
  const outs = await Promise.all((await targets()).filter((t) => /(fullscreen|lowerthird|stage)\.html/.test(t.url)).map(async (t) => [t.url.match(/(\w+)\.html/)[1], await Page.open(t.webSocketDebuggerUrl)]));
  const pages = [...outs, ['operator', cue.op]]; for (const [, p] of pages) await p.eval(CLIP);
  const picture = async (p) => (await p.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).result.data;
  // How many pixels differ by more than a rounding.
  const apart = (a, b) => (a === b ? 0 : cue.op.eval(`(async () => { const read = async (d) => { const m = await createImageBitmap(new Blob([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(m.width, m.height).getContext('2d'); c.drawImage(m, 0, 0); return c.getImageData(0, 0, m.width, m.height).data; }; const [a, b] = [await read('${a}'), await read('${b}')]; let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8 || Math.abs(a[i + 2] - b[i + 2]) > 8) n++; return n; })()`));
  // A clock may tick between the two pictures: three tries.
  const cut = async (p, name) => { let r; for (let i = 0; i < 3 && (!i || r.n); i++) r = await once(p, name); return r; };
  const once = async (p, name) => { const as = await picture(p), boxes = await p.eval('__open(true)'); await wait(80); const open = await picture(p); await p.eval('__open(false)'); await wait(50); if (keep) for (const [k, v] of [['', as], ['-open', open]]) fs.writeFileSync(`${OUT}/${name.replace(/\W+/g, '-')}${k}.png`, Buffer.from(v, 'base64')); return { n: await apart(as, open), boxes }; };
  await cue.do(`const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === '${made.s}')); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '${made.s}'); s.dispatchEvent(new Event('change', { bubbles: true })); await wait(900);`);
  const item = (n) => `document.querySelector('[data-item-id="${made.items[n]}"]')`;
  for (const n of Object.keys(made.items)) {
    await cue.do(`${item(n)}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(900);`);
    for (const [where, p] of pages) {
      const { n: px, boxes } = await cut(p, `${n} ${where}`);
      if (n === 'too long' && where !== 'stage' && where !== 'lowerthird') ok(`${where}: words too long for their box are kept in it`, px > 200, `${px} pixels`);
      else if (n !== 'too long') ok(`${where}: ${n}`, px === 0, `${px ? `${px} pixels cut` : ''}${boxes ? '' : ' nothing clips'}`);
    }
  }
  // The editors' own previews.
  const editor = async (n, name) => { await cue.do(`${item(n)}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 250 })); await wait(250); [...document.querySelectorAll('[role="menuitem"]')].find((b) => b.innerText.trim().match(/Edit( Presentation)?$/)).click(); await wait(1500);`); const { n: px } = await cut(cue.op, name); ok(name, px === 0, px ? `${px} pixels cut` : ''); };
  const press = (t) => cue.do(`const b = [...document.querySelectorAll('button')].filter((x) => x.innerText.trim() === '${t}').at(-1); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); b.click(); await wait(500);`);
  await editor('a dragged box', 'song editor, full screen'); await press('Lower third'); { const { n: px } = await cut(cue.op, 'song editor, lower third'); ok('song editor, lower third', px === 0, px ? `${px} pixels cut` : ''); } await press('Cancel');
  await editor('a slide', 'presentation editor'); await press('Cancel');
} catch (e) { bad++; console.log('FAILED', e.stack); } finally { await cue.stop(); }
console.log(bad ? `${bad} failed` : 'every letter is whole'); process.exit(bad ? 1 : 0);
