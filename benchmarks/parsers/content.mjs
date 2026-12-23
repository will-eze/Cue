// Recognising a verse from its words (the no-model path in lexical-index.js).
//   node --experimental-detect-module benchmarks/parsers/content.mjs
// Quotes are random real verses with speech-to-text style damage (words dropped / misheard).
// Correct = the verse being quoted (or one with identical words). wrong = another verse.
import fs from 'fs';
import { db } from './db-stub.mjs';
import { score, rng } from './score.mjs';
const lex = await import('../../src/main/scripture-detect/lexical-index.js');

const load = (f) => JSON.parse(fs.readFileSync(new URL(`../../resources/bible/${f}.json`, import.meta.url))).verses.map((v) => ({ ...v, text: v.text.replace(/\/f[\s\S]*?\/f\*?/g, '') }));
const kjv = load('kjv'), web = load('web');
db.exec('CREATE TABLE bible_verses(version_id INT, book_name TEXT, book_num INT, chapter INT, verse INT, text TEXT)');
const ins = db.prepare('INSERT INTO bible_verses VALUES (1,?,?,?,?,?)');
db.exec('BEGIN'); for (const v of kjv) ins.run(v.book_name, v.book_num, v.chapter, v.verse, v.text); db.exec('COMMIT');
const key = (v) => `${v.book_num}:${v.chapter}:${v.verse}`;
const webAt = new Map(web.map((v) => [key(v), v]));
const norm = (t) => t.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();

