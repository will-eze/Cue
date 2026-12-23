// Finds the lines of words on a page of sheet music and leaves the music out. Pure: works on
// arrays of pixels, no canvas. The page should be level already (flattenPage.js).

const SLICES = 24; // staves are looked for per slice of the width, so a slight tilt still works

// Ink is what is darker than the paper round it, so grey paper and shadows don't count. `lum` is
// 0-255 per pixel; also lifts the paper to white in place, for the picture that gets read.
export function findInk(lum, W, H) {
  const size = Math.max(16, Math.round(W / 24)), cols = Math.ceil(W / size), rows = Math.ceil(H / size);
  const paper = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const seen = [];
    for (let y = r * size; y < Math.min(H, (r + 1) * size); y += 3) for (let x = c * size; x < Math.min(W, (c + 1) * size); x += 3) seen.push(lum[y * W + x]);
    paper[r * cols + c] = Math.max(40, seen.sort((a, b) => a - b)[Math.floor(seen.length * 0.85)]);
  }
  const at = (r, c) => paper[Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))];
  const dark = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fy = y / size - 0.5, fx = x / size - 0.5, r = Math.floor(fy), c = Math.floor(fx), v = fy - r, u = fx - c;
    const bg = (at(r, c) * (1 - u) + at(r, c + 1) * u) * (1 - v) + (at(r + 1, c) * (1 - u) + at(r + 1, c + 1) * u) * v;
    const share = lum[y * W + x] / bg;
    dark[y * W + x] = share < 0.75 ? 1 : 0;
    lum[y * W + x] = Math.min(255, share * 265);
  }
  // Worn type prints half a letter pale. Pale counts as ink where it touches ink.
  const pale = 0.87 * 265, stack = [];
  for (let i = 0; i < dark.length; i++) if (dark[i]) stack.push(i);
  while (stack.length) {
    const i = stack.pop();
    for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < dark.length && !dark[j] && lum[j] < pale) { dark[j] = 1; stack.push(j); }
  }
  return dark;
}

// Staves in one slice: five evenly spaced rows that are dark right across it. → [[top, bottom]]
function stavesInSlice(dark, W, H, x0, x1) {
  const lines = [];
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) n += dark[y * W + x];
    if (n < (x1 - x0) * 0.85) continue;
    const last = lines.at(-1);
    if (last && y - last[1] <= 1) last[1] = y; else lines.push([y, y]);
  }
  const out = [];
  for (let i = 0; i + 4 < lines.length; i++) {
    const five = lines.slice(i, i + 5), gaps = five.slice(1).map((l, k) => l[0] - five[k][0]);
    if (Math.max(...gaps) > H / 40 || Math.max(...gaps) > Math.min(...gaps) * 1.5 + 1) continue;
    out.push([five[0][0], five[4][1]]);
    i += 4;
  }
  return out;
}

// Every connected mark: { l, r, t, b, n (pixels) }, and which mark each pixel belongs to (1-based).
function marksOf(ink, W, H) {
  const label = new Int32Array(W * H), stack = [], marks = [];
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || label[start]) continue;
    const m = { id: marks.length + 1, l: W, r: 0, t: H, b: 0, n: 0 };
    marks.push(m); label[start] = m.id; stack.push(start);
    while (stack.length) {
      const i = stack.pop(), x = i % W, y = (i - x) / W;
      m.n++;
      if (x < m.l) m.l = x; if (x > m.r) m.r = x; if (y < m.t) m.t = y; if (y > m.b) m.b = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * W + dx;
        if (x + dx < 0 || x + dx >= W || j < 0 || j >= ink.length || !ink[j] || label[j]) continue;
        label[j] = m.id; stack.push(j);
      }
    }
    m.w = m.r - m.l + 1; m.h = m.b - m.t + 1; m.full = m.n / (m.w * m.h);
  }
  return { label, marks };
}

