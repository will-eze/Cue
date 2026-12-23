// Turn raw sheet-music OCR lines into a structured song: { title, author, copyright,
// sections:[{type,content}] }. Pure + deterministic so it's unit-tested (sheetParse.test.mjs)
// against representative reader output.
//
// Sheet music is hard OCR: lyrics sit UNDER the staves broken into syllables ("A- maz- ing
// grace"), verses are prefixed with "1." / "2.", and the page is littered with musical noise
// (chord symbols, tempo/dynamics words, measure numbers). We drop the obvious noise, rejoin
// syllables, pull title/attribution/copyright off the top, then split the remaining lyrics
// into sections on verse numbers + section keywords. It is INTENTIONALLY conservative — the
// operator reviews everything in the Song Editor, so we favour keeping real lyrics over
// aggressive cleanup.

// Section keywords → the editor's SECTION_TYPES (SongEditor.jsx).
const TYPE_MAP = {
  verse: 'verse', chorus: 'chorus', refrain: 'refrain', bridge: 'bridge',
  'pre-chorus': 'pre-chorus', prechorus: 'pre-chorus', 'pre chorus': 'pre-chorus',
  tag: 'tag', intro: 'intro', outro: 'outro', coda: 'tag', ending: 'outro',
};
const KW = 'verse|chorus|refrain|bridge|pre[-\\s]?chorus|prechorus|tag|intro|outro|coda|ending';
// A whole line that is JUST a section header, optionally numbered/coloned: "Chorus", "Verse 2:", "Refrain".
const SECTION_LINE_RE = new RegExp(`^\\s*(${KW})\\s*(\\d{1,2})?\\s*[:.\\-]?\\s*$`, 'i');
// A header that leads a line but has lyric text after it: "Chorus: Amazing grace…".
const SECTION_LEAD_RE = new RegExp(`^\\s*(${KW})\\s*(\\d{1,2})?\\s*[:.\\-]\\s+(\\S.*)$`, 'i');
// A verse number leading a lyric line: "1. Amazing grace", "2) 'Twas grace".
const VERSE_NUM_RE = /^\s*(\d{1,2})\s*[.)]\s+(\S.*)$/;
// The same number standing alone ("1.", its lyric on the next line; a bar number has no dot)
// or printed without a dot ("1 Amazing grace"). See markVerses.
const VERSE_ALONE_RE = /^\s*(\d{1,2})\s*[.)]\s*$/;
const VERSE_NODOT_RE = /^\s*(\d{1,2})\s+(["“'‘’]?[A-Z].*)$/;

// Rewrite those two forms as "N. lyric". Only the next verse in order counts, so a bar
// number that OCR ran into a lyric line stays out.
function markVerses(lines) {
  const out = [];
  let last = 0;
  for (let i = 0; i < lines.length; i++) {
    const alone = VERSE_ALONE_RE.exec(lines[i]), m = VERSE_NUM_RE.exec(lines[i]) || VERSE_NODOT_RE.exec(lines[i]);
    const n = Number((alone || m)?.[1]);
    if (n !== last + 1) { out.push(lines[i]); continue; }
    if (alone) { if (i + 1 >= lines.length) break; out.push(`${n}. ${lines[++i]}`); } else out.push(`${n}. ${m[2]}`);
    last = n;
  }
  return out;
}

const COPYRIGHT_RE = /©|®|\bcopyright\b|\bccli\b|\ball rights reserved\b|\bpublic domain\b|\bused by permission\b|\badmin\b|\.com\b|\bmusic\s+services\b/i;
// The text printed under a hymn's title: “Take unto you the whole armor.”—Eph. 6:13.
const VERSE_REF_RE = /^[“"].*[”"]?\s*[-—–]\s*[1-3]?\s*[A-Z][a-z]+\.?\s*\d+\s*:\s*\d/i;
// Attribution: "Words: John Newton", "Music by …", "Text and tune…", "arr. …".
const ATTRIB_RE = /\b(words|music|lyrics|text|tune|melody|arr\.?|arranged|composed|author|traditional)\b/i;
const ATTRIB_LEAD_RE = /^\s*(words|music|lyrics|text|tune|arr\.?)\b/i;
// A composition/publication year — the tell-tale of a composer credit line ("John Newton, 1779").
const YEAR_RE = /\b(1[5-9]\d\d|20\d\d)\b/;

// In the header region (after the title, before lyrics start), a line is a credit rather
// than a lyric when it names an attribution keyword, carries a year, or is just a short
// name/tag. Everything above the first staff's lyrics on a hymn sheet is metadata.
function looksLikeCredit(t) {
  if (ATTRIB_RE.test(t) || YEAR_RE.test(t) || /^(?:Rev|Dr|Mrs?|Miss)\b|^(?:[A-Z]\.\s?)+[A-Z]/.test(t)) return true;
  return t.split(/\s+/).length <= 4;
}

// A token that is a bare chord symbol (C, Gm7, D/F#, Bbmaj7, F♯).
const CHORD_RE = /^[A-G](#|b|♯|♭)?(m|maj|min|dim|aug|sus|add|M)?\d{0,2}(\/[A-G](#|b|♯|♭)?)?$/;
// Whole-line musical direction / dynamics / tempo noise.
const MUSIC_NOISE_RE = /^(allegro|andante|moderato|adagio|vivace|largo|larghetto|lento|presto|grave|maestoso|cantabile|dolce|legato|staccato|rit\.?|ritard\.?|ritardando|accel\.?|accelerando|rall\.?|cresc\.?|decresc\.?|dim\.?|fine|coda|segno|capo|d\.?\s?c\.?|d\.?\s?s\.?|al\s+fine|al\s+coda|tempo|rubato|a\s+tempo|mp|mf|pp|ppp|ff|fff|fp|sfz|unison|solo|tutti|refrain\s+only|[0-9]+\s*=\s*[0-9]+|q\s*=\s*[0-9]+)\.?$/i;

const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// A line worth keeping as lyric/metadata content (drop musical noise, bare numbers, single
// glyphs, chord-only lines).
function isNoiseLine(line) {
  const t = norm(line);
  if (!t) return true;
  if (/^[^A-Za-z]+$/.test(t)) return true;           // no letters at all (measure numbers, bar counts, symbols)
  if (t.length <= 1) return true;                    // stray single glyph
  if (MUSIC_NOISE_RE.test(t)) return true;
  if (/^D\.?\s?[SC]\.?\s*[—–-]/.test(t)) return true;    // "D.S.—Follow closely…": where to go back to, not new words
  const tokens = t.split(/\s+/);
  if (tokens.some((w) => MUSIC_NOISE_RE.test(w)) && tokens.every((w) => MUSIC_NOISE_RE.test(w) || /^[^aeiouy]{1,3}$/i.test(w))) return true; // "mn rall."
  // A line that is entirely chord symbols (and short) is a chord row, not lyrics.
  if (tokens.length <= 8 && tokens.every((w) => CHORD_RE.test(w))) return true;
  return false;
}

// What a reader makes of notes and stems: "..1d.", "_. I", "d J d". No real word in it.
function isNoteJunk(line) {
  const words = line.split(/\s+/);
  return !words.some((w) => !CHORD_RE.test(w) && /^[“"'‘(]?[A-Za-z][A-Za-z'’]+[-,.;:!?”"')]{0,2}$/.test(w) && /[aeiouy]/i.test(w)) && !/^[“"'‘]?(?:O|I)\b/.test(line.trim()) && !SECTION_LINE_RE.test(line) && !VERSE_NUM_RE.test(line) && !VERSE_ALONE_RE.test(line);
}

// Rejoin syllables split across notes: "A- maz- ing" → "Amazing", and end-of-line hyphens.
// Only merges when a lowercase letter follows the hyphen (a real syllable break); leaves
// "self-" + capitalised/next-word alone as best it can. Lossy by nature — reviewed in-editor.
function rejoinSyllables(text) {
  return String(text || '')
    // "A- maz- ing" AND the typeset "A - maz - ing" form → "Amazing" (space before the
    // hyphen is optional; a space after + a lowercase next char marks a syllable break).
    .replace(/([A-Za-z])\s*-\s+(?=[a-z])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +\n/g, '\n')
    .trim();
}

function labelToType(kw, num) {
  const base = String(kw || '').toLowerCase().replace(/\s+/g, ' ').replace(/-/g, '-').trim();
  const type = TYPE_MAP[base] || TYPE_MAP[base.replace(/\s/g, '')] || 'verse';
  return { type, num: num ? Number(num) : null };
}

// Lines from the picture reader ({ text, sure, sung, together, split, … }) → the ones that are
// words, tidied. It is asked about every mark left on the page, so it also "reads" bits of music.
export function keepWords(lines) {
  return (lines || []).map((l) => {
    let text = l.text.replace(/^[^\p{L}\p{N}“"'‘(]+/u, '')
      .replace(/^\S{1,2}\s+(?=\d{1,2}\.\s)/, '') // "n 2. Hold fast": a scrap of the bar line
      .replace(/^\s*(\d{1,2})[.,]\s*(?=[A-Za-z“"'‘])/, '$1. ')
      .replace(/([,;!?])(?=[A-Za-z])/g, '$1 ')
      .replace(/([a-z])(?=[A-Z][a-z])/g, (m, a, i, all) => (/Ma?c$/.test(all.slice(0, i + 1)) ? a : `${a} `)) // "thatChurch"
      .replace(/(\d)(?=[A-Z][a-z])/g, '$1 ')
      .replace(/\s+(?=[,;:!?])/g, '').replace(/(^|\s)(["“])\s+(?=\p{L})/gu, '$1$2')
      .replace(/\s+[—–|)\]}-]+\s*$/, '').replace(/([.,;:!?])\s+[^\sIO]\s*$/, '$1');
    if (l.sung) text = text.replace(/^[a-z]\s+(?=[“"'‘]?[A-Z])/, '').replace(/^[Iil]\.\s/, '1. ').replace(/([a-z'’])\s*-\s*(?=[a-z])/g, '$1') + (l.split ? '-' : '');
    return { ...l, text: norm(text) };
  }).filter((l) => {
    if (SECTION_LINE_RE.test(l.text)) return true;
    const words = l.text.match(/\p{L}{2,}/gu) || [];
    return l.sure >= 0.85 ? words.length > 0 && words.join('').length > l.text.replace(/\s/g, '').length * 0.5
      : l.sure >= 0.6 && words.filter((w) => w.length > 2).length > 2;
  });
}

// Under the staves a line runs on to wherever the stave ends: "… Since Jesus the / Master has
// come, And deigns …". When that shows, join it up and break it where the poetry does: at a
// capital that starts a clause.
const STARTS = new Set('and but for since that the to in with when where while which who o oh till as if my we our so then there thro through upon from at by of on how what why shall let a all no not nor yet though though this these come go'.split(' '));
const NAMES = /^(?:I|God|Lord|Jesus|Christ|Saviour|Savior|Father|Spirit|Holy|King|Lamb|Son|Master|Zion|Calvary)\b/;
function reflow(lines) {
  if (!lines.slice(1).some((l) => /^[a-z]/.test(l)) && !lines.slice(0, -1).some((l) => l.endsWith('-'))) return lines;
  const words = lines.join(' ').replace(/\s*-\s+(?=[a-z])/g, '').split(' '), out = [[]];
  words.forEach((w, i) => {
    const bare = w.replace(/^[“"'‘(]+/, ''), before = words[i - 1] || '';
    const starts = /^[A-Z]/.test(bare) && !NAMES.test(bare) && (/[,;:.!?][”"’]?$/.test(before) || STARTS.has(bare.replace(/[^A-Za-z].*$/, '').toLowerCase()));
    if (starts && out.at(-1).length > 2 && words.length - i > 2) out.push([]);
    out.at(-1).push(w);
  });
  return out.map((l) => l.join(' '));
}

// Pieces of text with a place on the page ({ text, x, y, h }, 0–1, y = top, page) → rows, top
// to bottom. A reader breaks one sung line into many pieces, one per wide gap between notes.
function toRows(pieces) {
  const rows = [];
  const mid = (p) => p.y + p.h / 2;
  const usual = pieces.map((p) => p.h).sort((a, b) => a - b)[pieces.length >> 1];
  // The picture reader's lines (`sung` is set, true or false) are whole rows, in reading order.
  const whole = pieces[0]?.sung !== undefined;
  for (const p of whole ? pieces : [...pieces].sort((a, b) => (a.page || 0) - (b.page || 0) || mid(a) - mid(b))) {
    const row = rows.at(-1);
    // Level with the row's middle, not its last piece, so a row can't creep into the next.
    if (row && !whole && row.page === (p.page || 0) && Math.abs(mid(p) - row.mid) < row.h * 0.5) {
      row.parts.push(p);
      row.mid = row.parts.reduce((n, q) => n + mid(q), 0) / row.parts.length;
      row.h = Math.max(row.h, Math.min(p.h, usual * 1.3)); // a box round two lines must not join them
    } else rows.push({ page: p.page || 0, mid: mid(p), h: p.h, sung: p.sung, column: p.column, parts: [p] });
  }
  return rows.map((r) => ({ ...r, text: norm(r.parts.sort((a, b) => a.x - b.x).map((q) => q.text).join(' ')) }));
}

// A hymn sheet prints the verses under each other below every stave, numbered only the first
// time, and the chorus as a single line. Read down the page, each verse would get one line of
// every other verse. This puts the lines back in singing order: "1. …", its next lines, "2. …".
function unstack(all, besides = []) {
  const foot = all.filter((r) => COPYRIGHT_RE.test(r.text)).map((r) => r.text);
  const rows = all.filter((r) => !COPYRIGHT_RE.test(r.text)).map((r, i, rs) => { // "2 And if for Christ": a scrap of the bar line, not verse 2
    const n = (x) => Number(/^\s*(\d{1,2})[\s.)]/.exec(x?.text)?.[1]), mine = n(r);
    return r.sung && mine !== 1 && VERSE_NODOT_RE.test(r.text) && n(rs[i - 1]) !== mine - 1 && n(rs[i + 1]) !== mine + 1 ? { ...r, text: r.text.replace(/^\s*\d+\s+/, '') } : r;
  });
  const heights = rows.map((r) => r.h).sort((a, b) => a - b);
  const near = heights[heights.length >> 1] * 2.3; // closer than this = same stave; a stave is taller
  const groups = [];
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    if (prev && prev.page === r.page && r.mid - prev.mid < near && !r.column === !prev.column && !SECTION_LINE_RE.test(r.text)) groups.at(-1).push(r);
    else groups.push([r]);
  });
  for (const b of besides) { // "home. } He only knows": sung by all, after the lines it stands beside
    const g = groups.find((g) => g[0].page === b.page && b.mid > g[0].mid - near && b.mid < g.at(-1).mid + near);
    if (g) (g.after ||= []).push(b.text);
  }
  for (const g of groups) if (g.after?.length > 1 && g.after.length === g.length) { // one for each verse: "Lord of { all. all. all."
    g.forEach((r, i) => { r.text += ` ${g.after[i]}`; });
    delete g.after;
  }
  const number = (r) => Number((VERSE_NUM_RE.exec(r.text) || VERSE_NODOT_RE.exec(r.text))?.[1]) || 0;
  const strip = (r) => (number(r) ? r.text.replace(/^\s*\d{1,2}\s*[.)]?\s+/, '') : r.text);
  let first = groups.findIndex((g) => g.length > 1 && g.some((r, i) => i && number(r) > 1 && (number(g[i - 1]) === number(r) - 1 || number(r) === i + 1)));
  // A scan can lose the numbers. Words split into syllables, in blocks a whole stave apart, are
  // still stacked verses; a printed lyric sheet has neither.
  const block = (g) => g.length > 1 && g.length < 7 && g.some((r) => r.sung || /[a-z] ?- [a-z]/.test(r.text));
  const blocks = groups.filter(block);
  if (first < 0 && blocks.length > 1 && blocks.every((g, i) => !i || g[0].page !== blocks[i - 1][0].page || g[0].mid - blocks[i - 1].at(-1).mid > near * 1.6)) first = groups.findIndex(block);
  if (first < 0) {
    const from = rows.findIndex((r) => r.sung); // one verse, or one voice, running under the staves
    if (from < 0) return [...rows.map((r) => r.text), ...foot];
    const end = rows.findIndex((r, i) => i > from && (r.column || number(r) > 1)), to = end < 0 ? rows.length : end; // later verses, printed as text
    const [open, ...more] = reflow(rows.slice(from, to).map((r) => r.text));
    const verse = VERSE_NUM_RE.test(open) || SECTION_LINE_RE.test(open) || SECTION_LEAD_RE.test(open) ? open : `1. ${open}`; // what is sung is no credit, however short
    return [...rows.slice(0, from).map((r) => r.text), verse, ...more, ...rows.slice(to).map((r) => r.text), ...foot];
  }
  // Its numbered rows are the verses; a row above "1." is a direction or a chord line.
  const at = Math.max(0, groups[first].findIndex((r) => number(r)));
  const lead = Math.max(0, at - ((number(groups[first][at]) || 1) - 1));
  const verses = groups[first].slice(lead).map((r) => [strip(r)]), chorus = [...(groups[first].after || [])], after = [];
  // Some books put verses 1 and 2 under one stave and 3 under the next, all the way down.
  const turn = [verses.length];
  let next = first + 1;
  while (groups[next + 1] && number(groups[next][0]) === verses.length + 1 && groups[next + 1].length === turn[0] && !number(groups[next + 1][0])) {
    turn.push(groups[next].length);
    verses.push(...groups[next++].map((r) => [strip(r)]));
  }
  let label = 'Chorus', k = 0, labelled = false;
  for (const g of groups.slice(next)) {
    const n = number(g[0]);
    if (after.length || g[0].column || (n > verses.length && g.length > 1) || n === verses.length + 1) after.push(...g.map((r) => r.text)); // more verses, printed as text
    else if (SECTION_LINE_RE.test(g[0].text)) {
      label = g[0].text; labelled = true;
      const under = g.slice(1); // "Refrain" can stand over the end of the verses, where it starts halfway along
      if (under.length > 1 && under.length === verses.length) under.forEach((r, i) => verses[i].push(strip(r)));
      else chorus.push(...under.map((r) => r.text));
    }
    else if (turn.length > 1 && g.length === turn[k % turn.length]) {
      const from = turn.slice(0, k++ % turn.length).reduce((a, b) => a + b, 0);
      g.forEach((r, i) => verses[from + i].push(strip(r)));
    } else if (g.length === 1 || (labelled && g.length < verses.length) || SECTION_LEAD_RE.test(g[0].text)) chorus.push(...g.map(strip));
    else g.forEach((r, i) => (verses[i] ||= []).push(strip(r)));
    if (g.after) chorus.push(...g.after);
  }
  return [...groups.slice(0, first).flat().map((r) => r.text), ...groups[first].slice(0, lead).map((r) => r.text),
    ...verses.flatMap((v, i) => { const [a, ...rest] = reflow(v); return [`${i + 1}. ${a}`, ...rest]; }), ...(chorus.length ? [label, ...reflow(chorus)] : []), ...after, ...foot];
}

// Placed text → plain lines, one list per hymn on the page. The biggest line at the top of each is
// its title, wherever it sits.
function readPage(pieces) {
  const beside = pieces.filter((p) => p.together);
  const rows = toRows(pieces.filter((p) => !p.together)).map((r) => { // "Verse 1  Em  G/B": a label level with the chords
    const label = r.text.replace(/^(?:end|fine)\.?\s+/i, '').split(' ').filter((w, i) => !i || !CHORD_RE.test(w)).join(' ');
    return SECTION_LINE_RE.test(label) ? { ...r, text: label } : r;
  }).filter((r) => !isNoiseLine(r.text) && !isNoteJunk(r.text));
  const size = rows.map((r) => r.h).sort((a, b) => a - b)[rows.length >> 1];
  // A second "1." is a second hymn. It starts at the title above: the tallest of the lines before,
  // or the top of the page when that page opens with a heading of its own.
  const starts = [0];
  let seen = false;
  rows.forEach((r, i) => {
    if (i && r.page !== rows[i - 1].page && r.sung === false) { // a page with a heading, then numbered verses ("1." may be lost)
      const sung = rows.findIndex((q, k) => k > i && q.sung);
      if (sung > 0 && sung - i < 7 && rows.slice(sung, sung + 3).some((q) => q.page === r.page && /^\s*[1-3]\s*[.)]\s/.test(q.text))) { starts.push(i); seen = false; return; }
    }
    if (/^\s*2\s*[.)]\s/.test(r.text)) seen = true; // its "1." was lost
    if (!/^\s*1\s*[.)]\s/.test(r.text)) return;
    if (seen) {
      let from = i;
      for (let j = i - 1; j >= Math.max(starts.at(-1) + 1, i - 6); j--) if (rows[j].h > Math.max(size * 1.25, from === i ? 0 : rows[from].h) || /^\d{1,4}\s[^a-z]{6,}$/.test(rows[j].text)) from = j; // "264 SINGING AS WE JOURNEY"
      if (from < i) starts.push(from);
    }
    seen = true;
  });
  return starts.map((from, k) => {
    const mine = rows.slice(from, starts[k + 1] ?? rows.length), last = mine.at(-1);
    if (k) for (let i = 0; i < mine.length && !VERSE_NUM_RE.test(mine[i].text); i++) mine[i] = { ...mine[i], sung: false }; // its heading sits under the last hymn's music
    const end = mine.findIndex((r) => VERSE_NUM_RE.test(r.text) || SECTION_LINE_RE.test(r.text) || r.sung);
    const head = mine.slice(0, end < 0 ? 6 : end), big = head.reduce((a, r) => (!a || r.h > a.h * 1.2 ? r : a), null);
    if (big && head.indexOf(big) > 0) mine.unshift(...mine.splice(mine.indexOf(big), 1));
    const place = (p) => (p.page || 0) * 10 + p.y + p.h / 2, spot = (r) => r.page * 10 + r.mid;
    const text = unstack(mine, beside.filter((p) => place(p) >= Math.min(...mine.map(spot)) - 0.02 && place(p) <= spot(last) + 0.02).map((p) => ({ page: p.page || 0, mid: p.y + p.h / 2, text: p.text })));
    if (!head.length && mine[0]?.sung) text.untitled = true; // a page from the middle of a song
    return text;
  });
}

/**
 * @param {Array<string|{text:string,x?:number,y?:number,h?:number,page?:number}>} rawLines
 *   Lines in reading order, or pieces with their place on the page (any order).
 * @returns {{title:string, author:string, copyright:string, sections:{type:string,content:string}[]}}
 */
export const structureSheet = (rawLines) => structureSheets(rawLines)[0];

// The same, for a page that may hold more than one hymn → a song for each.
export function structureSheets(rawLines) {
  const placed = rawLines?.length && rawLines.every((l) => l?.h > 0);
  return (placed ? readPage(rawLines) : [rawLines || []]).map(toSong);
}

function toSong(rawLines) {
  const lines = markVerses([...rawLines]
    .map((l) => (typeof l === 'string' ? l : l && l.text) || '')
    .map((l) => l.replace(/_{2,}/g, ' ').replace(/([a-z])\s*[•·]\s*(?=[a-z])/g, '$1 - '))
    .map(norm)
    .filter(Boolean));

  let title = rawLines.untitled ? ' ' : '';
  const authorLines = [];
  const copyrightLines = [];
  const body = []; // lyric lines that survive metadata extraction

  let seenLyric = false; // once true, later lines are lyrics even if they look attributional
  for (const raw of lines) {
    const t = norm(raw);
    if (isNoiseLine(t)) continue;

    if (!seenLyric && VERSE_REF_RE.test(t)) continue;
    if (COPYRIGHT_RE.test(t)) { copyrightLines.push(t); continue; }

    const isStructural = VERSE_NUM_RE.test(t) || SECTION_LINE_RE.test(t) || SECTION_LEAD_RE.test(t);

    // Header region: everything before the first lyric/structural line is metadata —
    // the first line is the title, the rest are credits (composer, arranger, year, tune).
    if (!seenLyric && !isStructural) {
      if (!title) { title = t; continue; }
      if (looksLikeCredit(t)) { authorLines.push(t); continue; }
      // A long, sentence-like line with the title + credits behind it → lyrics have begun.
    }

    seenLyric = true;
    body.push(t);
  }

  // ── Split the body into sections ──────────────────────────────────────────
  const sections = [];
  let cur = null; // { type, num, lines: [] }
  const push = () => {
    if (!cur) return;
    const content = rejoinSyllables(cur.lines.join('\n')).replace(/\n{2,}/g, '\n').trim();
    if (content) sections.push({ type: cur.type, content });
    cur = null;
  };
  const start = (type, num, firstLine) => {
    push();
    cur = { type, num, lines: [] };
    if (firstLine) cur.lines.push(firstLine);
  };

  for (const line of body) {
    const secLead = line.match(SECTION_LEAD_RE);
    const secLine = line.match(SECTION_LINE_RE);
    const vNum = line.match(VERSE_NUM_RE);
    if (secLead) {
      const { type, num } = labelToType(secLead[1], secLead[2]);
      start(type, num, secLead[3]);
    } else if (secLine) {
      const { type, num } = labelToType(secLine[1], secLine[2]);
      start(type, num, null);
    } else if (vNum) {
      start('verse', Number(vNum[1]), vNum[2]);
    } else {
      if (!cur) cur = { type: 'verse', num: null, lines: [] };
      cur.lines.push(line);
    }
  }
  push();

  return {
    title: title.replace(/^(?:\d{1,6}(?:[*.]\d*)?\s+)+(?=[^a-z]+$)/, '').replace(/^No\.?\s*\d{1,4}\s*[.:]?\s+|^\d{1,4}\.\s+/i, '').replace(/(\p{L})\.$/u, '$1').trim(),
    author: authorLines.join('\n').trim(),
    copyright: copyrightLines.join('\n').trim(),
    sections,
  };
}

export default structureSheet;
