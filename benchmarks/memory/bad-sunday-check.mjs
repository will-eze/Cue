// A service with things going wrong: a screen unplugged, a file gone, the disk full, no internet. After each fault: what is on every
// screen, do GO, Next and Clear still work, is everything saved still there, and does Cue recover when the fault ends.
//   CUE_BENCH=~/cue-check node bad-sunday-check.mjs [screens] [files] [disk] [net]     no names: all four. --long: a stream outage of a minute and a half
// The library is copied to a small disk image, so filling "the disk" never touches the Mac's own. It is thrown away at the end. macOS only.
import fs from 'node:fs'; import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite';
const WORK = process.env.CUE_BENCH, LIB = path.join(WORK, 'library'), DISK = path.join(WORK, 'sunday-disk'), IMAGE = path.join(WORK, 'sunday.sparseimage'), FILLER = path.join(DISK, 'filler');
process.env.CUE_LIBRARY = path.join(DISK, 'library'); // before run.mjs reads it
const { start, wait, Page, targets } = await import('./run.mjs'); const { screen, live, ROW } = await import('./situations.mjs');
const parts = process.argv.slice(2).filter((a) => !a.startsWith('-')), wanted = (n) => !parts.length || parts.includes(n);
let bad = 0, cue; const helpers = [];
const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? 'ok    ' : 'FAILED', n, v || x === '' ? '' : typeof x === 'string' ? x : JSON.stringify(x)); };
const note = (n, x) => console.log('      ', n, typeof x === 'string' ? x : JSON.stringify(x));
const part = async (n, f) => { if (!wanted(n)) return; console.log(`\n${n}`); try { await f(); } catch (e) { bad++; console.log('FAILED', n, e.stack.slice(0, 500)); } };

// ── The small disk ───────────────────────────────────────────────────────────
const hdiutil = (...a) => execFileSync('hdiutil', a, { stdio: 'pipe' });
const tidy = () => { cue?.child.kill('SIGKILL'); for (const h of helpers) h.kill('SIGKILL'); try { hdiutil('detach', '-force', DISK); } catch {} fs.rmSync(IMAGE, { force: true }); try { fs.rmdirSync(DISK); } catch {} };
tidy(); process.on('exit', tidy); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1));
fs.mkdirSync(DISK); hdiutil('create', '-size', '400m', '-type', 'SPARSE', '-fs', 'APFS', '-volname', 'Cue bad Sunday', IMAGE); hdiutil('attach', '-nobrowse', '-noautoopen', '-mountpoint', DISK, IMAGE);
{
  const db = new DatabaseSync(path.join(LIB, 'base.db')), keep = new Set(db.prepare("SELECT path FROM media_assets WHERE filename NOT IN ('video4k.mp4', 'photo96mp.jpg')").all().map((r) => r.path)); db.close(); // the other checks leave big clips behind
  fs.cpSync(LIB, process.env.CUE_LIBRARY, { recursive: true, filter: (f) => (path.dirname(f) !== path.join(LIB, 'media') || keep.has(f)) && !/\/(backups|spare-room|thumbnails|[^/]*Cache|cue\.db[^/]*|Singleton[^/]*)$/.test(f) });
  const to = new DatabaseSync(path.join(process.env.CUE_LIBRARY, 'base.db')); to.prepare('UPDATE media_assets SET path = replace(path, ?, ?)').run(LIB + path.sep, process.env.CUE_LIBRARY + path.sep); to.close();
  fs.mkdirSync(path.join(process.env.CUE_LIBRARY, 'backups')); fs.copyFileSync(path.join(LIB, 'base.db'), path.join(process.env.CUE_LIBRARY, 'backups/cue-20260101-000000.db')); // last week's
}
const free = () => { const d = fs.statfsSync(DISK); return Math.round(d.bavail * d.bsize / 1024); }; // KB
function fill() { const f = fs.openSync(FILLER, 'a'); for (const n of [1 << 20, 1 << 16, 1 << 12, 1 << 16, 1 << 12]) try { for (const b = Buffer.alloc(n, 7); ;) { fs.writeSync(f, b); fs.fsyncSync(f); } } catch (e) { if (e.code !== 'ENOSPC') throw e; } fs.closeSync(f); }
const empty = () => fs.rmSync(FILLER, { force: true });

