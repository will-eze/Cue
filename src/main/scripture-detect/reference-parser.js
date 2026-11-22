// Spoken scripture-reference parser.
//
// Turns a transcript fragment ("turn to first corinthians thirteen verse four")
// into a structured reference ("1 Corinthians 13:4") the EXISTING
// bible.resolvePassage()/bible.resolve IPC can resolve. Pure + dependency-light
// (only bible-books.js) so it is unit-testable under plain node.
//
// Pipeline:
//   1. wordsToNumbers() — spoken numbers → digits.
//   2. Scan tokens for a book (reusing lookupBook, with a small Levenshtein
//      fallback for ASR mishears: "filipinos" → Philippians, "romance" → Romans).
//   3. Parse the trailing chapter[:verse[-verse]] grammar.
//   4. Score confidence so the manager can gate weak hits.
//
// Dedupe/cooldown is the manager's job; this function is stateless.

import { BOOKS, lookupBook } from '../db/bible-books.js';
import { wordsToNumbers } from './numbers.js';

const VERSE_KEYWORDS = new Set(['verse', 'verses', 'v', 'vs', 'vv']);
const RANGE_WORDS = new Set(['to', 'through', 'thru', 'until']);

// Single-chapter books: a lone number is the VERSE, not the chapter ("Jude nine"
// → Jude 1:9; "Philemon verse six" → Philemon 1:6). bookNum per bible-books.js.
const SINGLE_CHAPTER = new Set([31, 57, 63, 64, 65]); // Obadiah, Philemon, 2 John, 3 John, Jude

// Short abbreviations that are also common English words — accepting them as a
// book on their own produces constant false positives in running speech. We only
// honor these when an explicit "chapter"/"verse"/colon cue backs them up.
const AMBIGUOUS_SHORT = new Set(['is', 'am', 'so', 'ho', 'ac', 'or', 'on', 'no']);

// Chapters per book, indexed by bookNum (bible-books.js order, Protestant canon).
// Used to tell a real chapter from a merged chapter+verse digit run (below).
const CHAPTERS = [0,
  50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, // Genesis–Song of Solomon
  66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,                              // Isaiah–Malachi
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22, // Matthew–Revelation
];
const MAX_VERSE = 176; // Psalm 119

