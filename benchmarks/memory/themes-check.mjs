// Theme families in the real app: grouped cards, picking a version, using one, and dropped themes going quietly.
//   CUE_BENCH=~/cue-check node themes-check.mjs
import fs from 'node:fs';
import { start, wait } from './run.mjs';
import { live, screen, tab } from './situations.mjs';
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
let cue = await start(); const shot = async (n) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 }); fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from(s.result.data, 'base64')); };
const outShot = async (match, n) => { const t = (await (await fetch(`http://127.0.0.1:${process.env.CUE_PORT || 9391}/json`)).json()).find((x) => x.url.includes(match)); const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; }); ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: { format: 'jpeg', quality: 80 } })); const d = await new Promise((r) => { ws.onmessage = (m) => r(JSON.parse(m.data)); }); fs.writeFileSync(`${process.env.CUE_BENCH}/${n}.jpg`, Buffer.from(d.result.data, 'base64')); };
try {
  const T = await cue.do(`return (await window.cue.themes.list()).map((t) => ({ id: t.id, name: t.name, s: JSON.parse(t.style_json || '{}') }));`), by = (n) => T.find((t) => t.name === n);
  ok('66 family themes seeded', T.filter((t) => t.s.family).length === 66, T.filter((t) => t.s.family).length); ok('cut themes gone', !by('Valley Road') && !by('Still Waters') && !by('Graphite') && !by('Church Year Easter') && !by('Harbour Moss') && !!by('Chapel'));
  await tab(cue, 'Themes'); await wait(1500);
  await cue.op.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1500, deviceScaleFactor: 1, mobile: false }); await wait(2500); await shot('themes-tab'); await cue.op.send('Emulation.clearDeviceMetricsOverride');
  await cue.do(`document.querySelector('[data-load-more]').click(); await wait(500);`);
  const cards = await cue.do(`return [...document.querySelectorAll('[data-theme-id]')].slice(0, 21).map((c) => c.querySelector('p').textContent + ' ' + c.querySelectorAll('button[aria-label][aria-pressed]').length);`); ok('21 family cards first', cards.length === 21 && cards.every((c) => Number(c.split(' ').pop()) >= 3), cards.join(', '));
  await cue.do(`document.querySelector('button[aria-label="Harbour Rose"]').click(); await wait(500);`); ok('a dot switches the card', await cue.do(`return document.querySelector('[data-theme-id]').querySelector('p').textContent;`) === 'Harbour Rose');
  await screen(cue, 1); await screen(cue, 2, 'lowerthird'); await live(cue, 'song'); await wait(500);
  const media = () => cue.do(`return (await window.cue.media.listAll()).filter((m) => /\\.motion$/.test(m.path)).map((m) => m.filename);`);
  for (const n of ['Harbour Rose', 'Wayside Lake', 'Broadsheet Sky']) {
    await cue.do(`const T = await window.cue.themes.list(); const t = T.find((x) => x.name === '${n}'); await window.cue.themes.resolveBackground(t.id); const [s] = await window.cue.services.list(); await window.cue.services.setServiceTheme(s.id, t.id); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, null); await window.cue.settings.set('default_theme_id_song', '');`);
    await cue.stop(); cue = await start({ fresh: false }); await wait(2000); await live(cue, 'song'); await wait(2500); await outShot('fullscreen.html', `theme-${n}`); await outShot('lowerthird.html', `lt-${n}`); await shot(`op-${n}`);
  }
  ok('motion theme saved its background once', (await media()).join() === 'Harbour Rose', (await media()).join());
  // An older library that has a dropped theme: gone if unused, kept while a rundown uses it.
  await cue.stop(); const { DatabaseSync } = await import('node:sqlite'); const db = new DatabaseSync(`${process.env.CUE_BENCH}/library/cue.db`);
  const add = (n) => Number(db.prepare("INSERT INTO themes (name, style_json, builtin, category) VALUES (?, '{\"collection\":\"Collections\"}', 1, 'song')").run(n).lastInsertRowid);
  const used = add('Valley Road'), idle = add('Beacon'); db.prepare('UPDATE services SET theme_id=?').run(used); db.close(); cue = await start({ fresh: false });
  const after = await cue.do(`return (await window.cue.themes.list()).filter((t) => [${used}, ${idle}].includes(t.id)).map((t) => t.name + t.style_json);`); ok('dropped theme: unused goes, used stays out of the picker', after.length === 1 && after[0] === 'Valley Road{"retired":true}', after.join());
} finally { await cue.stop(); } console.log(bad ? `${bad} failed` : 'theme families work'); process.exit(bad ? 1 : 0);
