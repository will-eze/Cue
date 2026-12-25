// Text size in the real app: the screen and the operator's Live monitor must agree on every theme, in all three
// ways of sizing. Same setup as stage-check.mjs:  CUE_BENCH=~/cue-check node text-check.mjs
import fs from 'node:fs';
import { start, wait } from './run.mjs';
import { live, screen, tab, useTheme } from './situations.mjs';
const LINES = `(el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), rows = []; let last = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const k = g.getBoundingClientRect(); if (last === null || k.top > last + k.height * 0.4) { rows.push(m[0]); last = k.top; } }
  return getComputedStyle(el).fontFamily + ' ' + el.style.fontSize + ' ' + rows.join('/'); }`;
const READ_OP = `(${LINES})([...document.querySelectorAll('.monitor-live div[style*="font-size"]')].find((e) => /Praise/i.test(e.textContent) && !e.querySelector('div[style*="font-size"]')))`;
const cue = await start(); let bad = 0;
const page = async (match) => {
  const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(match));
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); let id = 0;
  const send = (method, params) => new Promise((r) => { const i = ++id; const h = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ws.removeEventListener('message', h); r(d.result); } }; ws.addEventListener('message', h); ws.send(JSON.stringify({ id: i, method, params })); });
  return { eval: async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description); return r.result.value; },
    shot: async (n) => fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')) };
};
try {
  await screen(cue, 1); await live(cue, 'song'); await wait(1500);
  const out = await page('fullscreen.html'), op = await page('main_window/index.html');
  await tab(cue, 'Themes'); await wait(800);
  for (let i = 0; i < 4; i++) await cue.do(`document.querySelector('[data-load-more]')?.click(); await wait(150);`); // enough themes to go through
  const names = await op.eval(`[...document.querySelectorAll('[data-theme-id]')].length`);
  for (const fit of ['auto', 'max', 'shrink']) {
    await cue.do(`await window.cue.output.setTextFit('${fit}')`);
    for (let i = 1; i <= (fit === 'auto' ? 8 : 3); i++) {
      await cue.do(`${useTheme(i * 5)}`); await wait(1300);
      const a = await out.eval(`(${LINES})(document.getElementById('text'))`);
      const b = await op.eval(READ_OP);
      if (a !== b) { const t = Date.now(); let now = b; while (now !== a && Date.now() - t < 6000) { await wait(50); now = await op.eval(READ_OP); } console.log(`   operator caught up after ${now === a ? Date.now() - t : 'NEVER'} ms more`); if (now === a) { console.log('late  ', fit, a); continue; } }
      if (a !== b) bad++; console.log(a === b ? 'same  ' : 'DIFFER', fit, a, a === b ? '' : ' | operator ' + b);
    }
  }
  // A theme whose photo is still downloading would arrive half way: finish on one with nothing to fetch.
  await cue.do(`await window.cue.output.setTextFit('auto'); ${useTheme(0)}`); await wait(6000); const font = () => out.eval(`getComputedStyle(document.getElementById('text')).fontFamily`), before = await font();
  // Content Size moves auto and shrink, on the screen and in the monitor, and leaves max alone.
  const px = async () => { const a = await out.eval(`parseFloat(document.getElementById('text').style.fontSize)`), b = parseFloat((await op.eval(READ_OP)).match(/ ([\d.]+)px/)[1]); return a === b ? a : `${a} against ${b}`; };
  const alt = (code) => cue.do(`document.activeElement?.blur(); document.dispatchEvent(new KeyboardEvent('keydown', { key: code, code: '${code}', altKey: true, bubbles: true, cancelable: true })); await wait(700);`.replace('key: code', `key: '${code === 'Minus' ? '-' : '0'}'`));
  for (const fit of ['auto', 'shrink', 'max']) { await cue.do(`await window.cue.output.setTextFit('${fit}')`); await wait(600); const was = await px(); for (let i = 0; i < 4; i++) await alt('Minus'); const less = await px(); await alt('Digit0'); const back = await px();
    const good = typeof was === 'number' && (fit === 'max' ? less === was : less < was) && back === was; if (!good) bad++; console.log(good ? 'same  ' : 'FAILED', `Content Size in ${fit}: ${was}, ${less}, back to ${back}`); }
  if (await font() !== before) { bad++; console.log('FAILED the theme changed meanwhile', before, await font()); }
  await cue.do(`await window.cue.output.setTextFit('auto')`); await wait(600); await cue.do(`document.querySelector('[aria-label^="Text size"]').click(); await wait(300);`); await op.shot('text-menu'); await cue.do(`document.querySelector('[aria-label^="Text size"]').click(); await wait(300);`); await op.shot('text-operator');
  const t0 = Date.now(); const ms = await op.eval(`(async () => { const t = performance.now(); let worst = 0, last = t; const T = [...document.querySelectorAll('button.tab')]; T.find((x) => x.textContent.trim().startsWith('Songs')).click(); await new Promise((r) => setTimeout(r, 300)); const s = performance.now(); T.find((x) => x.textContent.trim().startsWith('Themes')).click(); for (let i = 0; i < 40; i++) { const a = performance.now(); await new Promise((r) => requestAnimationFrame(r)); worst = Math.max(worst, performance.now() - a); } return Math.round(worst); })()`);
  console.log(`themes tab (${names} themes): longest pause ${ms} ms`);
} finally { await cue.stop(); }
console.log(bad ? `${bad} differ` : 'screen and operator agree'); process.exit(bad ? 1 : 0);
