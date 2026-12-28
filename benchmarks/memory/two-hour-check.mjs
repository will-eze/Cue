// A whole service in the real app, start to finish, with everything in bad-sunday-check.mjs going wrong at awkward times: two full
// screens, a lower third, a stage screen and a stream. After every press: is each screen right, and how long did it take. Every minute:
// each screen again, what the operator is told, memory, dropped frames.
//   CUE_BENCH=~/cue-check node two-hour-check.mjs [--short]     two real hours. --short: the same service in about 15 minutes
// Start it detached with its own log. It writes $CUE_BENCH/two-hour.jsonl as it goes: one line a minute, for the figures and the picture.
process.env.CUE_BENCH_SCREENS = '4';
import fs from 'node:fs'; import path from 'node:path';
import { WORK, bad, ok, note, open, failed, fill, empty, LOOK, look, until, api, told, op, quiet, opened, files, add, back, reload, saved, same, server, goLive, tidy, cue } from './sunday.mjs'; // first: it says where the library is
import { wait, measure, Page, targets } from './run.mjs'; import { screen } from './situations.mjs';
const SHORT = process.argv.includes('--short'), MINUTE = SHORT ? 7000 : 60000, OUT = path.join(WORK, 'two-hour.jsonl');
const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ── The service, made up ─────────────────────────────────────────────────────
const W = 'amber river lantern morning copper valley silver harbour gentle thunder golden meadow quiet ember northern garden'.split(' '), w = (i) => W[i % W.length];
const verse = (song, n) => [0, 1, 2, 3].map((l) => { const i = song * 5 + n * 3 + l; return `${w(i)[0].toUpperCase()}${w(i).slice(1)} ${w(i * 7 + n)} over the ${w(i + song + 5)}`; }).join('\n');
const SONGS = [0, 1, 2, 3, 4, 5].map((s) => [0, 1, 2, 3, 4].map((n) => verse(s, n)));
const WELCOME = ['Welcome to our church', 'Please switch phones to silent', 'Tea and cake afterwards', 'We begin in a moment'], NOTICES = ['Youth meeting on Friday at seven', 'Choir practice moves to Thursday', 'Food bank needs tins and rice', 'Lunch club starts again in May'];
const VERSES = ['John 3:16', 'Psalms 23:1', 'Romans 8:28', 'Genesis 1:1', 'Matthew 5:3', 'Philippians 4:13', 'Isaiah 40:31', 'Joshua 1:9', 'James 1:5', 'Hebrews 11:1', 'Micah 6:8'];

// ── What should be up, and what is ───────────────────────────────────────────
let should = { words: '' }, away = [], phase = 'before', faults = {}; // faults: name -> what the operator must be told while it lasts
const wrong = async () => {
  const { all } = await look(), want = norm(should.words), out = [];
  for (const n of [1, 2, 3, 4].filter((x) => !away.includes(x))) {
    const x = all.filter((y) => y.n === n), s = x[0], has = norm(s?.words);
    if (x.length !== 1) { out.push(`screen ${n}: ${x.length} windows`); continue; }
    if (n < 3 && (should.part ? !has.includes(want) : has !== want)) out.push(`screen ${n} shows “${s.words.slice(0, 80)}”, not “${should.words.slice(0, 80)}”`);
    if (n < 3 && should.clip && !(s.video && s.at > 0)) out.push(`screen ${n}: the video isn’t playing`);
    if (n < 3 && should.picture && !s.picture && !s.video) out.push(`screen ${n} has no picture`);
    if (n < 3 && s.broken) out.push(`screen ${n} has a broken picture`);
    if (n === 3 && (want ? !has || (!should.part && !want.includes(has)) : has)) out.push(`the lower third shows “${s.words.slice(0, 80)}”`);
    if (n === 4 && want && !has.includes(want.split(' ').slice(0, 3).join(' '))) out.push(`the stage doesn’t show “${should.words.slice(0, 40)}”: “${s.words.slice(0, 80)}”`);
  }
  return out;
};
const wrongs = [], times = [];
const check = async (what) => { let w; await until(async () => { w = await wrong(); return !w.length; }, 5000); if (w.length) { wrongs.push({ at: minute(), what, w }); console.log('FAILED', `${minute().toFixed(1)} min, ${what}:`, w.join('. ')); } };
// Presses something in the operator window, and times it to the frame where the new words are on each screen.
const press = async (what, body, next) => {
  const outs = []; for (const t of (await targets()).filter((x) => /(fullscreen|lowerthird)\.html/.test(x.url) && !/stream=1/.test(x.url))) try { outs.push(await Page.open(t.webSocketDebuggerUrl)); } catch {}
  const seen = !next.words ? [] : outs.map((p) => p.eval(`new Promise((done) => { const words = () => (${LOOK}).words, was = words(), t = Date.now(); (function f() { const now = words(); if (now && now !== was) done(Date.now()); else if (Date.now() - t > 6000) done(null); else requestAnimationFrame(f); })(); })`).catch(() => null)).map((x) => Promise.race([x, wait(9000).then(() => null)])); // a screen that has stopped drawing never answers
  await wait(30); const t = await cue.do(`${body}`); should = next; const at = await Promise.all(seen); for (const p of outs) p.close();
  if (seen.length && at.every(Boolean)) times.push({ at: minute(), ms: Math.max(...at) - t, what, faults: Object.keys(faults) }); else if (seen.length) note('no time for', what);
  await check(what);
};
const stroke = (k, code) => `document.activeElement?.blur?.(); const t = Date.now(); document.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${code}', bubbles: true, cancelable: true })); return t;`;
const go = (id) => `const e = document.querySelector('[data-item-id="${id}"]'); e.scrollIntoView({ block: 'nearest' }); const t = Date.now(); e.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return t;`;

