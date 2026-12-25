// Does the theme window open quickly and never stop Cue, before and after the stills of motion backgrounds are made?
// Build first: only a new build has nothing prepared. CUE_BENCH=~/cue-check node theme-open-check.mjs --dsf 2
import fs from 'node:fs';
import { start, wait } from './run.mjs';
import { screen } from './situations.mjs';
const LIB = `${process.env.CUE_BENCH}/library`, stills = () => { try { return fs.readdirSync(`${LIB}/thumbnails`).filter((f) => /^motion-.*\.jpg$/.test(f)); } catch { return []; } };
for (const f of stills()) fs.rmSync(`${LIB}/thumbnails/${f}`);
let cue = await start(), bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
// Click, then watch until every tile in view has its picture. filled: how long that took. stop: the longest Cue stood still.
const time = async (label, css, done, limit) => {
  const r = await cue.do(`const t = performance.now(); let stop = 0, last = t, shown = null, left = -1; document.querySelector(${JSON.stringify(css)}).click();
    const tiles = () => { const b = document.querySelector('.kit-window')?.getBoundingClientRect(); if (!b) return -1; return [...document.querySelectorAll('.kit-window .thumb')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom && !/background: (rgb|linear|radial|#)[^;]*;[^>]*z-index: 0/.test(x.innerHTML) | x.querySelector('img') && r.top < b.bottom && ![...x.querySelectorAll('img')].some((i) => i.complete && i.naturalWidth); }).length; };
    while (performance.now() - t < 15000) { await new Promise(requestAnimationFrame); const now = performance.now(); stop = Math.max(stop, now - last); last = now; if (shown == null && document.querySelector(${JSON.stringify(done)})) shown = now - t; left = tiles(); if (shown != null && left === 0) break; }
    return { shown: Math.round(shown ?? -1), filled: left ? 'not all: ' + left : Math.round(performance.now() - t), stop: Math.round(stop) };`);
  ok(label, r.shown >= 0 && r.shown < 300 && r.stop < 150 && r.filled <= limit, JSON.stringify(r));
};
const busy = (on) => cue.do(on ? `let go = true; window.quiet = () => { go = false; }; const spin = () => { if (!go) return; const t = performance.now(); while (performance.now() - t < 8); requestAnimationFrame(spin); }; spin();` : `window.quiet?.();`);
const live = () => cue.do(`document.querySelector('[data-item-id]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(2500);`);
const shut = () => cue.do(`document.querySelector('.kit-window [aria-label="Close"]').click(); await wait(400);`);
// The audience's screen: the longest it stood still while something was done here.
const watch = async (doing) => {
  const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.url.includes('fullscreen.html')), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  const ask = (expression) => new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data).result.result.value); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression } })); });
  await ask(`window.longest = 0; window.at ??= (() => { let last = performance.now(); const f = () => { const n = performance.now(); window.longest = Math.max(window.longest, n - last); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); return 1; })(); 1`); await wait(300); await ask('window.longest = 0'); await doing(); const r = await ask('Math.round(window.longest)'); ws.close(); return r;
};
const open = (n) => cue.do(`return [...document.querySelectorAll('[data-pick-motion]')].filter((x) => { const i = x.querySelector('img'); return i?.complete && i.naturalWidth; }).length;`);
const round = async (limit) => {
  await time('  Themes', '[data-rundown-theme]', '.kit-window [data-theme-id]', limit); await time('  Motion backgrounds', '[data-theme-tab="motion"]', '[data-pick-motion]', limit); await time('  Load more', '[data-load-more]', '[data-pick-motion]:nth-child(24)', limit); await shut();
};
try {
  await cue.do(`localStorage.setItem('cue_theme_tab', 'themes');`); await cue.do(`const T = await window.cue.themes.list(), [s] = await window.cue.services.list(); await window.cue.services.setServiceTheme(s.id, T.find((t) => t.name === 'Harbour Blue').id); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, null);`); await screen(cue, 1); await live(); const had = stills().length;
  console.log(`first run, live on a screen, ${had} stills made:`);
  let shown; const room = await watch(async () => { shown = await cue.do(`const t = performance.now(); let stop = 0, last = t; document.querySelector('[data-rundown-theme]').click(); await wait(50); document.querySelector('[data-theme-tab="motion"]').click(); while (performance.now() - t < 5000) { await new Promise(requestAnimationFrame); const n = performance.now(); stop = Math.max(stop, n - last); last = n; } return { tiles: document.querySelectorAll('[data-pick-motion]').length, stop: Math.round(stop) };`); });
  ok('the audience sees nothing of it', room < 50 && stills().length === had, `longest stop there ${room} ms`); ok('the window is open, with colours for pictures', shown.tiles === 12 && shown.stop < 150, JSON.stringify(shown));
  await cue.do(`await window.cue.output.clear();`); const all = await cue.do(`const T = await window.cue.themes.list(), n = new Set(); for (const s of [...window.CueMotion.LOOKS.map((l) => l.settings), ...T.map((t) => JSON.parse(t.style_json || '{}').bgMotion)]) if (s) n.add(JSON.stringify(window.CueMotion.normalize(s))); return n.size;`);
  const t0 = Date.now(), smooth = cue.do(`let stop = 0, last = performance.now(), go = true; window.enough = () => { go = false; }; while (go) { await new Promise(requestAnimationFrame); const n = performance.now(); stop = Math.max(stop, n - last); last = n; } return Math.round(stop);`);
  while (stills().length < all && Date.now() - t0 < 60000) await wait(250); const took = Date.now() - t0; await cue.do(`window.enough();`); const stop = await smooth;
  ok('then all of them, without stopping Cue', stills().length === all && stop < 150, `${stills().length} of ${all} in ${Math.round(took / 1000)} s, longest stop ${stop} ms, ${Math.round(stills().reduce((a, f) => a + fs.statSync(`${LIB}/thumbnails/${f}`).size, 0) / 1024)} KB`);
  ok('the open window filled in', await open() === 12, await open());
  await cue.stop(); const when = stills().map((f) => fs.statSync(`${LIB}/thumbnails/${f}`).mtimeMs).join(); fs.writeFileSync(`${LIB}/thumbnails/motion-0123456789-old.jpg`, 'x');
  cue = await start({ fresh: false }); await wait(2000); await cue.do(`localStorage.setItem('cue_theme_tab', 'themes');`); await live(); await busy(true); console.log('next start:'); await round(1000); await wait(4000);
  ok('nothing drawn again, and an old one is gone', stills().map((f) => fs.statSync(`${LIB}/thumbnails/${f}`).mtimeMs).join() === when, stills().length);
} catch (e) { bad++; console.log('FAILED', e.message); } finally { await cue.stop(); }
process.exit(bad ? 1 : 0);
