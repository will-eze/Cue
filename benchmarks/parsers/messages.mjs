// One message with several songs' FULL WORDS → one row per song, with its words whole.
//   node --experimental-detect-module benchmarks/parsers/messages.mjs [new|known]
// Real hymn words, 3–5 songs a message, in the layouts choirs send. The library is EMPTY
// ("new") or already holds every song ("known"). Correct = the song has a row of its own
// carrying exactly its words; missing / merged / split = 'miss', words changed = 'wrong'.
import fs from 'fs';
import { readSetList, buildIndex, words } from '../../src/shared/setlist-match.js';
import { score, rng } from './score.mjs';

const items = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items;
const LABEL = /^\s*(verse|chorus|chrous|refrain|bridge)\s*(\d*)\s*:?\s*$/i;
const songs = items.map((h, id) => {
  const secs = []; for (const l of h.lyrics.split(/\r?\n/)) { const m = LABEL.exec(l); if (m) secs.push({ type: m[1].toLowerCase(), n: +m[2] || null, lines: [] }); else if (l.trim() && secs.length) secs[secs.length - 1].lines.push(l.trim()); }
  return { id: id + 1, title: h.name, secs };
}).filter((s) => s.secs.length >= 2 && s.secs.every((x) => x.lines.length));
const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const body = (x) => x.lines.join('\n');
const sung = (s) => { const c = s.secs.find((x) => x.type !== 'verse'); return c ? s.secs.filter((x) => x.type === 'verse').flatMap((v) => [v, c]) : s.secs; };
const bare = (s) => sung(s).map(body).join('\n\n');
const labels = (s) => s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}\n${body(x)}`).join('\n\n');
const half = (s) => s.secs.map((x, i) => (i === 0 ? `${cap(x.type)} ${x.n ?? ''}]\n${body(x)}` : i === 1 ? `[${cap(x.type)}: Ada Obi & John Doe]\n${body(x)}` : body(x))).join('\n\n');
const LAYOUTS = {
  tune: {
    'bold titles, no labels': (ss) => ss.map((s) => `*${s.title}*\n\n${bare(s)}`).join('\n\n'),
    'bold titles, half-typed labels': (ss) => ss.map((s) => `*${s.title}*\n\n${half(s)}`).join('\n\n\n'),
    'numbered titles, no labels': (ss) => ss.map((s, i) => `${i + 1}. ${s.title}\n${bare(s)}`).join('\n\n'),
  },
  held: {
    'plain titles, no labels': (ss) => `Good morning all\n\n${ss.map((s) => `${s.title}\n\n${bare(s)}`).join('\n\n')}`,
    'plain titles, labels': (ss) => ss.map((s) => `${s.title}\n\n${labels(s)}`).join('\n\n'),
    'capital titles right above the words': (ss) => ss.map((s) => `${s.title.toUpperCase()}\n${bare(s)}`).join('\n\n\n'),
    'bold titles right above, key and blessing': (ss, p) => `${ss.map((s) => `*${s.title}* (Key ${p(['G', 'Bb', 'D'])})\n${bare(s)}`).join('\n\n')}\n\nGod bless you all`,
  },
};
const libOf = (known) => {
  const songs2 = known.map((s) => ({ id: s.id, title: s.title, author: null, firstLines: s.secs.map((x) => x.lines[0]) }));
  const text = new Map(known.map((s) => [s.id, s.secs.map(body).join('\n')]));
  const grams = new Map(known.map((s) => [s.id, new Set(words(`${s.title} ${text.get(s.id)}`))]));
  return { songs: songs2, index: buildIndex(songs2), textOf: (id) => text.get(id) || '',
    fts: (expr) => { const ts = expr.split(' OR ').map((t) => t.replace(/["*]/g, '')); return songs2.map((s) => ({ ...s, bm: -ts.filter((t) => [...grams.get(s.id)].some((w) => w.startsWith(t))).length })).filter((s) => s.bm).sort((a, b) => a.bm - b.bm).slice(0, 60); } };
};
const libs = { new: libOf([]), known: libOf(songs) };
for (const [split, seed] of [['tune', 3], ['held', 41]]) {
  for (const [name, f] of Object.entries(LAYOUTS[split])) for (const lib of process.argv[2] ? [process.argv[2]] : ['new', 'known']) {
    const r = rng(seed); const p = (a) => a[Math.floor(r() * a.length)];
    const cases = [];
    for (let k = 0; k < 25; k++) {
      const n = 3 + Math.floor(r() * 3); const set = [];
      while (set.length < n) { const s = p(songs); if (!set.includes(s)) set.push(s); }
      const { rows } = readSetList(f(set, p), libs[lib]);
      set.forEach((s, i) => cases.push({ s, rows, extra: rows.length - n, text: f([s], p), i }));
    }
    score(`message: ${name}, ${lib} songs`, split, cases, ({ s, rows, text }) => {
      if (lib === 'known') { const hit = rows.filter((x) => x.match?.id === s.id); return { result: hit.length === 1 ? 'ok' : 'miss', input: text, want: s.title, got: `${hit.length} rows for it, ${rows.length} rows in all` }; }
      const want = plain(s.secs.map(body).join(' '));
      const row = rows.find((x) => plain(x.input) === plain(s.title));
      if (!row?.parsed) return { result: 'miss', input: text, want: s.title, got: rows.map((x) => x.input).slice(0, 8).join(' | ') };
      const got = plain(row.parsed.sections.map((x) => x.content).join(' '));
      return { result: got === want ? 'ok' : 'wrong', input: text, want, got };
    });
  }
}