// ── Looking ──────────────────────────────────────────────────────────────────
// What a person in the room would see on a screen, and what they would hear from it.
const LOOK = `(() => { const n = Math.round((screenX - 20000) / 2000), $ = (i) => document.getElementById(i), seen = (e) => e && getComputedStyle(e).opacity !== '0' && getComputedStyle(e).visibility !== 'hidden';
  if (location.href.includes('stage.html')) return { n, kind: 'stage', words: $('stage-root').shadowRoot.getElementById('frame').innerText.replace(/\\s+/g, ' ').trim() };
  const im = [...document.querySelectorAll('#background img, #logo-wrap img, #slide-elements img')], v = [...document.querySelectorAll('#background video')].filter(seen), m = $('cue-media-el');
  return { n, kind: 'screen', words: seen($('content')) ? $('text').innerText.replace(/\\s+/g, ' ').trim() : '', picture: im.some((i) => i.complete && i.naturalWidth > 0), broken: im.some((i) => i.complete && !i.naturalWidth && i.style.visibility !== 'hidden'),
    video: v.some((x) => x.readyState >= 2 && !x.error), logo: $('logo-wrap').className === 'logo-active', sound: m ? !m.muted && !m.paused : false, at: m ? m.currentTime : null }; })()`;
const pages = async (f) => { const out = []; for (const t of (await targets()).filter((x) => /(fullscreen|stage)\.html/.test(x.url) && !/stream=1/.test(x.url))) { try { const p = await Page.open(t.webSocketDebuggerUrl); out.push(await f(p, t)); p.close(); } catch {} } return out; };
const look = async () => { const all = await pages((p) => p.eval(LOOK)); return { all: all.sort((a, b) => a.n - b.n), on: (n) => all.filter((x) => x.n === n), 1: all.find((x) => x.n === 1), 2: all.find((x) => x.n === 2), 3: all.find((x) => x.n === 3) }; };
const until = async (f, ms = 6000) => { let v; for (const t = Date.now(); Date.now() - t < ms;) { v = await f(); if (v) return v; await wait(200); } return v; };
const see = async (f, ms) => { let s; const v = await until(async () => { s = await look(); return f(s); }, ms); return { v: !!v, s: s.all }; }; // waits until the screens show it
const shot = async (name) => pages(async (p, t) => { const l = await p.eval(LOOK), s = await p.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }); fs.writeFileSync(path.join(WORK, `sunday-${name}-screen${l.n}.jpg`), Buffer.from(s.result.data, 'base64')); });
const { default: sharp } = await import('sharp'); // is there a picture behind the words? Read off the screen itself, away from the words: a stopped video says it has none
const lit = async () => pages(async (p) => { const l = await p.eval(LOOK), s = await p.send('Page.captureScreenshot', { format: 'png' }); return { n: l.n, light: Math.round((await sharp(await sharp(Buffer.from(s.result.data, 'base64')).extract({ left: 0, top: 0, width: 1920, height: 160 }).toBuffer()).stats()).channels.slice(0, 3).reduce((a, c) => a + c.mean, 0)) }; });
// How loud the clip is on the screen that plays it, read the way Cue's own sound taps do (0 is silence).
const loud = async () => pages((p) => p.eval(`(async () => { const m = document.getElementById('cue-media-el'); if (!m || m.muted) return 0; const c = new AudioContext(), a = c.createAnalyser(), d = new Float32Array(2048); c.createMediaStreamSource(m.captureStream()).connect(a); await c.resume(); await new Promise((r) => setTimeout(r, 600)); a.getFloatTimeDomainData(d); await c.close(); return Math.hypot(...d) / Math.sqrt(d.length); })()`));
const heard = async (name) => { const l = (await loud()).filter((x) => x > 0.01); ok(name, l.length === 1, l); note('level:', l); };
const key = (k, o = {}) => cue.do(`document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${o.code || k}', bubbles: true, cancelable: true, ${o.mods || ''} })); await wait(600);`);
const next = () => key(' ', { code: 'Space' }), clear = () => key('Escape'), go = () => key('g', { code: 'KeyG', mods: 'metaKey: true' });
const api = (e) => cue.do(`return await (async (c) => { ${e} })(window.cue);`);
const told = () => cue.do(`return [...document.querySelectorAll('[role=status][aria-live] > *')].map((t) => t.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean).join(' | ');`);
const quiet = () => cue.do(`document.querySelectorAll('[role=status][aria-live] button[aria-label]').forEach((b) => b.click()); await wait(200);`);
const fault = async (world) => { await quiet(); await cue.set(world); };
const opened = () => cue.do(`return [...document.querySelectorAll('.fixed')].filter((e) => e.offsetWidth).map((e) => e.innerText.replace(/\\s+/g, ' ').slice(0, 200)).filter(Boolean);`); // a window over the operator view holds Space and Esc
const worksOn = async (what, nums) => { // GO, Next and Clear reach every screen still there
  await live(cue, 'song'); const a = await see((s) => nums.every((n) => /\w/.test(s[n]?.words))); const one = a.s.find((x) => x.n === nums[0])?.words;
  await next(); const b = await see((s) => nums.every((n) => s[n]?.words && s[n].words !== one)); await clear(); const c = await see((s) => nums.every((n) => s[n] && !s[n].words));
  await go(); const d = await see((s) => nums.every((n) => /\w/.test(s[n]?.words))); ok(`${what}: GO, Next and Clear work`, a.v && b.v && c.v && d.v, { open: await opened(), next: b.s, clear: c.s, again: d.s });
};
const files = await (async () => { // a clip with a tone, and pictures to lose. The clips are big: Chromium keeps a small one whole, and never misses the file
  const ff = (name, ...a) => { const f = path.join(WORK, name); execFileSync('ffmpeg', ['-v', 'error', '-y', ...a, f]); return f; }, src = (c) => ['-f', 'lavfi', '-i', c], hard = (rate) => ['-vf', 'noise=alls=40:allf=t', '-pix_fmt', 'yuv420p', '-c:v', 'h264_videotoolbox', '-b:v', rate];
  return { tone: ff('sunday-tone.mp4', ...src('gradients=s=1280x720:r=30:d=40'), ...src('sine=f=440:d=40'), ...hard('14M'), '-shortest', '-movflags', '+faststart'), short: ff('sunday-short.mp4', ...src('gradients=s=1280x720:r=30:d=10'), ...hard('60M'), '-movflags', '+faststart'),
    one: ff('sunday-one.jpg', ...src('gradients=s=1920x1080:c0=teal:c1=navy'), '-frames:v', '1'), two: ff('sunday-two.jpg', ...src('gradients=s=1920x1080:c0=maroon:c1=orange'), '-frames:v', '1') };
})();
const add = async (f) => api(`const [m] = await c.media.import([${JSON.stringify(f)}]), [s] = await c.services.list(); const [i] = await c.services.addItems(s.id, [{ item_type: 'media', ref_id: m.id, media_loop: 1 }]); return { id: m.id, path: m.path, item: i };`);
const back = async (f, m) => api(`await c.services.setItemBackground(${f}, ${m.id});`);
const reload = async () => { await cue.op.send('Page.reload'); await wait(3000); await cue.do(`for (let i = 0; i < 40 && !document.querySelector('[data-item-id]'); i++) await wait(150);`); };
const play = (m) => cue.do(`document.querySelector('[data-item-id="${m.item}"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(700);`);
const saved = () => api(`const l = await c.songs.listAll(), [s] = await c.services.list(), f = await c.services.get(s.id); return { songs: l.length, items: f.items.length, media: (await c.media.listAll()).length };`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  cue = await start(); await screen(cue, 1); await screen(cue, 2); await screen(cue, 3, 'stage');
  const clips = wanted('screens') || wanted('files'), tone = clips && await add(files.tone), short = clips && await add(files.short), one = await add(files.one), two = await add(files.two); await reload();
  const update = { ok: true, isNewer: true, latest: '99.0.0', current: '1.0.0', notes: '' }, announced = async () => { await cue.set({ update }); await wait(800); return /99\.0\.0/.test((await opened()).join()); };
  ok('a new version is announced before the service', await announced(), await opened()); await cue.do(`[...document.querySelectorAll('.fixed button')].find((b) => /^Later/.test(b.textContent.trim())).click(); await wait(300);`);
  await live(cue, 'song'); const all = await see((s) => /\w/.test(s[1]?.words) && s[1].picture && s[2]?.words === s[1].words && /\w/.test(s[3]?.words), 12000); ok('a song is live on two screens and the stage display', all.v, all.s);

  ok('and never opens over it', !(await announced()), await opened()); await worksOn('a new version came out', [1, 2]); await live(cue, 'song');

  await part('screens', async () => {
    await shot('before'); await fault({ unplugged: [1] }); let r = await see((s) => !s[1] && /\w/.test(s[2]?.words) && s[2].picture); ok('screen 1 unplugged while live: the others carry on', r.v, r.s); await shot('unplugged'); note('told:', await told());
    ok('Cue counts it as gone', !(await api(`return (await c.output.getState()).activeChannels;`)).includes(1)); await worksOn('one screen short', [2]);
    await fault({ unplugged: [] }); r = await see((s) => s[1]?.words && s[1].words === s[2]?.words && s[1].picture, 9000); ok('plugged back in: it shows what screen 2 shows', r.v, r.s); await shot('back'); note('told:', await told());
    await clear(); await fault({ unplugged: [1] }); await see((s) => !s[1]); await fault({ unplugged: [] }); r = await see((s) => s[1] && !s[1].words && s[1].picture && s[2].picture, 9000); ok('unplugged and back while cleared: the background, no words', r.v && !r.s.some((x) => x.kind === 'screen' && x.words), r.s);
    await key('l'); await fault({ unplugged: [1] }); await see((s) => !s[1]); await fault({ unplugged: [] }); r = await see((s) => s[1] && !s[1].words && s[1].logo === s[2].logo, 9000); ok('and while the logo is up', r.v, r.s); await key('l');
    await live(cue, 'song'); await fault({ unplugged: [1] }); await cue.set({ unplugged: [] }); await wait(2500); r = await see((s) => s.on(1).length === 1 && s[1].words && s[1].words === s[2].words); ok('a loose cable (gone for a moment): one window, still right', r.v, r.s);
    await fault({ unplugged: [1] }); await see((s) => !s[1]); await live(cue, 'photo1080'); await fault({ unplugged: [] }); r = await see((s) => s[1]?.picture && !s[1].words && s[2].picture, 9000); ok('the item changed while it was gone: it comes back on the new one', r.v, r.s);

    await play(tone); r = await see((s) => s[1]?.sound && s[1].at > 1 && s[2]?.at > 1); ok('a clip plays, heard from screen 1 only', r.v && r.s.filter((x) => x.sound).length === 1, r.s); await heard('its sound is really there');
    await fault({ unplugged: [1] }); r = await see((s) => !s[1] && s[2]?.sound); ok('screen 1 unplugged during a clip: the sound carries on from screen 2', r.v, r.s); await heard('and it is still there');
    await fault({ unplugged: [] }); r = await see((s) => s[1]?.sound && !s[2].sound && Math.abs(s[1].at - s[2].at) < 1, 9000); ok('plugged back in: in step, and heard once', r.v, r.s);

    await live(cue, 'song'); await fault({ unplugged: [1], at: { 2: 1, 3: 2 } }); await wait(1500); r = await see((s) => s.on(1).length === 1 && s.on(2).length === 1 && s[1].kind === 'screen' && s[2].kind === 'stage'); ok('screen 1 goes and the others slide into its place (Windows): each keeps its own output', r.v, r.s);
    await fault({ unplugged: [], at: {} }); r = await see((s) => [1, 2, 3].every((n) => s.on(n).length === 1) && s[1].kind === 'screen' && s[2].kind === 'screen' && s[3].kind === 'stage' && s[1].words === s[2].words && s[1].words, 9000); ok('and everything is back in its place after', r.v, r.s); await worksOn('all screens back', [1, 2]);
  });

  await part('files', async () => {
    const items = await api(`const [s] = await c.services.list(); return (await c.services.get(s.id)).items.map((i) => i.id);`); await back(items[ROW.song], one); await back(items[ROW.songVideo], short); await reload();
    await live(cue, 'song'); await see((s) => s[1].picture); await quiet(); fs.rmSync(one.path); await next(); let r = await see((s) => s[1].words && s[1].words === s[2].words && !s[1].broken); ok('the live picture is deleted: the words carry on', r.v, r.s); note('picture still up:', r.s.map((x) => x.picture)); note('told:', await told()); await shot('picture-deleted');
    await worksOn('picture gone', [1, 2]); r = await see((s) => !s[1].broken && !s[2].broken); ok('no broken picture on a screen', r.v, r.s);
    await live(cue, 'songVideo'); r = await see((s) => s[1].video && s[2].video && s[1].words); ok('a song over a video', r.v, r.s); await quiet(); fs.rmSync(short.path); const blank = []; let said = ''; for (const t = Date.now(); Date.now() - t < 14000;) { said += await told(); const s = await look(); for (const x of [s[1], s[2]]) if (!x.words) blank.push(x); await wait(500); }
    r = await look(); ok('its video is deleted while it plays: the words never leave, past the end of the clip', !blank.length, blank.slice(0, 2)); { const b = (await lit()).filter((x) => x.n < 3); ok('and the background is still behind them', b.length === 2 && b.every((x) => x.light > 30), b); } ok('the operator is told, by the clip’s own name', /sunday-short\.mp4/.test(said), said); await shot('video-deleted'); await next(); await worksOn('video gone', [1, 2]);
    await play(tone); await see((s) => s[1].at > 1); await quiet(); fs.rmSync(tone.path); await api(`await c.output.media.seek(30);`); await wait(3000); r = await look(); ok('a playing clip is deleted, then jumped ahead: a plain screen, no stuck sound', !r[1].sound && r[1].at == null, r.all); ok('and the operator is told', /sunday-tone\.mp4/.test(await told()), await told()); await worksOn('clip gone', [1, 2]);
    fs.rmSync(two.path); await quiet(); await play(two); r = await see((s) => !s[1].broken && !s[1].words && !s[1].picture); ok('the next picture is gone: a plain screen, never a broken picture', r.v, r.s); note('told:', await told()); await shot('next-deleted'); await worksOn('after it', [1, 2]);
    const asked = fs.readFileSync(path.join(process.env.CUE_LIBRARY, 'logs/cue.log'), 'utf8').split('START Cue').at(-1).match(/Failed to serve/g)?.length || 0; ok('Cue does not keep asking for the missing files', asked < 400, `${asked} times`); note('asked for missing files:', `${asked} times`);
  });

  await part('disk', async () => {
    const song = (await api(`return (await c.songs.listAll())[0];`)), words = await api(`return JSON.stringify((await c.songs.get(${song.id})).sections);`);
    const [fresh] = await api(`return await c.media.import([${JSON.stringify(files.one)}]);`), thumb = () => api(`const r = await fetch('cue-thumb://localhost${fresh.path}', { cache: 'no-store' }); return (await r.arrayBuffer()).byteLength;`), before = await saved(), kept = fs.readdirSync(path.join(process.env.CUE_LIBRARY, 'media')).length;
    await live(cue, 'song'); await quiet(); fill(); note('free now:', `${free()} KB`);
    const long = 'la '.repeat(200000), tried = await api(`const s = await c.songs.get(${song.id}); try { await c.songs.update(${song.id}, { ...s, title: s.title, sections: [{ type: 'verse', content: ${JSON.stringify(long)} }] }); return 'saved'; } catch (e) { return e.message; }`); note('saving a song says:', tried); ok('a song that does not fit is refused', tried !== 'saved', tried);
    ok('and the song keeps the words it had', await api(`return JSON.stringify((await c.songs.get(${song.id})).sections);`) === words);
    await worksOn('disk full', [1, 2]);
    const clip = path.join(WORK, 'media/video1080.mp4'), got = await api(`try { await c.media.import([${JSON.stringify(files.two)}, ${JSON.stringify(clip)}]); return 'imported'; } catch (e) { return e.message; }`); note('importing says:', got);
    const left = fs.readdirSync(path.join(process.env.CUE_LIBRARY, 'media')).length; ok('a file that does not fit is refused, and leaves nothing behind', got !== 'imported' && left === kept && same(await saved(), before), { got, kept, left, now: await saved() });
    await thumb(); await wait(500);
    note('told:', await told()); await quiet(); empty(); note('room again:', `${free()} KB`);
    const size = await thumb(); ok('a small picture first asked for while the disk was full still shows', size > 500, `${size} bytes`);
    ok('room again: saving works without a restart', await api(`const id = await c.songs.create({ title: 'After the full disk', sections: [{ type: 'verse', content: 'Room again' }] }); return (await c.songs.get(id)).sections.length;`) === 1);
    const [m] = await api(`return await c.media.import([${JSON.stringify(files.two)}]);`); ok('and so does importing', fs.statSync(m.path).size === fs.statSync(files.two).size); const now = await saved();
    fill(); const quitting = Date.now(); await cue.stop(); await until(() => cue.child.exitCode != null || cue.child.signalCode, 20000); ok('it quits with the disk full', cue.child.exitCode === 0 || cue.child.signalCode === 'SIGTERM', { code: cue.child.exitCode, signal: cue.child.signalCode }); note('quit in:', `${Math.round((Date.now() - quitting) / 1000)} s`);
    const backs = () => fs.readdirSync(path.join(process.env.CUE_LIBRARY, 'backups')), whole = (f) => { const copy = path.join(WORK, 'sunday-backup.db'); try { fs.copyFileSync(f, copy); const d = new DatabaseSync(copy); const v = d.prepare('PRAGMA integrity_check').get().integrity_check === 'ok' && d.prepare('SELECT count(*) n FROM songs').get().n; d.close(); return v; } catch { return false; } finally { for (const x of ['', '-shm', '-wal']) fs.rmSync(copy + x, { force: true }); } }; // read elsewhere: SQLite needs room beside the file
    note('backups:', backs()); ok('last week’s backup is still there, and no half a one', backs().includes('cue-20260101-000000.db') && backs().every((f) => whole(path.join(process.env.CUE_LIBRARY, 'backups', f))), backs());
    let opened = true; try { cue = await start({ fresh: false }); await wait(2500); } catch (e) { opened = e.message; } ok('it opens again with the disk still full', opened === true, opened); if (opened === true) { ok('everything saved is there', same(await saved(), now), { now, then: await saved() }); await worksOn('opened with the disk full', [1, 2]); await cue.stop(); }
    empty(); cue = await start({ fresh: false }); await wait(2500); ok('and with room again', same(await saved(), now) && whole(path.join(process.env.CUE_LIBRARY, 'cue.db')) > 0); await worksOn('reopened', [1, 2]);
  });

  await part('net', async () => {
    const box = `document.querySelector('input[placeholder="Search songs…"]')`, bar = `document.querySelector('[data-online]')`, before = await saved(); await cue.set({ net: { '*': 'hang' } });
    await cue.do(`const i = ${box}; i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'zorvex river'); i.dispatchEvent(new Event('input', { bubbles: true })); await wait(1500);`);
    await cue.set({ net: { '*': 'off' } }); await worksOn('the internet drops during a song search', [1, 2]); const said = await until(() => cue.do(`return ${bar}?.dataset.online === 'offline' && ${bar}.innerText.replace(/\\s+/g, ' ');`), 9000); ok('the search says so, and the library is still there', /library still works/i.test(said) && same(await saved(), before), said);
    await cue.set({ net: { '*': [], 'lrclib.net': { 'zorvex river': [{ id: 1, trackName: 'Zorvex River', artistName: 'Ann', plainLyrics: 'Zorvex golden river\nMorning light is shining\n\nEvery hill will answer\nHoly name of old' }] } } }); await cue.do(`[...${bar}.querySelectorAll('button')].find((b) => /Try again/.test(b.textContent)).click();`); ok('back online: it finds the song', !!(await until(() => cue.do(`return document.querySelectorAll('[data-online-song]').length;`))));

    // A made-up stream address on this Mac: an ffmpeg that listens and throws the picture away. Killed: the connection is refused. Paused: it goes quiet, as wifi does.
    let frames = 0; const server = () => { frames = 0; const s = spawn('ffmpeg', ['-v', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19361/live/made-up', '-c', 'copy', '-progress', 'pipe:1', '-f', 'null', '-'], { stdio: ['ignore', 'pipe', 'ignore'] }); s.stdout.on('data', (d) => { for (const x of String(d).matchAll(/frame=(\d+)/g)) frames = Number(x[1]); }); helpers.push(s); return s; };
    const state = async () => (await api(`return await c.output.stream.status();`)).state, chip = () => cue.do(`return (document.body.innerText.match(/(Streaming [\\d:]+|Reconnecting…|Stream error|Stream stopped|Starting stream…)/) || [''])[0];`), sees = async (n, ms) => { const t = Date.now(); const v = await until(n, ms); return v ? `${Math.round((Date.now() - t) / 1000)} s` : null; };
    let s = server(); await wait(1000); await cue.do(`await window.cue.output.stream.setStudio({ layout: { feed: { visible: false }, program: { visible: true, x: 0, y: 0, w: 100, h: 100 }, front: 'program' } }); await window.cue.output.stream.setConfig({ server: 'rtmp://127.0.0.1:19361/live', key: 'made-up' }); const r = await window.cue.output.stream.start(); if (!r.ok) throw new Error(r.error);`);
    ok('the stream is live', await sees(async () => await state() === 'live' && frames > 30, 25000), { state: await state(), frames });
    s.kill('SIGKILL'); ok('the internet drops: it says it is reconnecting', await sees(async () => /Reconnecting|Starting/.test(await chip()), 15000), await chip()); await worksOn('while the stream is down', [1, 2]);
    await wait(process.argv.includes('--long') ? 95000 : 12000); note('then it says:', await chip()); s = server(); const t1 = await sees(async () => frames > 30, 45000); ok('the internet is back: the stream comes back by itself', t1, { state: await state(), chip: await chip() }); note('back after:', t1);
    if (!t1) { await api(`await c.output.stream.stop();`); await wait(3000); s.kill('SIGKILL'); s = server(); await wait(1000); await api(`await c.output.stream.start();`); await sees(async () => frames > 30, 20000); }
    s.kill('SIGSTOP'); const t2 = await sees(async () => /Reconnecting|Starting|error/i.test(await chip()), 60000); ok('the connection goes quiet: Cue notices', t2, await chip()); note('noticed after:', t2); await worksOn('while it is quiet', [1, 2]); s.kill('SIGKILL'); s = server(); const t3 = await sees(async () => frames > 30, 45000); ok('and the stream comes back', t3, { state: await state(), chip: await chip() });
    await api(`await c.output.stream.stop();`); await wait(2500); ok('Stop still stops it', await state() === 'idle', await state());
  });
  const log = path.join(process.env.CUE_LIBRARY, 'logs/cue.log'); if (process.argv.includes('--log')) console.log(fs.readFileSync(log, 'utf8').split('START Cue').at(-1).split('\n').reduce((m, l) => { const k = l.replace(/^\S+ /, ''); m[k] = (m[k] || 0) + 1; return m; }, {}));
  await cue.stop(); cue = null;
} catch (e) { bad++; console.log('FAILED', e.stack); }
console.log(bad ? `\n${bad} failed` : '\nthe service survives a bad Sunday'); process.exit(bad ? 1 : 0);
