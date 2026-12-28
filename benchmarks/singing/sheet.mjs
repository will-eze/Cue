// The answer sheet: when each slide's first line is really sung. Two kinds of model that share nothing but the known words, and only what
// both say is kept. The second is asked twice: freely, and with the order given.
import { alike, norm } from './follow.mjs';

// 1. From the words a large speech model heard, each with its time: [{ w, t }]. The best path through the song, in which a slide can be
// followed by any other. → [{ t, slide }]
export function fromWords(slides, heard, { jump = 3, skip = 0.35, extra = 0.35 } = {}) {
  const song = [], of = [], first = []; slides.forEach((s, i) => { first.push(song.length); for (const w of norm(s.words)) { song.push(w); of.push(i); } });
  const N = song.length, words = heard.flatMap((h) => norm(h.w).map((w) => ({ w, t: h.t }))), from = [], ends = new Set(first.slice(1).map((f) => f - 1).concat(N - 1));
  let row = new Float64Array(N).fill(-1e9); // row[p]: the best score with word p the last one sung
  for (const { w } of words) {
    const next = new Float64Array(N), back = new Int32Array(N); let top = -1e9, topAt = -1; row.forEach((v, p) => { const x = v - (ends.has(p) ? 0 : 1.5); if (x > top) { top = x; topAt = p; } });
    for (let p = 0; p < N; p++) {
      let v = row[p] - extra, b = -2 - p; // heard, not in the song: stay
      const s = alike(song[p], w), gain = s ? s : -0.5;
      for (let d = 1; d <= 5 && p - d >= 0 && of[p - d] === of[p]; d++) { const x = row[p - d] + gain - (d - 1) * skip; if (x > v) { v = x; b = p - d; } }
      const lost = p - first[of[p]]; if (lost < 5) { const x = Math.max(top - jump, from.length ? -1e8 : 0) + gain - lost * skip; if (x > v) { v = x; b = from.length && top > -1e8 ? 100000 + topAt : 99999; } }
      next[p] = v; back[p] = b;
    }
    from.push(back); row = next;
  }
  let p = row.reduce((a, v, i) => (v > row[a] ? i : a), 0); const out = [], hits = [];
  for (let i = words.length - 1; i >= 0; i--) { const b = from[i][p]; if (b <= -2) continue; hits.push({ p, t: words[i].t, new: b >= 99999, good: alike(song[p], words[i].w) > 0 }); if (b === 99999) break; p = b >= 100000 ? b - 100000 : b; }
  hits.reverse(); let run = null; const runs = [];
  for (const h of hits) { if (!run || h.new) runs.push(run = { slide: of[h.p], hits: [] }); if (h.good) run.hits.push(h); }
  for (const r of runs) { // enough of the slide heard, its first line placed from its first heard words
    const size = song.filter((_w, i) => of[i] === r.slide).length; if (r.hits.length < Math.min(5, size * 0.4)) continue;
    const a = r.hits[0], b = r.hits[Math.min(3, r.hits.length - 1)], pace = b.p > a.p ? Math.min(1.2, (b.t - a.t) / (b.p - a.p)) : 0.5; out.push({ t: a.t - (a.p - first[r.slide]) * pace, slide: r.slide });
  }
  return out;
}

