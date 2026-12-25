// Are these two the same song? Judged by pairs of words that sit next to each other, so a repeated chorus, another line split
// or a section label makes no difference. Used for online results (one copy of each song) and for file imports.
import { norm, titleKeys, firstLyricLine } from './setlist-match.js';

const text = (song) => (song.sections || []).map((s) => s.content).join('\n');
export function wordPairs(lyrics) {
  const w = String(lyrics || '').replace(/^\s*\[[^\]\n]*\]\s*$/gm, '').toLowerCase().normalize('NFD').replace(/[\p{M}'’‘ʼ]/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean), out = new Set();
  for (let i = 1; i < w.length; i++) out.add(`${w[i - 1]} ${w[i]}`);
  return out;
}
// Share of the shorter one's words found in the other, and of the longer one's.
export function alike(a, b) {
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  if (!small.size) return { ofShorter: 0, ofLonger: 0 };
  let n = 0; for (const p of small) if (large.has(p)) n++;
  return { ofShorter: n / small.size, ofLonger: n / large.size };
}
export function sameSong(a, b, sameTitle) {
  const { ofShorter, ofLonger } = alike(a, b);
  // Measured on real results: singers' versions of one song share 40% or more, different songs of one name under 5%.
  return sameTitle ? ofShorter >= 0.4 : ofShorter >= 0.7 && ofLonger >= 0.7;
}

// Songs about to be imported -> the same songs, each marked: 'new', 'same' (you have it) or 'different' (you have one of that
// name, with other words). library: [{ id, title, first }], wordsOf(id): that song's lyrics. A song twice in one import counts too.
export function markSongs(rows, library, wordsOf) {
  const byKey = new Map(), pairs = new Map();
  const add = (key, song) => { if (!key) return; const a = byKey.get(key); if (a) a.push(song); else byKey.set(key, [song]); };
  const index = (song, first) => { for (const k of titleKeys(song.title)) add(`t ${k}`, song); add(first && `l ${norm(first)}`, song); };
  for (const s of library) index({ id: s.id, title: s.title }, firstLyricLine(s.first));
  return rows.map((row) => {
    if (row.ok === false) return row;
    const mine = wordPairs(row.words ?? text(row)), first = firstLyricLine(row.words ?? row.sections?.[0]?.content);
    const named = new Set(titleKeys(row.title).flatMap((k) => byKey.get(`t ${k}`) || []));
    let best = null;
    for (const s of new Set([...named, ...(byKey.get(`l ${norm(first || '')}`) || [])])) {
      if (!pairs.has(s)) pairs.set(s, s.pairs || wordPairs(wordsOf(s.id)));
      const theirs = pairs.get(s), { ofLonger } = alike(mine, theirs), same = ofLonger >= 0.85;
      if (!same && !(named.has(s) && s.id != null)) continue; // another song that starts the same way
      if (!best || ofLonger > best.share) best = { share: ofLonger, state: same ? 'same' : 'different', have: { id: s.id, title: s.title } };
    }
    if (!best) index({ id: null, title: row.title, pairs: mine }, first);
    return { ...row, state: best?.state || 'new', have: best?.have || null };
  });
}
