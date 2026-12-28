// Scores what a follower offered against the answer sheet.
//   changes: [{ t, slide, unsure }]   when each slide's first line is really sung (the first is the slide the song starts on).
//            unsure: the answer sheet isn't certain, so neither the change nor any offer made while waiting for it counts
// The operator is played too: the slide goes up when its first line starts if it was offered by then, else when it is offered, and
// SOON seconds after the line starts at the latest.
import { follower } from './follow.mjs';
export const EARLY = 2, LATE = 1, SOON = 6;

export function run(slides, heard, changes, options) {
  const f = follower(slides, options), out = [], real = changes.filter((c, i) => !i || c.slide !== changes[i - 1].slide);
  let k = 0, offer = null; // k: the change that is up
  const result = real.slice(1).map((c) => ({ ...c, offered: null, wrong: [], n: 0 })); // n: offers made while waiting for it
  for (const h of heard) {
    if (h.t < real[0].t) continue;
    while (k + 1 < real.length && (h.t >= real[k + 1].t + SOON || (h.t >= real[k + 1].t && result[k].offered != null))) { k++; offer = null; }
    const o = f.hear(h, real[k].slide); if (o == null || o === offer || o === real[k].slide) continue;
    offer = o; out.push({ t: h.t, slide: o });
    if (k + 1 >= real.length) { (result.after ??= []).push({ t: h.t, slide: o }); continue; }
    result[k].n++;
    if (o === real[k + 1].slide) result[k].offered ??= h.t; else result[k].wrong.push({ t: h.t, slide: o });
  }
  return { changes: result, offers: out, after: result.after || [] };
}

// After the last change an offer is wrong too, except the one an operator would expect: nothing.
export function tally(runs) {
  const t = { changes: 0, right: 0, early: 0, late: 0, never: 0, offers: 0, wrong: 0 };
  for (const r of runs) {
    t.offers += r.offers.length; t.wrong += r.after.length;
    for (const c of r.changes) { if (c.unsure) { t.offers -= c.n; continue; } t.changes++; t.wrong += c.wrong.length; const d = c.offered == null ? null : c.offered - c.t; t[d == null ? 'never' : d < -EARLY ? 'early' : d > LATE ? 'late' : 'right']++; }
  }
  const pc = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
  return { ...t, rightPc: pc(t.right, t.changes), standingPc: pc(t.right + t.early, t.changes), wrongPc: pc(t.wrong, t.offers) };
}