// The defaults of the "balanced" preset in manager.js.
const GATES = { lexicalMinWords: 3, lexicalMinShared: 2, lexicalMinScore: 0.5, lexicalMinMargin: 0.08 };
const FILL = 'and you know my brothers and sisters this is what the word of the lord is telling us today so please listen well because when i was a young man we used to say these things in the house every morning before school'.split(' ');
const SUB = 'the a in on there said well right people going really very some thing'.split(' ');
const damage = (ws, r, rate = 0.1) => ws.flatMap((w) => { const x = r(); return x < rate / 2 ? [] : x < rate ? [SUB[Math.floor(r() * SUB.length)]] : [w]; });
const say = (v) => v.text.replace(/[^A-Za-z' ]+/g, ' ').trim().split(/\s+/);

function make(seed, n) {
  const r = rng(seed); const pick = () => kjv[Math.floor(r() * kjv.length)];
  const long = (min) => { let v; do v = pick(); while (say(v).length < min || !webAt.has(key(v))); return v; };
  const out = { 'whole verse, same translation': [], '12 words of it, same translation': [], 'other translation (KJV loaded, WEB read)': [], 'quote after other talk': [], 'reading on, two verses': [] };
  for (let i = 0; i < n; i++) {
    let v = long(10); out['whole verse, same translation'].push({ q: damage(say(v), r).slice(-25), v: [v] });
    v = long(16); const ws = say(v); const at = Math.floor(r() * (ws.length - 12)); out['12 words of it, same translation'].push({ q: damage(ws.slice(at, at + 12), r), v: [v] });
    v = long(12); out['other translation (KJV loaded, WEB read)'].push({ q: damage(say(webAt.get(key(v))), r).slice(-25), v: [v] });
    v = long(12); const f = Math.floor(r() * 20); out['quote after other talk'].push({ q: [...FILL.slice(f, f + 12), ...damage(say(v).slice(0, 13), r)].slice(-25), v: [v] });
    let k; do k = Math.floor(r() * (kjv.length - 1)); while (kjv[k].chapter !== kjv[k + 1].chapter || say(kjv[k]).length < 10 || say(kjv[k + 1]).length < 10);
    out['reading on, two verses'].push({ q: damage([...say(kjv[k]), ...say(kjv[k + 1])], r).slice(-25), v: [kjv[k], kjv[k + 1]] });
  }
  return out;
}
if (global.gc) gc();
const heap = () => { const m = process.memoryUsage(); return (m.heapUsed + m.arrayBuffers) / 1048576; };
const h0 = heap(), b0 = performance.now(); lex.build(1); const took = performance.now() - b0; if (global.gc) gc();
console.log(`index: built in ${took.toFixed(0)} ms, holds ${(heap() - h0).toFixed(1)} MB`);
const HIGH = 0.8;
const judge = (c) => {
  const m = lex.match(1, c.q.join(' '), GATES);
  const same = m.ok && c.v.some((v) => `${v.book_name} ${v.chapter}:${v.verse}` === m.hit.ref || norm(v.text) === norm(kjv.find((x) => key(x) === `${m.hit.bookNum}:${m.hit.chapter}:${m.hit.verse}`).text));
  return { result: same ? 'ok' : m.ok ? 'wrong' : 'miss', confident: m.ok && !same && m.score >= HIGH, input: c.q.join(' '), want: c.v.map((v) => `${v.book_name} ${v.chapter}:${v.verse}`).join(' / '), got: m.ok ? `${m.hit.ref} ${m.score.toFixed(2)} margin ${m.margin.toFixed(2)}` : `${m.reason} ${m.score?.toFixed(2) ?? ''} ${m.margin?.toFixed(2) ?? ''}` };
};
for (const [split, seed] of [['tune', 101], ['held', 90210], ['final', 777001]]) for (const [name, cases] of Object.entries(make(seed, 200))) score(`verse by its words: ${name}`, split, cases, judge);

// Famous verses, quoted the way people quote them.
const FAMOUS = [['John', 3, 16], ['Psalms', 23, 1], ['Philippians', 4, 13], ['Romans', 8, 28], ['Jeremiah', 29, 11], ['Isaiah', 40, 31], ['Proverbs', 3, 5], ['Joshua', 1, 9], ['Matthew', 6, 33], ['Matthew', 11, 28], ['Romans', 12, 2], ['2 Timothy', 1, 7], ['Hebrews', 11, 1], ['1 Peter', 5, 7], ['Isaiah', 53, 5], ['John', 14, 6], ['Ephesians', 2, 8], ['Galatians', 2, 20], ['Psalms', 119, 105], ['Romans', 10, 9], ['1 John', 1, 9], ['2 Chronicles', 7, 14], ['Malachi', 3, 10], ['Revelation', 3, 20], ['Acts', 1, 8], ['Psalms', 46, 1], ['Lamentations', 3, 22], ['Micah', 6, 8], ['1 Corinthians', 10, 13], ['Isaiah', 41, 10], ['Psalms', 34, 8], ['Hebrews', 13, 8], ['John', 10, 10], ['Romans', 5, 8], ['Colossians', 3, 23], ['James', 1, 5], ['Matthew', 28, 19], ['Isaiah', 54, 17], ['Psalms', 91, 1], ['Deuteronomy', 31, 6]];
for (const [name, src] of [['KJV words', kjv], ['WEB words, KJV loaded', web]]) score(`verse by its words: 40 famous verses, ${name}`, 'both', FAMOUS.map(([b, c, n]) => { const at = (l) => l.find((v) => v.book_name === b && v.chapter === c && v.verse === n); return { q: say(at(src)).slice(-25), v: [at(kjv)] }; }), judge);

// Must stay quiet: hymns being sung, and ordinary preaching (SYNTHETIC).
const hymns = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items.map((h) => h.lyrics.replace(/(?:Verse|Chorus|Refrain)[^\n]*:/gi, ' ').replace(/[^A-Za-z' ]+/g, ' ').trim().split(/\s+/));
const quiet = [];
for (const [i, h] of hymns.entries()) for (const at of [0, 40]) if (h.length > at + 25) quiet.push({ q: h.slice(at, at + 25), i });
const { TALK } = await import('./cases/talk.mjs');
const jq = (c) => { const m = lex.match(1, c.q.join(' '), GATES); return { result: m.ok ? 'wrong' : 'ok', confident: m.ok && m.score >= HIGH, input: c.q.join(' '), want: null, got: m.ok ? `${m.hit.ref} ${m.score.toFixed(2)} ${m.margin.toFixed(2)}` : null }; };
score('stays quiet: hymns', 'tune', quiet.filter((c) => c.i % 2 === 0), jq);
score('stays quiet: hymns', 'held', quiet.filter((c) => c.i % 2 === 1), jq);
const talk = TALK.map((t) => ({ q: t.replace(/[^A-Za-z' ]+/g, ' ').trim().split(/\s+/).slice(-25) }));
score('stays quiet: preaching', 'tune', talk.filter((_, i) => i % 2 === 0), jq);
score('stays quiet: preaching', 'held', talk.filter((_, i) => i % 2 === 1), jq);
const t0 = process.hrtime.bigint(); for (let i = 0; i < 200; i++) lex.match(1, quiet[i].q.join(' '), GATES);
console.log(`speed: ${(Number(process.hrtime.bigint() - t0) / 2e8).toFixed(2)} ms per match`);
