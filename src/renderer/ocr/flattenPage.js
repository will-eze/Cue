// A photo of sheet music is tilted, curved near the spine, and often shows two pages. The staves
// say exactly how: they are straight on paper. This follows each one across the picture, then
// pulls the page flat along them. Pure: works on arrays of pixels, no canvas.

import { findInk } from './sheetLines.js';

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

// Marks a little darker than the paper just above and below: stave lines, mostly. Judged by
// contrast, as old books print them very faint.
function thinMarks(lum, W, H) {
  const k = Math.max(3, Math.round(W / 330)), out = [];
  for (let x = 0; x < W; x++) for (let y = k; y < H - k; y++) {
    const i = y * W + x;
    if (lum[i] < 235 && lum[i] < Math.min(lum[i - k * W], lum[i + k * W]) - 18 && lum[i] <= lum[i - W] && lum[i] <= lum[i + W]) out.push(x, y);
  }
  return out;
}

// The tilt that lines the marks up best: rows crowd together when it is right.
function tilt(marks, W, H) {
  let best = 0, top = -1;
  for (let s = -0.27; s <= 0.27; s += 0.01) {
    const rows = new Float64Array(H + W);
    for (let i = 0; i < marks.length; i += 2) { const r = Math.round(marks[i + 1] - s * marks[i] + W * 0.3); if (r >= 0 && r < rows.length) rows[r]++; }
    let sum = 0;
    for (const n of rows) sum += n * n;
    if (sum > top) { top = sum; best = s; }
  }
  return best;
}

// Five evenly spaced lines in one narrow slice → [{ x, top, bottom, slope }].
function stavesInSlice(marks, x0, x1, H, slope) {
  let found = [], score = 0;
  const mid = (x0 + x1) / 2;
  for (let s = slope - 0.08; s <= slope + 0.0801; s += 0.02) {
    const rows = new Float32Array(H);
    for (let i = 0; i < marks.length; i += 2) { const r = Math.round(marks[i + 1] - s * (marks[i] - mid)); if (r >= 0 && r < H) rows[r]++; }
    const lines = []; // [centre, strength]
    for (let y = 1; y < H - 1; y++) {
      const n = rows[y - 1] + rows[y] + rows[y + 1];
      if (n < (x1 - x0) * 0.5) continue;
      const last = lines.at(-1);
      if (last && y - last.end <= 2) { last.end = y; last.n += rows[y]; last.at += rows[y] * y; } else lines.push({ end: y, n: rows[y], at: rows[y] * y });
    }
    const ys = lines.filter((l) => l.n).map((l) => l.at / l.n), here = [];
    for (let i = 0; i + 4 < ys.length; i++) {
      const gaps = [1, 2, 3, 4].map((k) => ys[i + k] - ys[i + k - 1]);
      if (Math.max(...gaps) > Math.min(...gaps) * 1.35 + 1 || Math.max(...gaps) > H / 25) continue;
      here.push({ x: mid, top: ys[i], bottom: ys[i + 4], slope: s });
      i += 4;
    }
    const sum = here.length * 1e4 + rows.reduce((a, n) => a + n * n, 0) / 1e4;
    if (here.length && sum > score) { score = sum; found = here; }
  }
  return found;
}

// Join the pieces of each stave from slice to slice → [[{ x, top, bottom, slope }, …], …].
function followStaves(lum, W, H) {
  const marks = thinMarks(lum, W, H), slope = tilt(marks, W, H), step = Math.max(16, Math.round(W / 48));
  const tracks = [];
  let from = 0;
  for (let x0 = 0; x0 + step <= W; x0 += step) {
    while (from < marks.length && marks[from] < x0) from += 2;
    let to = from;
    while (to < marks.length && marks[to] < x0 + step) to += 2;
    for (const piece of stavesInSlice(marks.slice(from, to), x0, x0 + step, H, slope)) {
      const space = (piece.bottom - piece.top) / 4;
      const track = tracks.find((t) => {
        const last = t.at(-1), dx = piece.x - last.x;
        return dx > 0 && dx < step * 5 && Math.abs(last.top + slope * dx - piece.top) < space * (1 + dx / step / 3) && Math.abs(last.bottom - last.top - piece.bottom + piece.top) < space;
      });
      if (track) track.push(piece); else tracks.push([piece]);
    }
  }
  return tracks.filter((t) => t.length >= 4);
}

