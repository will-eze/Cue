// Web lyric pages → text → sections, and sheet-music OCR lines → sections.
//   node --experimental-detect-module benchmarks/parsers/pages.mjs
// SYNTHETIC page shells and OCR noise around real hymn words. Correct = every section, exact
// words, right type, nothing from the page left in. No network and no OCR model is used.
import fs from 'fs';
import { extractGeneric, extractGeniusLyrics } from '../../src/main/songs/song-scrape.js';
import { parseLyrics } from '../../src/shared/lyrics-parse.js';
import { structureSheet } from '../../src/renderer/ocr/sheetParse.js';
import { score, rng } from './score.mjs';

const LABEL = /^\s*(verse|chorus|chrous|refrain|bridge)\s*(\d*)\s*:?\s*$/i;
const songs = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items.map((h) => {
  const secs = []; for (const l of h.lyrics.split(/\r?\n/)) { const m = LABEL.exec(l); if (m) secs.push({ type: m[1].toLowerCase().replace('chrous', 'chorus'), n: +m[2] || null, lines: [] }); else if (l.trim() && secs.length) secs[secs.length - 1].lines.push(l.trim()); }
  return { name: h.name, number: h.number, secs };
}).filter((s) => s.secs.length >= 2 && s.secs.every((x) => x.lines.length && !x.lines.some((l) => /^\s*(chorus|refrain|verse \d)\b.*:/i.test(l))));
const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const esc = (t) => t.replace(/&/g, '&amp;').replace(/’/g, '&#8217;');
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const lab = (x) => `${cap(x.type)}${x.n ? ' ' + x.n : ''}`;
const NAV = '<header><nav><a href="/">Home</a> <a href="/songs">Songs</a> <a href="/artists">Artists</a></nav><form><input placeholder="Search"></form></header>';
const REL = '<div class="related"><h3>Related songs</h3><ul><li><a href="/1">Another Song</a></li><li><a href="/2">One More Song</a></li><li><a href="/3">Third Song</a></li></ul></div>';
const FOOT = '<footer><p>Copyright 2026 Example Lyrics. All rights reserved.</p><a href="/privacy">Privacy policy</a></footer>';
const page = (s, b) => `<!DOCTYPE html><html><head><title>${esc(s.name)} Lyrics | Example</title><script>var a=1;</script></head><body>${NAV}${b}${FOOT}</body></html>`;
const PAGES = {
  tune: {
    'lyrics div with br': (s) => page(s, `<h1>${esc(s.name)}</h1><div class="lyrics">${s.secs.map((x) => `${lab(x)}<br>\n${x.lines.map(esc).join('<br>\n')}`).join('<br>\n<br>\n')}</div>${REL}`),
    'paragraph per stanza': (s) => page(s, `<article class="entry-content"><p>${s.secs.map((x) => `<strong>${lab(x)}</strong><br/>${x.lines.map(esc).join('<br/>')}`).join('</p><p>')}</p></article>${REL}`),
    'Genius': (s) => `<html><body><div data-lyrics-container="true" class="x"><div data-exclude-from-selection="true">12 Contributors<h2>${esc(s.name)} Lyrics</h2></div>${s.secs.map((x) => `[${lab(x)}]<br/>${x.lines.map((l) => `<a href="/1"><span>${esc(l)}</span></a>`).join('<br/>')}`).join('<br/><br/>')}</div></body></html>`,
  },
  held: {
    'pre block': (s) => page(s, `<div id="content"><pre>${s.secs.map((x) => `${lab(x)}:\n${x.lines.map(esc).join('\n')}`).join('\n\n')}</pre></div>${REL}`),
    'div per line, sidebar': (s) => page(s, `<aside>${REL}</aside><main><div class="song-lyrics">${s.secs.map((x) => `<div class="stanza"><div>[${lab(x)}]</div>${x.lines.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`).join('\n')}</div><div class="comments"><p>Great song, I love it!</p></div></main>`),
    'unmarked table cell': (s) => page(s, `<table><tr><td><a href="/a">A</a> <a href="/b">B</a></td><td>${s.secs.map((x) => `<b>${lab(x)}</b><br>${x.lines.map(esc).join('<br>')}`).join('<br><br>')}</td></tr></table>`),
    'blog with an introduction': (s) => page(s, `<div class="post-content"><p>This hymn has been loved by churches for many years, and in this post we share the full words so that your choir can learn it before Sunday morning.</p>${s.secs.map((x) => `<p>${lab(x)}<br>${x.lines.map(esc).join('<br>')}</p>`).join('')}</div>${REL}`),
  },
  // Written after the fixes 'held' led to.
  final: {
    'list items, notes after': (s) => page(s, `<section class="main-content"><h2>${esc(s.name)}</h2><ul>${s.secs.map((x) => `<li>${lab(x).toUpperCase()}<br/>${x.lines.map(esc).join('<br/>')}</li>`).join('')}</ul><p>The writer finished these words late one evening after a long illness, and the tune was added by a friend who heard them read aloud at a small meeting in the village.</p></section>${REL}`),
    'span per line, no hints': (s) => page(s, `<div class="c1"><div class="c2">${s.secs.map((x) => `<p>(${lab(x)})</p><p>${x.lines.map((l) => `<span>${esc(l)}</span>`).join('<br>')}</p>`).join('')}</div></div>`),
  },
};
const compare = (got, s, input) => {
  const G = got.map((x) => plain(x.content)), W = s.secs.map((x) => plain(x.lines.join('\n'))); const i = W.findIndex((w, k) => w !== G[k]);
  const ok = i < 0 && G.length === W.length && got.every((x, k) => x.type === s.secs[k].type);
  return { result: ok ? 'ok' : G.join(' ') === W.join(' ') ? 'miss' : 'wrong', input: `#${s.number} ${input}`, want: `${W.length}: [${i}] ${W[i] ?? s.secs.map((x) => x.type)}`, got: `${G.length}: [${i}] ${G[i] ?? got.map((x) => x.type)}` };
};
// OCR: syllables pulled apart under the notes, chord rows, tempo words, credits, page furniture.
const split = (w, r) => (/^[a-z]{6,}[,.;!]?$/.test(w) && r() < 0.5 ? `${w.slice(0, 3)}- ${w.slice(3)}` : w);
const sing = (l, r) => l.split(' ').map((w) => split(w, r)).join(' ');
const SHEETS = {
  tune: {
    'numbered verses, chords, tempo': (s, r) => [s.name, 'Words: Isaac Example', 'Music: Example Tune', 'Moderato', 'G   C   D', ...s.secs.flatMap((x) => [...(x.type === 'verse' ? [`${x.n}. ${sing(x.lines[0], r)}`] : [cap(x.type), sing(x.lines[0], r)]), ...x.lines.slice(1).flatMap((l, i) => (i % 3 ? [sing(l, r)] : ['Am   F', sing(l, r)]))]), '© Public Domain'],
    'inline Chorus:': (s, r) => [s.name.toUpperCase(), 'John Example, 1779', '4', ...s.secs.flatMap((x) => [x.type === 'verse' ? `${x.n}) ${sing(x.lines[0], r)}` : `Chorus: ${sing(x.lines[0], r)}`, ...x.lines.slice(1).map((l) => sing(l, r))])],
  },
  held: {
    'number on its own line': (s, r) => [s.name, 'arr. M. Example', 'Andante', 'mf', ...s.secs.flatMap((x) => [x.type === 'verse' ? `${x.n}.` : 'REFRAIN', ...x.lines.map((l) => sing(l, r))]), 'Copyright 1922 Example Music Services'],
    'Verse 1 labels, spaced hyphens': (s, r) => [s.name, 'Text and tune: Traditional', 'q = 88', 'D  A7  Bm  G', ...s.secs.flatMap((x) => [lab(x), ...x.lines.map((l) => sing(l, r).replace(/- /g, ' - '))]), '12'],
    'numbers without a dot': (s, r) => [s.name, 'Fanny Example, 1873', ...s.secs.flatMap((x) => [x.type === 'verse' ? `${x.n} ${sing(x.lines[0], r)}` : `Refrain`, ...(x.type === 'verse' ? x.lines.slice(1) : x.lines).map((l) => sing(l, r))])],
  },
  final: {
    'bar numbers and dynamics between lines': (s, r) => [s.name, 'Words and music by A. Example', 'Allegro', ...s.secs.flatMap((x, k) => [x.type === 'verse' ? `${x.n}.` : 'Chorus:', ...x.lines.flatMap((l, i) => [sing(l, r), ...(i === 1 ? [String(5 + 4 * k), 'cresc.'] : [])])]), 'All rights reserved.'],
    'credits before the title page number': (s, r) => [s.name, 'Fanny Example', 'Tune: EXAMPLE 8.7.8.7', 'C  G7  C', ...s.secs.flatMap((x) => [x.type === 'verse' ? `${x.n} ${sing(x.lines[0], r)}` : 'CHORUS', ...(x.type === 'verse' ? x.lines.slice(1) : x.lines).map((l) => sing(l, r))])],
  },
};
for (const [sp, odd, seed] of [['tune', 0, 3], ['held', 1, 88], ['final', 1, 919]]) {
  const mine = songs.filter((_, i) => i % 2 === odd);
  for (const [name, f] of Object.entries(PAGES[sp])) score(`web page: ${name}`, sp, mine, (s) => { const html = f(s); const t = name === 'Genius' ? extractGeniusLyrics(html) : extractGeneric(html); return compare(parseLyrics(t, { title: s.name }).sections, s, t); });
  const r = rng(seed);
  for (const [name, f] of Object.entries(SHEETS[sp])) score(`sheet music: ${name}`, sp, mine, (s) => { const lines = f(s, r); const out = structureSheet(lines); const c = compare(out.sections.map((x) => ({ ...x, type: x.type === 'refrain' ? 'chorus' : x.type })), { ...s, secs: s.secs.map((x) => ({ ...x, type: x.type === 'refrain' ? 'chorus' : x.type })) }, lines.join(' / ')); return c.result === 'ok' && plain(out.title) !== plain(s.name) ? { ...c, result: 'wrong', want: s.name, got: out.title } : c; });
}
