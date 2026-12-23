// Pasted set list → library songs.
//   node --experimental-detect-module benchmarks/parsers/setlist.mjs
// Correct = every pasted song gives one row, in order, matched to the right song (or to
// nothing, for a song the library does not have). A low-confidence right answer counts as
// correct (the operator sees it and ticks it) and is counted separately.
// confident wrong = a wrong song already ticked.
import fs from 'fs';
import { DatabaseSync } from 'node:sqlite';
import { readSetList, buildIndex, firstLyricLine } from '../../src/shared/setlist-match.js';
import { parseLyrics } from '../../src/shared/lyrics-parse.js';
import { score, rng } from './score.mjs';
import { MODERN, ABSENT, LINES, WRAPS, HAND } from './cases/setlist.mjs';

const ghs = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items;
const songs = [...ghs.map((h) => ({ title: `GHS ${h.number} - ${h.name}`, name: h.name, number: h.number, secs: parseLyrics(h.lyrics).sections.map((s) => s.content) })),
  ...MODERN.map(([title, ...secs]) => ({ title, name: title, secs }))].map((s, i) => ({ ...s, id: i + 1 }));
const db = new DatabaseSync(':memory:');
db.exec("CREATE VIRTUAL TABLE f USING fts5(sid UNINDEXED, title, content, author, tokenize='unicode61')");
const ins = db.prepare('INSERT INTO f VALUES (?,?,?,?)');
for (const s of songs) for (const c of s.secs) ins.run(s.id, s.title, c, '');
const q = db.prepare('SELECT sid AS id, title, author, bm25(f, 0, 8.0, 1.0, 4.0) AS bm FROM f WHERE f MATCH ? ORDER BY bm LIMIT 60');
const libSongs = songs.map((s) => ({ id: s.id, title: s.title, firstLines: s.secs.map(firstLyricLine).filter(Boolean).slice(0, 6) }));
const lib = { songs: libSongs, index: buildIndex(libSongs), textOf: (id) => songs[id - 1].secs.join('\n'), fts: (e) => q.all(e) };

const byName = new Map(songs.map((s) => [s.name.toLowerCase(), s]));
const find = (t) => { if (t == null) return null; const s = t.ghs ? songs.find((x) => x.number === t.ghs) : byName.get(t.toLowerCase()); if (!s) throw new Error(`not in library: ${JSON.stringify(t)}`); return s; };

// How people get a title wrong.
const bare = (t) => t.replace(/\s*\([^)]*\)/g, '');
const NOISE = {
  exact: (s) => bare(s.name),
  typo: (s, r) => { const t = bare(s.name); const at = [...t].map((c, i) => (/[a-z]/.test(c) && i > 1 ? i : -1)).filter((i) => i > 0); if (t.length < 9 || !at.length) return t; const i = at[Math.floor(r() * at.length)]; const k = r(); return k < 0.4 ? t.slice(0, i) + t.slice(i + 1) : k < 0.7 ? t.slice(0, i) + t[i] + t.slice(i) : t.slice(0, i - 1) + t[i] + t[i - 1] + t.slice(i + 1); },
  short: (s) => { const w = bare(s.name).split(' '); return w.length >= 5 ? w.slice(0, w.length - 1).join(' ') : w.join(' '); },
  firstLine: (s) => firstLyricLine(s.secs[0]).replace(/[,;.!?]+$/, ''),
  number: (s) => (s.number ? `GHS ${s.number}` : bare(s.name)),
};
const KINDS = ['exact', 'exact', 'exact', 'exact', 'typo', 'typo', 'short', 'firstLine', 'number', 'absent'];
function lists(split, seed, n) {
  if (split === 'final') split = 'held'; // new lists, same line styles as held
  const r = rng(seed); const p = (a) => a[Math.floor(r() * a.length)];
  return Array.from({ length: n }, () => {
    const style = p(LINES[split]); const used = new Set(); const want = [], lines = [], kinds = [];
    for (let i = 1; i <= 6; i++) {
      const kind = p(KINDS); let s;
      if (kind === 'absent') { let a; do a = p(ABSENT[split]); while (used.has(a)); used.add(a); want.push(null); lines.push(style(a, i, p)); kinds.push(kind); continue; }
      do s = r() < 0.5 ? p(songs.slice(ghs.length)) : p(songs.slice(0, ghs.length)); while (used.has(s.id) || (kind === 'firstLine' && !firstLyricLine(s.secs[0])));
      used.add(s.id); want.push(s); kinds.push(kind); lines.push(style(NOISE[kind](s, r), i, p));
    }
    return { text: p(WRAPS[split])(lines), want, kinds };
  });
}

let ticked = 0, suggested = 0;
function perSong(cases) {   // align rows to wanted songs (in order), score each slot
  const out = [];
  for (const c of cases) {
    const rows = readSetList(c.text, lib).rows;
    // Longest common subsequence of wanted songs and rows.
    const id = (x) => x?.id ?? null, W = c.want, usedRows = new Set();
    const L = Array.from({ length: W.length + 1 }, () => new Array(rows.length + 1).fill(0));
    for (let i = W.length - 1; i >= 0; i--) for (let k = rows.length - 1; k >= 0; k--) L[i][k] = id(W[i]) === id(rows[k].match) ? 1 + L[i + 1][k + 1] : Math.max(L[i + 1][k], L[i][k + 1]);
    let k = 0;
    const pick = W.map((w, i) => { while (k < rows.length && L[i][k] && L[i][k] === L[i][k + 1]) k++; if (k < rows.length && id(w) === id(rows[k].match) && L[i][k] === 1 + L[i + 1][k + 1]) { usedRows.add(k); return rows[k++]; } return null; });
    const left = rows.filter((_, k) => !usedRows.has(k));
    c.want.forEach((w, i) => {
      const input = `${c.kinds?.[i] ?? 'hand'}: ${c.text}`; const want = w?.title ?? '(not in library)';
      if (pick[i]) { if (w) RANKHIGH.has(pick[i].confidence) ? ticked++ : suggested++; out.push({ result: 'ok' }); return; }
      const bad = left.find((x) => x.match && !x.done); if (bad) bad.done = true;
      out.push({ result: bad ? 'wrong' : 'miss', confident: bad && RANKHIGH.has(bad.confidence), input: c.text.split(/\r?\n/).filter(Boolean).join(' ⏎ '), want: `${c.kinds?.[i] ?? 'hand'} → ${want}`, got: rows.map((x) => `${x.match?.title ?? '∅ ' + x.input}(${x.confidence})`).join(' · ') });
    });
    if (rows.length > c.want.length) extras.push(`${rows.length - c.want.length} extra row(s): ${rows.map((x) => x.match?.title ?? '∅ ' + x.input).join(' · ')}`);
  }
  return out;
}
const RANKHIGH = new Set(['exact', 'high']);
let extras = [];
for (const [split, seed] of [['tune', 7], ['held', 4242], ['final', 60606]]) {
  for (const [name, cases] of [['generated', lists(split, seed, 60)], ['hand-written', HAND[split].map(([text, w]) => ({ text, want: w.map(find) }))]]) {
    ticked = suggested = 0; extras = [];
    score(`set list: ${name}`, split, perSong(cases), (x) => x);
    console.log(`   right songs already ticked ${ticked}, needing a tick ${suggested}; lists with extra rows ${extras.length}/${cases.length}`);
    if (split === 'tune' && !process.env.QUIET) extras.forEach((e) => console.log('   ', e));
  }
}