// A stave lost for a while (a smudge, thick chords) comes back as a second track. Put the two
// together when one carries on where the other was heading.
function joinHalves(tracks) {
  const done = [];
  for (const t of [...tracks].sort((a, b) => b.length - a.length)) {
    const mine = smooth(t);
    if (!mine) continue;
    const home = done.find(({ line }) => {
      const x = line.r < mine.l ? (line.r + mine.l) / 2 : mine.r < line.l ? (mine.r + line.l) / 2 : (Math.max(line.l, mine.l) + Math.min(line.r, mine.r)) / 2;
      return Math.abs(line.at(x) - mine.at(x)) < line.height * 0.5;
    });
    if (home) { home.t.push(...t); home.t.sort((a, b) => a.x - b.x); home.line = smooth(home.t) || home.line; } else done.push({ t, line: mine });
  }
  return done.map((d) => d.t);
}

// One smooth curve through the middle of a stave. Some pieces are a line out (a beam or a slur
// looks like a stave line), so take the curve most of them agree on. → { l, r, height, at(x) }
function smooth(track) {
  const pts = track.map((p) => [p.x, (p.top + p.bottom) / 2]), height = median(track.map((p) => p.bottom - p.top)), near = height / 10;
  const pick = pts.length > 14 ? Array.from({ length: 14 }, (_, i) => pts[Math.round((i * (pts.length - 1)) / 13)]) : pts;
  const span = pts.at(-1)[0] - pts[0][0];
  let best = null, votes = 0;
  for (let i = 0; i < pick.length; i++) for (let j = i + 1; j < pick.length; j++) for (let k = j + 1; k < pick.length; k++) {
    const [[a, ya], [b, yb], [c, yc]] = [pick[i], pick[j], pick[k]];
    if (c - a < span * 0.4) continue;
    const f = (x) => (ya * (x - b) * (x - c)) / ((a - b) * (a - c)) + (yb * (x - a) * (x - c)) / ((b - a) * (b - c)) + (yc * (x - a) * (x - b)) / ((c - a) * (c - b));
    const n = pts.reduce((sum, [x, y]) => sum + Math.max(0, 1 - Math.abs(f(x) - y) / near), 0);
    if (n > votes) { votes = n; best = f; }
  }
  if (!best || votes < pts.length * 0.3) return null;
  const l = pts[0][0], r = pts.at(-1)[0], d = span / 8;
  return { l, r, height, pts, n: pts.length, at: (x) => (x < l ? best(l) + ((best(l + d) - best(l)) / d) * (x - l) : x > r ? best(r) + ((best(r) - best(r - d)) / d) * (x - r) : best(x)) };
}

// → [{ lum, dark, W, H, staves: [[top, bottom], …] }], one per page in the picture, left to
// right, each flat. Empty when there are no staves to go by. Goes over each page twice: once it
// is nearly level, more of its staves can be followed.
export function flattenPages(lum, W, H) {
  const x = gutter(lum, W, H);
  if (x) {
    const side = (from, w) => { const out = new Float32Array(w * H); for (let y = 0; y < H; y++) out.set(lum.subarray(y * W + from, y * W + from + w), y * w); return flattenOnePage(out, w, H); };
    const halves = [side(0, x), side(x, W - x)];
    if (halves.every((h) => h.length)) return halves.flat();
  }
  return flattenOnePage(lum, W, H);
}

// Two songs side by side: a strip down the middle that no stave crosses. Null when there is none.
function gutter(lum, W, H) {
  const marks = thinMarks(lum, W, H), count = new Float32Array(W);
  for (let i = 0; i < marks.length; i += 2) count[marks[i]]++;
  const usual = median(count);
  if (usual < 15) return null; // fewer than three staves
  let best = null;
  for (let x = Math.round(W * 0.3), from = -1; x <= W * 0.7; x++) {
    if (count[x] < usual * 0.2) { if (from < 0) from = x; if (!best || x - from > best[1] - best[0]) best = [from, x]; } else from = -1;
  }
  return best && best[1] - best[0] > W / 250 ? Math.round((best[0] + best[1]) / 2) : null; // wider than a bar line
}

