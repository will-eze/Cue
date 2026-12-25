// Changing the live item's theme never shows its words unstyled, on the screen or the Live monitor. CUE_BENCH=~/cue-check node theme-flash-check.mjs
import { start, wait } from './run.mjs'; import { live, screen, tab, useTheme } from './situations.mjs';
const cue = await start(); let bad = 0;
const page = async (match) => { const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(match)); const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0; return async (expression) => { const i = ++id; ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); return new Promise((r) => { const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result.result.value); } }; ws.addEventListener('message', h); }); }; };
try {
  await screen(cue, 1); await live(cue, 'song'); await tab(cue, 'Themes'); await wait(1500);
  const out = await page('fullscreen.html'), op = await page('main_window/index.html');
  const watch = (find) => `window.__fonts = []; (function f() { const e = ${find}; const v = e && getComputedStyle(e).fontFamily.split(',')[0]; if (v && v !== window.__fonts.at(-1)) window.__fonts.push(v); requestAnimationFrame(f); })(); 1`;
  await out(watch(`document.getElementById('text')`)); await op(watch(`[...document.querySelectorAll('.monitor-live div[style*="font-size"]')].find((e) => /Praise/.test(e.textContent))`));
  for (const n of [2, 5, 8, 14, 17, 21]) { await cue.do(useTheme(n)); await wait(1400); }
  for (const [name, p] of [['screen', out], ['Live monitor', op]]) { const seen = JSON.parse(await p('JSON.stringify(window.__fonts)')); const flash = seen.some((f, i) => /^Inter$/.test(f) && i > 0); if (flash || seen.length < 3) bad++; console.log(flash ? 'FAILED' : 'ok    ', name, seen.join(' > ')); }
} finally { await cue.stop(); } process.exit(bad ? 1 : 0);
