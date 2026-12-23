// Shared scorer. A result is 'ok', 'miss' (no / incomplete answer) or 'wrong'.
// Tuning failures are printed; held-out failures only with SHOW_HELD=1, so held-out
// cases can't steer the code by accident.
const totals = {};
export function score(name, split, cases, judge) {
  const t = { n: 0, ok: 0, miss: 0, wrong: 0, confident: 0 };
  const show = !/held|final/.test(split) || process.env.SHOW_HELD;
  for (const c of cases) {
    const r = judge(c);
    t.n++; t[r.result]++;
    if (r.confident) t.confident++;
    if (r.result !== 'ok' && show && !process.env.QUIET) console.log(`  ${r.result.padEnd(5)}${r.confident ? '!' : ' '} ${String(r.input ?? c).replace(/\n/g, ' ⏎ ').slice(0, 150)}\n          want ${String(r.want).slice(0, 220)}\n          got  ${String(r.got).slice(0, 220)}`);
  }
  totals[`${name} [${split}]`] = t;
  const pc = (x) => `${((100 * x) / t.n).toFixed(1)}%`;
  console.log(`${name} [${split}]: ${t.ok}/${t.n} = ${pc(t.ok)} · miss ${t.miss} · wrong ${t.wrong} (${pc(t.wrong)}) · confident wrong ${t.confident}`);
  return t;
}
// Small seeded PRNG so sampled sets are repeatable.
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