function flattenOnePage(lum, W, H) {
  return flattenOnce(lum, W, H).flatMap((p) => {
    const again = flattenOnce(p.lum, p.W, p.H);
    return again.length ? again : [p];
  }).map((p) => ({ ...p, dark: findInk(p.lum, p.W, p.H) }));
}

// Staves on one page bend alike. One that bends unlike the three nearest it has wandered on to a
// wrong line somewhere: give it their bend, at its own height.
function agree(staves, l, r, mid) {
  if (staves.length < 4) return staves;
  const spots = [0, 0.25, 0.75, 1].map((f) => l + (r - l) * f), bend = (t, x) => t.at(x) - t.at(mid);
  const near = (t, from) => from.filter((o) => o !== t).sort((a, b) => Math.abs(a.at(mid) - t.at(mid)) - Math.abs(b.at(mid) - t.at(mid))).slice(0, 3);
  const good = staves.filter((t) => spots.every((x) => Math.abs(bend(t, x) - median(near(t, staves).map((o) => bend(o, x)))) < t.height * 0.7));
  if (good.length < 3) return staves;
  return staves.map((t) => {
    if (good.includes(t)) return t;
    const like = near(t, good), shape = (x) => median(like.map((o) => bend(o, x))), up = median(t.pts.map(([x, y]) => y - shape(x)));
    return { ...t, at: (x) => up + shape(x) };
  });
}

function flattenOnce(lum, W, H) {
  const pages = [];
  for (const t of joinHalves(followStaves(lum, W, H)).map(smooth).filter(Boolean).sort((a, b) => b.n - a.n)) {
    const page = pages.find((p) => Math.min(t.r, p.r) - Math.max(t.l, p.l) > (t.r - t.l) * 0.5);
    if (page) { page.staves.push(t); page.l = Math.min(page.l, t.l); page.r = Math.max(page.r, t.r); } else pages.push({ l: t.l, r: t.r, staves: [t] });
  }
  const size = (p) => p.staves.reduce((n, t) => n + t.n, 0), most = Math.max(0, ...pages.map(size));
  const kept = pages.filter((p) => size(p) > most * 0.4).sort((a, b) => a.l - b.l); // the edge of the facing page is no song
  return kept.map(({ l, r, staves: found }) => {
    const others = pages.filter((p) => p.l !== l), room = (r - l) * 0.06;
    const x0 = Math.round(Math.max(0, l - room, ...others.filter((p) => p.r < l).map((p) => (p.r + l) / 2)));
    const x1 = Math.round(Math.min(W, r + room, ...others.filter((p) => p.l > r).map((p) => (p.l + r) / 2)));
    const mid = median(found.map((t) => (t.l + t.r) / 2)), staves = agree(found, l, r, mid);
    staves.sort((a, b) => a.at(mid) - b.at(mid));
    const goal = staves.map((t) => t.at(mid));
    const w = x1 - x0, out = new Float32Array(w * H).fill(255);
    for (let x = 0; x < w; x++) {
      const real = staves.map((t) => t.at(x + x0));
      let k = 0;
      for (let y = 0; y < H; y++) {
        while (k < goal.length && goal[k] <= y) k++;
        const from = k === 0 ? real[0] - (goal[0] - y)
          : k === goal.length ? real[k - 1] + (y - goal[k - 1])
            : real[k - 1] + ((real[k] - real[k - 1]) * (y - goal[k - 1])) / (goal[k] - goal[k - 1] || 1);
        const f = Math.floor(from), u = from - f;
        if (f >= 0 && f + 1 < H) out[y * w + x] = lum[f * W + x + x0] * (1 - u) + lum[(f + 1) * W + x + x0] * u;
      }
    }
    return { lum: out, W: w, H, staves: staves.map((t, i) => [goal[i] - t.height / 2, goal[i] + t.height / 2]) };
  });
}
