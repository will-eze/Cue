// Pasted lyrics → sections.   node --experimental-detect-module benchmarks/parsers/lyrics.mjs
// Real hymn words (bundled hymnal), re-typed in SYNTHETIC layouts. Correct = the whole song
// comes out exactly: every section's type and text, in sung order (arrangement expanded).
// Any lost or changed word, or a label / singer name left in the text, is 'wrong'; text right
// but a boundary or type off is 'miss'.
import fs from 'fs';
import { parseLyrics } from '../../src/shared/lyrics-parse.js';
import { score, rng } from './score.mjs';

const items = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items;
const LABEL = /^\s*(verse|chorus|chrous|refrain|bridge)\s*(\d*)\s*:?\s*$/i;
const songs = items.map((h) => {
  const secs = []; for (const l of h.lyrics.split(/\r?\n/)) { const m = LABEL.exec(l); if (m) secs.push({ type: m[1].toLowerCase().replace("chrous", "chorus"), n: +m[2] || null, lines: [] }); else if (l.trim() && secs.length) secs[secs.length - 1].lines.push(l.trim()); }
  return { name: h.name, number: h.number, secs };
}).filter((s) => s.secs.length >= 2 && s.secs.every((x) => x.lines.length)
  // Two hymns carry an unlabelled "Chorus: words" line, so their true sections aren't known.
  && !s.secs.some((x) => x.lines.some((l) => /^\s*(chorus|refrain|verse \d)\b.*:/i.test(l))));
// Sung order: the chorus comes round after every verse.
const sung = (s) => { const c = s.secs.find((x) => x.type !== 'verse'); return c ? s.secs.filter((x) => x.type === 'verse').flatMap((v) => [v, c]) : s.secs; };
const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

const S1 = ['Mary', 'Sis Ada', 'Tolu', 'Bro James'], S2 = ['Chidi', 'Aunty Grace', 'Min. Kemi', 'Deborah & Sam'];
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const body = (x) => x.lines.join('\n');
const once = (order, first, again) => { const seen = new Set(); return order.map((x) => { if (seen.has(x)) return again(x); seen.add(x); return first(x); }); };
// layout(song, pick) → { text, labelled, order }
const LAYOUTS = {
  tune: {
    'labels, chorus once': (s) => ({ text: s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}\n${body(x)}`).join('\n\n'), order: s.secs }),
    'bold labels with singers': (s, p) => ({ text: sung(s).map((x) => `*${cap(x.type)} ${x.n ?? ''} - ${p(S1)}*\n${body(x)}`).join('\n\n'), order: sung(s) }),
    'repeat chorus note': (s) => ({ text: `${s.name}\n\n${once(sung(s), (x) => `${x.type.toUpperCase()} ${x.n ?? ''}\n${body(x)}`, () => 'Repeat Chorus').join('\n\n')}`, order: sung(s) }),
    'no labels': (s) => ({ text: sung(s).map(body).join('\n\n'), order: sung(s), unlabelled: true }),
    'numbered stanzas, Chorus:': (s) => ({ text: s.secs.map((x) => (x.type === 'verse' ? `${x.n}. ${body(x)}` : `Chorus:\n${body(x)}`)).join('\n\n'), order: s.secs }),
    'voice parts and x2': (s) => ({ text: s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}${x.type === 'verse' ? '' : ' x2'}\n(All)\n${body(x)}`).join('\n\n'), order: s.secs }),
    'SongSelect footer': (s) => ({ text: `${s.name}\n\n${s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}\n${body(x)}`).join('\n\n')}\n\nCCLI Song # 1234567\n© Public Domain\nFor use solely with the SongSelect Terms of Use. All rights reserved.\nCCLI License # 987654`, order: s.secs }),
  },
  held: {
    'square brackets, no gaps': (s) => ({ text: s.secs.map((x) => `[${cap(x.type)}${x.n ? ' ' + x.n : ''}]\n${body(x)}`).join('\n'), order: s.secs }),
    'short labels V1 / CH': (s) => ({ text: sung(s).map((x) => `${x.type === 'verse' ? 'V' + x.n : 'CH'}:\n${body(x)}`).join('\n\n'), order: sung(s) }),
    'singer first, chorus noted': (s, p) => ({ text: `*${s.name.toUpperCase()}*\n${once(sung(s), (x) => `${p(S2)}: ${cap(x.type)} ${x.n ?? ''}\n${body(x)}`, () => '(Chorus)').join('\n\n')}`, order: sung(s) }),
    'no labels, title on top': (s) => ({ text: `${s.name}\n\n${sung(s).map(body).join('\n\n')}`, order: sung(s), unlabelled: true, title: true }),
    'label on the first line': (s) => ({ text: s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}: ${body(x)}`).join('\n\n'), order: s.secs }),
    'chord lines': (s, p) => ({ text: s.secs.map((x) => `${cap(x.type)} ${x.n ?? ''}\n${x.lines.map((l) => `${p(['G       C      D', 'Am   F  C/E   G', 'Bb        Eb'])}\n${l}`).join('\n')}`).join('\n\n'), order: s.secs }),
    'ordinal words, all caps': (s) => ({ text: s.secs.map((x) => `${x.n ? ['FIRST', 'SECOND', 'THIRD', 'FOURTH', 'FIFTH', 'SIXTH', '7TH', '8TH'][x.n - 1] + ' ' : ''}${x.type.toUpperCase()}\n${body(x).toUpperCase()}`).join('\n\n'), order: s.secs }),
  },
};
const judge = (c) => {
  const r = parseLyrics(c.text, { detectTitle: true });
  const got = (r.arrangement?.length ? r.arrangement : r.sections.map((_, i) => i)).map((i) => r.sections[i]);
  const G = got.map((x) => plain(x.content)), W = c.order.map((x) => plain(body(x)));
  const sameText = new Set(G).size && G.join(' ').replace(/ /g, '') === W.join(' ').replace(/ /g, '');
  const bounds = G.length === W.length && G.every((g, i) => g === W[i]);
  const types = c.unlabelled || got.every((x, i) => x.type === c.order[i]?.type);
  const first = G.findIndex((g, i) => g !== W[i]);
  return { result: bounds && types ? 'ok' : sameText ? 'miss' : 'wrong', input: c.text, want: `#${c.number} ` + (first >= 0 ? `[${first}] ${W[first]}` : c.order.map((x) => x.type).join(',')), got: first >= 0 ? `(${G.length} vs ${W.length}) [${first}] ${G[first]}` : got.map((x) => x.type).join(',') };
};
for (const [split, seed, odd] of [['tune', 5, 0], ['held', 77, 1]]) {
  const r = rng(seed); const p = (a) => a[Math.floor(r() * a.length)];
  const mine = songs.filter((_, i) => i % 2 === odd);
  for (const [name, f] of Object.entries(LAYOUTS[split])) score(`lyrics: ${name}`, split, mine.map((s) => ({ number: s.number, ...f(s, p) })), judge);
}
console.log(`${songs.length} hymns used`);
