// Spoken scripture-reference parser.
//
// Turns a transcript fragment ("turn to first corinthians thirteen verse four")
// into a structured reference ("1 Corinthians 13:4") the EXISTING
// bible.resolvePassage()/bible.resolve IPC can resolve. Pure + dependency-light
// so it is unit-testable under plain node.
//
// Pipeline:
//   1. wordsToNumbers() — spoken numbers → digits.
//   2. Scan tokens for a book by its real name / abbreviation. A number pattern with no
//      book in front of it ("Closions 3 verse 23") looks BACK for a mis-heard name by sound.
//   3. Parse the numbers: "chapter 3 [reading from] verse 16 [to 18]", "3 16", and the
//      turned-round forms "verse 16 of John 3", "the third chapter of John verse 16".
//   4. Check chapter and verse really exist (verse-counts.js), and score confidence so
//      the manager can gate weak hits. Anything inferred is a suggestion, never auto-air.
//
// Dedupe/cooldown is the manager's job; this module is stateless (the current book and
// chapter come in as `context`).

import { BOOKS } from '../db/bible-books.js';
import { SINGLE_CHAPTER_BOOKS, COMMON_WORD_BOOKS, CTX_BEFORE, COUNT_NOUNS, NEXT_SUPPORT } from '../../shared/scripture-ref.js';
import { chapterCount, verseCount } from '../../shared/verse-counts.js';
import { wordsToNumbers, NUMBER_WORDS } from './numbers.js';

const VERSE_KEYWORDS = new Set(['verse', 'verses', 'v', 'vs', 'vv']);
const RANGE_WORDS = new Set(['to', 'through', 'thru', 'until', 'till']);
const PSALMS = 19, SONG = 22;

// Short abbreviations that are also common English words — accepting them as a
// book on their own produces constant false positives in running speech. We only
// honor these when an explicit "chapter"/"verse"/colon cue backs them up.
const AMBIGUOUS_SHORT = new Set(['is', 'am', 'so', 'ho', 'ac', 'or', 'on', 'no']);

// Words a reader puts between the chapter and the verse ("Romans 8, and we will read
// from verse 28"). Only these may be skipped, and only up to an explicit "verse N".
const VERSE_LEAD = new Set(('and from reading read starting start beginning begin at we will ill i let lets us just now ' +
  'please the in on with look looking picking pick it up down going go to are you if have that is so also by').split(' '));

// Correction words between two references: what follows replaces what came before.
const CORRECTION = new Set(['sorry', 'mean', 'no', 'rather', 'actually', 'correction', 'oops']);

// Whisper's usual mis-hearings of "verse" between two numbers ("13, plus 4", "5 for 7").
// Rewritten before number conversion, because "first" would otherwise become a 1.
const NUM = `(?:\\d{1,3}|${[...NUMBER_WORDS].filter((w) => w !== 'and').join('|')})`;
const MISHEARD_VERSE = new RegExp(`\\b(${NUM})[\\s,.]+(?:plus|for|first|worse|versus|vers|force)[\\s,.]+(?=${NUM}\\b)`, 'gi');