// Whisper often writes a spoken "eight ten" / "three twenty-three" as ONE digit run
// ("810", "323"), which the grammar would read as chapter 810. When the run is not a
// real chapter of the book, split it into chapter + verse. A single-digit chapter is
// tried first (the common merge: "8 28" → "828"). Returns { chapter, verse, ambiguous }
// or null; ambiguous = more than one valid split ("Genesis 123": 1:23 or 12:3).
function splitDigitRun(raw, maxChapter) {
  if (!/^\d{3,6}$/.test(raw)) return null;
  const valid = [];
  for (let k = 1; k < raw.length; k++) {
    const ch = +raw.slice(0, k); const vs = raw.slice(k);
    if (vs[0] === '0') continue;                      // a verse never starts with 0
    if (ch >= 1 && ch <= maxChapter && +vs >= 1 && +vs <= MAX_VERSE) valid.push({ chapter: ch, verse: +vs });
  }
  if (!valid.length) return null;
  return { ...valid[0], ambiguous: valid.length > 1 };
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    let cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

// A rough phonetic skeleton: ph→f, drop non-leading vowels, collapse doubles.
// Lets "filipinos" and "philippians" land on the same key ("flpns") so heavy
// ASR mishears still resolve when raw edit distance is too large.
function skeleton(w) {
  const s = String(w).toLowerCase().replace(/ph/g, 'f').replace(/[^a-z]/g, '');
  if (!s) return '';
  return (s[0] + s.slice(1).replace(/[aeiou]/g, '')).replace(/(.)\1+/g, '$1');
}

// Fuzzy book match for a single mis-heard word (e.g. "philippines", "filipinos").
// First a tight Levenshtein pass against full names / last words, then a phonetic
// skeleton pass for bigger mishears. Comparison targets include the last word of
// multi-word names ("corinthians", "thessalonians").
function fuzzyBook(word) {
  if (!word || word.length < 4) return null;
  const targets = (b) => [b.name.toLowerCase(), b.name.toLowerCase().split(' ').pop()];

  let best = null, bestDist = Infinity;
  for (const b of BOOKS) for (const cand of targets(b)) {
    const d = levenshtein(word, cand);
    if (d < bestDist) { bestDist = d; best = b; }
  }
  if (bestDist <= (word.length >= 7 ? 2 : 1)) return best;

  const sk = skeleton(word);
  if (sk.length >= 3) {
    let pBest = null, pDist = Infinity;
    for (const b of BOOKS) for (const cand of targets(b)) {
      const d = levenshtein(sk, skeleton(cand));
      if (d < pDist) { pDist = d; pBest = b; }
    }
    if (pDist <= 1) return pBest;
  }
  return null;
}

const isNum = (t) => /^\d+$/.test(t);
// A numeric token, possibly already in "ch:verse" or "ch:verse-end" form.
const parseNumToken = (t) => {
  const m = /^(\d+)(?::(\d+))?(?:-(\d+))?$/.exec(t);
  if (!m) return null;
  return { n: +m[1], v: m[2] != null ? +m[2] : null, e: m[3] != null ? +m[3] : null };
};

// Try to match a book starting at token index i. Returns
// { book, nextIdx, source: 'name'|'abbrev'|'fuzzy', short } or null. Prefers the
// longest span (so "song of solomon" beats "song").
function matchBookAt(tokens, i) {
  let best = null;
  const consider = (raw, span, source) => {
    const book = source === 'fuzzy' ? fuzzyBook(raw) : lookupBook(raw);
    if (!book) return;
    if (!best || span > best.span) {
      best = { book, span, source, short: raw.replace(/\s+/g, '').length <= 2 };
    }
  };
  // Optional leading 1/2/3 ordinal already digitized ("1 corinthians", "2 john").
  const numPrefix = /^[123]$/.test(tokens[i]);
  for (let len = 3; len >= 1; len--) {
    const end = i + len;
    if (end > tokens.length) continue;
    const raw = tokens.slice(i, end).join(' ');
    if (/\d/.test(raw) && !numPrefix) continue;          // names don't contain digits…
    if (numPrefix && len === 1) continue;                // "1" alone isn't a book
    consider(raw, len, lookupBook(raw) ? 'name' : null); // exact (name or abbrev)
  }
  if (!best) {
    // Fuzzy: single word, or number-prefixed single word.
    consider(tokens[i], 1, 'fuzzy');
    if (numPrefix && i + 1 < tokens.length) consider(`${tokens[i]} ${tokens[i + 1]}`, 2, 'fuzzy');
  }
  if (!best) return null;
  // Tag exact matches as name vs abbrev for scoring.
  if (best.source === 'name') {
    const raw = tokens.slice(i, i + best.span).join(' ');
    best.source = raw.length >= 4 ? 'name' : 'abbrev';
  }
  return { book: best.book, nextIdx: i + best.span, source: best.source, short: best.short };
}

// Parse chapter[:verse[-end]] beginning at index i. Tolerates "chapter"/"verse"
// keyword cues and the bare two-number form ("john 3 16" → 3:16).
function parseNumbers(tokens, i, singleChapter = false, psalms = false, maxChapter = 0) {
  let idx = i;
  let hadChapterKw = false, hadVerseCue = false, digitSplit = null;
  if (tokens[idx] === 'chapter') { hadChapterKw = true; idx++; }

  // Single-chapter book with no explicit chapter: the number(s) are the verse,
  // chapter is implicitly 1. ("jude 9" → 1:9, "philemon verse 6" → 1:6.)
  if (singleChapter && !hadChapterKw) {
    if (VERSE_KEYWORDS.has(tokens[idx])) { hadVerseCue = true; idx++; }
    const vt = parseNumToken(tokens[idx] || '');
    if (!vt) return null;
    idx++;
    let vStart = vt.n, vEnd = vt.e;
    if (vEnd == null && RANGE_WORDS.has(tokens[idx])) {
      const et = parseNumToken(tokens[idx + 1] || '');
      if (et) { vEnd = et.n; idx += 2; }
    }
    return { chapter: 1, vStart, vEnd, nextIdx: idx, hadChapterKw, hadVerseCue: true };
  }

  const first = parseNumToken(tokens[idx] || '');
  if (!first) return null;
  idx++;
  let chapter = first.n, vStart = first.v, vEnd = first.e;
  if (first.v != null) hadVerseCue = true;
  // "psalm one nineteen" is Psalm 119, not 1:19 (Psalm 1 has six verses): in Psalms a
  // spoken "1 NN" with NN 10-50 is the 1NN chapter (110-150).
  if (psalms && first.n === 1 && first.v == null && first.e == null) {
    const nx = parseNumToken(tokens[idx] || '');
    if (nx && nx.v == null && nx.e == null && nx.n >= 10 && nx.n <= 50) { chapter = 100 + nx.n; idx++; }
  }
  // A merged chapter+verse digit run ("nehemiah 810" → 8:10), only when the number
  // can't be a chapter of this book.
  if (maxChapter && first.v == null && first.e == null && chapter > maxChapter) {
    const sp = splitDigitRun(tokens[idx - 1], maxChapter);
    if (sp) { chapter = sp.chapter; vStart = sp.verse; digitSplit = sp.ambiguous ? 'ambiguous' : 'unique'; }
  }

  if (vStart == null) {
    // Optional explicit verse cue.
    if (VERSE_KEYWORDS.has(tokens[idx])) { hadVerseCue = true; idx++; }
    const vt = parseNumToken(tokens[idx] || '');
    if (vt && vt.v == null) { vStart = vt.n; vEnd = vt.e; idx++; }
  }
  if (vStart != null && vEnd == null) {
    // Range: "4 to 6" / "4 through 6" (hyphen form already captured in the token).
    if (RANGE_WORDS.has(tokens[idx])) {
      const et = parseNumToken(tokens[idx + 1] || '');
      if (et) { vEnd = et.n; idx += 2; }
    }
  }
  return { chapter, vStart, vEnd, nextIdx: idx, hadChapterKw, hadVerseCue, digitSplit };
}

function scoreConfidence({ source, short, nums }) {
  let c = 0.6;
  if (source === 'name') c += 0.2;
  // A mis-heard book name (fuzzy) is risky on its own, but far less so when it
  // rides a complete numeric reference (see the corroboration bonus below) — so the
  // penalty is light enough that "Genisis 1 1" still clears the detection floor.
  else if (source === 'fuzzy') c -= 0.1;

  const hadCue = nums.hadChapterKw || nums.hadVerseCue;
  // A complete reference is corroborated either by an explicit "chapter"/"verse"/
  // colon cue OR by a bare "<book> <chapter> <verse>" pair ("Genesis 1 1",
  // "Psalms 20 13") — how ministers most often speak a reference.
  const corroborated = hadCue || nums.vStart != null;
  if (corroborated) {
    // Full (auto-air-eligible) credit only when the book is an exact NAME. An
    // abbreviation or fuzzy mis-hear is an uncertain book ID — and is often an
    // everyday word ("jon 3 16", "act 2 38") — so it gets just enough to clear the
    // detection floor as a suggestion, never the auto-air threshold.
    c += source === 'name' ? 0.2 : 0.15;
  }
  if (short && !hadCue) c -= 0.4;      // bare "am 3" etc.
  // A reference rebuilt from a merged digit run is an inference, not what was heard:
  // it may stage to Preview (0.8) but never clears the auto-live band (0.97), and an
  // ambiguous split only suggests.
  if (nums.digitSplit === 'unique') c = Math.min(c, 0.9);
  else if (nums.digitSplit === 'ambiguous') c = Math.min(c, 0.7);
  return Math.max(0, Math.min(1, c));
}

function buildRefString(book, nums) {
  const base = `${book.name} ${nums.chapter}`;
  if (nums.vStart == null) return base;
  if (nums.vEnd != null && nums.vEnd !== nums.vStart) return `${base}:${nums.vStart}-${nums.vEnd}`;
  return `${base}:${nums.vStart}`;
}

// Parse all references in a transcript fragment. Returns an array (usually 0–1)
// of { ref, bookNum, bookName, chapter, vStart, vEnd, confidence, source }.
export function parseReferences(rawText) {
  const norm = wordsToNumbers(rawText);
  const tokens = norm.split(/\s+/).filter(Boolean);
  const results = [];
  let i = 0;
  while (i < tokens.length) {
    const bm = matchBookAt(tokens, i);
    if (!bm) { i++; continue; }
    const nums = parseNumbers(tokens, bm.nextIdx, SINGLE_CHAPTER.has(bm.book.num), bm.book.num === 19, CHAPTERS[bm.book.num]);
    if (!nums) { i = bm.nextIdx; continue; }
    // Reject ambiguous short abbrevs unless an explicit cue backs them.
    const cued = nums.hadChapterKw || nums.hadVerseCue;
    const rawTok = tokens.slice(i, bm.nextIdx).join('');
    if (AMBIGUOUS_SHORT.has(rawTok) && !cued) { i = bm.nextIdx; continue; }

    results.push({
      ref: buildRefString(bm.book, nums),
      bookNum: bm.book.num,
      bookName: bm.book.name,
      chapter: nums.chapter,
      vStart: nums.vStart,
      vEnd: nums.vEnd,
      confidence: scoreConfidence({ source: bm.source, short: bm.short, nums }),
      source: bm.source,
    });
    i = nums.nextIdx;
  }
  return results;
}

// Convenience: the single best (highest-confidence, latest) reference, or null.
export function bestReference(rawText) {
  const all = parseReferences(rawText);
  if (!all.length) return null;
  return all.reduce((a, b) => (b.confidence >= a.confidence ? b : a));
}
