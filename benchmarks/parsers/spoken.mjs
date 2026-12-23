// Spoken scripture references: node --experimental-detect-module benchmarks/parsers/spoken.mjs
// Correct = the LAST reference fired is exactly the one said (book, chapter, verses).
// wrong = a different reference was fired; confident = that wrong one reached Preview (≥ 0.8).
import fs from 'fs';
import { score, rng } from './score.mjs';
import * as synth from './cases/spoken.mjs';
import * as P from '../../src/main/scripture-detect/reference-parser.js';
import { BOOKS } from '../../src/main/db/bible-books.js';

const FLOOR = 0.6, PREVIEW = 0.8;
// Mirrors manager.js onCommitted/detectReference.
export function detect(text) {
  let recent = []; let fired = null;
  for (const u of text.split('|')) {
    const before = recent;
    recent = [...recent, ...u.trim().split(/\s+/).filter(Boolean)].slice(-40);
    // The old parser (no referenceInUtterance) only ever saw the last 12 words.
    const r = P.referenceInUtterance ? P.referenceInUtterance(before.slice(-12).join(' '), u, fired) : P.bestReference(recent.slice(-12).join(' '));
    if (r && r.confidence >= FLOOR) fired = r;
  }
  return fired;
}
const bookCh = (r) => r.replace(/:.*$/, '');
export function judge([text, want]) {
  const r = detect(text);
  const got = r ? `${r.ref} @${r.confidence.toFixed(2)}` : null;
  let result;
  if ((r?.ref ?? null) === want) result = 'ok';
  else if (!r) result = 'miss';
  else if (want && r.vStart == null && bookCh(want) === r.ref) result = 'miss'; // incomplete, not wrong
  else result = 'wrong';
  return { result, confident: result === 'wrong' && r.confidence >= PREVIEW, input: text, want, got };
}

const pos = (a) => a.filter((c) => c[1]); const neg = (a) => a.filter((c) => !c[1]);
for (const split of ['tune', 'held', 'final']) {
  score('spoken: said reference', split, pos(synth[split]), judge);
  score('spoken: ordinary speech', split, neg(synth[split]), judge);
}

// Every book × several forms, with random real verses.
const kjv = JSON.parse(fs.readFileSync(new URL('../../resources/bible/kjv.json', import.meta.url))).verses;
const byBook = new Map(); for (const v of kjv) { if (!byBook.has(v.book_num)) byBook.set(v.book_num, []); byBook.get(v.book_num).push(v); }
const FORMS = {
  tune: [(b, c, v) => `${b} chapter ${c} verse ${v}`, (b, c, v) => `turn to ${b} ${c} ${v}.`, (b, c, v) => `${b} ${c}, verse ${v}, the Bible says`, (b, c, v) => `verse ${v} of ${b} ${c}`],
  held: [(b, c, v) => `the book of ${b} chapter ${c} and verse ${v}`, (b, c, v) => `let us read ${b} ${c}.${v}`, (b, c, v) => `${b}, chapter ${c} | from verse ${v}`, (b, c, v) => `we read in ${b} ${c}:${v} that`],
};
const ORD = { 1: ['First', '1st'], 2: ['Second', '2nd'], 3: ['Third', '3rd'] };
for (const split of ['tune', 'held']) {
  const rand = rng(split === 'tune' ? 11 : 7331); const cases = [];
  for (const b of BOOKS) for (const f of FORMS[split]) {
    const vs = byBook.get(b.num); const v = vs[Math.floor(rand() * vs.length)];
    const m = /^([123]) (.+)$/.exec(b.name);
    const name = b.num === 19 ? 'Psalm' : m ? `${ORD[m[1]][rand() < 0.5 ? 0 : 1]} ${m[2]}` : b.name;
    cases.push([f(name, v.chapter, v.verse), `${b.name} ${v.chapter}:${v.verse}`]);
  }
  score('spoken: all 66 books', split, cases, judge);
}

// REAL transcripts: 30 references read by two people, six speech-to-text set-ups.
const T = ['John 3:16', 'Romans 8:28', 'Psalms 23:1', 'Philippians 4:13', 'Jeremiah 29:11', 'Habakkuk 2:3', 'Ecclesiastes 3:1', '1 Corinthians 13:4', '2 Timothy 3:16', '1 Thessalonians 5:17', 'Colossians 3:23', 'Deuteronomy 31:6', 'Zephaniah 3:17', 'Lamentations 3:22', 'Psalms 119:105', 'Isaiah 40:31', 'Proverbs 3:5', 'Matthew 6:33', 'Hebrews 11:1', 'Ephesians 2:8', 'Galatians 5:22', 'James 1:5', '1 Peter 5:7', '1 John 1:9', 'Jude 1:24', 'Revelation 21:4', 'Joshua 1:9', 'Micah 6:8', 'Nehemiah 8:10', 'Acts 2:38'];
const dir = new URL('../granite-eval/out/', import.meta.url);
for (const f of ['baseline-base.en-clip', 'baseline-base.en-vad', 'baseline-small.en-clip', 'baseline-small.en-vad', 'granite-4.0-1b-cpu.transcripts', 'granite-4.0-1b-cpu-kw.transcripts']) {
  const p = new URL(f + '.jsonl', dir); if (!fs.existsSync(p)) continue;
  const rows = fs.readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  score(`REAL ${f.replace('baseline-', 'whisper ').replace('.transcripts', '')}`, 'real', rows.map((r) => [r.transcript, T[+/(\d+)\.wav/.exec(r.file)[1] - 1]]), judge);
}

// False alarms over running text that contains no citations: the whole WEB Bible and the
// hymnal, read line by line with a passage already open (the hardest case for "verse N").
{
  const web = JSON.parse(fs.readFileSync(new URL('../../resources/bible/web.json', import.meta.url))).verses.map((v) => v.text);
  const hymns = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items.flatMap((h) => h.lyrics.split(/\n+/));
  for (const [name, lines] of [['WEB Bible text', web], ['hymn lines', hymns.filter((l) => !/^(verse|chorus|refrain)/i.test(l))]]) {
    let fires = 0, high = 0, before = '';
    for (const l of lines) {
      const text = l.replace(/[“”‘’]/g, "'");
      const r = P.referenceInUtterance ? P.referenceInUtterance(before.split(' ').slice(-12).join(' '), text, { bookNum: 45, chapter: 8 }) : P.bestReference(`${before} ${text}`.trim().split(/\s+/).slice(-12).join(' '));
      if (r && r.confidence >= FLOOR) { fires++; if (r.confidence >= PREVIEW) high++; if (process.env.SHOW_FIRES) console.log('  ', r.ref, r.confidence.toFixed(2), '|', before.slice(-40), '|', text.slice(0, 140)); }
      before = text;
    }
    console.log(`false alarms, ${name}: ${fires} in ${lines.length} lines (${high} reached Preview)`);
  }
}
