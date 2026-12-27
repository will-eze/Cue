// What the two bad-service checks share: a small pretend disk, looking at the screens, pressing the keys, reading the notices, and a
// made-up stream address. Used by bad-sunday-check.mjs (each fault alone) and two-hour-check.mjs (all of them in one long service).
// The library is copied to a small disk image, so filling "the disk" never touches the Mac's own. It is thrown away at the end. macOS only.
import fs from 'node:fs'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite';
export const WORK = process.env.CUE_BENCH, LIB = path.join(WORK, 'library'), DISK = path.join(WORK, 'sunday-disk'), IMAGE = path.join(WORK, 'sunday.sparseimage'), FILLER = path.join(DISK, 'filler');
process.env.CUE_LIBRARY = path.join(DISK, 'library'); // before run.mjs reads it
const { start, wait, Page, targets } = await import('./run.mjs'); const { screen, live, ROW } = await import('./situations.mjs');
export let bad = 0, cue; const helpers = [];
export const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, v || x === '' ? '' : typeof x === 'string' ? x : JSON.stringify(x)); };
export const note = (n, x) => console.log('      ', n, typeof x === 'string' ? x : JSON.stringify(x));
export const open = async (o) => { cue = await start(o); return cue; };
export const failed = (n, e) => { bad++; console.log('FAILED', n, e.stack.slice(0, 500)); };

// ── The small disk ───────────────────────────────────────────────────────────
const hdiutil = (...a) => execFileSync('hdiutil', a, { stdio: 'pipe' });
export const tidy = () => { cue?.child.kill('SIGKILL'); for (const h of helpers) h.kill('SIGKILL'); try { hdiutil('detach', '-force', DISK); } catch {} fs.rmSync(IMAGE, { force: true }); try { fs.rmdirSync(DISK); } catch {} };
tidy(); process.on('exit', tidy); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1));
fs.mkdirSync(DISK); hdiutil('create', '-size', '700m', '-type', 'SPARSE', '-fs', 'APFS', '-volname', 'Cue bad Sunday', IMAGE); hdiutil('attach', '-nobrowse', '-noautoopen', '-mountpoint', DISK, IMAGE);
{
  const db = new DatabaseSync(path.join(LIB, 'base.db')), keep = new Set(db.prepare("SELECT path FROM media_assets WHERE filename NOT IN ('video4k.mp4', 'photo96mp.jpg')").all().map((r) => r.path)); db.close(); // the other checks leave big clips behind
  fs.cpSync(LIB, process.env.CUE_LIBRARY, { recursive: true, filter: (f) => (path.dirname(f) !== path.join(LIB, 'media') || keep.has(f)) && !/\/(backups|spare-room|thumbnails|[^/]*Cache|cue\.db[^/]*|Singleton[^/]*)$/.test(f) });
  const to = new DatabaseSync(path.join(process.env.CUE_LIBRARY, 'base.db')); to.prepare('UPDATE media_assets SET path = replace(path, ?, ?)').run(LIB + path.sep, process.env.CUE_LIBRARY + path.sep); to.close();
  fs.mkdirSync(path.join(process.env.CUE_LIBRARY, 'backups')); fs.copyFileSync(path.join(LIB, 'base.db'), path.join(process.env.CUE_LIBRARY, 'backups/cue-20260101-000000.db')); // last week's
}
export const free = () => { const d = fs.statfsSync(DISK); return Math.round(d.bavail * d.bsize / 1024); }; // KB
export function fill() { const f = fs.openSync(FILLER, 'a'); for (const n of [1 << 20, 1 << 16, 1 << 12, 1 << 16, 1 << 12]) try { for (const b = Buffer.alloc(n, 7); ;) { fs.writeSync(f, b); fs.fsyncSync(f); } } catch (e) { if (e.code !== 'ENOSPC') throw e; } fs.closeSync(f); }
export const empty = () => fs.rmSync(FILLER, { force: true });

