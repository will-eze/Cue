// Set list → library songs. Pure: the library is injected (see matchSetList), so
// main (db/songs.js, SQLite + FTS5) and the unit tests share every line of logic.
//
// What operators actually paste is rarely a clean column of titles:
//
//   PRAISE (fast)                       ← segment header, not a song
//   1. Way Maker - Mary (Key: E)        ← title + leader + key
//   Goodness of God                     ← no number, no blank line between
//   Imela x2
//
//   WORSHIP:
//   As the deer panteth for the water   ← first LYRIC line, not the title
//   So my soul longeth after thee
//   Verse 2 — Ada                       ← choir lyrics with singer names
//   …
//
// The old matcher treated every blank-line BLOCK as one song, so a list grouped
// under "Praise / Worship / Offering" collapsed to one entry per group (13 songs →
// 3), and a pasted song whose verses were blank-line separated became several
// entries. Here segmentation starts at the finest safe grain (lines), marks each
// boundary HARD (a list number, a segment header) or SOFT, and lets LIBRARY
// EVIDENCE decide soft boundaries: two units that hit the same song, or a line
// that continues the previous unit's song lyrics, merge; a line with its own
// confident match splits. Only then is each final entry matched with its full text.

import { parseHeaderLine, isDirectiveLine, parseLyrics, parseRoadmap, stripLineWrapper, isNoiseLine } from './lyrics-parse.js';

// ── Text normalisation (shared with db/songs.js search()) ────────────────────