// What no letter looks like: bar lines, braces, slurs, hairpins, stems, dust.
const isMusic = (m, staff) => m.h > staff * 1.15 || m.w > staff * 6
  || (m.w > staff && m.full < 0.3) || (m.w < staff * 0.1 && m.h > staff * 0.6)
  || m.n < (staff * 0.04) ** 2;
// A note head, on or near a stave. An "o" filled with ink looks the same, but has letters beside it.
const isNote = (m, staff, staves, all) => m.full > 0.7 && m.h > staff * 0.17 && m.h < staff * 0.4 && m.w > staff * 0.22 && m.w < staff * 0.55
  && staves.some(([a, b]) => m.b > a - staff * 0.45 && m.t < b + staff * 0.45)
  && !all.some((o) => o !== m && o.h > staff * 0.13 && o.h < staff * 0.6 && o.w > staff * 0.08 && o.t < m.b && o.b > m.t && o.l < m.r + staff * 0.16 && o.r > m.l - staff * 0.16);

// Marks → rows of print [top, bottom]. Old hymn books set the verses so tight that tails touch the
// line below, so a tall row is cut where the fewest letters would be cut through.
function rowsOf(marks, H, staff) {
  const letters = marks.filter((m) => m.h > staff * 0.13), count = new Int32Array(H + 1);
  for (const m of letters) for (let y = m.t; y <= m.b; y++) count[y]++;
  const usual = median(letters.filter((m) => m.h < staff * 0.6).map((m) => m.h)) || staff * 0.3;
  const rows = [];
  const add = (t, b) => {
    if (b - t > usual * 2.4) {
      const here = letters.filter((m) => m.t < b && m.b > t);
      let cut = 0, least = here.length * 0.3;
      for (let y = Math.round(t + usual * 0.9); y < b - usual * 0.9; y++) if (count[y] < least) { least = count[y]; cut = y; }
      if (cut) { add(t, cut - 1); add(cut, b); return; }
    }
    rows.push([t, b]);
  };
  for (let y = 0, from = -1; y <= H; y++) {
    if (count[y] && from < 0) from = y;
    if (!count[y] && from >= 0) { add(from, y - 1); from = -1; }
  }
  return rows.filter(([t, b]) => b - t > usual * 0.6);
}

// Later verses are often printed below the music in two columns. Several rows with one clear
// gap in the same place are two columns: the left one first, then the right.
function columns(rows, W, staff) {
  const out = [], gapsOf = (r) => r.runs.slice(1).map((b, i) => [r.runs[i].end, b.x]);
  for (let i = 0; i < rows.length;) {
    let a = 0, b = W, end = i, both = 0;
    for (; end < rows.length && !rows[end].together; end++) {
      if (end > i && rows[end].top - rows[end - 1].bottom > staff * 0.8) break; // a new heading, or a stave
      const gaps = gapsOf(rows[end]), usual = median(gaps.map(([l, r]) => r - l).filter((g) => g > staff * 0.1)) || 0; // between words
      const g = gaps.find(([l, r]) => r - l > Math.max(staff * 0.3, usual * 2.5) && l > W * 0.25 && r < W * 0.75 && Math.min(r, b) - Math.max(l, a) > staff * 0.2);
      if (g) { a = Math.max(a, g[0]); b = Math.min(b, g[1]); both++; } else if (end === i || rows[end].runs.some((r) => r.x < a) === rows[end].runs.some((r) => r.end > b)) break;
    }
    if (both < 4) { out.push(rows[i++]); continue; }
    const block = rows.slice(i, end);
    for (const side of [(r) => r.end <= b, (r) => r.end > b]) out.push(...block.map((r) => ({ ...r, runs: r.runs.filter(side), column: true })).filter((r) => r.runs.length));
    i = end;
  }
  return out;
}

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