// ── Looking ──────────────────────────────────────────────────────────────────
// What a person in the room would see on a screen, and what they would hear from it.
export const LOOK = `(() => { const n = Math.round((screenX - 20000) / 2000), $ = (i) => document.getElementById(i), seen = (e) => e && getComputedStyle(e).opacity !== '0' && getComputedStyle(e).visibility !== 'hidden';
  if (location.href.includes('stage.html')) return { n, kind: 'stage', words: $('stage-root').shadowRoot.getElementById('frame').innerText.replace(/\\s+/g, ' ').trim() };
  if (location.href.includes('lowerthird.html')) return { n, kind: 'lower', words: $('text').checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? $('text').innerText.replace(/\\s+/g, ' ').trim() : '' };
  const im = [...document.querySelectorAll('#background img, #logo-wrap img, #slide-elements img')], v = [...document.querySelectorAll('#background video')].filter(seen), m = $('cue-media-el');
  return { n, kind: 'screen', words: seen($('content')) ? ($('text').innerText + ' ' + $('slide-elements').innerText).replace(/\\s+/g, ' ').trim() : '', picture: im.some((i) => i.complete && i.naturalWidth > 0), broken: im.some((i) => i.complete && !i.naturalWidth && i.style.visibility !== 'hidden'),
    video: v.some((x) => x.readyState >= 2 && !x.error), logo: $('logo-wrap').className === 'logo-active', sound: m ? !m.muted && !m.paused : false, at: m ? m.currentTime : null }; })()`;