// Whisper often writes a spoken "eight ten" / "three twenty-three" as ONE digit run
// ("810", "323"), which the grammar would read as chapter 810. When the run is not a
// real chapter of the book, split it into a chapter + verse that exist. Returns
// { chapter, verse, ambiguous } or null; ambiguous = more than one valid split
// ("Genesis 123": 1:23 or 12:3), where the single-digit chapter is tried first.
function splitDigitRun(raw, bookNum) {
  if (!/^\d{3,6}$/.test(raw)) return null;
  const valid = [];
  for (let k = 1; k < raw.length; k++) {
    const ch = +raw.slice(0, k); const vs = raw.slice(k);
    if (vs[0] === '0') continue;                      // a verse never starts with 0
    if (+vs >= 1 && +vs <= verseCount(bookNum, ch)) valid.push({ chapter: ch, verse: +vs });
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

// ── Mis-heard book names, matched by sound ───────────────────────────────────
// Consonant classes that speech-to-text confuses (c/k/g, s/z/x, t/d/th, p/b, f/v/ph),
// vowels dropped: "filipinos" and "philippians" both come out near "flpns".
function soundKey(w) {
  return w.replace(/(?:tion|sion|cian|tian|cion)/g, 'sn').replace(/ph/g, 'f').replace(/th/g, 't').replace(/sh/g, 's')
    .replace(/ch|ck|q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cg]/g, 'k').replace(/x/g, 'ks').replace(/z/g, 's')
    .replace(/b/g, 'p').replace(/d/g, 't').replace(/v/g, 'f').replace(/(?!^)[hwy]/g, '')
    .replace(/^[aeiou]/, 'a').replace(/(?!^)[aeiou]/g, '').replace(/(.)\1+/g, '$1');
}
// One entry per distinct spoken stem: "corinthians" covers 1 and 2 Corinthians.
const STEMS = (() => {
  const by = new Map();
  for (const b of BOOKS) {
    const m = /^([123]) (.+)$/.exec(b.name);
    const stem = b.num === PSALMS ? 'psalm' : (m ? m[2] : b.name).toLowerCase().replace(/ /g, '');
    if (!by.has(stem)) by.set(stem, { stem, key: soundKey(stem), books: {} });
    by.get(stem).books[m ? +m[1] : 0] = b;
  }
  return [...by.values()];
})();
const NUMBERED_STEMS = new Map(STEMS.filter((s) => s.books[1]).map((s) => [s.stem, s]));

// Everyday words that sound like a book; never read as a mis-hearing of one.
const NOT_A_BOOK = new Set(('the these this those his has have had was were is as us like much thus house houses same name names ' +
  'thing things better truth made act other either enter small mouth dark matter high member members read letter story and ' +
  'number numbered page part point least about than then more most over only just some says said to of in on at it from with ' +
  'for by our your my their her one song hymn line row room seat aged age minus plus times score').split(' '));

const similarity = (a, b) => 1 - levenshtein(a, b) / Math.max(a.length, b.length);

// Best book by sound for the words before a number pattern, or null when nothing is close
// or two books are about as close ("solutions" is Colossians or Galatians: don't guess).
function soundsLikeBook(words, ordinal, min) {
  const w = words.join('');
  if (w.length < 4 || /\d/.test(w)) return null;
  const key = soundKey(w);
  let best = null, second = 0;
  for (const s of STEMS) {
    if (ordinal && !s.books[ordinal]) continue;
    const score = (similarity(w, s.stem) + similarity(key, s.key)) / 2;
    if (!best || score > best.score) { second = best?.score ?? 0; best = { score, s }; }
    else if (score > second) second = score;
  }
  return best && best.score >= min && best.score - second >= 0.07 ? best : null;
}

// ── Tokens ───────────────────────────────────────────────────────────────────

// A numeric token, possibly already in "ch:verse", "a-b" or "ch:verse-end" form.
const parseNumToken = (t) => {
  const m = /^(\d+)(?::(\d+))?(?:-(\d+))?$/.exec(t || '');
  if (!m) return null;
  return { n: +m[1], v: m[2] != null ? +m[2] : null, e: m[3] != null ? +m[3] : null };
};
const plainNum = (t) => (/^\d{1,3}$/.test(t || '') ? +t : null);
const isVerseWord = (t) => VERSE_KEYWORDS.has(t);
const skipNumberWord = (tokens, i) => (/^(?:number|no)$/.test(tokens[i]) && plainNum(tokens[i + 1]) != null ? i + 1 : i);

// "First" in front of a numbered book is often heard as "Fast" ("Fast John 4 verse 4").
const MISHEARD_FIRST = /\bf[ae]st\s+(?=(?:sam|king|chron|corin|thess|tim|pet|john)[a-z]*\b)/gi;

function toTokens(text) {
  return wordsToNumbers(String(text || '').replace(MISHEARD_VERSE, '$1 misverse ').replace(MISHEARD_FIRST, '1 ')
    // "verse 16b"
    .replace(/\b(\d{1,3})[a-c]\b/gi, '$1')).split(/\s+/).filter(Boolean);
}

// Every spoken spelling → { book, source: 'name'|'abbrev' }: full names, abbreviations, and
// a dropped plural ("Lamentation", "Proverb"; but "number 6" and "Hebrew 3" are not books).
// Unlike lookupBook this takes no unfinished names: that is for typing, not for speech.
const SPOKEN_NAMES = (() => {
  const m = new Map();
  for (const book of BOOKS) for (const a of book.abbrevs) m.set(a, { book, source: a.length >= 4 ? 'name' : 'abbrev' });
  for (const book of BOOKS) {
    const n = book.name.toLowerCase();
    m.set(n, { book, source: 'name' });
    if (/s$/.test(n) && n.length >= 7 && !/^(?:numbers|hebrews)$/.test(n)) m.set(n.slice(0, -1), { book, source: 'name' });
  }
  m.set('jon', { book: BOOKS[42], source: 'abbrev' }); // nobody SAYS "Jon" for Jonah: it is "John"
  return m;
})();

// Try to match a book BY NAME starting at token index i. Prefers the longest span (so
// "song of solomon" beats "song"). A leading 1/2/3 is already a digit ("1 corinthians").
function matchBookAt(tokens, i) {
  for (let span = Math.min(3, tokens.length - i); span >= 1; span--) {
    const raw = tokens.slice(i, i + span).join(' ');
    const hit = SPOKEN_NAMES.get(raw);
    if (hit) return { ...hit, nextIdx: i + span, short: raw.length <= 2 };
  }
  return null;
}

// ── Numbers ──────────────────────────────────────────────────────────────────

// Read an optional range end after a verse: "to 7", "through to verse 7", and the
// neighbouring verse in "4 and 5" / "4 5". Returns { vEnd, idx }.
function parseRangeEnd(tokens, idx, vStart, cued) {
  let vEnd = null;
  for (;;) {
    const from = vEnd ?? vStart;
    let j = idx;
    while (RANGE_WORDS.has(tokens[j]) || (/^(?:up|down|on)$/.test(tokens[j]) && RANGE_WORDS.has(tokens[j + 1]))) j++;
    const ranged = j > idx;
    if (!ranged && tokens[j] === 'and') j++;
    if (isVerseWord(tokens[j])) j++;
    const n = plainNum(tokens[j]);
    if (n == null || n <= from || (!ranged && (n !== from + 1 || !cued || COUNT_NOUNS.has(tokens[j + 1])))) return { vEnd, idx };
    vEnd = n; idx = j + 1;
    if (ranged) return { vEnd, idx };
  }
}

// Find the verse after a chapter. `cue` says how we know it is one: 'verse' (the word was
// said), 'misheard' (a word Whisper writes for it) or 'bare' (just a second number).
function parseVerse(tokens, idx) {
  let j = idx;
  while (j - idx < 10 && VERSE_LEAD.has(tokens[j])) j++;
  if (isVerseWord(tokens[j]) || tokens[j] === 'misverse') {
    const cue = tokens[j] === 'misverse' ? 'misheard' : 'verse';
    j++;
    while (isVerseWord(tokens[j])) j++;               // "verse verse 8"
    j = skipNumberWord(tokens, j);
    const vt = parseNumToken(tokens[j]);
    if (vt && vt.v == null) return { vStart: vt.n, vEnd: vt.e, cue, idx: j + 1 };
    return null;
  }
  // "…and the fourth verse" (digitised to "the 4 verse").
  if (plainNum(tokens[j]) != null && isVerseWord(tokens[j + 1]) && plainNum(tokens[j + 2]) == null && tokens[j - 1] === 'the') {
    return { vStart: plainNum(tokens[j]), vEnd: null, cue: 'verse', idx: j + 2 };
  }
  const vt = parseNumToken(tokens[idx]);
  if (vt && vt.v == null && !COUNT_NOUNS.has(tokens[idx + 1])) return { vStart: vt.n, vEnd: vt.e, cue: 'bare', idx: idx + 1 };
  return null;
}

// Parse chapter[:verse[-end]] beginning at index i for `book`. Tolerates "chapter"/"verse"
// cues and the bare two-number form ("john 3 16" → 3:16).
function parseNumbers(tokens, i, book) {
  const single = SINGLE_CHAPTER_BOOKS.has(book.num);
  const maxChapter = chapterCount(book.num);
  let idx = i;
  let hadChapterKw = false, digitSplit = null, cue = null;
  if (tokens[idx] === 'chapter' || tokens[idx] === 'chapters') { hadChapterKw = true; idx++; }
  idx = skipNumberWord(tokens, idx);

  // Single-chapter book with no explicit chapter: a lone number is the verse ("jude 9" →
  // 1:9, "philemon verse 6" → 1:6), but "jude 1 9" / "jude 1 verse 9" do say the chapter.
  if (single && !hadChapterKw) {
    if (isVerseWord(tokens[idx])) idx++;
    const vt = parseNumToken(tokens[idx]);
    if (!vt) return null;
    const next = !isVerseWord(tokens[idx - 1]) && vt.v == null && vt.e == null ? parseVerse(tokens, idx + 1) : null;
    if (!(next && (next.cue !== 'bare' || vt.n === 1))) {
      if (COUNT_NOUNS.has(tokens[idx + 1])) return null;
      const vStart = vt.v ?? vt.n;
      const r = vt.e != null ? { vEnd: vt.e, idx: idx + 1 } : parseRangeEnd(tokens, idx + 1, vStart, true);
      return { chapter: 1, vStart, vEnd: r.vEnd, nextIdx: r.idx, hadChapterKw, cue: 'verse', digitSplit };
    }
    const r = next.vEnd != null ? next : parseRangeEnd(tokens, next.idx, next.vStart, true);
    // "Jude 2 verse 24": there is no chapter 2, so the 2 was mis-heard. Suggest 1:24.
    return { chapter: 1, vStart: next.vStart, vEnd: r.vEnd, nextIdx: r.idx, hadChapterKw, cue: vt.n === 1 ? next.cue : 'misheard', digitSplit };
  }

  const first = parseNumToken(tokens[idx]);
  if (!first) return null;
  idx++;
  let chapter = first.n, vStart = first.v, vEnd = first.e;
  if (vStart != null) cue = 'verse';
  // "31-6" is how Whisper writes "thirty-one six". A rising pair ("3-16") could also be a
  // run of chapters, so it only suggests.
  if (vStart == null && vEnd != null) {
    vStart = vEnd; vEnd = null; cue = 'bare';
    digitSplit = vStart <= chapter || vStart > maxChapter ? 'unique' : 'ambiguous';
  }
  // "psalm one nineteen" is Psalm 119, not 1:19 (Psalm 1 has six verses): in Psalms a
  // spoken "1 NN" with NN 10-50 is the 1NN chapter (110-150).
  if (book.num === PSALMS && chapter === 1 && vStart == null) {
    const nx = plainNum(tokens[idx]);
    if (nx >= 10 && nx <= 50) { chapter = 100 + nx; idx++; }
  }
  // A merged chapter+verse digit run ("nehemiah 810" → 8:10), only when the number
  // can't be a chapter of this book.
  if (vStart == null && chapter > maxChapter) {
    const sp = splitDigitRun(tokens[idx - 1], book.num);
    if (sp) { chapter = sp.chapter; vStart = sp.verse; cue = 'bare'; digitSplit = sp.ambiguous ? 'ambiguous' : 'unique'; }
  }
  if (vStart == null) {
    const v = parseVerse(tokens, idx);
    if (v) { vStart = v.vStart; vEnd = v.vEnd; cue = v.cue; idx = v.idx; }
  }
  if (vStart != null && vEnd == null) {
    const r = parseRangeEnd(tokens, idx, vStart, true);
    vEnd = r.vEnd; idx = r.idx;
  }
  return { chapter, vStart, vEnd, nextIdx: idx, hadChapterKw, cue, digitSplit };
}

// "verse 16 of [the book of]", "verses 1 to 3 from", "3 chapter of", "chapter 5 of" ending
// just before token i (the book). Returns { chapter?, vStart?, vEnd?, start } or null.
function parseLeadIn(tokens, i) {
  let j = i - 1;
  if (tokens[i] === 'psalm' && plainNum(tokens[j]) != null) return { chapter: plainNum(tokens[j]), start: j }; // "the 23rd Psalm"
  if (tokens[j] === 'of' && /^(?:book|gospel)$/.test(tokens[j - 1])) { j -= 2; if (tokens[j] === 'the') j--; }
  if (!/^(?:of|from|in)$/.test(tokens[j])) return null;
  j--;
  if (tokens[j] === 'chapter' && plainNum(tokens[j - 1]) != null) return { chapter: plainNum(tokens[j - 1]), start: j - 1 };
  const last = plainNum(tokens[j]);
  if (last == null) return null;
  if (tokens[j - 1] === 'chapter') return { chapter: last, start: j - 1 };
  if (isVerseWord(tokens[j - 1])) return { vStart: last, vEnd: null, start: j - 1 };
  const from = plainNum(tokens[j - 2]);
  if (from != null && isVerseWord(tokens[j - 3]) && last > from
    && (RANGE_WORDS.has(tokens[j - 1]) || (tokens[j - 1] === 'and' && last === from + 1))) return { vStart: from, vEnd: last, start: j - 3 };
  return null;
}

// ── Scoring ──────────────────────────────────────────────────────────────────

function scoreConfidence({ source, short, nums, bookNum }) {
  let c = 0.6;
  if (source === 'name') c += 0.2;
  // A mis-heard book name (fuzzy) is risky on its own, but far less so when it
  // rides a complete numeric reference (see the corroboration bonus below).
  else if (source === 'fuzzy') c -= 0.1;

  const hadCue = nums.hadChapterKw || nums.cue === 'verse';
  // A complete reference is corroborated either by an explicit "chapter"/"verse"/
  // colon cue OR by a bare "<book> <chapter> <verse>" pair ("Genesis 1 1",
  // "Psalms 20 13") — how ministers most often speak a reference.
  if (hadCue || nums.vStart != null) {
    // Full (auto-air-eligible) credit only when the book is an exact NAME. An
    // abbreviation or fuzzy mis-hear is an uncertain book ID — and is often an
    // everyday word ("jon 3 16", "act 2 38") — so it gets just enough to clear the
    // detection floor as a suggestion, never the auto-air threshold.
    c += source === 'name' ? 0.2 : 0.15;
  } else if (source === 'abbrev' && bookNum !== PSALMS) c -= 0.1; // "act 2", "pro 5": not enough
  if (short && !hadCue) c -= 0.4;      // bare "am 3" etc.
  // A reference rebuilt from a merged digit run is an inference, not what was heard:
  // it may stage to Preview (0.8) but never clears the auto-live band (0.97), and an
  // ambiguous split only suggests.
  if (nums.digitSplit === 'unique') c = Math.min(c, 0.9);
  else if (nums.digitSplit === 'ambiguous') c = Math.min(c, 0.7);
  if (nums.cue === 'misheard') c = Math.min(c, 0.7);
  if (nums.guessed) c = Math.min(c, 0.7);
  // No such chapter or verse: something was mis-heard, and there is nothing to show.
  if (nums.chapter < 1 || nums.chapter > chapterCount(bookNum)
    || (nums.vStart != null && (nums.vStart < 1 || nums.vStart > verseCount(bookNum, nums.chapter)))) c = Math.min(c, 0.5);
  return Math.max(0, Math.min(1, c));
}

function buildRefString(book, nums) {
  const base = `${book.name} ${nums.chapter}`;
  if (nums.vStart == null) return base;
  if (nums.vEnd != null && nums.vEnd !== nums.vStart) return `${base}:${nums.vStart}-${nums.vEnd}`;
  return `${base}:${nums.vStart}`;
}

function makeResult(book, nums, source, short, end) {
  // A range that runs past the chapter keeps its start only.
  if (nums.vEnd != null && nums.vEnd > verseCount(book.num, nums.chapter)) nums.vEnd = null;
  return {
    ref: buildRefString(book, nums),
    bookNum: book.num, bookName: book.name,
    chapter: nums.chapter, vStart: nums.vStart, vEnd: nums.vEnd,
    confidence: scoreConfidence({ source, short, nums, bookNum: book.num }),
    source, end,
  };
}

// "Mark 5 of you", "John 3 weeks ago", "Daniel 6 people": book names that are also
// everyday words or people. A chapter on its own only counts when the words around it back
// it up. Returns 'yes' (a reference), 'maybe' (suggest it) or 'no' (ordinary speech).
function chapterOnly(tokens, start, end, bookNum) {
  const next = tokens[end];
  if (!next) return 'yes';
  if (COUNT_NOUNS.has(next) || next === 'of') return 'no';
  const before = CTX_BEFORE.has(tokens[start - 1]);
  const after = NEXT_SUPPORT.has(next) || VERSE_LEAD.has(next);
  if (bookNum === 4) return before ? 'maybe' : 'no'; // "read numbers 7 and 8 from the bulletin"
  if (COMMON_WORD_BOOKS.has(bookNum) || bookNum === 66) return !before ? 'no' : after ? 'yes' : 'maybe'; // 66: "the revelation 1 …"
  return after ? 'yes' : 'maybe';
}

// Parse all references in a list of tokens. `context` = { bookNum, chapter } of the passage
// being read, used only for "verse 17" / "chapter 4 verse 2" said without the book.
function parseTokens(tokens, context = null) {
  const results = [];
  let i = 0, used = 0;                                 // tokens before `used` are spoken for
  let ctx = context;
  const add = (book, nums, source, short, start) => {
    const r = makeResult(book, nums, source, short, nums.nextIdx);
    results.push(r);
    if (r.confidence >= 0.6) ctx = { bookNum: book.num, chapter: nums.chapter };
    i = used = nums.nextIdx;
  };
  while (i < tokens.length) {
    // 1. A real book name with numbers after it (or a chapter in front of it).
    const bm = matchBookAt(tokens, i);
    if (bm) {
      let { book } = bm;
      const rawTok = tokens.slice(i, bm.nextIdx).join('');
      const lead = i > used ? parseLeadIn(tokens, i) : null;
      const chapterNext = plainNum(tokens[bm.nextIdx] === 'chapter' ? tokens[bm.nextIdx + 1] : tokens[bm.nextIdx]);
      let guessed = false;
      // "Song 23 verse 1" is a mis-heard Psalm: the Song of Solomon has 8 chapters.
      if (book.num === SONG && !/solomon/.test(rawTok) && chapterNext > 8 && chapterNext <= 150) { book = BOOKS[PSALMS - 1]; guessed = true; }
      let nums = parseNumbers(tokens, bm.nextIdx, book);
      if (lead?.chapter != null && !(nums && nums.hadChapterKw)) {
        const v = parseVerse(tokens, bm.nextIdx);
        const cued = v && v.cue !== 'bare' ? v : null;
        const r = cued && cued.vEnd == null ? parseRangeEnd(tokens, cued.idx, cued.vStart, true) : null;
        nums = { chapter: lead.chapter, vStart: cued?.vStart ?? null, vEnd: cued?.vEnd ?? r?.vEnd ?? null, nextIdx: r?.idx ?? cued?.idx ?? bm.nextIdx, hadChapterKw: true, cue: cued?.cue ?? null };
      } else if (lead?.vStart != null && nums && nums.vStart == null) {
        nums = { ...nums, vStart: lead.vStart, vEnd: lead.vEnd, cue: 'verse' };
      } else if (lead?.vStart != null && nums && SINGLE_CHAPTER_BOOKS.has(book.num) && nums.vStart === 1) {
        nums = { ...nums, vStart: lead.vStart, vEnd: lead.vEnd };   // "verse 7 of Jude 1"
      }
      if (!nums) { i = bm.nextIdx; continue; }
      nums.guessed = guessed;
      const cued = nums.hadChapterKw || nums.cue === 'verse';
      if (AMBIGUOUS_SHORT.has(rawTok) && !cued) { i = bm.nextIdx; continue; }
      if (nums.vStart == null && !cued) {
        const says = chapterOnly(tokens, i, nums.nextIdx, book.num);
        if (says === 'no') { i = nums.nextIdx; continue; }
        if (says === 'maybe') nums.guessed = true;
      }
      add(book, nums, bm.source, bm.short);
      continue;
    }

    const atChapter = tokens[i] === 'chapter';
    if (atChapter || parseNumToken(tokens[i])) {
      // 2. Numbers with no book in front of them: was the book mis-heard?
      const hit = misheardBook(tokens, i, used);
      if (hit) { add(hit.book, hit.nums, 'fuzzy', false); continue; }
      // "chapter 4 verse 2" while a passage is open. "chapter 5 of Romans" is handled at Romans.
      if (atChapter && ctx) {
        const book = BOOKS[ctx.bookNum - 1];
        const nums = parseNumbers(tokens, i, book);
        if (nums && nums.vStart != null && !/^(?:of|from|in)$/.test(tokens[nums.nextIdx])) { addFollowOn(book, nums, i); continue; }
      }
    }
    // 3. "verse 17" on its own while a passage is open. "verse 16 of …" names its own book.
    if (isVerseWord(tokens[i]) && ctx && (tokens[i] === 'verse' || tokens[i] === 'verses')) {
      const v = parseVerse(tokens, i);
      const r = v && (v.vEnd != null ? v : parseRangeEnd(tokens, v.idx, v.vStart, true));
      if (v && !/^(?:of|from|in)$/.test(tokens[r.idx]) && v.vStart <= verseCount(ctx.bookNum, ctx.chapter)) {
        addFollowOn(BOOKS[ctx.bookNum - 1], { chapter: ctx.chapter, vStart: v.vStart, vEnd: r.vEnd, nextIdx: r.idx, cue: 'verse' }, i);
        continue;
      }
    }
    i++;
  }
  return results;

  // The passage being read moves on. Only a suggestion, unless the speaker corrected
  // themselves ("verse 16, I mean verse 17"): then it stands in for what it replaces.
  function addFollowOn(book, nums, start) {
    const prev = results[results.length - 1];
    const fixes = prev && prev.end >= start - 3 && tokens.slice(prev.end, start).some((t) => CORRECTION.has(t));
    add(book, { ...nums, guessed: !fixes }, 'name', false);
    if (fixes) { results[results.length - 1].confidence = Math.min(results[results.length - 1].confidence, prev.confidence); results.splice(-2, 1); }
  }
}

// The words just before a number pattern at token i, read as a mis-heard book. Needs a
// complete chapter + verse after them; without the word "chapter" or "verse" the sound has
// to be closer. Returns { book, nums } or null.
function misheardBook(tokens, i, used) {
  let best = null;
  for (let span = 1; span <= 3 && i - span >= used; span++) {
    const words = tokens.slice(i - span, i);
    if (words.some((w) => /\d|^(?:chapters?|verses?|misverse)$/.test(w)) || (span === 1 && NOT_A_BOOK.has(words[0]))) break;
    // "1st haslonian", "2nd back in Timothy"
    let ordinal = 0;
    for (let k = i - span - 1; k >= Math.max(used, i - span - 3); k--) {
      if (/^[123]$/.test(tokens[k])) { ordinal = +tokens[k]; break; }
    }
    const exact = NUMBERED_STEMS.get(words.join(''));
    const hit = exact ? { score: 1, s: exact } : soundsLikeBook(words, ordinal, ordinal ? 0.55 : 0.62);
    if (!hit || (best && hit.score <= best.score)) continue;
    const book = hit.s.books[ordinal] || hit.s.books[1] || hit.s.books[0];
    if (!book) continue;
    const nums = parseNumbers(tokens, i, book);
    if (!nums || (nums.vStart == null && !exact)) continue;
    const cued = nums.hadChapterKw || tokens.slice(i, nums.nextIdx).some((t) => isVerseWord(t) || t.includes(':'));
    if (SINGLE_CHAPTER_BOOKS.has(book.num) && !cued) continue;
    if (!cued && !ordinal && (hit.score < 0.72 || words.join('').length < 5)) continue;
    best = { score: hit.score, book, nums };
  }
  // So "119 verse 105" after a lost book name: only the Psalms go past chapter 66.
  if (!best && plainNum(tokens[i]) > 66 && plainNum(tokens[i]) <= 150) {
    const nums = parseNumbers(tokens, i, BOOKS[PSALMS - 1]);
    if (nums?.cue === 'verse') best = { book: BOOKS[PSALMS - 1], nums };
  }
  return best;
}

// ── Public ───────────────────────────────────────────────────────────────────

// Parse all references in a transcript fragment. Returns an array (usually 0–1)
// of { ref, bookNum, bookName, chapter, vStart, vEnd, confidence, source }.
export function parseReferences(rawText, context = null) {
  return parseTokens(toTokens(rawText), context);
}

// Highest confidence wins; the later one on a tie.
const pickBest = (all) => (all.length ? all.reduce((a, b) => (b.confidence >= a.confidence ? b : a)) : null);

// Convenience: the single best (highest-confidence, latest) reference, or null.
export function bestReference(rawText) { return pickBest(parseReferences(rawText)); }

// The best reference in a new utterance. `before` = the words committed just before it, so
// "John chapter 3 | verse 16" across a pause still joins up; a reference that lies wholly
// in `before` has been dealt with and is not returned again. The whole utterance is read,
// however long: a reference at the start of a long sentence counts as much as one at the end.
export function referenceInUtterance(before, fresh, context = null) {
  const head = toTokens(before);
  const all = parseTokens([...head, ...toTokens(fresh)], context);
  return pickBest(all.filter((r) => r.end > head.length));
}
