// Which slide of a known song is being sung? Pure: it gets what the speech model heard, a few seconds at a time, and offers a slide.
// An experiment (README.md): nothing in Cue uses it.
//   slides: [{ words: 'the words of the slide', type: 'verse' | 'chorus' | … }]   in the song's own order
//   heard:  { t, text }        what the last few seconds sounded like, and when the answer was ready
// follower(...).hear(heard, current) → the slide to offer now, or null
export const norm = (t) => String(t).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

// How alike two words are, 0 to 1. Singing is misheard: "saviour" as "savior", "praise" as "phrase".
const memo = new Map();
export function alike(a, b) {
  if (a === b) return 1;
  if (Math.abs(a.length - b.length) > 2 || Math.min(a.length, b.length) < 3) return 0;
  const k = `${a} ${b}`; if (memo.has(k)) return memo.get(k);
  let row = Array.from({ length: b.length + 1 }, (_x, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  const v = 1 - row[b.length] / Math.max(a.length, b.length), s = v >= 0.6 ? v : 0; memo.set(k, s); return s;
}

const GAP = 0.45; // a word sung and not heard, or heard and not sung
// How well what was heard ends at each word of the song: out[p], 0 or more. Any number of its first words may be wrong.
export function endsAt(song, said) {
  let row = new Float64Array(song.length + 1);
  for (const w of said) {
    const next = new Float64Array(song.length + 1);
    for (let p = 1; p <= song.length; p++) { const s = alike(song[p - 1], w); next[p] = Math.max(0, row[p - 1] + (s ? s : -0.6), row[p] - GAP, next[p - 1] - GAP); }
    row = next;
  }
  return row.subarray(1);
}

// The usual order of a hymn: the chorus after every verse, when there is one.
export function usualNext(slides, s) {
  const chorus = slides.findIndex((x) => /chorus|refrain/.test(x.type));
  if (chorus < 0) return s + 1 < slides.length ? s + 1 : null;
  if (s !== chorus) return chorus;
  return null; // which verse comes after the chorus depends on the last one: the follower knows it
}

export const WAYS = {
  words: { order: false, lead: 0 },                 // only once words of another slide are heard
  order: { order: true, lead: 0 },                  // and the next one in the usual order when this one's last words are heard
  timed: { order: true, lead: 1 },                  // the same, held back until about a second before the next should begin
};

export function follower(slides, { way = 'order', sure = 2.6, ahead = 0.9, end = 2, hold = 1 } = {}) {
  const w = WAYS[way], song = [], of = [], first = []; // every word of the song, and the slide it is in
  slides.forEach((s, i) => { first.push(song.length); for (const x of norm(s.words)) { song.push(x); of.push(i); } });
  const last = slides.map((_s, i) => (first[i + 1] ?? song.length) - 1), chorus = slides.findIndex((x) => /chorus|refrain/.test(x.type));
  let verse = -1, since = 0, was = null, pace = 0.55, gaps = [], endedAt = null, due = null, beat = null;
  const next = (s) => (chorus >= 0 && s === chorus ? [...slides.keys()].find((i) => i > verse && i !== chorus) ?? null : usualNext(slides, s));
  return {
    // current: the slide that is up. The operator's press is known, so its time is too.
    hear({ t, text }, current) {
      if (current !== was) { if (endedAt != null && was != null) gaps.push(Math.max(0, t - endedAt)); was = current; since = t; endedAt = due = beat = null; if (current !== chorus) verse = current; }
      const said = norm(text).slice(-14); if (said.length < 2) return due != null && t >= due.at ? due.slide : null;
      const fit = endsAt(song, said), best = slides.map(() => 0), where = slides.map(() => -1);
      fit.forEach((v, p) => { if (v > best[of[p]]) { best[of[p]] = v; where[of[p]] = p; } });
      const mine = best[current], other = best.reduce((a, v, i) => (i !== current && v > (a < 0 ? 0 : best[a]) ? i : a), -1);
      // Words of another slide, clearly better than anything on this one, and near where a slide begins unless they are very clear.
      if (other >= 0 && best[other] >= sure && best[other] - mine >= ahead && t - since > 2) return other;
      if (!w.order) return null;
      const p = where[current], n = next(current);
      if (n == null || p < 0 || mine < 1.5) return due != null && t >= due.at ? due.slide : null;
      if (beat && p > beat.p) pace = 0.8 * pace + 0.2 * Math.min(1.5, (t - beat.t) / (p - beat.p)); if (!beat || p !== beat.p) beat = { p, t };
      const left = last[current] - p;
      if (left <= end) {
        endedAt ??= t + left * pace;
        const gap = gaps.length ? [...gaps].sort((a, b) => a - b)[gaps.length >> 1] : 0;
        due ??= { slide: n, at: w.lead ? endedAt + Math.max(0, gap - hold) : t };
      } else if (due && left > end + 4) { due = null; endedAt = null; } // the last line, or the whole slide, is sung again
      return due != null && t >= due.at ? due.slide : null;
    },
  };
}

// Which song is it, from everything heard so far? songs: [{ id, words }]. → [{ id, score }], best first.
export function whichSong(songs, text) {
  const said = norm(text), grams = new Set(said.slice(2).map((_w, i) => said.slice(i, i + 3).join(' '))), pairs = new Set(said.slice(1).map((_w, i) => `${said[i]} ${said[i + 1]}`));
  return songs.map((s) => { const w = s.norm ??= norm(s.words), a = new Set(w.slice(2).map((_x, i) => w.slice(i, i + 3).join(' '))), b = new Set(w.slice(1).map((_x, i) => `${w[i]} ${w[i + 1]}`));
    return { id: s.id, score: [...grams].filter((g) => a.has(g)).length * 2 + [...pairs].filter((g) => b.has(g)).length }; }).sort((x, y) => y.score - x.score);
}
