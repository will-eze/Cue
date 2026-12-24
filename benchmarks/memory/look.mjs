// node look.mjs <situation> <step> : the biggest things Chromium says it holds, from a --trace run labelled "look".
import fs from 'node:fs';
const [, , sit, step] = process.argv, t = JSON.parse(fs.readFileSync(new URL(`results/trace-look-${sit}-${step}.json`, import.meta.url)));
for (const p in t) { const e = Object.entries(t[p]).filter(([, v]) => v >= 12).sort((a, b) => b[1] - a[1]).slice(0, 10); if (e.length) console.log('  ' + p.replace(/^Cue Helper /, '').slice(0, 24), e.map((x) => x.join(' ')).join(' | ')); }
