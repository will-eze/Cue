// node benchmarks/singing/score.test.mjs     made-up words and times
import assert from 'node:assert/strict';
import { alike, endsAt, norm, whichSong } from './follow.mjs'; import { run, tally } from './score.mjs'; import { agree, fromSound, fromWords, placed } from './sheet.mjs';
const slides = [{ type: 'verse', words: 'Amber river lantern morning\ncopper valley silver harbour' }, { type: 'chorus', words: 'Gentle thunder golden meadow\nquiet ember northern garden' }, { type: 'verse', words: 'Seven sparrows cross the orchard\nwinter kettles hum at midday' }];
assert.ok(alike('saviour', 'savior') > 0.6 && !alike('river', 'garden') && !alike('a', 'i'));
const song = norm(slides.map((s) => s.words).join(' ')), fit = endsAt(song, norm('uh copper valley silver')); assert.equal(song[fit.indexOf(Math.max(...fit))], 'silver');

// Sings the slides in this order, a word every 0.6 s and `gap` seconds between slides, heard `delay` seconds late.
const sing = (order, gap = 1.5, delay = 0.8) => { const words = [], changes = []; let t = 5; for (const s of order) { changes.push({ t, slide: s }); for (const w of norm(slides[s].words)) { words.push({ t, w }); t += 0.6; } t += gap; }
  const heard = []; for (let x = 5; x < t + 3; x += 0.5) heard.push({ t: x + delay, text: words.filter((w) => w.t + 0.5 <= x && w.t > x - 6).map((w) => w.w).join(' ') }); return { changes, heard }; };
const go = (order, way, ...a) => { const s = sing(order, ...a); return tally([run(slides, s.heard, s.changes, { way })]); };
let r = go([0, 1, 2, 1], 'words'); assert.equal(r.changes, 3); assert.equal(r.wrong, 0); assert.equal(r.never, 0); assert.equal(r.late, 3, 'words alone are only heard after they are sung');
r = go([0, 1, 2, 1], 'order'); assert.equal(r.right, 3, JSON.stringify(r)); assert.equal(r.wrong, 0);
r = go([0, 2, 1], 'words'); assert.equal(r.never, 0, 'a skipped chorus is found by its words'); assert.equal(r.wrong, 0);
r = go([0, 1, 2, 1], 'order', 8); assert.equal(r.early, 3, 'a long gap: offered too soon'); r = go([0, 1, 2, 1], 'timed', 8); assert.ok(r.right >= 2, `it learns the gap: ${JSON.stringify(r)}`);
// The counting itself.
const t = tally([{ offers: [1, 2, 3], after: [{}], changes: [{ t: 10, offered: 8, wrong: [] }, { t: 20, offered: 17.9, wrong: [] }, { t: 30, offered: 31.1, wrong: [{}] }, { t: 40, offered: null, wrong: [] }] }]);
assert.equal(tally([{ offers: [1, 2], after: [], changes: [{ t: 10, unsure: true, n: 2, offered: 3, wrong: [{}] }] }]).offers, 0, 'what the sheet is unsure of counts for nothing');
assert.deepEqual([t.right, t.early, t.late, t.never, t.wrong, t.offers], [1, 1, 1, 1, 2, 3]);
assert.equal(whichSong(slides.map((s, i) => ({ id: i, words: s.words })), 'um golden meadow quiet amber')[0].id, 1);

// The answer sheet, both ways: verse, chorus, chorus again, verse.
{ const order = [0, 1, 1, 2], sung = sing(order), words = []; let t = 5; for (const s of order) { for (const w of norm(slides[s].words)) { if (w !== 'river') words.push({ w: w === 'thunder' ? 'under' : w, t }); t += 0.6; } t += 1.5; }
  const a = fromWords(slides, words); assert.deepEqual(a.map((x) => x.slide), order); a.forEach((x, i) => assert.ok(Math.abs(x.t - sung.changes[i].t) < 0.7, `${x.t} ${sung.changes[i].t}`));
  const letters = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz '].map((c, i) => [c, i + 1])), frames = [], say = (l) => { const f = new Float32Array(28).fill(-6); f[l] = -0.1; frames.push(f); }; const starts = [];
  for (let i = 0; i < 100; i++) say(0); for (const s of order) { starts.push(frames.length * 0.02); for (const w of norm(slides[s].words)) { for (const c of w) { say(letters[c]); say(0); say(0); } say(letters[' ']); } for (let i = 0; i < 60; i++) say(0); }
  const b = fromSound(slides, frames, letters, 0); assert.deepEqual(b.map((x) => x.slide), order); b.forEach((x, i) => assert.ok(Math.abs(x.t - starts[i]) < 0.1));
  const c = placed(slides, order, frames, letters, 0); c.forEach((x, i) => assert.ok(Math.abs(x.t - starts[i]) < 0.1, `${x.t} ${starts[i]}`)); assert.equal(agree(a, [], 1.5, a).kept.length, 4);
  const both = agree([{ t: 1, slide: 0 }, { t: 9, slide: 1 }], [{ t: 2, slide: 0 }, { t: 20, slide: 1 }]); assert.deepEqual([both.kept.length, both.onlyWords.length, both.onlySound.length], [1, 1, 1]); assert.equal(both.kept[0].t, 1.5); }
console.log('singing: passed');