let began; const minute = () => (began ? (Date.now() - began) / MINUTE : 0), at = async (m) => { const ms = began + m * MINUTE - Date.now(); if (ms > 0) await wait(ms); if (ms > 0 && Date.now() - began - m * MINUTE > 30000) throw new Error('the computer slept in the middle: the figures mean nothing, start again'); };
const plan = []; const then = (m, f) => plan.push([m, f]);

try {
  fs.rmSync(OUT, { force: true }); await open(); await screen(cue, 1); await screen(cue, 2); await screen(cue, 3, 'lowerthird'); await screen(cue, 4, 'stage');
  const tone = await add(files.tone), one = await add(files.one), two = await add(files.two), photo = await api(`return (await c.media.listAll()).find((m) => m.filename === 'photo1080.jpg');`);
  const item = async (type, ref_id, content, bg) => { const i = await api(`const [s] = await c.services.list(); return (await c.services.addItems(s.id, [${JSON.stringify({ item_type: type, ref_id, content })}]))[0];`); if (bg) await back(i, bg); return i; };
  const deck = await api(`return await c.presentations.create({ title: 'Welcome', slides: ${JSON.stringify(WELCOME.map((text, i) => ({ label: `${i}`, elements: [{ id: 'a', type: 'text', x: 10, y: 40, w: 80, h: 20, text, style: { fontSize: 90, color: '#ffffff' } }] })))} });`);
  const welcome = await item('presentation', deck.id ?? deck), songs = [];
  for (const [n, s] of SONGS.entries()) { const id = await api(`return await c.songs.create({ title: 'Made-up song ${n + 1}', sections: ${JSON.stringify(s.map((content, i) => ({ type: 'verse', label: `Verse ${i + 1}`, content })))} });`); songs.push(await item('song', id.id ?? id, null, n % 2 ? two : photo)); }
  const bible = await api(`const [b] = await c.bible.versions(); return b.id;`), readings = [];
  for (const [n, ref] of VERSES.entries()) { const p = await api(`return await c.bible.resolve(${bible}, '${ref}');`), text = p.verses?.[0]?.text ?? p.text; readings.push({ i: await item('scripture', bible, JSON.stringify(p), n > 2 && n < 6 ? one : photo), words: norm(text).split(' ').slice(0, 5).join(' '), part: true }); }
  const notices = []; for (const n of NOTICES) notices.push(await item('slide', null, n, photo));
  await reload(); await quiet(); const before = await saved();
  let line = server(); await wait(1000); await goLive(); ok('the stream is live', await until(async () => (await api(`return await c.output.stream.status();`)).state === 'live', 25000));

  // ── The order of service, in minutes ───────────────────────────────────────
  then(0, async () => { phase = 'countdown'; await api(`await c.output.countdown.show({ id: 3, mode: 'countdown', source: 'duration', durationSec: ${10 * MINUTE / 1000}, format: 'mm:ss', label: 'Starting soon', target: 'all', audioMediaId: ${tone.id}, audioLoop: true });`); });
  for (let m = 0; m < 10; m++) then(m + 0.2, () => press('a welcome slide', m % 4 ? stroke(' ', 'Space') : go(welcome), { words: WELCOME[m % 4] }));
  then(10, async () => { phase = 'songs'; await api(`await c.output.countdown.hide('all');`); });
  const sing = (n, m) => { for (const pass of [0, 1]) for (let s = 0; s < 5; s++) then(m + pass * 2.4 + s * 0.45 + 0.1, () => press(`song ${n + 1}, slide ${s + 1}`, s ? stroke(' ', 'Space') : go(songs[n]), { words: SONGS[n][s], picture: true })); then(m + 4.85, () => press('clear', stroke('Escape', 'Escape'), { words: '' })); };
  for (let n = 0; n < 5; n++) sing(n, 10 + n * 5);
  const update = { ok: true, isNewer: true, latest: '99.0.0', current: '1.0.0', notes: '' }; then(30.05, async () => { await cue.set({ update }); await wait(800); ok('a new version comes out: it doesn’t open over the service', !/99\.0\.0/.test((await opened()).join())); });
  const read = (n, m) => { const r = readings[n]; then(m, () => press(VERSES[n], go(r.i), { words: r.words, part: true, picture: true })); };
  then(35, async () => { phase = 'readings'; }); read(0, 35.2); read(1, 37); read(2, 38.5); then(39.8, () => press('clear', stroke('Escape', 'Escape'), { words: '' }));
  then(40, async () => { phase = 'notices'; await api(`await c.output.graphic.show({ id: 1, name: 'Ruth Adeyemi', title: 'Welcome team', target: 'all' }); await c.output.ticker.show({ id: 2, text: 'Tea after the service', speed: 100, target: 'all' });`); });
  for (let n = 0; n < 8; n++) then(40.2 + n * 1.2, () => press('a notice', go(notices[n % 4]), { words: NOTICES[n % 4], picture: true }));
  then(50, async () => { phase = 'video'; await api(`await c.output.graphic.hide('all'); await c.output.ticker.hide('all');`); await press('the video', go(tone.item), { words: '', clip: true }); });
  then(58, async () => { phase = 'sermon'; await api(`await c.output.stage.timer('set', ${40 * MINUTE / 1000}); await c.output.stage.timer('start');`); });
  for (let n = 3; n < 11; n++) { const m = 58.2 + (n - 3) * 5; read(n, m); if (n !== 5) then(m + 3, () => press('clear', stroke('Escape', 'Escape'), { words: '', picture: true })); }
  then(100, async () => { phase = 'prayer'; await api(`await c.output.stage.timer('reset');`); await press('a notice', go(notices[0]), { words: NOTICES[0], picture: true }); });
  then(105, async () => { phase = 'last song'; }); sing(5, 105); sing(5, 110);
  then(115.2, async () => { phase = 'closing'; await press('a closing slide', go(notices[1]), { words: NOTICES[1], picture: true }); });

  // ── What goes wrong ────────────────────────────────────────────────────────
  const mark = (name, end) => { console.log(`${minute().toFixed(1)} min: ${name}${end ? ' is over' : ''}`); fs.appendFileSync(OUT, `${JSON.stringify({ fault: name, end: !!end, at: minute() })}\n`); };
  const state = async () => (await api(`return await c.output.stream.status();`)).state, chip = () => cue.do(`return (document.body.innerText.match(/(Streaming [\\d:]+|Stream off for [\\d:]+, reconnecting|Stream error|Stream stopped|Starting stream…)/) || [''])[0];`);
  const lost = async (n, name) => { mark(name); away.push(n); faults[name] = new RegExp(`${n === 3 ? 'lowerthird' : 'fullscreen'} ${n} has no screen`); await cue.set({ unplugged: [n] }); await wait(1500); await check(name); };
  const found = async (n, name) => { await cue.set({ unplugged: [] }); delete faults[name]; ok(`${name}: it comes back`, await until(async () => (await look()).on(n).length === 1, 9000)); await wait(1500); away = away.filter((x) => x !== n); mark(name, true); await check(`${name}, plugged back in`); };
  then(53, () => lost(1, 'screen 1 unplugged')); then(56, () => found(1, 'screen 1 unplugged'));
  then(70, async () => { mark('no internet, and the live picture deleted'); line.kill('SIGKILL'); fs.rmSync(one.path); faults.picture = /“sunday-one\.jpg” has been deleted or moved/; await until(async () => /Stream off/.test(await chip()), 15000); ok('no internet: it says the stream is off', /Stream off/.test(await chip()), await chip()); await check('no internet, no picture'); await op('two-faults'); });
  then(73.15, async () => { delete faults.picture; }); // the next verse has another picture
  then(76, async () => { line = server(); ok('the internet is back: so is the stream', await until(async () => await state() === 'live', 45000), await state()); mark('no internet, and the live picture deleted', true); });
  then(88, async () => { mark('the connection goes quiet, and screen 2 unplugged'); line.kill('SIGSTOP'); await lost(2, 'screen 2 unplugged'); });
  then(95, async () => { ok('a quiet connection is noticed', /Stream off/.test(await chip()), await chip()); line.kill('SIGKILL'); line = server(); await found(2, 'screen 2 unplugged'); ok('and the stream comes back', await until(async () => await state() === 'live', 45000), await state()); mark('the connection goes quiet, and screen 2 unplugged', true); });
  then(103, async () => { mark('the disk is full'); fill(); faults.disk = /disk is full/; const said = await api(`const [s] = await c.songs.listAll(), f = await c.songs.get(s.id); try { await c.songs.update(s.id, { ...f, sections: [{ type: 'verse', content: 'la '.repeat(6e6) }] }); return 'saved'; } catch (e) { return e.message; }`); ok('a song that doesn’t fit is refused in words', /The disk is full, so the song wasn’t saved/.test(said), said); });
  then(110, async () => { empty(); delete faults.disk; mark('the disk is full', true); });

  // ── Every minute ───────────────────────────────────────────────────────────
  for (let m = 0.7; m < 119; m += SHORT ? 4 : 1) then(m, async () => {
    const w = await wrong(); if (w.length) await check('the minute’s look');
    const m0 = await measure(cue), s = await api(`return await c.output.stream.status();`), said = await until(async () => { const t = await told(); return Object.values(faults).every((re) => re.test(t)) && !(!Object.keys(faults).length && /^error|\| error/.test(t)) && { t }; }, 7000);
    if (!said) { wrongs.push({ at: minute(), what: 'told', w: [await told()] }); console.log('FAILED', `${minute().toFixed(1)} min, the operator is told:`, await told(), 'should be:', Object.values(faults).map(String).join(' and ') || 'nothing'); }
    fs.appendFileSync(OUT, `${JSON.stringify({ at: minute(), phase, faults: Object.keys(faults), should: should.words.slice(0, 60) || (should.clip ? 'the video' : 'no words'), shows: (await look()).all.map((x) => [x.n, x.words.slice(0, 60)]), told: said?.t ?? null, total: m0.total, cpu: m0.cpu, procs: m0.procs, video: m0.video, stream: { state: s.state, dropped: s.droppedFrames, sent: s.sentFrames }, load: m0.load, go: times.splice(0) })}\n`);
  });

  plan.sort((a, b) => a[0] - b[0]); began = Date.now(); console.log(`started ${new Date().toTimeString().slice(0, 5)}, ${plan.length} steps`);
  for (const [m, f] of plan) { await at(m); // out here: a computer that slept ends the run
    try { await f(); } catch (e) { failed(`${m} min`, e); if (cue.child.exitCode != null || cue.child.signalCode) throw new Error('Cue is no longer running'); } }
  await at(120); if (times.length) fs.appendFileSync(OUT, `${JSON.stringify({ at: minute(), go: times.splice(0) })}\n`);

  await api(`await c.output.stream.stop();`); ok('everything saved is there', same(await saved(), before), { before, now: await saved() });
  await cue.stop(); ok('it quits by itself', cue.child.exitCode === 0 || cue.child.signalCode === 'SIGTERM', { code: cue.child.exitCode, signal: cue.child.signalCode });
  await open({ fresh: false }); await wait(4000); ok('and opens again with everything', same(await saved(), before)); ok('with a good backup', !/backup/.test(await told()), await told()); await cue.stop();

  // ── The figures ────────────────────────────────────────────────────────────
  const rows = fs.readFileSync(OUT, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), gos = rows.flatMap((r) => r.go || []), ms = gos.map((g) => g.ms).sort((a, b) => a - b), mem = rows.filter((r) => r.total), near = (m) => mem.reduce((a, r) => (Math.abs(r.at - m) < Math.abs(a.at - m) ? r : a)).total;
  const slow = gos.reduce((a, g) => (g.ms > a.ms ? g : a)), video = mem.flatMap((r) => r.video.filter((v) => /fullscreen/.test(v.url) && v.playing));
  ok('no wrong screen, and nothing untrue said', !wrongs.length, wrongs.length);
  note('presses timed:', `${ms.length}, middle ${ms[ms.length >> 1]} ms, 95 in 100 within ${ms[Math.floor(ms.length * 0.95)]} ms, slowest ${slow.ms} ms (${slow.what}, minute ${slow.at.toFixed(1)}, ${slow.faults.join(' and ') || 'nothing wrong'})`);
  note('memory at 10, 60 and 120 minutes:', [10, 60, 120].map((m) => `${near(m)} MB`).join(', ')); note('highest:', `${Math.max(...mem.map((r) => r.total))} MB`);
  note('video frames dropped in the samples:', `${video.reduce((a, v) => a + v.dropped, 0)} in ${video.length} samples of 3 s`); note('stream frames dropped:', mem.at(-1).stream);
} catch (e) { failed('the run', e); }
console.log(bad || wrongs.length ? `\n${bad} failed, ${wrongs.length} wrong` : '\nthe whole service was right'); tidy(); process.exit(bad || wrongs.length ? 1 : 0);
