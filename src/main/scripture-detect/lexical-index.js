// Lexical verse index — fast, embedding-free localization of a VERBATIM quote.
//
// For the common case (the minister is *reading* the words), semantic embedding is
// overkill and far too slow to run on partial transcripts. This finds the verse whose
// WORDS, IN ORDER, best line up with part of what was just said: rare shared words pick a
// short list out of ~31k verses, then a local alignment scores each one. Because only the
// aligned part counts, the talk around a quote ("…and that is why Paul says…") neither
// hides it nor weakens it, and a verse that merely shares a few words with a hymn or an
// ordinary sentence scores low.
//
// It is a REGENERABLE derived cache, same policy as the embedding blob (and
// thumbnails): held only in memory, never persisted/backed up, rebuilt whenever the
// verse count changes. Everything is typed arrays of word numbers (about 5 MB for a
// Bible): a Set of strings per verse cost ten times that. content-match.js tries this
// FIRST and only falls back to the MiniLM semantic path for genuine paraphrase.

import { getDb } from '../db/schema.js';

// Function words: they count for a little in the alignment (they hold a phrase together)
// but never pick a verse. Listed after normalisation (see NORMAL).
const STOPWORDS = new Set((
  'the and for that with to his her him they them their you your are was were this but not all who a an of in on at by ' +
  'shall will have has had from into out about which what when then there here our one now also because i me my we us it its ' +
  'said say come came went upon these those been being over than such each he she is be as so or if no do did does am o oh'
).split(' '));