// → [{ x, y, w, h, pixels, sung }]: each line of words, top to bottom, as its own small picture
// (0-255, w × h) with the music gone and the words closed up. `sung`: it sits under a stave.
// `column`: it is printed in columns. `together`: it follows a bracket. `split`: its last word carries on under the next stave.
// `known` staves come from flattenPage; more are looked for here.
export function findLines(lum, dark, W, H, known = []) {
  const ink = dark.slice(), staves = [...known];
  const rubOut = (top, bottom, x0, x1) => {
    const over = Math.round((bottom - top) * 0.15), a = Math.round(top) - over, b = Math.round(bottom) + over;
    for (let y = Math.max(0, a); y <= Math.min(H - 1, b); y++) ink.fill(0, y * W + x0, y * W + x1);
    for (let x = x0; x < x1; x++) { // stems still joined to it
      for (let y = a - 1; y >= 0 && ink[y * W + x]; y--) ink[y * W + x] = 0;
      for (let y = b + 1; y < H && ink[y * W + x]; y++) ink[y * W + x] = 0;
    }
  };
  for (let s = 0; s < SLICES; s++) {
    const x0 = Math.floor((s * W) / SLICES), x1 = Math.floor(((s + 1) * W) / SLICES);
    for (const [top, bottom] of stavesInSlice(dark, W, H, x0, x1)) {
      rubOut(top, bottom, x0, x1);
      if (!staves.some(([a, b]) => top < b && bottom > a)) staves.push([top, bottom]);
    }
  }
  for (const [top, bottom] of known) rubOut(top, bottom, 0, W);
  // No staves (a printed lyric sheet): the letters stand in for them.
  const { label, marks: all } = marksOf(ink, W, H);
  const staff = staves.length ? median(staves.map(([a, b]) => b - a)) : (median(all.filter((m) => m.n > 12).map((m) => m.h)) || 20) * 3;
  const marks = all.filter((m) => !isMusic(m, staff) && !isNote(m, staff, staves, all));

  // "home. } He only knows": a bracket beside the stacked verses, and what follows is for all of
  // them. Not a bar line, which runs from stave to stave.
  const order = [...staves].sort((a, b) => a[0] - b[0]);
  const room = (m) => { // the space between two staves of one system that it sits in
    const k = order.findIndex(([a]) => a > m.t);
    return k > 0 && order[k][0] - order[k - 1][1] < staff * 3.8 && m.t > order[k - 1][1] + staff * 0.2 && m.b < order[k][0] - staff * 0.2 ? [order[k - 1][1], order[k][0]] : null;
  };
  // Two letters stuck together, one above the other, are as tall, but stand in a word.
  const alone = (m) => !marks.some((o) => o !== m && o.h > staff * 0.13 && o.h < staff * 0.5 && o.t < m.b && o.b > m.t && o.r > m.l - staff * 0.04 && o.l < m.r + staff * 0.1);
  const tall = all.filter((m) => m.h > staff * 0.5 && m.h < staff * 3 && m.w < staff * 0.6 && m.h > m.w * 2 && m.l > W * 0.25 && room(m));
  const braces = tall.map((m) => { // thin print breaks one in half
    const rest = tall.find((o) => o.t > m.b - 2 && o.t < m.b + staff * 0.3 && Math.abs(o.l + o.r - m.l - m.r) < staff * 0.5);
    return rest ? { ...m, b: rest.b, r: Math.max(m.r, rest.r), h: rest.b - m.t } : m;
  }).filter((m, k, list) => m.h > staff * 0.75 && alone(m) && list.findIndex((o) => o.l <= m.r && o.r >= m.l && o.t <= m.b && o.b >= m.t) === k);
  const besides = braces.map((c) => marks.filter((m) => m.l > c.r && (m.t + m.b) / 2 > room(c)[0] && (m.t + m.b) / 2 < room(c)[1]));
  const aside = new Set(besides.flat());

  const gap = Math.round(staff * 0.28), tight = Math.round(staff * 0.03), lines = [], found = [];
  // The line down the left of a system. Outside it is only a note printed sideways.
  const edges = all.filter((m) => m.h > staff * 1.3 && m.w < staff * 0.5 && m.r < W * 0.25);

  const read = (some, together) => { for (const [top, bottom] of rowsOf(some, H, staff)) {
    // A dot or an apostrophe goes with the row it is nearest; two letters stuck together, one
    // above the other, are shared between their rows.
    const mine = new Set(), shared = new Set();
    let y0 = top, y1 = bottom;
    const left = Math.max(0, ...edges.filter((e) => e.t < (top + bottom) / 2 && e.b > (top + bottom) / 2).map((e) => e.r));
    const row = some.filter((m) => {
      if (m.l < left) return false;
      const inside = Math.min(m.b, bottom) - Math.max(m.t, top) + 1;
      if (inside < m.h * 0.5) { if (inside > staff * 0.2 && m.h > (bottom - top) * 1.3) { shared.add(m.id); return true; } return false; }
      mine.add(m.id); y0 = Math.min(y0, m.t); y1 = Math.max(y1, m.b);
      return true;
    }).sort((a, b) => a.l - b.l);
    // The tail of a clef or a stray dot must not make the row taller: its letters would be read small.
    const whole = row.filter((m) => mine.has(m.id) && m.h > staff * 0.13 && m.h < staff * 0.6);
    if (whole.length > 11) {
      const t = median(whole.map((m) => m.t)), b = median(whole.map((m) => m.b)), more = (b - t) * 0.8;
      for (const m of row) if (m.b < t - more * 0.3 && m.t < t - more || m.t > b + more * 0.6) mine.delete(m.id);
      y0 = Math.max(y0, Math.round(t - more)); y1 = Math.min(y1, Math.round(b + more));
    }
    const y = Math.max(0, y0 - 2), h = Math.min(H, y1 + 3) - y;

    // Words are spread out to sit under their notes. Closing the gaps makes ordinary lines of
    // text, and dropping the hyphens between syllables makes "Dee - per" the whole word it is.
    const runs = [];
    for (const m of row.filter((m) => mine.has(m.id) || shared.has(m.id))) { const last = runs.at(-1); if (last && m.l <= last.end + 1) { last.end = Math.max(last.end, m.r + 1); last.t = Math.min(last.t, m.t); last.b = Math.max(last.b, m.b); } else runs.push({ x: m.l, end: m.r + 1, t: m.t, b: m.b }); }
    if (runs.length) found.push({ y, h, top, bottom, runs, mine, shared, together });
  } };
  read(marks.filter((m) => !aside.has(m)), false);
  besides.forEach((some) => read(some, true));

  for (const { y, h, top, bottom, runs, mine, shared, together, column = false } of columns(found, W, staff)) {
    const parts = [];
    let width = 0, join = false;
    runs.forEach(({ x, end, t, b }, k) => {
      const w = end - x, space = Math.min(x - (runs[k - 1]?.end ?? -W), (runs[k + 1]?.x ?? 2 * W) - end);
      if (space > staff * 0.08 && b - t < staff * 0.11) { // standing alone: a hyphen, or the line under a held note?
        const low = (t + b) / 2 > y + h * 0.7;
        if (!low && parts.length && w > staff * 0.09 && w < staff * 0.26) { join = true; return; }
        if (low && w > staff * 0.4) return;
      }
      // A gap left as it was keeps whatever faint print is in it.
      const before = x - (runs[k - 1]?.end ?? -W), ax = parts.length ? width + (join ? tight : Math.min(gap, before)) : 3;
      parts.push({ x, w, ax, lead: parts.length && !join && before <= gap ? before : 1 });
      width = ax + w; join = false;
    });
    if (!parts.length) continue;
    const w = width + 3, pixels = new Uint8Array(w * h).fill(255);
    for (const p of parts) for (let yy = 0; yy < h; yy++) for (let xx = -p.lead; xx <= p.w; xx++) {
      const i = (y + yy) * W + p.x + xx, id = label[i];
      if (id ? mine.has(id) || (shared.has(id) && y + yy >= top && y + yy <= bottom) : !dark[i]) pixels[yy * w + p.ax + xx] = Math.min(255, lum[i]);
    }
    lines.push({ x: parts[0].x, y, w, h, pixels, column, sung: !column && staves.some(([, b]) => top > b - staff * 0.2 && top < b + staff * 3.5), together, split: join });
  }
  return lines;
}