export const pages = async (f) => { const out = []; for (const t of (await targets()).filter((x) => /(fullscreen|lowerthird|stage)\.html/.test(x.url) && !/stream=1/.test(x.url))) { try { const p = await Page.open(t.webSocketDebuggerUrl); out.push(await f(p, t)); p.close(); } catch {} } return out; };
export const look = async () => { const all = await pages((p) => p.eval(LOOK)); return { all: all.sort((a, b) => a.n - b.n), on: (n) => all.filter((x) => x.n === n), 1: all.find((x) => x.n === 1), 2: all.find((x) => x.n === 2), 3: all.find((x) => x.n === 3) }; };
export const until = async (f, ms = 6000) => { let v; for (const t = Date.now(); Date.now() - t < ms;) { v = await f(); if (v) return v; await wait(200); } return v; };
export const see = async (f, ms) => { let s; const v = await until(async () => { s = await look(); return f(s); }, ms); return { v: !!v, s: s.all }; }; // waits until the screens show it
export const shot = async (name) => pages(async (p, t) => { const l = await p.eval(LOOK), s = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(path.join(WORK, `sunday-${name}-screen${l.n}.jpg`), Buffer.from(s.result.data, 'base64')); });
const { default: sharp } = await import('sharp'); // is there a picture behind the words? Read off the screen itself, away from the words: a stopped video says it has none
export const lit = async () => pages(async (p) => { const l = await p.eval(LOOK), s = await p.send('Page.captureScreenshot', { format: 'png' }); return { n: l.n, light: Math.round((await sharp(await sharp(Buffer.from(s.result.data, 'base64')).extract({ left: 0, top: 0, width: 1920, height: 160 }).toBuffer()).stats()).channels.slice(0, 3).reduce((a, c) => a + c.mean, 0)) }; });
// How loud the clip is on the screen that plays it, read the way Cue's own sound taps do (0 is silence).
export const loud = async () => pages((p) => p.eval(`(async () => { const m = document.getElementById('cue-media-el'); if (!m || m.muted) return 0; const c = new AudioContext(), a = c.createAnalyser(), d = new Float32Array(2048); c.createMediaStreamSource(m.captureStream()).connect(a); await c.resume(); await new Promise((r) => setTimeout(r, 600)); a.getFloatTimeDomainData(d); await c.close(); return Math.hypot(...d) / Math.sqrt(d.length); })()`));
export const heard = async (name) => { const l = (await loud()).filter((x) => x > 0.01); ok(name, l.length === 1, l); note('level:', l); };
export const key = (k, o = {}) => cue.do(`document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${o.code || k}', bubbles: true, cancelable: true, ${o.mods || ''} })); await wait(600);`);
export const next = () => key(' ', { code: 'Space' }), clear = () => key('Escape'), go = () => key('g', { code: 'KeyG', mods: 'metaKey: true' });
export const api = (e) => cue.do(`return await (async (c) => { ${e} })(window.cue);`);
export const told = () => cue.do(`return [...document.querySelectorAll('[role=status][aria-live] > *')].map((t) => t.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean).join(' | ');`);
export const says = async (name, re, ms = 7000) => { const v = await until(async () => re.test(await told()), ms), t = await told(); ok(`told: ${name}`, v, t || 'nothing'); note('says:', t); return v; };
export const silent = async (name, re, ms = 7000) => ok(`told: ${name}`, await until(async () => !re.test(await told()), ms), await told());
export const lasts = async (name, re, ms = 11000) => { let gone = null; for (const t = Date.now(); Date.now() - t < ms && !gone;) { if (!re.test(await told())) gone = Math.round((Date.now() - t) / 1000); await wait(500); } ok(`told: ${name}, and it stays`, !gone, `gone after ${gone} s`); };
export const RAW = /ENOSPC|SQLITE|database or disk|errno|Error:|remote method|\/Users\/|undefined|null/; // never shown to a person
export const op = async (name) => { const s = await cue.op.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(WORK, `sunday-told-${name}.png`), Buffer.from(s.result.data, 'base64')); };
export const quiet = () => cue.do(`document.querySelectorAll('[role=status][aria-live] button[aria-label]').forEach((b) => b.click()); await wait(200);`);
export const fault = async (world) => { await quiet(); await cue.set(world); };
export const opened = () => cue.do(`return [...document.querySelectorAll('.fixed')].filter((e) => e.offsetWidth).map((e) => e.innerText.replace(/\\s+/g, ' ').slice(0, 200)).filter(Boolean);`); // a window over the operator view holds Space and Esc
export const worksOn = async (what, nums) => { // GO, Next and Clear reach every screen still there
  await live(cue, 'song'); const a = await see((s) => nums.every((n) => /\w/.test(s[n]?.words))); const one = a.s.find((x) => x.n === nums[0])?.words;
  await next(); const b = await see((s) => nums.every((n) => s[n]?.words && s[n].words !== one)); await clear(); const c = await see((s) => nums.every((n) => s[n] && !s[n].words));
  await go(); const d = await see((s) => nums.every((n) => /\w/.test(s[n]?.words))); ok(`${what}: GO, Next and Clear work`, a.v && b.v && c.v && d.v, { open: await opened(), next: b.s, clear: c.s, again: d.s });
};
export const files = await (async () => { // a clip with a tone, and pictures to lose. The clips are big: Chromium keeps a small one whole, and never misses the file
  const ff = (name, ...a) => { const f = path.join(WORK, name); execFileSync('ffmpeg', ['-v', 'error', '-y', ...a, f]); return f; }, src = (c) => ['-f', 'lavfi', '-i', c], hard = (rate) => ['-vf', 'noise=alls=40:allf=t', '-pix_fmt', 'yuv420p', '-c:v', 'h264_videotoolbox', '-b:v', rate];
  return { tone: ff('sunday-tone.mp4', ...src('gradients=s=1280x720:r=30:d=40'), ...src('sine=f=440:d=40'), ...hard('14M'), '-shortest', '-movflags', '+faststart'), short: ff('sunday-short.mp4', ...src('gradients=s=1280x720:r=30:d=10'), ...hard('60M'), '-movflags', '+faststart'),
    one: ff('sunday-one.jpg', ...src('gradients=s=1920x1080:c0=teal:c1=navy'), '-frames:v', '1'), two: ff('sunday-two.jpg', ...src('gradients=s=1920x1080:c0=maroon:c1=orange'), '-frames:v', '1') };
})();
export const add = async (f) => api(`const [m] = await c.media.import([${JSON.stringify(f)}]), [s] = await c.services.list(); const [i] = await c.services.addItems(s.id, [{ item_type: 'media', ref_id: m.id, media_loop: 1 }]); return { id: m.id, path: m.path, item: i };`);
export const back = async (f, m) => api(`await c.services.setItemBackground(${f}, ${m.id});`);
export const reload = async () => { await cue.op.send('Page.reload'); await wait(3000); await cue.do(`for (let i = 0; i < 40 && !document.querySelector('[data-item-id]'); i++) await wait(150);`); };
export const play = (m) => cue.do(`document.querySelector('[data-item-id="${m.item}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(700);`);
export const saved = () => api(`const l = await c.songs.listAll(), [s] = await c.services.list(), f = await c.services.get(s.id); return { songs: l.length, items: f.items.length, media: (await c.media.listAll()).length };`);
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// A made-up stream address on this Mac: an ffmpeg that listens and throws the picture away. Killed: the connection is refused. Paused: it goes quiet, as wifi does.
export let frames = 0; export const server = () => { frames = 0; const s = spawn('ffmpeg', ['-v', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19361/live/made-up', '-c', 'copy', '-progress', 'pipe:1', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }); s.stdout.on('data', (d) => { for (const x of String(d).matchAll(/frame=(\d+)/g)) frames = Number(x[1]); }); helpers.push(s); return s; };
export const goLive = () => cue.do(`await window.cue.output.stream.setStudio({ layout: { feed: { visible: false }, program: { visible: true, x: 0, y: 0, w: 100, h: 100 }, front: 'program' } }); await window.cue.output.stream.setConfig({ server: 'rtmp://127.0.0.1:19361/live', key: 'made-up' }); const r = await window.cue.output.stream.start(); if (!r.ok) throw new Error(r.error);`);