export function norm(s) {
  // Apostrophes are STRIPPED first (not spaced) so "God's" → "gods" and matches an
  // input that dropped the apostrophe. Then punctuation → spaces, runs collapsed
  // (incl. NBSP / word-joiners pasted lists are full of).
  return String(s || '').toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/['’‘ʼ´`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Function words that say nothing about WHICH song this is.
export const STOP = new Set((
  'the a an and or of to in on at is are was were be been am i you he she it we they ' +
  'my your his her our their me him us them this that these those there here for with ' +
  'as so but if then than oh yeah na la will shall would could unto thee thy thou o ' +
  'into onto from by up down out all not no yes do does did have has had'
).split(' '));

export function words(s) { return norm(s).split(' ').filter(Boolean); }
export function distinctive(s) { return words(s).filter((w) => w.length >= 3 && !STOP.has(w)); }

// Safe FTS5 MATCH expression: distinctive prefix tokens OR'd, capped.
export function ftsQuery(text) {
  let toks = [...new Set(distinctive(text))];
  if (!toks.length) toks = [...new Set(words(text))];
  if (!toks.length) return '';
  return toks.slice(0, 16).map((t) => t + '*').join(' OR ');
}

// Longest contiguous run of snippet words appearing verbatim in the song text.
export function longestPhrase(query, songNorm) {
  const qw = words(query);
  const hay = ` ${songNorm} `;
  let best = 0;
  for (let i = 0; i < qw.length; i++) {
    let phrase = qw[i];
    if (hay.indexOf(` ${phrase} `) === -1) continue;
    let len = 1;
    for (let j = i + 1; j < qw.length; j++) {
      const next = `${phrase} ${qw[j]}`;
      if (hay.indexOf(` ${next} `) === -1) break;
      phrase = next; len++;
    }
    if (len > best) best = len;
  }
  return best;
}

// Rank FTS hits by phrase + coverage against full lyrics. `rows` are per-section
// hits { id, title, author, bm }; `textOf(id)` returns the song's lyric text.
export function rankByOverlap(query, label, rows, textOf) {
  const bySong = new Map();
  for (const r of rows) { const p = bySong.get(r.id); if (!p || r.bm < p.bm) bySong.set(r.id, r); }
  const top = [...bySong.values()].sort((a, b) => a.bm - b.bm).slice(0, 8);
  const qWords = new Set(distinctive(query || label));
  const qTitleWords = new Set(distinctive(label));
  const scored = top.map((r) => {
    const songNorm = norm(`${r.title}\n${textOf(r.id)}`);
    const songWords = new Set(songNorm.split(' ').filter(Boolean));
    const cov = qWords.size ? [...qWords].filter((w) => songWords.has(w)).length / qWords.size : 0;
    const titleCov = qTitleWords.size ? [...qTitleWords].filter((w) => songWords.has(w)).length / qTitleWords.size : 0;
    const phrase = longestPhrase(query || label, songNorm);
    const score = Math.max(cov, titleCov) + (phrase >= 4 ? 0.4 : phrase >= 3 ? 0.25 : phrase >= 2 ? 0.1 : 0);
    return { id: r.id, title: r.title, author: r.author, cov, titleCov, phrase, score };
  });
  scored.sort((a, b) => b.score - a.score || a.id - b.id);
  return scored;
}

// ── Line cleaning ─────────────────────────────────────────────────────────────

const ZW = /[​-‍⁠﻿]/g;
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu;

// Set-list segment labels ("Worship", "Praise Session", "Offertory hymn"). A line
// made only of these words (plus dates/times/numbers/fillers) captions a group.
const SEGMENT_WORDS = new Set((
  'worship praise praises adoration offering offertory communion altar call prayer prayers intercession ' +
  'thanksgiving consecration dedication sermon message preaching announcements welcome opening closing ' +
  'benediction recessional processional fast slow medium mid tempo uptempo song songs hymn hymns medley ' +
  'special ministration ministrations choir session sessions segment set setlist list order service ' +
  'morning evening night vigil sunday saturday monday tuesday wednesday thursday friday first second third ' +
  'main youth children kids congregational response responsive introit doxology anthem solo selection ' +
  'selections before after during the of for and & time section part devotion devotional lead leader ' +
  'leading led by worship-leader team band rehearsal practice today tonight week this next'
).split(/\s+/));
const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*$/;

export function isSegmentHeader(line) {
  const rawT = stripListMarker(line).trim();
  // "Hymn 47" is a hymn reference; "Hymn 1:" (with a colon) is a slot label.
  if (hymnKey(rawT) && !/:\s*$/.test(rawT)) return false;
  // Who's leading rides along in brackets: "PRAISE SESSION (Bro. Mike)".
  const t = norm(rawT.replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' ').replace(/\s*[:\-–—]\s*$/, ''));
  if (!t) return false;
  const ws = t.split(' ');
  if (ws.length > 8) return false;
  let segmentWords = 0;
  for (const w of ws) {
    if (SEGMENT_WORDS.has(w)) { segmentWords++; continue; }
    if (/^\d+(st|nd|rd|th)?$/.test(w) || MONTHS.test(w) || /^(am|pm|mins?|minutes?)$/.test(w)) continue;
    return false;
  }
  // "Hymn" alone or "Song 3" is a slot label; needs at least one real segment word.
  return segmentWords > 0;
}

// "Opening hymn: Great Is Thy Faithfulness" → the title after the label.
function splitSegmentPrefix(line) {
  const m = /^(.{2,40}?)\s*[:–—]\s*(\S.*)$|^(.{2,40}?)\s+-\s+(\S.*)$/.exec(line);
  if (!m) return null;
  const head = m[1] ?? m[3];
  const tail = m[2] ?? m[4];
  return isSegmentHeader(head) && !isSegmentHeader(tail) ? tail : null;
}

// Leading list markers: "1.", "1)", "(1)", "#1", "1 -", "1:", "Song 1:", "•", "-", "*".
const LIST_MARKER_RE = /^\s*(?:(?:song|no\.?|number|item|hymn)\s*)?(?:[#(\[]?\s*\d{1,3}\s*(?:[.):\]\-–—]|\/(?!\s*\d))|#\s*\d{1,3}\b|[•▪►➤◆●○◦·▶→⁃➢➔»›](?!\d)|[-–—*+](?=\s))\s*/i;
function stripListMarker(line) {
  return String(line || '').replace(LIST_MARKER_RE, '');
}
// "1. Title" / "2) Title" / "#3 Title" / "Song 4: Title" — counts as a hard entry start.
const NUMBERED_RE = /^\s*(?:(?:song|no\.?|number|item)\s*)?(?:[#(\[]?\s*\d{1,3}\s*(?:[.):\]\-–—]|\/(?!\s*\d))|#\s*\d{1,3}\b|\d{1,3}\s+(?=[A-Za-z])|[•▪►➤◆●○◦·▶→⁃➢➔»›]|[-–—*+]\s+(?=[A-Za-z0-9"“'‘]))\s*\S/i;

// Musical / logistics annotations that trail a title.
const KEY_RE = /\b(?:key(?:\s+of)?\s*[:\-]?\s*|in\s+(?=[A-G](?:#|b|♯|♭)?m?\b))[A-G](?:#|b|♯|♭)?m?(?:\s*(?:major|minor|maj|min))?\b/gi;
const BRACKETED_RE = /\s*[(\[{]([^()\[\]{}]{0,60})[)\]}]\s*/g;
const REPEAT_TAIL_RE = /\s*(?:\(?\s*(?:x\s*\d+|\d+\s*x|[*×]\s*\d+|\d+\s*times?|twice|repeat)\s*\)?)\s*$/i;
const TIME_RE = /\s*\(?\b\d{1,2}\s*(?:mins?|minutes?|m)\b\)?/gi;
const BPM_RE = /\s*\(?\b\d{2,3}\s*bpm\b\)?/gi;
const TEMPO_WORDS_RE = /\s*\(?\b(?:fast|slow|medium|uptempo|up-tempo|mid[-\s]?tempo|acoustic|acapella|a cappella|instrumental|medley)\b\)?\s*$/i;

// Clean one pasted line into a title query + alternative readings to try.
// Never throws; returns { text, variants[], parts[] } where parts are medley pieces.
export function cleanTitleLine(line) {
  let t = String(line || '').replace(ZW, '').replace(/ /g, ' ').replace(EMOJI, ' ').trim();
  t = stripListMarker(t).trim();
  // WhatsApp/markdown emphasis
  t = t.replace(/^[*_~]+|[*_~]+$/g, '').trim();
  t = t.replace(/^(?:title|song|hymn)\s*[:\-–]\s*/i, '');
  const seg = splitSegmentPrefix(t);
  if (seg) t = seg;
  // Quoted titles: “Way Maker” – Mary
  const q = /^["“”'‘’](.+?)["“”'‘’](?:\s|$)(.*)$/.exec(t);
  const quoted = q ? q[1].trim() : null;

  const variants = [];
  const push = (v) => {
    const c = String(v || '').replace(/\s+/g, ' ').replace(/^[\s\-–—:|,.]+|[\s\-–—:|,_=@~]+$|\s+\.{2,}$/g, '').trim();
    if (c && norm(c) && !variants.some((x) => norm(x) === norm(c))) variants.push(c);
  };
  if (quoted) push(quoted);

  let base = t
    .replace(KEY_RE, ' ')
    .replace(BPM_RE, ' ')
    .replace(TIME_RE, ' ');
  for (let i = 0; i < 3; i++) base = base.replace(REPEAT_TAIL_RE, '').replace(TEMPO_WORDS_RE, '');
  base = base.replace(/\s+/g, ' ').trim();
  let noBrackets = base.replace(BRACKETED_RE, ' ').replace(/\s+/g, ' ').trim();
  // "Title x2 (E)": the repeat only reaches the end once the brackets are gone.
  for (let i = 0; i < 2; i++) noBrackets = noBrackets.replace(REPEAT_TAIL_RE, '').replace(TEMPO_WORDS_RE, '').trim();
  if (!norm(noBrackets)) noBrackets = base;

  // "Title - Leader", "Leader - Title", "Title by Artist", "Title | Artist", "Title — led by Mary".
  const ledBy = noBrackets.replace(/\s*[-–—,:|]?\s*(?:led|lead|sung|sang|ministered)\s+by\s+.*$/i, '').trim();
  // "Mary: Title" / "E: Title" — the part after the colon is the title.
  const colon = /^([^:]{1,30}):\s*(\S.*)$/.exec(ledBy);
  const pieces = ledBy.split(/\s+[-–—|]\s+|\s*\|\s*/).map((p) => p.trim()).filter(Boolean);
  const byAny = /^(.{3,}\S)\s+by\s+(\S.{1,40})$/i.exec(ledBy);
  // "Title, Mary" (a name after the last comma) and "Title E" (a bare key at the end).
  const commaM = /^(.*\S)\s*,\s*((?:[\p{Lu}][\p{L}'’.]*\s*){1,3})$/u.exec(ledBy);
  const keyM = /^(.*\S)[\s\-–—,]+[A-G](?:#|b|♯|♭)?m?$/.exec(ledBy);
  const byM = /^(.*\S)\s+by\s+([A-Z][\p{L}'’.\-]*(?:\s+[A-Z&][\p{L}'’.\-]*){0,3})$/u.exec(ledBy);

  if (ledBy !== noBrackets) push(ledBy);
  push(noBrackets);
  if (keyM) push(keyM[1]);
  if (colon && words(colon[1]).length <= 4) push(colon[2]);
  if (byM) push(byM[1]);
  if (commaM) push(commaM[1]);
  if (pieces.length > 1) { push(pieces[0]); push(pieces[pieces.length - 1]); pieces.slice(1, -1).forEach(push); }
  if (byAny) push(byAny[1]);
  push(base);         // keep bracket content: "Imela (Thank You)" is often the real title
  push(t);

  // Medleys: "Way Maker / Goodness of God", "Medley: A + B", "A & B (medley)".
  let parts = [];
  const medleyText = noBrackets.replace(/^medley\s*[:\-–]\s*/i, '');
  if (/\s+\/\s+|\s+\+\s+|\s*;\s*/.test(medleyText) || /^medley\b/i.test(t) || /\bmedley\b/i.test(line)) {
    parts = medleyText.split(/\s+\/\s+|\s+\+\s+|\s*;\s*|\s+&\s+|\s*,\s*/).map((p) => p.trim()).filter((p) => norm(p).length >= 3);
    if (parts.length < 2) parts = [];
  }
  return { text: variants[0] || t, variants, parts };
}

// A line shaped like a title (short, not mid-sentence) vs a lyric line.
export function isTitleShaped(line) {
  const t = String(line || '').trim();
  if (!t) return false;
  const ws = words(t);
  if (ws.length === 0 || ws.length > 8) return false;
  if (/[,;]\s*$/.test(t)) return false;
  if (/^[a-z]/.test(stripListMarker(t).trim())) return false; // lyrics often continue lowercase
  return true;
}

// Stricter: a short line that would make sense as a whole title (≤ 6 words).
function isTitleShapedStrict(line) {
  return isTitleShaped(line) && words(stripListMarker(line)).length <= 6;
}

// ── Paste normalisation ───────────────────────────────────────────────────────
// Everything a chat app, spreadsheet or service plan wraps AROUND a song name is
// peeled here, once, so segmentation and matching only ever see "1. Title" / "Title".
// Each input line maps to one output line; a dropped line becomes null (it is NOT a
// blank line, so it never opens a gap) and is reported back as `ignored`.

const URL_RE = /<?\b(?:https?:\/\/|www\.)\S+|\b(?:youtu\.be|spotify\.link|open\.spotify\.com|music\.apple\.com)\/\S+/gi;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const CARDINALS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ORDINAL_RE = new RegExp(`^\\s*(?:(\\d{1,2})(?:st|nd|rd|th)|(${ORDINALS.join('|')}))\\s*(?:song|hymn|praise|worship|number|item|one)?\\s*[:.)\\-–—]\\s*(?=\\S)`, 'i');
const CARDINAL_RE = new RegExp(`^\\s*(?:song|hymn|number|item)\\s+(${CARDINALS.join('|')})\\s*[:.)\\-–—]\\s*(?=\\S)`, 'i');
const TIME_PREFIX_RE = /^\s*[(\[]?\d{1,2}[:.]\d{2}(?::\d{2})?\s*(?:[ap]\.?m\.?)?(?:\s*[-–—]\s*\d{1,2}[:.]\d{2}\s*(?:[ap]\.?m\.?)?)?[)\]]?\s*[-–—:|]?\s+(?=[^\d\s])/i;
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv'];

// Rewrite one enumeration style to "N. " when the paste really counts with it (two or
// more lines, in order, from the start) — "I. " alone could be a lyric, "10 Thousand
// Reasons" is a title, but i. / ii. / iii. or 1 … 2 … 3 … is a list.
function canonicalEnumeration(lines) {
  const styles = [
    { re: /^\s*(\d{1,2})\s+(?=[\p{L}"“'‘(])/u, n: (m) => Number(m[1]) },
    { re: /^\s*[(\[]?([a-o])[.)\]]\s*(?=\S)/i, n: (m) => m[1].toLowerCase().charCodeAt(0) - 96 },
    { re: /^\s*[(\[]?([ivx]{1,5})[.)\]]\s*(?=\S)/i, n: (m) => ROMAN.indexOf(m[1].toLowerCase()) + 1 },
  ];
  for (const { re, n } of styles) {
    const hits = [];
    lines.forEach((l, i) => { const m = l && re.exec(l); if (m) { const v = n(m); if (v > 0) hits.push([i, v, m[0].length]); } });
    if (hits.length < 2 || hits[0][1] !== 1) continue;
    // Counts up; a restart at 1 is a new group ("Praise 1 2 3 / Worship 1 2").
    if (!hits.every(([, v], k) => k === 0 || v === hits[k - 1][1] + 1 || v === 1)) continue;
    for (const [i, v, len] of hits) lines[i] = `${v}. ${lines[i].slice(len)}`;
  }
}

// Table paste: a spreadsheet (tabs), a markdown table (pipes), a CSV with a header, or
// columns lined up with spaces. Keeps only the title cell of each row.
const HEAD_CELL_RE = /^(?:#|s\/?n|no\.?|nos\.?|number|song(?:\s*(?:title|name))?|songs|title|hymn|name|key|keys|leader|led by|lead|singer|vocals?|soloist|artist|author|bpm|tempo|notes?|remarks?|link|url|youtube|time|start|length|duration|order|item|type|section|date)$/i;
const TITLE_CELL_RE = /^(?:song(?:\s*(?:title|name))?|songs|title|hymn|name|item)$/i;
function splitCsv(line) {
  const out = []; let cur = ''; let q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur);
  return out.map((c) => c.trim());
}
function flattenTables(lines, isTitle) {
  const cellsBy = {
    tab: (l) => (l.includes('\t') ? l.replace(/^\t+/, (m) => m).split('\t').map((c) => c.trim()) : null),
    pipe: (l) => { const c = l.trim().split('|').map((x) => x.trim()); if (/^\|/.test(l.trim())) { c.shift(); if (c[c.length - 1] === '') c.pop(); return c.length >= 2 ? c : null; } return c.length >= 3 ? c : null; },
    space: (l) => { const c = l.trim().split(/ {3,}/); return c.length >= 2 ? c.map((x) => x.trim()) : null; },
    csv: (l) => { const c = splitCsv(l); return c.length >= 2 ? c : null; },
  };
  for (const [kind, cells] of Object.entries(cellsBy)) {
    const rows = [];
    lines.forEach((l, i) => { const c = l && cells(l); if (c && c.filter(Boolean).length >= (kind === 'csv' ? 1 : 2)) rows.push([i, c]); });
    if (rows.length < 2) continue;
    const isHead = (c) => c.filter(Boolean).length >= 2 && c.filter(Boolean).every((x) => HEAD_CELL_RE.test(x));
    const head = rows.find(([, c]) => isHead(c));
    if (kind === 'csv' && !head) continue; // commas are ordinary punctuation without one
    const isRule = (c) => c.every((x) => /^[:\-=\s]*$/.test(x));
    const body = rows.filter(([i, c]) => !isRule(c) && !(head && i === head[0]));
    if (!body.length) continue;
    let col = head ? head[1].findIndex((x) => TITLE_CELL_RE.test(x)) : -1;
    if (col < 0) {
      // No header: the title column is the one whose cells the library knows, else the wordiest.
      const width = Math.max(...body.map(([, c]) => c.length));
      let best = -1;
      for (let k = 0; k < width; k++) {
        const vals = body.map(([, c]) => c[k] || '');
        // One-word cells don't count as proof: "Faith" and "Joy" are singers too.
        const score = vals.filter((v) => words(v).length >= 2 && isTitle(v)).length * 10
          + vals.reduce((a, v) => a + Math.min(6, words(v).filter((w) => !/^\d+$/.test(w)).length), 0) / vals.length;
        if (score > best) { best = score; col = k; }
      }
    }
    if (head) lines[head[0]] = null;
    for (const [i, c] of rows) if (isRule(c)) lines[i] = null;
    for (const [i, c] of body) {
      // An unquoted comma in a CSV title spills into extra cells: put it back.
      const spill = kind === 'csv' ? Math.max(0, c.length - head[1].length) : 0;
      const title = c.slice(col, col + spill + 1).join(', ');
      lines[i] = title ? `• ${stripListMarker(title)}` : null;
    }
  }
}

// Lines that describe the song above them (key, leader, tempo, a link) or the message
// itself (greetings, "please learn these", "God bless"). Never a song — unless the
// library has a song by exactly that name.
const DETAIL_RE = /^(?:(?:original\s+)?key|bpm|tempo|capo|time(?:\s+sig(?:nature)?)?|leader|lead(?:\s+(?:vocals?|singer))?|led\s+by|sung\s+by|vocals?|singers?|soloist|artist|author|by|link|url|you\s?tube|video|notes?|version|duration|length|ccli(?:\s*(?:song)?\s*(?:no\.?|#|number))?|arrangement|structure|road\s?map|bible\s+reading|dress\s+code)\s*[:=\-–]\s*\S?.{0,80}$|^(?:led|sung|ministered)\s+by\s+\S.{0,40}$|^(?:in\s+)?(?:the\s+)?key\s+of\s+[A-G](?:#|b|♯|♭)?m?\b.{0,12}$|^[A-G](?:#|b|♯|♭)?m?\s*(?:major|minor|maj|min)?\s*[,|/\-–]?\s*\d{2,3}\s*bpm$|^\d{2,3}\s*bpm$/i;
const AUD = '(?:every\\s?(?:one|body)|all|team|choir|fam|family|folks|guys|friends|church|saints|brethren|beloved|ladies|gentlemen|sirs?|ma|people|leaders?|singers|musicians|band|and|&|my|dear|the|you|to|of|once\\s+again|again|sunday)';
const END = '[\\s,.!…:;~-]*';
const CHATTER_RES = [
  new RegExp(`^(?:hi+|hello|hey+|dear|good\\s*(?:morning|afternoon|evening|day)|greetings|shalom|happy\\s+(?:sunday|new\\s+(?:week|month|year)))\\b[\\s,]*(?:${AUD}[\\s,]*)*(?:[.!,…:].*)?$`, 'i'),
  new RegExp(`^(?:hi+|hello|hey+|dear|good\\s*(?:morning|afternoon|evening|day)|greetings|shalom)\\b[\\s,]*(?:${AUD}[\\s,]+)+.{0,80}$`, 'i'),
  /^(?:here|these|this|below|find|see|the\s+following|following|our|my|please\s+find|attached)\b.{0,60}\b(?:songs?|hymns?|set\s*-?\s*list|song\s*list|list|line\s*-?up|selections?)\b.{0,50}$/i,
  /^(?:the\s+)?(?:songs?|hymns?|set\s*-?\s*list|song\s*list|line\s*-?up)\s+(?:for|list|are|this|on|we)\b.{0,50}$/i,
  /^(?:please|pls|plz|kindly|let'?s|we\s+will|we'll|try\s+(?:and|to)|make\s+sure|remember\s+to|don'?t\s+forget)\b.{0,60}\b(?:learn|listen|practi[sc]e|rehears\w*|note|confirm|check|be\s+(?:early|punctual|on\s+time|there|present)|come\s+(?:early|prepared|ready|on\s+time)|send|review|prepare|go\s+(?:through|over)|let\s+me\s+know|meet|familiari[sz]e)\b.{0,60}$/i,
  new RegExp(`^(?:thanks|thank\\s*you|many\\s+thanks|thank\\s+u|thx|cheers|regards|kind\\s+regards|much\\s+love|see\\s+(?:you|ya|u)|stay\\s+blessed|remain\\s+blessed|god\\s+bless|blessings)\\b[\\s,]*(?:(?:${AUD}|so\\s+much|very\\s+much|in\\s+advance|bless|god|there|then|soon|tomorrow|tonight|later|at|on|by|\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)?|(?:mon|tues|wednes|thurs|fri|satur|sun)day|see|and)[\\s,.!]*)*${END}$`, 'i'),
  /^(?:rehearsal|practi[sc]e|sound\s*check|call\s+time|meeting)\b.{0,40}\b(?:at|is|on|starts?|by|from)\b.{0,40}$/i,
  // "Sis Ada leading", "Pastor John to lead" (a title before the name, so no song is caught).
  /^(?:sis(?:ter)?|bro(?:ther)?|pastor|pst|min(?:ister)?|deacon(?:ess)?|elder|aunt(?:y|ie)|uncle|mrs?|miss|dr)\.?\s+[\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,2}\s+(?:is\s+)?(?:leading|leads|to\s+lead)[\s.!]*$/iu,
  /^god\s+bless\s+(?:you|us)\s+all\s*[,.!&–-]/i,
];

export function isDetailLine(line) { const t = stripListMarker(line).trim(); return DETAIL_RE.test(t) || !!parseRoadmap(t); }
export function isChatterLine(line) {
  const t = String(line || '').replace(EMOJI, ' ').replace(/^[*_~\s]+|[*_~\s]+$/g, '').trim();
  return !!t && CHATTER_RES.some((re) => re.test(t));
}

// isTitle(text) → does the library have a song by exactly this name? (optional)
export function normalisePaste(raw, isTitle = () => false) {
  const src = String(raw || '').replace(/\r\n?/g, '\n').split('\n');
  const ignored = [];
  const drop = (i) => { ignored.push(src[i].trim()); return null; };
  const lines = src.map((rawLine, i) => {
    let l = stripLineWrapper(rawLine.replace(ZW, '').replace(/ /g, ' '));
    if (!l.trim()) return rawLine.trim() ? drop(i) : '';
    if (isNoiseLine(l)) return drop(i);
    l = l.replace(/(?:\d️?⃣)+/g, (m) => `${m.replace(/\D/g, '')}. `).replace(/🔟/gu, '10. ');
    l = l.replace(/^(\s*)(?:[-*+•]\s+)?\[[ xX✓✔]?\]\s+/, '$1• ').replace(/^\s*[?�]\s+(?=\S)/, '• ');
    l = l.replace(/^(\s*)[*_]+(\s*[#(\[]?\d{1,3}\s*[.):\]]?)\s*[*_]+\s*/, '$1$2 '); // "*3.* Title"
    const noUrl = l.replace(URL_RE, ' ');
    if (noUrl !== l) {
      l = noUrl.replace(/[\s\-–—:|(<]+$/, '');
      if (!norm(stripListMarker(l))) return drop(i);
    }
    return l;
  });
  flattenTables(lines, isTitle);
  canonicalEnumeration(lines);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l == null) { if (src[i].trim() && !ignored.includes(src[i].trim())) ignored.push(src[i].trim()); continue; }
    if (!l) continue;
    const om = ORDINAL_RE.exec(l);
    const cm = om ? null : CARDINAL_RE.exec(l);
    if (om) lines[i] = `${om[1] || ORDINALS.indexOf(om[2].toLowerCase()) + 1}. ${l.slice(om[0].length)}`;
    else if (cm) lines[i] = `${CARDINALS.indexOf(cm[1].toLowerCase()) + 1}. ${l.slice(cm[0].length)}`;
    else if (TIME_PREFIX_RE.test(l)) { const rest = l.replace(TIME_PREFIX_RE, ''); lines[i] = isSegmentHeader(rest) ? rest : `• ${rest}`; }
  }
  return { lines, ignored };
}

// ── Segmentation ─────────────────────────────────────────────────────────────

// ── Song headings over pasted lyrics ─────────────────────────────────────────
// "*The Lord reigns*" then stanzas with no Verse/Chorus labels. Without this every short
// lyric line reads as the next title. A heading is a line set apart (bold, capitals, a
// wider gap, a number, or alone between blank lines) whose words are SUNG underneath it.
// Returns Map(line index → true when lyrics follow it, false for a bare list entry).
const BOLD_LINE_RE = /^[*_~]{1,3}(?=\S)[^*]*\S[*_~]{1,3}\s*(?:[(\[\-–—].{0,40})?$/;
const isCaps = (t) => /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t);
function songHeadings(lines, { isTitle, namesSong }) {
  const text = lines.map((l) => l.replace(ZW, '').trim());
  const blank = (i) => i < 0 || i >= text.length || !text[i];
  const next = (i) => { let j = i + 1; while (j < text.length && !text[j]) j++; return j; };
  const prev = (i) => { let j = i - 1; while (j >= 0 && !text[j]) j--; return j; };
  const header = (i) => (text[i] && !isTitle(text[i]) ? parseHeaderLine(text[i]) : null);
  const usable = (t) => {
    const bare = stripListMarker(t).trim();
    return words(bare).length > 0 && words(bare).length <= 12 && !parseHeaderLine(bare) && !isSegmentHeader(bare)
      && !isDetailLine(bare) && !isChatterLine(bare);
  };
  const written = text.filter(Boolean);
  const mixedCase = written.filter(isCaps).length < written.length / 3;
  // Both wide and single gaps occur, so the wide ones mean something.
  const wideGaps = text.some((t, i) => t && i > 1 && blank(i - 1) && blank(i - 2))
    && text.some((t, i) => t && i && blank(i - 1) && !blank(i - 2));
  const soloCount = new Map();
  text.forEach((t, i) => { if (t && blank(i - 1) && blank(i + 1)) soloCount.set(norm(t), (soloCount.get(norm(t)) || 0) + 1); });
  const wide = (i) => wideGaps && blank(i - 1) && blank(i - 2);
  const solo = (i) => blank(i - 1) && blank(i + 1) && soloCount.get(norm(text[i])) === 1 && isTitleShaped(text[i]);
  // A run of bold (or capital) lines is a chorus set that way, not a run of titles.
  const apart = (is) => (i) => is(i) && (blank(i - 1) || !is(i - 1)) && (blank(i + 1) || !is(i + 1));
  const kinds = {
    bold: apart((i) => BOLD_LINE_RE.test(stripListMarker(text[i]).trim())),
    number: (i) => NUMBERED_RE.test(text[i]),
    caps: apart((i) => mixedCase && isCaps(text[i])),
    // Under a wider gap, or alone between blank lines and not a refrain that comes round again.
    gap: (i) => wide(i) || solo(i),
  };
  for (const [kind, test] of Object.entries(kinds)) {
    const at = text.map((t, i) => (t && test(i) && usable(t) ? i : -1)).filter((i) => i >= 0);
    if (!at.length) continue;
    const found = at.map((i, k) => {
      const end = at[k + 1] ?? text.length;
      const body = text.slice(i + 1, end).filter(Boolean);
      const labelled = body.some((l) => !isTitle(l) && parseHeaderLine(l));
      const own = norm(cleanTitleLine(text[i]).text);
      const others = new Set(body.filter((l) => namesSong(l)).map(norm).filter((n) => n !== own));
      const lyric = labelled ? body.length >= 2 : body.length >= 3 && others.size < 2;
      const sung = ` ${norm(body.join(' '))} `;
      const key = distinctive(own);
      const said = key.filter((w) => sung.includes(` ${w}`)).length;
      // The first label of a song ("Verse 1", "Chorus") straight after the line; "Verse 2"
      // means we are still inside the song above.
      const h = header(next(i));
      const opens = !!h && !(h.num > 1) && !header(prev(i));
      const proof = lyric && (opens || (own.includes(' ') && sung.includes(` ${own} `))
        || (key.length >= (kind === 'bold' || kind === 'caps' ? 1 : 2) && said / key.length >= 0.6));
      return { i, lyric, proof };
    });
    const proven = found.filter((f) => f.proof);
    const least = kind === 'bold' || kind === 'caps' ? 1 : 2;
    if (proven.length >= least && proven.length >= found.length / 2) {
      return new Map(found.filter((f) => f.proof || kind !== 'gap' || solo(f.i)).map((f) => [f.i, f.lyric]));
    }
    // One song under its title.
    if (kind === 'gap' && proven.length && proven[0].i === at[0]) return new Map(proven.map((f) => [f.i, true]));
  }
  return new Map();
}

// Turn raw paste into UNITS: [{ lines[], boundary: 'hard'|'gap'|'line', lyricMode }].
// boundary describes the edge BEFORE the unit: 'hard' (list number / segment
// header / first unit), 'gap' (blank line), 'line' (adjacent line, no blank).
// opts.isTitle — library check, so a real song called "Thank You" isn't read as chatter.
// opts.ignored — array that collects the pasted lines that were left out.
// opts.names — does this (decorated) line name a library song?
export function segmentSetList(raw, { isTitle = () => false, names: namesSong = isTitle, ignored = [] } = {}) {
  const norml = normalisePaste(raw, isTitle);
  ignored.push(...norml.ignored);
  const lines = norml.lines.filter((l) => l != null);
  const numberedCount = lines.filter((l) => NUMBERED_RE.test(l.replace(ZW, ''))).length;
  const numbered = numberedCount >= 2;

  // Learn singer names from annotated section headers so "Mary:" lines drop too.
  const names = new Set();
  for (const l of lines) { const h = parseHeaderLine(l); if (h) h.names.forEach((n) => names.add(n.toLowerCase())); }

  const headings = songHeadings(lines, { isTitle, namesSong });
  const units = [];
  let cur = null;
  let gap = false;
  let nextHard = true;
  let lineNo = 0;
  const open = (boundary, first) => {
    cur = { lines: first != null ? [first] : [], boundary: nextHard ? 'hard' : boundary, lyricMode: false, numbered: false, start: lineNo };
    units.push(cur);
    nextHard = false;
  };

  const nextIsHeading = (i) => { let j = i + 1; while (j < lines.length && !lines[j].trim()) j++; return headings.has(j); };

  for (let i = 0; i < lines.length; i++) {
    lineNo = i;
    const rawLine = lines[i].replace(ZW, '').replace(/ /g, ' ');
    const t = rawLine.trim();
    if (!t) { gap = true; continue; }

    if (headings.has(i)) {
      cur = null; nextHard = true;
      if (headings.get(i)) { open('hard', t); cur.lyricMode = true; cur.headed = true; gap = false; continue; }
      // A heading with no words under it is an ordinary list entry: handled below.
    }
    // "God bless you all" after the last song's words is the message signing off.
    if (cur?.headed && gap && isChatterLine(t) && !lines.slice(i + 1).some((l) => l.trim() && !isChatterLine(l))) { ignored.push(t); lines[i] = ''; continue; }

    // Key / leader / tempo under a title, greetings, sign-offs. Inside pasted lyrics the
    // lyrics parser deals with them (and a greeting there could be a lyric).
    if (isDetailLine(t) || ((!cur || !cur.lyricMode) && isChatterLine(t))) {
      if (!isTitle(t)) { ignored.push(t); continue; }
    }

    // Section headers ("Verse 1 — Mary", "*Chorus*") put us inside a song's lyrics. A
    // library title that merely looks like one ("Lift Jesus Higher") stays a title.
    const h = isTitle(t) ? null : parseHeaderLine(t);
    if (h && !NUMBERED_RE.test(t)) {
      if (!cur || (gap && !cur.lyricMode && !cur.lines.length)) open('gap');
      cur.lyricMode = true;
      if (h.tail) cur.lines.push(h.tail);
      gap = false;
      continue;
    }
    if (isDirectiveLine(t, names) && !NUMBERED_RE.test(t)) continue;
    if (cur?.headed) {
      // "Worship" between two songs is the next group's label, not a line of this one.
      if (isSegmentHeader(t) && gap && nextIsHeading(i)) lines[i] = '';
      else { cur.lines.push(t); gap = false; continue; }
    }

    // "Worship", "PRAISE SESSION:", "Sunday 26th Oct" — hard separator, never a song.
    if (isSegmentHeader(t) && !NUMBERED_RE.test(t) && !(isTitle(t) && words(t).length >= 3)) {
      nextHard = true; gap = false;
      cur = null;
      continue;
    }

    if (NUMBERED_RE.test(t)) {
      // A list number starts an entry — but hymn stanzas are numbered too ("1. …",
      // "2. …"), so it's a 'number' edge: merged back only when the library says
      // it's the same song.
      open('number', t);
      if (cur.boundary !== 'hard') cur.boundary = 'number';
      cur.numbered = true;
      gap = false;
      continue;
    }

    if (!cur) { open(gap ? 'gap' : 'line', t); gap = false; continue; }

    if (cur.lyricMode) {
      // Inside a pasted song: everything continues it, unless a blank line is
      // followed by a title-shaped line that itself opens a new song (the next line
      // is a section header, or a numbered list's next title).
      const nextLine = (lines.slice(i + 1).find((l) => l.trim()) || '').trim();
      const nextIsHeader = !!parseHeaderLine(nextLine) && !NUMBERED_RE.test(nextLine);
      if (gap && isTitleShaped(t) && (nextIsHeader || !numbered)) { open('gap', t); if (nextIsHeader) cur.boundary = cur.boundary === 'hard' ? 'hard' : 'title'; }
      else cur.lines.push(t);
      gap = false;
      continue;
    }

    if (numbered && cur.numbered && !gap && !(cur.lines.length === 1 && namesSong(t))) {
      // "1. Way Maker" then an un-numbered lyric/subtitle line → same entry.
      cur.lines.push(t);
      continue;
    }

    open(gap ? 'gap' : 'line', t);
    gap = false;
  }
  // Each unit's raw source span (headers, blank lines and all) — what "create this
  // song" re-parses, since the segmenter consumed the section headers.
  const kept = units.filter((u) => u.lines.length || u.lyricMode);
  kept.forEach((u, k) => {
    const end = k + 1 < kept.length ? kept[k + 1].start : lines.length;
    u.source = lines.slice(u.start, end).join('\n').replace(/\n+$/, '');
  });
  return kept.map((u) => ({ ...u, names }));
}

// ── Library index + matching ─────────────────────────────────────────────────

function trigrams(s) {
  const t = `  ${s} `;
  const out = new Set();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}
function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const g of a) if (b.has(g)) n++;
  return (2 * n) / (a.size + b.size);
}

// Title forms a library song answers to: "GHS 12 - Blessed Assurance" answers to
// "blessed assurance", "ghs 12", "hymn 12"; "Imela (Thank You)" to "imela" too.
export function titleKeys(title) {
  const keys = new Set();
  const n = norm(title);
  if (n) keys.add(n);
  const ghs = /^\s*(ghs|mhb|ss&s|sss|hymn|h)\s*#?\s*(\d{1,4})\s*(?:[-–—:.]\s*)?(.*)$/i.exec(title || '');
  if (ghs) {
    if (ghs[3]) keys.add(norm(ghs[3]));
    keys.add(`${norm(ghs[1])} ${ghs[2]}`);
  }
  const noParen = norm(String(title || '').replace(/\s*[(\[][^)\]]*[)\]]\s*/g, ' '));
  if (noParen) keys.add(noParen);
  const paren = /[(\[]([^)\]]+)[)\]]/.exec(title || '');
  if (paren && norm(paren[1]).split(' ').length >= 2) keys.add(norm(paren[1]));
  return [...keys].filter(Boolean);
}

// The first line of a section that is really sung: stored songs carry "Duet - Bolu &
// Mary", "Verse 1a", "?" bullets on the first line, which would hide the real one.
export function firstLyricLine(content) {
  for (const l of String(content || '').split('\n')) {
    const t = l.trim();
    if (!t || t.includes('⁂')) continue;
    if (!norm(t)) continue;
    if (parseHeaderLine(t) && !parseHeaderLine(t).tail) continue;
    if (isDirectiveLine(t)) continue;
    return t.replace(/^[?•\s]+/, '');
  }
  return null;
}

// Build the in-memory title / first-line index.
// songs: [{ id, title, author, firstLines: string[] }]
// aliases: [{ alias, song_id }] — names the operator previously confirmed.
export function buildIndex(songs, aliases = []) {
  const byKey = new Map();         // normalised title key → [song]
  const byFirstLine = new Map();   // normalised first line → [song]
  const entries = [];              // { song, key, grams, kind: 'title'|'line' }
  const add = (map, k, s) => { const a = map.get(k); if (a) { if (!a.includes(s)) a.push(s); } else map.set(k, [s]); };
  for (const s of songs) {
    for (const k of titleKeys(s.title)) { add(byKey, k, s); entries.push({ song: s, key: k, grams: trigrams(k), kind: 'title' }); }
    for (const fl of s.firstLines || []) {
      const k = norm(fl);
      if (k.split(' ').length < 3) continue;
      add(byFirstLine, k, s);
      entries.push({ song: s, key: k, grams: trigrams(k), kind: 'line' });
    }
  }
  const byId = new Map(songs.map((s) => [s.id, s]));
  const byAlias = new Map();
  for (const a of aliases) {
    const s = byId.get(a.song_id);
    const k = norm(a.alias_norm || a.alias);
    if (s && k) byAlias.set(k, s);
  }
  return { byKey, byFirstLine, byAlias, byId, entries, songs };
}

// The key an alias is stored under — the same normalisation the matcher looks up.
export function aliasKey(text) {
  const c = cleanTitleLine(text);
  return norm(c.variants[0] || text);
}

const slim = (s) => (s ? { id: s.id, title: s.title, author: s.author ?? null } : null);
const RANK = { exact: 3, high: 2, low: 1, none: 0 };

// Hymn-number references: "GHS 12", "Hymn 12", "H12", "MHB 45".
function hymnKey(text) {
  text = String(text || '').replace(/^\s*(?:[A-Za-z]\s*\.\s*){2,4}(?=\s*(?:no|number|#|\d))/i, (a) => `${a.replace(/[^A-Za-z]/g, '')} `);
  const m = /^\s*(ghs|mhb|ss&s|sss|hymn|h)\s*(?:no\.?|number|#)?\s*(\d{1,4})\b/i.exec(text || '');
  return m ? `${norm(m[1])} ${m[2]}` : null;
}

// Words that decorate a title in a set list and carry no identity of their own.
const DECOR = new Set(('key bpm tempo in of the by ft feat featuring with led lead leads leading leader sung sings singing sing ' +
  'song hymn no number medley x chorus verse verses bridge only from start intro outro acoustic acapella fast slow medium version live ' +
  'major minor maj min and a new old reprise repeat twice times time mins min sis sister bro brother pastor pst min minister ' +
  'dr mr mrs miss aunty auntie uncle deacon deaconess elder choir all solo duet').split(' '));
// Single-word titles that are at least as likely to be a singer's name in a list.
const NAMEISH = new Set('faith joy grace hope mercy peace gloria blessing favour favor glory victory praise love trinity charity comfort patience goodness emmanuel immanuel david daniel joshua samuel ruth esther mary'.split(' '));

// A known title INSIDE a decorated line, whatever the decoration is: "4/ *Christ
// Beside Me* @ Grace (2x)". Looks at every run of 2+ words, longest first. It counts
// when punctuation (or only decoration words, numbers and keys) separates it from the
// rest; a title that merely shares words with a longer sentence does not.
// loose: skip that separation test, for a suggestion only ("then straight into Way Maker").
function titleInside(line, index, loose = false) {
  const raw = String(line || '').replace(EMOJI, ' | ');
  const toks = [...raw.matchAll(/[\p{L}\p{N}'’‘ʼ´`]+/gu)].map((m) => ({ s: m.index, e: m.index + m[0].length, w: norm(m[0]), raw: m[0] })).filter((t) => t.w);
  if (toks.length < 2 || toks.length > 24) return null;
  const plain = (a, b) => /^[\s,.!?;:'"“”-]*$/.test(raw.slice(a, b)) && !/\s[-:]|[-:]\s/.test(raw.slice(a, b));
  const decor = (t) => DECOR.has(t.w) || /^\d+(?:x|st|nd|rd|th)?$|^x\d+$/.test(t.w) || /^[A-G][b#]?m?$/.test(t.raw);
  // Is everything before / after the run separated from it, or decoration? A credit
  // ("ft. …", "by …", "led by …") ends the title too when a capitalised name follows.
  const clear = (from, to, gapA, gapB, len) => from >= to || !plain(gapA, gapB) || toks.slice(from, to).every(decor)
    || (len >= 3 && /^-$/.test(raw.slice(gapA, gapB)));
  const credit = (from) => {
    if (!/^(?:ft|feat|featuring|by|led|with)$/.test(toks[from]?.w || '')) return false;
    const rest = toks.slice(from + 1);
    return rest.length > 0 && rest.length <= 5 && rest.every((t) => decor(t) || /^\p{Lu}/u.test(t.raw));
  };
  for (let len = Math.min(toks.length, 14); len >= 2; len--) {
    for (let i = 0; i + len <= toks.length; i++) {
      const j = i + len - 1;
      const k = toks.slice(i, j + 1).map((t) => t.w).join(' ');
      const hit = index.byKey.get(k) || (len >= 4 ? index.byFirstLine.get(k) : null);
      if (!hit) continue;
      if (loose) { if (distinctive(k).length >= 2) return { song: hit[0], others: hit.slice(1), text: raw.slice(toks[i].s, toks[j].e) }; continue; }
      if (!clear(0, i, i ? toks[i - 1].e : 0, toks[i].s, len)) continue;
      if (!clear(j + 1, toks.length, toks[j].e, j + 1 < toks.length ? toks[j + 1].s : raw.length, len) && !credit(j + 1)) continue;
      return { song: hit[0], others: hit.slice(1), text: raw.slice(toks[i].s, toks[j].e), title: index.byKey.has(k) };
    }
  }
  return null;
}

// Does a fuzzy hit agree on the words that matter? Every distinctive word of each side
// needs a near-twin on the other (typos allowed) — letter overlap alone calls "The
// church is marching on" and "The church of God is moving" the same song.
function near(a, b) {
  if (a === b) return true;
  const n = Math.max(a.length, b.length);
  if (n < 4 || Math.abs(a.length - b.length) > 2) return false;
  if (n >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  return dice(trigrams(a), trigrams(b)) >= 0.5;
}
// One slip of the finger apart: a letter dropped, doubled, wrong or swapped with the next
// ("Ecxess Love"). Swapped letters break three trigrams each, so Dice alone misses them.
function oneSlip(a, b) {
  if (a.length < 8 || Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0; while (a[i] === b[i] && i < a.length) i++;
  let j = 0; while (a[a.length - 1 - j] === b[b.length - 1 - j] && j < a.length - i) j++;
  const x = a.slice(i, a.length - j), y = b.slice(i, b.length - j);
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y === x[1] + x[0]);
}
function wordsAgree(q, key, prefix) {
  const a = distinctive(q), b = distinctive(key);
  if (!a.length || !b.length) return norm(q) === key;
  if (!a.every((x) => b.some((y) => near(x, y)))) return false;
  return prefix || b.every((x) => a.some((y) => near(x, y)));
}

// Title-ish lookup for one short line: exact title → hymn number → first line →
// fuzzy title/first-line. Returns { song, confidence, score, via } | null.
function lookupTitle(variants, index, line = '') {
  // The operator's own earlier correction beats everything else.
  if (index.byAlias?.size) {
    for (const v of variants) {
      const hit = index.byAlias.get(norm(v));
      if (hit) return { song: hit, others: [], confidence: 'exact', score: 2.5, via: 'alias', variant: v };
    }
  }
  for (const v of variants) {
    const hk = hymnKey(v);
    if (hk) {
      const hit = index.byKey.get(hk) || (hk.startsWith('hymn ') || hk.startsWith('h ') ? index.byKey.get(`ghs ${hk.split(' ')[1]}`) : null);
      if (hit && hit.length) return { song: hit[0], others: hit.slice(1), confidence: 'exact', score: 2, via: 'number', variant: v };
    }
  }
  for (const [i, v] of variants.entries()) {
    const k = norm(v);
    const hit = index.byKey.get(k);
    // A one-word title only counts as the whole entry, not as one piece of a longer
    // line: "Oh Be Lifted - Joy" is sung by Joy.
    if (i && !k.includes(' ')) continue;
    if (hit && hit.length) return { song: hit[0], others: hit.slice(1), confidence: 'exact', score: 2, via: 'title', variant: v };
  }
  for (const v of variants) {
    const k = norm(v);
    if (k.split(' ').length < 3) continue;
    const hit = index.byFirstLine.get(k);
    if (hit && hit.length) return { song: hit[0], others: hit.slice(1), confidence: k.split(' ').length >= 4 ? 'high' : 'low', score: k.split(' ').length >= 4 ? 1.6 : 0.8, via: 'firstline', variant: v };
  }
  const inside = titleInside(line, index);
  if (inside) return { song: inside.song, others: inside.others, confidence: inside.title ? 'exact' : 'high', score: inside.title ? 1.9 : 1.55, via: inside.title ? 'title' : 'firstline', variant: inside.text };
  for (const v of variants.slice(1)) {
    const hit = index.byKey.get(norm(v));
    if (hit && hit.length && !NAMEISH.has(norm(v)) && norm(v).length >= 4) return { song: hit[0], others: hit.slice(1), confidence: 'low', score: 0.8, via: 'title', variant: v };
  }
  // Fuzzy: trigram Dice against every title key / first line. Typos ("Goodnes of
  // God"), dropped words ("Great is thy faithfulness lord").
  // Best score per SONG (a title hit edges out an equal first-line hit), then the
  // margin to the runner-up song decides how sure we are.
  const perSong = new Map();
  for (const v of variants.slice(0, 5)) {
    const k = norm(v);
    if (k.length < 4) continue;
    const g = trigrams(k);
    const longPrefix = k.split(' ').length >= 4 ? `${k} ` : null;
    for (const e of index.entries) {
      // Dice can't exceed 2·min/(a+b): skip entries whose length alone rules them out.
      const a = g.size, b = e.grams.size;
      if ((2 * Math.min(a, b)) / (a + b) < 0.6 && !(longPrefix && e.key.startsWith(longPrefix))) continue;
      let d = dice(g, e.grams);
      if (e.kind === 'title' && longPrefix && e.key.startsWith(longPrefix)) d = Math.max(d, 0.9);
      // A query that is a long-enough prefix of a first line ("As the deer panteth") counts.
      if (e.kind === 'line' && k.split(' ').length >= 4 && e.key.startsWith(k)) d = Math.max(d, 0.9);
      const slip = d < 0.95 && oneSlip(k, e.key);
      if (slip) d = 0.95;
      if (e.kind === 'title') d += 0.02;
      const p = perSong.get(e.song.id);
      if (!p || d > p.d) perSong.set(e.song.id, { d, song: e.song, kind: e.kind, variant: v, key: e.key, slip, prefix: !!longPrefix && e.key.startsWith(longPrefix) });
    }
  }
  const ranked = [...perSong.values()].sort((a, b) => b.d - a.d);
  const best = ranked[0];
  const second = ranked[1];
  if (!best || best.d < 0.72) {
    const said = titleInside(line, index, true);
    return said && { song: said.song, others: said.others, confidence: 'low', score: 0.8, via: 'title', variant: said.text };
  }
  const margin = best.d - (second ? second.d : 0);
  const others = ranked.slice(1, 3).filter((r) => r.d >= 0.6).map((r) => r.song);
  if (best.d >= 0.86 && margin >= 0.04 && (best.slip || wordsAgree(best.variant, best.key, best.prefix))) return { song: best.song, others, confidence: 'high', score: 1.2 + best.d / 2, via: 'fuzzy', variant: best.variant, kind: best.kind };
  return { song: best.song, others, confidence: 'low', score: best.d, via: 'fuzzy', variant: best.variant, kind: best.kind };
}

// Full-text tier: FTS recall + phrase/coverage rank (the historic lyric matcher).
function lookupText(query, label, lib) {
  const expr = ftsQuery(query || label);
  if (!expr) return null;
  let rows = [];
  try { rows = lib.fts(expr) || []; } catch { rows = []; }
  if (!rows.length) return null;
  const scored = rankByOverlap(query || label, label, rows, lib.textOf);
  const top = scored[0];
  if (!top) return null;
  const second = scored[1];
  const margin = second ? top.score - second.score : top.score;
  let confidence;
  if (top.phrase >= 4 || top.cov >= 0.7 || top.titleCov >= 0.85) confidence = 'high';
  else if (top.phrase >= 2 || top.cov >= 0.35 || top.titleCov >= 0.5) confidence = 'low';
  else confidence = 'none';
  if (confidence === 'high' && top.phrase < 4 && margin < 0.08) confidence = 'low';
  // One pasted line is thin evidence: "I will never be …" shares four words with
  // dozens of songs. Only a line the song sings (nearly) word for word is a confident
  // match; anything less is a suggestion the operator confirms.
  const text = String(query || label);
  if (confidence === 'high' && !text.trim().includes('\n')) {
    const n = words(text).length;
    const verbatim = n >= 4 && top.phrase >= n && distinctive(text).length >= 2;
    const nearly = top.phrase >= 5 && top.phrase / n >= 0.75 && top.cov >= 0.75;
    if (!verbatim && !nearly) confidence = 'low';
  }
  return { song: top, others: scored.slice(1, 4), confidence, score: top.score, scored, via: 'lyrics' };
}

// Match one unit of text. `titleLine` is the line treated as a title (may be null
// for a lyric-only snippet); `query` is everything.
function matchUnit(titleLine, query, lib) {
  const cleaned = titleLine ? cleanTitleLine(titleLine) : { text: '', variants: [], parts: [] };
  const t = cleaned.variants.length ? lookupTitle(cleaned.variants, lib.index, titleLine) : null;
  // One decorated line ("Mary: Way Maker x2 (E)") searches by its cleaned title, so the
  // decoration can't out-vote the words that matter.
  const queryClean = query && !(titleLine && !String(query).includes('\n')) ? query : (cleaned.text || query);
  const x = queryClean ? lookupText(queryClean, cleaned.text || queryClean, lib) : null;
  let best = t;
  if (x && x.confidence !== 'none' && (!best || RANK[x.confidence] > RANK[best.confidence]
      || (RANK[x.confidence] === RANK[best.confidence] && best.via === 'fuzzy' && x.song.phrase >= 3 && !(best.kind === 'title' && best.score >= 0.9)))) best = x;
  // Several pasted lyric lines that share no phrase with the song (only scattered
  // common words — "good", "valley") is a song we don't have, not a fuzzy match.
  if (best && best.via === 'lyrics' && best.confidence === 'low' && best.song.phrase < 3 && words(queryClean).length >= 8) best = null;
  // Nor is a short title that only shares a word with some lyric ("The Blessing" in "send a
  // blessing"): it stays among the alternates instead of being offered as the answer.
  if (best && best.via === 'lyrics' && best.confidence === 'low' && titleLine && !String(query).includes('\n')
    && (best.song.phrase < 2 || distinctive(cleaned.text).length < 2 || best.song.cov < 0.75)) best = t;
  // A title hit corroborated by the lyrics is beyond doubt.
  if (t && x && x.song && t.song.id === x.song.id && t.confidence === 'low' && x.confidence !== 'none') best = { ...t, confidence: 'high' };
  const altPool = [...(best?.others || []), ...((x?.scored || []).map((s) => s))];
  const seen = new Set(best ? [best.song.id] : []);
  const alternates = [];
  for (const s of altPool) { if (!s || seen.has(s.id)) continue; seen.add(s.id); alternates.push(slim(s)); if (alternates.length >= 3) break; }
  if (!best || best.confidence === 'none') {
    return { match: null, confidence: 'none', alternates: (x?.scored || []).slice(0, 3).map(slim), cleaned, score: 0, via: null };
  }
  return { match: slim(best.song), confidence: best.confidence, alternates, cleaned, score: best.score, via: best.via, variant: best.variant || null };
}

// Is `line` a continuation of song `songId`'s lyrics (it appears in them)?
function continues(line, songId, lib) {
  if (!songId) return false;
  const songNorm = norm(`${lib.titleOf ? lib.titleOf(songId) : ''}\n${lib.textOf(songId)}`);
  const ws = words(line);
  if (!ws.length) return false;
  const phrase = longestPhrase(line, songNorm);
  if (phrase >= Math.min(4, ws.length) && phrase >= 2) return true;
  const d = distinctive(line);
  if (d.length >= 2) {
    const sw = new Set(songNorm.split(' '));
    return d.filter((w) => sw.has(w)).length / d.length >= 0.75;
  }
  return false;
}

// Every library song a piece of text names EXACTLY (alias, hymn number, title, or a
// first line of 4+ words). No fuzzy tier: this is evidence for splitting, not a guess.
// Two hymn references on one line are two songs; reading only the first would call the
// line an exact match and lose the rest without a word.
const HYMN_REF_G = /\b(?:ghs|mhb|ss&s|sss|hymn|h)\s*(?:no\.?|number|#)?\s*\d{1,4}\b/gi;
const dotlessRef = (s) => s.replace(/\b(?:[A-Za-z]\s*\.\s*){2,4}(?=\s*(?:no|number|#|\d))/gi, (a) => `${a.replace(/[^A-Za-z]/g, '')} `);

// "GHS 12, 47 & 120" → "GHS 12, GHS 47, GHS 120". Only when every number is a hymn in
// the library, and never for single digits: "GHS 12, 1, 3" is hymn 12, verses 1 and 3.
function expandHymnNumbers(text, index) {
  const m = /^\s*(ghs|mhb|ss&s|sss|hymn|h)s?\s*(?:nos?\.?|numbers?|#)?\s*(\d{1,4}(?:\s*(?:,\s*(?:and|&)|[,;&/+]|and)\s*\d{2,4})+)\s*$/i.exec(dotlessRef(text));
  if (!m) return text;
  const refs = m[2].match(/\d+/g).map((n) => `${m[1]} ${n}`);
  return refs.every((r) => index.byKey.get(hymnKey(r))?.[0]) ? refs.join(', ') : text;
}

function exactSong(text, index) {
  const k = norm(text);
  if (!k) return null;
  const hk = (dotlessRef(String(text)).match(HYMN_REF_G) || []).length > 1 ? null : hymnKey(text);
  const hit = index.byAlias?.get(k) || (hk && index.byKey.get(hk)?.[0]) || index.byKey.get(k)?.[0]
    || (k.split(' ').length >= 4 && index.byFirstLine.get(k)?.[0]);
  if (hit && !k.includes(' ') && NAMEISH.has(k)) return null; // "Way Maker, Joy" → a singer
  return hit || null;
}

// Several songs on ONE line: "Way Maker, Goodness of God, Imela", "A → B → C",
// "Praise: A / B & C". Commas and "and" also live inside titles ("Holy, Holy, Holy"),
// so neighbouring pieces are re-joined whenever the joined text is itself a known
// song, and the line only splits when at least two different songs are recognised
// (an arrow never occurs in a title, so three arrow pieces split without that proof).
// Returns the pieces, or null to leave the line alone.
const SPLIT_RE = /(\s*(?:→|⇒|➡|->|=>|>)\s*|\s*[;|]\s*|\s+[\/+•·]\s+|\s*,\s*|\s+(?:&|and|then)\s+)/i;
export function splitSongLine(line, index) {
  let t = stripListMarker(line).trim();
  const seg = splitSegmentPrefix(t);
  if (seg) t = seg;
  t = t.replace(/^medley\s*[:\-–]\s*/i, '').replace(/[.\s]+$/, '');
  t = expandHymnNumbers(t, index);
  if (exactSong(t, index)) return null;
  const toks = t.split(SPLIT_RE);
  const n = (toks.length + 1) / 2;
  if (n < 2 || n > 30) return null;
  const span = (i, j) => toks.slice(2 * i, 2 * j + 1).join('').trim();
  // best[i] = most pieces explained from i on, preferring fewer, longer songs.
  const best = new Array(n + 1).fill(null);
  best[n] = { score: 0, cut: null };
  for (let i = n - 1; i >= 0; i--) {
    best[i] = { score: best[i + 1].score, cut: { j: i, song: null } };
    for (let j = i; j < Math.min(n, i + 6); j++) {
      const text = span(i, j);
      const song = exactSong(text, index) || exactSong(cleanTitleLine(text).text, index);
      if (!song) continue;
      const score = (j - i + 1) - 0.01 + best[j + 1].score;
      if (score > best[i].score) best[i] = { score, cut: { j, song } };
    }
  }
  const parts = [];
  const found = new Set();
  for (let i = 0; i < n;) {
    const { j, song } = best[i].cut;
    if (song) found.add(song.id);
    parts.push({ text: span(i, j), song, sepBefore: i ? toks[2 * i - 1].trim() : '' });
    i = j + 1;
  }
  const arrows = toks.filter((x, i) => i % 2 && /[→⇒➡>]/.test(x)).length;
  if (found.size < 2 && !(arrows >= 2 && arrows === n - 1)) return null;
  // Unrecognised neighbours joined only by a comma / "and" are one unknown title; a
  // trailing name or key is a note about the line, not a song.
  const out = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (!p.song && prev && !prev.song && /^(?:&|and|then)$/i.test(p.sepBefore)) { prev.text += ` ${p.sepBefore} ${p.text}`; continue; }
    if (!p.song && (!norm(p.text) || /^[A-G](?:#|b)?m?$/.test(p.text))) continue;
    out.push(p);
  }
  return out.map((p) => p.text);
}

// Main entry. lib = {
//   songs: [{ id, title, author, firstLines[] }],   // whole library, for the title index
//   fts(expr) → [{ id, title, author, bm }],        // FTS5 MATCH over title+lyrics
//   textOf(id) → string,                            // all lyric text of a song
// }
// Returns rows: [{ input, query, lines, lyrics, match, alternates, confidence,
//                  duplicateOf, title }]
export function matchSetList(raw, lib) { return readSetList(raw, lib).rows; }

// As matchSetList, plus `ignored`: the pasted lines that were left out on purpose
// (greetings, keys, links), so the operator can see nothing was silently lost.
export function readSetList(raw, lib) {
  const index = lib.index || buildIndex(lib.songs || [], lib.aliases || []);
  const L = { ...lib, index, titleOf: (id) => (index.byId.get(id)?.title || '') };
  const isTitle = (text) => {
    const k = norm(stripListMarker(text));
    return !!k && !!(index.byAlias.has(k) || index.byKey.has(k));
  };
  const ignored = [];
  const namesSong = (line) => isTitle(line) || !!titleInside(line, index)?.title;
  const units = segmentSetList(raw, { isTitle, names: namesSong, ignored }).flatMap((u) => {
    if (u.lyricMode || u.lines.length !== 1) return [u];
    const parts = splitSongLine(u.lines[0], index);
    return parts ? parts.map((p, i) => ({ ...u, lines: [p], source: p, boundary: 'hard', inline: true, start: u.start + i / 100 })) : [u];
  });

  // 1. Match each unit on its own (lyric-mode units use their whole text).
  const unitMatches = units.map((u) => {
    const first = u.lines[0] || '';
    const titleLine = u.lyricMode && !isTitleShaped(first) ? null : first;
    return matchUnit(titleLine, u.lines.join('\n'), L);
  });

  // 2. Resolve soft boundaries with library evidence → groups of units.
  const groups = [];
  units.forEach((u, i) => {
    const m = unitMatches[i];
    const prev = groups[groups.length - 1];
    if (!prev || u.boundary === 'hard') { groups.push({ units: [u], matches: [m] }); return; }
    const pm = prev.matches[0];
    const prevSong = pm.match?.id;
    const prevLyric = prev.units.some((x) => x.lyricMode);
    const text = u.lines.join(' ');
    // A numbered line that is a stanza of the previous song (hymn "2. Summer and
    // winter…") rejoins it; it must read as lyric, not as the next title.
    // It names a different library song outright ("GHS 17", an exact title): that beats
    // "these words also occur in the song above" unless the line is sung there verbatim
    // and we are already inside that song's lyrics.
    const named = m.match && m.confidence === 'exact' && m.match.id !== prevSong && u.lines.length === 1;
    const insideLyrics = prev.units.reduce((a, x) => a + x.lines.length, 0) >= 2;
    if (named && !u.lyricMode && !(insideLyrics && u.boundary === 'line' && prevSong && norm(L.textOf(prevSong) || '').includes(norm(u.lines[0])))) {
      groups.push({ units: [u], matches: [m] });
      return;
    }
    const lyricContinuation = prevSong && !isTitleShapedStrict(u.lines[0]) && continues(text, prevSong, L);
    let merge;
    if (u.boundary === 'number' || u.boundary === 'title') merge = !!(prevSong && (m.match?.id === prevSong && m.via === 'lyrics' && !isTitleShapedStrict(u.lines[0]) || lyricContinuation));
    else if (prevSong && m.match?.id === prevSong) merge = true;                    // same song
    else if (prevSong && continues(text, prevSong, L)) merge = true;                // lyric under its title
    else if (m.confidence === 'exact' || m.confidence === 'high') merge = false;    // its own song
    else if (u.lyricMode) merge = false;                                            // a new pasted song
    // A short line that isn't in the song named above, or is nearly a title itself, is the
    // next title, even typed without capitals ("lead me to calvary / higher grond").
    else if (u.boundary === 'line' && u.lines.length === 1 && words(text).length <= 6 && (m.via === 'fuzzy'
      || (prev.units.length === 1 && RANK[pm.confidence] >= RANK.high && pm.via !== 'lyrics' && pm.via !== 'firstline'))) merge = false;
    else if (u.boundary === 'line' && (!isTitleShaped(u.lines[0]) || !isTitleShaped(prev.units[prev.units.length - 1].lines.slice(-1)[0]))) merge = true; // lyric run
    else if (u.boundary === 'gap' && prevLyric && !isTitleShaped(u.lines[0])) merge = true;
    else merge = false;                                                             // list of (unknown) titles
    if (merge) { prev.units.push(u); prev.matches.push(m); }
    else groups.push({ units: [u], matches: [m] });
  });

  // 3. Final match per group (medley lines expand to one row per part).
  const rows = [];
  for (const g of groups) {
    const lines = g.units.flatMap((u) => u.lines);
    const lyrics = g.units.some((u) => u.lyricMode) || lines.length > 2;
    const first = lines[0] || '';
    const titleLine = isTitleShaped(first) || !lyrics ? first : null;
    const query = lines.join('\n');
    let m = g.units.length === 1 ? g.matches[0] : matchUnit(titleLine, query, L);
    // Keep the confident first-unit title hit if the merged text muddied it.
    if (g.units.length > 1 && RANK[g.matches[0].confidence] > RANK[m.confidence]) m = g.matches[0];

    // Medley: "Way Maker / Goodness of God" → one row per part that matches a title.
    if (!lyrics && m.cleaned?.parts?.length >= 2 && m.confidence !== 'exact') {
      const partRows = m.cleaned.parts.map((p) => ({ p, r: matchUnit(p, p, L) }));
      if (partRows.filter(({ r }) => RANK[r.confidence] >= RANK.high).length >= 2) {
        for (const { p, r } of partRows) rows.push(makeRow(p, p, [p], false, r));
        continue;
      }
    }
    const label = labelFor(lines, titleLine, m, g.units[0]);
    rows.push(makeRow(label, query, lines, lyrics, m, g.units.map((u) => u.source).join('\n'), !!g.units[0].headed));
  }

  // 4. Flag duplicates (same song twice) so the operator notices.
  const firstIdx = new Map();
  rows.forEach((r, i) => {
    if (!r.match) return;
    if (firstIdx.has(r.match.id)) r.duplicateOf = firstIdx.get(r.match.id);
    else firstIdx.set(r.match.id, i);
  });
  return { rows, ignored };
}

function labelFor(lines, titleLine, m, unit) {
  const src = titleLine || lines[0] || '';
  if (m.variant) return m.variant;
  const cleaned = m.cleaned?.variants?.length ? m.cleaned : cleanTitleLine(src);
  return (cleaned.variants[0] || stripListMarker(src).trim() || src).replace(/^[^\p{L}\p{N}"'(“‘]+/u, '').trim() || (unit?.lyricMode ? 'Pasted lyrics' : src);
}

function makeRow(label, query, lines, lyrics, m, source, headed = false) {
  // A not-found entry that carried lyrics: pre-parse them so "Create new song" opens
  // the editor already split into sections, titled from the paste.
  let parsed = null;
  if (!m.match && lyrics) {
    // Strip the list marker off the title line or "3. Brand New Song" reads as a
    // hymn-style numbered stanza.
    const src = (source || lines.join('\n')).replace(/^\s*\n*/, '').replace(/^[^\n]*/, (l) => {
      const t = stripListMarker(l);
      // A heading right above the words is the title, not the first line sung.
      return headed ? `${t.replace(/[*_~]+/g, '').replace(KEY_RE, ' ').replace(/[(\[]\s*[)\]]/g, '').trim()}\n` : t;
    });
    const p = parseLyrics(src, { detectTitle: true });
    parsed = { title: p.title || label, author: p.author, copyright: p.copyright, arrangement: p.arrangement,
      // An unlabelled stanza under a labelled one gets its own slide, not one long slide.
      sections: p.sections.map((x) => ({ ...x, content: x.content.replace(/\n{2,}/g, '\n⁂\n') })) };
  }
  return {
    input: parsed?.title || label,
    query,
    lines,
    lyrics,
    match: m.match,
    alternates: m.alternates || [],
    confidence: m.confidence,
    via: m.via || null,
    duplicateOf: null,
    parsed,
  };
}
