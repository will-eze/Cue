// When "Choose your output screen" and What's New open: a first install, a relaunch, and an update of an older library.
//   node whats-new-check.mjs <Cue.app or folder with cue.exe> <work folder> <a library from an older Cue, to copy>
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite';
const [APP, WORK, LIB] = process.argv.slice(2).map((p) => path.resolve(p)), PORT = 9471, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = process.platform === 'darwin' ? path.join(APP, 'Contents/MacOS/cue') : path.join(APP, 'cue.exe');
let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, x); };
// Opens Cue, waits for it to settle, says which of the two is open, does `then`, and quits the way a person does.
async function open(lib, then) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; const child = spawn(exe, [`--user-data-dir=${lib}`, `--remote-debugging-port=${PORT}`], { stdio: 'ignore', env });
  try {
    let t; for (let i = 0; i < 100 && !t; i++) { await wait(300); try { t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((x) => /main_window\/index\.html/.test(x.url)); } catch { /* not up yet */ } }
    if (!t) throw new Error('Cue did not open'); const ws = new WebSocket(t.webSocketDebuggerUrl), got = new Map(); let id = 0; await new Promise((r) => { ws.onopen = r; }); ws.onmessage = (m) => { const d = JSON.parse(m.data); got.get(d.id)?.(d.result); };
    const send = (method, params = {}) => new Promise((r) => { got.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
    const up = () => js(`[document.querySelector('[data-testid=first-run-display]') && 'screen', document.querySelector('[data-testid=whats-new]') && 'news'].filter(Boolean).join()`);
    const shot = async (n) => fs.writeFileSync(path.join(WORK, `${n}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    for (let i = 0; i < 60 && !(await js(`!!window.cue && document.querySelectorAll('button').length > 10`)); i++) await wait(200); await wait(2500);
    const first = await up(); await then?.({ js, up, shot, send }); ws.close(); return first;
  } finally { child.kill('SIGTERM'); for (let i = 0; i < 40 && child.exitCode == null && child.signalCode == null; i++) await wait(150); }
}
const click = (text) => `[...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(${JSON.stringify(text)}))?.click()`;
const setting = (lib, k) => { const d = new DatabaseSync(path.join(lib, 'cue.db'), { readOnly: true }), r = d.prepare('SELECT value FROM settings WHERE key = ?').get(k); d.close(); return r?.value; };

const fresh = path.join(WORK, 'first-install'), old = path.join(WORK, 'updated'); for (const d of [fresh, old]) fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(fresh, { recursive: true }); fs.cpSync(LIB, old, { recursive: true });
const d = new DatabaseSync(path.join(old, 'cue.db')); d.exec(`DELETE FROM channel_monitors; DELETE FROM settings WHERE key IN ('setup_display_done', 'whats_new_seen')`); d.close(); // an older Cue with no screen set up: the case that kept asking

ok('first install: asks for the output screen, and nothing else', await open(fresh, async ({ js, up, shot }) => {
  await shot('screen'); ok('it says output screen, never projector', await js(`(() => { const t = document.querySelector('[data-testid=first-run-display]').textContent; return /Choose your output screen/.test(t) && !/projector/i.test(t); })()`));
  await js(click('Check again')); await wait(600); ok('Check again keeps it open', await up() === 'screen');
}) === 'screen');                                                     // and Cue is closed with it still open
ok('relaunched: neither', await open(fresh) === '');
ok('updated: What’s New, and it never asks for the screen', await open(old, async ({ js, up, shot }) => { await shot('news'); await js(click('Continue')); await wait(400); ok('Continue closes it', await up() === ''); }) === 'news');
ok('updated, then relaunched: neither', await open(old, async ({ js, up, send }) => {
  await js(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'settings' || /^(settings)?Settings$/.test(b.textContent.trim()) || b.title === 'Settings' || b.getAttribute('aria-label') === 'Settings')?.click(); await w(900); })()`);
  await js(click('What’s New')); await wait(400); ok('Settings opens it again', await up() === 'news');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await wait(400); ok('Esc closes it', await up() === '');
}) === '');
ok('the version seen is saved', /^"\d+\.\d+\.\d+"$/.test(setting(old, 'whats_new_seen') ?? '') && setting(old, 'whats_new_seen') === setting(fresh, 'whats_new_seen'), setting(old, 'whats_new_seen'));
console.log(bad ? `${bad} failed` : 'each opens when it should'); process.exit(bad ? 1 : 0);