// Old and new forms of the same word, so a quote from one translation can find the verse
// in another ("thou hast loved" / "you have loved").
const NORMAL = new Map(Object.entries({
  thou: 'you', thee: 'you', ye: 'you', thy: 'your', thine: 'your', hath: 'has', hast: 'have', doth: 'does', dost: 'do',
  shalt: 'shall', wilt: 'will', art: 'are', wast: 'were', wert: 'were', unto: 'to', saith: 'say', says: 'say', spake: 'spoke',
  mine: 'my', yahweh: 'lord', jehovah: 'lord', cometh: 'come', comes: 'come', goeth: 'go', goes: 'go', yea: 'yes',
}));
function wordOf(raw) {
  const w = NORMAL.get(raw) ?? raw;
  if (w.length < 5) return w;
  return w.replace(/(?:eth|est|ing|ed|es|s)$/, '').replace(/e$/, '');
}
const wordsOf = (text) => String(text || '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean).map(wordOf);

// { versionId, count, ids: Map<word,id>, seq: Uint16Array (every verse's word ids, end to
//   end), start: Uint32Array, post/postAt (verses per word), weight: Float32Array (idf),
//   book/chapter/verse, bookNames }
let idx = null;

function verseCount(versionId) {
  return getDb().prepare('SELECT COUNT(*) AS n FROM bible_verses WHERE version_id = ?').get(versionId)?.n ?? 0;
}

export function isBuilt(versionId) {
  return !!idx && idx.versionId === versionId && idx.count === verseCount(versionId);
}

// Build the index in memory. One pass over the verse table; lazy on first match for a
// translation, rebuilt if the active version/verse-count moves.
export function build(versionId) {
  if (isBuilt(versionId)) return;
  const n = verseCount(versionId);
  const ids = new Map();
  const start = new Uint32Array(n + 1);
  const book = new Uint8Array(n), chapter = new Uint8Array(n), verse = new Uint8Array(n);
  const bookNames = [];
  let seq = new Uint16Array(1 << 20), len = 0, i = 0;
  const rows = getDb().prepare(
    `SELECT book_name, book_num, chapter, verse, text
       FROM bible_verses WHERE version_id = ?
       ORDER BY book_num, chapter, verse`,
  ).iterate(versionId);
  for (const r of rows) {
    if (i >= n) break;
    book[i] = r.book_num; chapter[i] = r.chapter; verse[i] = r.verse; bookNames[r.book_num] = r.book_name;
    start[i++] = len;
    for (const w of wordsOf(r.text)) {
      let id = ids.get(w);
      if (id == null) { if (ids.size > 65534) continue; id = ids.size; ids.set(w, id); }
      if (len === seq.length) { const bigger = new Uint16Array(len * 2); bigger.set(seq); seq = bigger; }
      seq[len++] = id;
    }
  }
  start.fill(len, i);
  seq = seq.slice(0, len);

  // Postings: for each word, the verses that contain it (each verse once).
  const df = new Uint32Array(ids.size + 1), last = new Int32Array(ids.size).fill(-1);
  for (let v = 0; v < n; v++) for (let k = start[v]; k < start[v + 1]; k++) if (last[seq[k]] !== v) { last[seq[k]] = v; df[seq[k]]++; }
  const postAt = new Uint32Array(ids.size + 1);
  for (let w = 0; w < ids.size; w++) postAt[w + 1] = postAt[w] + df[w];
  const post = new Uint32Array(postAt[ids.size]), fill = postAt.slice(); last.fill(-1);
  for (let v = 0; v < n; v++) for (let k = start[v]; k < start[v + 1]; k++) if (last[seq[k]] !== v) { last[seq[k]] = v; post[fill[seq[k]]++] = v; }

  const weight = new Float32Array(ids.size);
  for (const [w, id] of ids) weight[id] = STOPWORDS.has(w) ? 0.4 : Math.log((n + 1) / (df[id] + 0.5));
  idx = { versionId, count: n, ids, seq, start, post, postAt, weight, book, chapter, verse, bookNames };
}

const SHORTLIST = 60;
const GAP = 0.8;     // cost of a word dropped, added or mis-heard inside the quote
const CLEAR_MARGIN = 0.3;
const HALF = 20;     // alignment total that scores 0.5: about four uncommon words in order

// Best local alignment of query words `q` with verse `v`. Returns { total, shared, from, to }:
// summed weight, distinct content words matched, and the part of the query it covers.
function align(q, v, content) {
  const { seq, start, weight } = idx;
  const a = start[v], m = start[v + 1] - a;
  let prev = new Float32Array(m + 1), cur = new Float32Array(m + 1);
  let prevFrom = new Int16Array(m + 1), curFrom = new Int16Array(m + 1);
  let total = 0, from = 0, to = 0;
  for (let i = 1; i <= q.length; i++) {
    cur[0] = 0;
    for (let j = 1; j <= m; j++) {
      const hit = q[i - 1] === seq[a + j - 1];
      const diag = prev[j - 1] + (hit ? weight[q[i - 1]] : -GAP);
      const up = prev[j] - GAP, left = cur[j - 1] - GAP;
      const s = Math.max(0, diag, up, left);
      cur[j] = s;
      curFrom[j] = s === 0 ? i : s === diag ? (prev[j - 1] > 0 ? prevFrom[j - 1] : i - 1) : s === up ? prevFrom[j] : curFrom[j - 1];
      if (s > total) { total = s; from = curFrom[j]; to = i; }
    }
    [prev, cur] = [cur, prev]; [prevFrom, curFrom] = [curFrom, prevFrom];
  }
  const inVerse = new Set(seq.subarray(a, a + m));
  const shared = new Set();
  for (let i = from; i < to; i++) if (content.has(q[i]) && inVerse.has(q[i])) shared.add(q[i]);
  return { v, total, shared: shared.size, from, to };
}

// Match a spoken window against the index. Returns the same shape as
// content-match.match: { ok, method:'lexical', hit:{ref,bookNum,chapter,verse,
// versionId}, score, margin } or { ok:false, reason }. `score` (0..1) grows with how much
// distinctive wording lines up; `margin` is how far the next verse is behind, as a share.
export function match(versionId, text, gates = {}) {
  const minWords  = gates.lexicalMinWords  ?? 3;
  const minShared = gates.lexicalMinShared ?? 2;
  const minScore  = gates.lexicalMinScore  ?? 0.5;
  const minMargin = gates.lexicalMinMargin ?? 0.08;

  build(versionId);
  if (!isBuilt(versionId)) return { ok: false, reason: 'not-built' };

  // A word the Bible never uses keeps its place (as an id nothing matches).
  const spoken = wordsOf(text);
  const q = Uint32Array.from(spoken, (w) => idx.ids.get(w) ?? 0xffffffff);
  const content = new Set(q.filter((id, k) => id !== 0xffffffff && !STOPWORDS.has(spoken[k])));
  if (content.size < minWords) return { ok: false, reason: 'too-short' };

  // Short list: the verses sharing the most distinctive words, common words skipped.
  const sums = new Map();
  const byRarity = [...content].sort((x, y) => idx.weight[y] - idx.weight[x]);
  for (const id of byRarity) {
    const from = idx.postAt[id], to = idx.postAt[id + 1];
    if (to - from > idx.count * 0.08 && sums.size) continue;
    for (let k = from; k < to; k++) sums.set(idx.post[k], (sums.get(idx.post[k]) || 0) + idx.weight[id]);
  }
  const list = [...sums].sort((x, y) => y[1] - x[1]).slice(0, SHORTLIST);
  const ranked = list.map(([v]) => align(q, v, content)).filter((r) => r.shared >= minShared).sort((x, y) => y.total - x.total);
  const best = ranked[0];
  if (!best) return { ok: false, reason: 'no-candidate' };

  // The runner-up only counts against the best when it explains the SAME words: reading on
  // into the next verse lines up with two neighbours, on different parts of the window.
  const rival = ranked.find((r) => r !== best && Math.min(r.to, best.to) - Math.max(r.from, best.from) > 0.5 * (r.to - r.from));
  const score = 1 - Math.exp((-Math.LN2 * best.total) / HALF);
  const margin = rival ? 1 - rival.total / best.total : 1;
  // Less wording is enough when no other verse comes close.
  if (score < (margin >= CLEAR_MARGIN ? 0.8 : 1) * minScore) return { ok: false, reason: 'low-score', score, margin };
  if (margin < minMargin) return { ok: false, reason: 'low-margin', score, margin };

  const { v } = best;
  return {
    ok: true, method: 'lexical', score, margin,
    hit: { ref: `${idx.bookNames[idx.book[v]]} ${idx.chapter[v]}:${idx.verse[v]}`, bookNum: idx.book[v], chapter: idx.chapter[v], verse: idx.verse[v], versionId },
  };
}

export function dispose() { idx = null; }