// 2. From the sound itself: how likely each letter is in every 20 ms, from a model that knows letters and no language.
//   frames: [Float32Array of log likelihoods]   letters: { a: index, …, ' ': index }   blank: index
export function fromSound(slides, frames, letters, blank, { step = 0.02, jump = 12, rest = -1.2 } = {}) {
  const st = [], first = [], lastOf = []; // a state for each letter, one for the quiet between words, one for the rest between slides
  slides.forEach((s, i) => { first.push(st.length); for (const w of norm(s.words)) { for (const c of w) if (letters[c] != null) st.push({ s: i, l: letters[c] }); st.push({ s: i, l: letters[' '], gap: true }); } lastOf.push(st.length - 1); });
  const N = st.length, REST = N, begin = new Set(first), back = []; let row = new Float32Array(N + 1).fill(-1e9), lead = -1; row[REST] = 0; const cameFrom = [];
  for (const f of frames) {
    const next = new Float32Array(N + 1), b = new Int8Array(N + 1); let top = -Infinity; for (const x of f) if (x > top) top = x;
    for (let p = 0; p < N; p++) {
      const e = Math.max(f[st[p].l], f[blank] - (begin.has(p) ? 0.3 : 0)), stay = row[p]; let v = stay + e, w = 0;
      if (!begin.has(p)) { if (row[p - 1] + f[st[p].l] > v) { v = row[p - 1] + f[st[p].l]; w = 1; } if (p > 1 && st[p - 1].gap && st[p - 2].s === st[p].s && row[p - 2] + f[st[p].l] > v) { v = row[p - 2] + f[st[p].l]; w = 2; } }
      else if (row[REST] - jump + f[st[p].l] > v) { v = row[REST] - jump + f[st[p].l]; w = 3; }
      next[p] = v; b[p] = w;
    }
    let v = row[REST], at = -1; for (const p of lastOf) for (const q of [p, p - 1]) if (row[q] > v) { v = row[q]; at = q; }
    next[REST] = v + Math.max(top + rest, f[blank] - 0.15); cameFrom.push(at); back.push(b); row = next;
  }
  let p = row[REST], q = REST; for (const x of lastOf) if (row[x] > p) { p = row[x]; q = x; }
  const out = [];
  for (let i = frames.length - 1; i >= 0; i--) { if (q === REST) { const a = cameFrom[i]; if (a >= 0) q = a; continue; } const w = back[i][q]; if (w === 3) { out.push({ t: i * step, slide: st[q].s }); q = REST; } else q -= w; }
  return out.reverse();
}

// 3. The same sound with the order given (from the words), so that only the times are asked for. For a whole church singing, where the
// letters are too faint to say which slide it is. → [{ t, slide }], one for each in the order.
export function placed(slides, order, frames, letters, blank, { step = 0.02, rest = -1.2 } = {}) {
  const st = [], first = []; for (const s of order) { st.push(null); first.push(st.length); for (const w of norm(slides[s].words)) { for (const c of w) if (letters[c] != null) st.push(letters[c]); st.push(letters[' ']); } } st.push(null);
  const N = st.length, moved = frames.map(() => new Uint8Array(N)); let row = new Float32Array(N).fill(-1e9); row[0] = 0;
  frames.forEach((f, i) => {
    const next = new Float32Array(N); let top = -Infinity; for (const x of f) if (x > top) top = x; const quiet = Math.max(top + rest, f[blank] - 0.15);
    for (let p = 0; p < N; p++) { const enter = st[p] == null ? quiet : f[st[p]], stay = row[p] + (st[p] == null ? quiet : Math.max(f[st[p]], f[blank] - (p && st[p - 1] == null ? 0.3 : 0))), move = p ? row[p - 1] + enter : -Infinity; next[p] = Math.max(stay, move); moved[i][p] = move > stay; }
    row = next;
  });
  const at = []; for (let i = frames.length - 1, p = N - 1; i >= 0; i--) if (moved[i][p]) { at[p] = i * step; p--; }
  return order.map((slide, i) => ({ t: at[first[i]] ?? 0, slide }));
}

// What both say, within `near` seconds. all: the whole song in order, with `unsure` on what only one of them says.
// c: a's own order as placed() heard it.
export function agree(a, b, near = 1.5, c = []) {
  const kept = [], used = new Set();
  for (const [i, x] of a.entries()) { const y = b.map((v, i) => ({ ...v, i })).filter((v) => v.slide === x.slide && !used.has(v.i) && Math.abs(v.t - x.t) <= near).sort((m, n) => Math.abs(m.t - x.t) - Math.abs(n.t - x.t))[0]; if (y) { used.add(y.i); kept.push({ t: (x.t + y.t) / 2, slide: x.slide, apart: Math.abs(x.t - y.t) }); } else if (c[i] && Math.abs(c[i].t - x.t) <= near) kept.push({ t: (x.t + c[i].t) / 2, slide: x.slide, apart: Math.abs(x.t - c[i].t), given: true }); }
  const onlyWords = a.filter((x) => !kept.some((k) => k.slide === x.slide && Math.abs(k.t - x.t) <= near)), onlySound = b.filter((_x, i) => !used.has(i));
  const all = [...kept, ...[...onlyWords, ...onlySound].map((x) => ({ ...x, unsure: true }))].sort((x, y) => x.t - y.t).filter((x, i, l) => !i || x.slide !== l[i - 1].slide || !x.unsure);
  return { kept, onlyWords, onlySound, all };
}
