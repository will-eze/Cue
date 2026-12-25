// The released app exactly as people get it: nothing added to it, started on its own empty library, then on a library from
// 36.0.0 to check the upgrade keeps everything. It never opens the real library.
//   node release-check.mjs <Cue.app or folder with cue.exe> <work folder> <a library to copy>
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite'; import { fileURLToPath } from 'node:url';
const [APP, WORK, LIB] = process.argv.slice(2).map((p) => path.resolve(p)), MAC = process.platform === 'darwin', PORT = 9461;
const want = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../package.json'))).version;
const exe = MAC ? path.join(APP, 'Contents/MacOS/cue') : path.join(APP, 'cue.exe'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
async function run(name, lib, work) {
  const log = fs.openSync(path.join(WORK, `${name}.log`), 'w'), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const t0 = Date.now(), child = spawn(exe, [`--user-data-dir=${lib}`, `--remote-debugging-port=${PORT}`], { stdio: ['ignore', log, log], env });
  try {
    let t; for (let i = 0; i < 150 && !t; i++) { await wait(300); if (child.exitCode != null) throw new Error(`stopped at launch, see ${name}.log`); try { t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => /main_window\/index\.html/.test(x.url)); } catch {} }
    if (!t) throw new Error('no window'); const ws = new WebSocket(t.webSocketDebuggerUrl), got = new Map(), errors = []; let id = 0; await new Promise((r) => { ws.onopen = r; });
    ws.onmessage = (m) => { const d = JSON.parse(m.data); got.get(d.id)?.(d); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(`${d.params.entry.text} ${d.params.entry.url || ''}`); };
    const send = (method, params = {}) => new Promise((r) => { got.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }); await send('Runtime.enable'); await send('Log.enable');
    const js = async (e) => { const r = await send('Runtime.evaluate', { expression: `(async () => { ${e} })()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
    for (let i = 0; i < 100 && !(await js(`return !!window.cue && !!document.querySelector('button.tab');`)); i++) await wait(300);
    ok(`${name}: opens`, true, `${((Date.now() - t0) / 1000).toFixed(1)} s`); await wait(2500);
    await work(js); const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(path.join(WORK, `${name}.jpg`), Buffer.from(s.result.data, 'base64'));
    ok(`${name}: no errors`, !errors.length, errors.slice(0, 4).join(' | ')); ws.close();
  } catch (e) { ok(name, false, e.message); }
  try { const b = new WebSocket((await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl); await new Promise((r, no) => { b.onopen = r; b.onerror = no; }); b.send('{"id":1,"method":"Browser.close"}'); } catch {} // a normal quit, so the backup on the way out is made
  for (let i = 0; i < 60 && child.exitCode == null && child.signalCode == null; i++) await wait(250);
  if (child.exitCode == null && child.signalCode == null) { ok(`${name}: quits`, false); child.kill(); }
}
const counts = (f) => { const d = new DatabaseSync(f, { readOnly: true }), n = (q) => Object.values(d.prepare(q).get())[0]; const r = { songs: n('SELECT count(*) FROM songs'), sections: n('SELECT count(*) FROM song_sections'), rundowns: n('SELECT count(*) FROM services'), media: n('SELECT count(*) FROM media_assets'), items: JSON.stringify(d.prepare('SELECT id, service_id, item_type, ref_id, order_index, content, background_override_id, theme_override_id FROM service_items ORDER BY id').all()), schema: n('SELECT max(version) FROM db_version') }; d.close(); return r; };
fs.rmSync(WORK, { recursive: true, force: true }); fs.mkdirSync(WORK, { recursive: true });
const common = async (js) => {
  const T = await js(`return (await window.cue.themes.list()).map((t) => ({ id: t.id, name: t.name, family: /"family"/.test(t.style_json || '') }));`); ok('the new themes are there', T.filter((t) => t.family).length === 66 && T.some((t) => t.name === 'Kindle Amber'), T.length);
  ok('a motion background is made', /\.motion$/.test(await js(`return (await window.cue.themes.resolveBackground(${T.find((t) => t.name === 'Kindle Amber').id}))?.background_path || '';`)));
  await js(`[...document.querySelectorAll('button.tab')].find((b) => /^Themes/.test(b.textContent.trim())).click(); await new Promise((r) => setTimeout(r, 4000));`);
};
const empty = path.join(WORK, 'new-library'); fs.mkdirSync(empty);
await run('new', empty, async (js) => { await common(js); ok('Bible and hymns came with it', await js(`return (await window.cue.bible.versions()).length > 0 && (await window.cue.songs.listAll()).length > 200;`)); });
const old = path.join(WORK, 'old-library'); fs.cpSync(LIB, old, { recursive: true }); const db = path.join(old, 'cue.db');
{ const d = new DatabaseSync(db); const sql = d.prepare("SELECT sql FROM sqlite_master WHERE name='service_items'").get().sql; d.exec('PRAGMA foreign_keys=OFF');
  d.exec(`ALTER TABLE service_items RENAME TO si; ${sql.replace(/"?service_items(_v37)?"?/, 'service_items').replace(",'header'", '')}; INSERT INTO service_items SELECT * FROM si WHERE item_type != 'header'; DROP TABLE si; UPDATE db_version SET version = 36;`); d.close(); }
const before = counts(db); ok('old library is a 36 one', before.schema === 36, before.schema);
await run('upgrade', old, common); const after = counts(db);
for (const k of ['songs', 'sections', 'rundowns', 'items']) ok(`${k} kept`, before[k] === after[k], k === 'items' ? JSON.parse(after[k]).length : after[k]); ok('media kept', after.media >= before.media, `${before.media} then ${after.media}`); ok('library is a 37 one', after.schema === 37, after.schema);
ok('a backup was made on the way out', fs.existsSync(path.join(old, 'backups')) && fs.readdirSync(path.join(old, 'backups')).length > 0);
console.log(bad ? `${bad} failed` : `Cue ${want} works as released`); process.exit(bad ? 1 : 0);
