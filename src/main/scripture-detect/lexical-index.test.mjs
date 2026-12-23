// Finding a verse from its words. A fake getDb stands in for SQLite (Electron-only build).
//   node --experimental-detect-module src/main/scripture-detect/lexical-index.test.mjs
import fs from 'fs';
import { registerHooks } from 'module';

const rows = JSON.parse(fs.readFileSync(new URL('../../../resources/bible/kjv.json', import.meta.url))).verses;
globalThis.__db = { prepare: () => ({ get: () => ({ n: rows.length }), iterate: () => rows[Symbol.iterator]() }) };
registerHooks({
  resolve: (s, c, next) => (/schema\.js$/.test(s) ? { url: 'stub:schema', shortCircuit: true } : next(s, c)),
  load: (u, c, next) => (u === 'stub:schema' ? { format: 'module', source: 'export const getDb = () => globalThis.__db;', shortCircuit: true } : next(u, c)),
});
const { match } = await import('./lexical-index.js');

let pass = 0, fail = 0;
const eq = (label, got, want) => { if (got === want) pass++; else { fail++; console.error(`✗ ${label}\n    got:  ${got}\n    want: ${want}`); } };
const ref = (t) => { const m = match(1, t); return m.ok ? m.hit.ref : null; };
eq('verbatim', ref('for God so loved the world that he gave his only begotten Son'), 'John 3:16');
eq('modern words', ref('God so loved the world that he gave his only born Son that whoever believes in him should not perish'), 'John 3:16');
eq('quote after other talk', ref('and this is what I was telling my wife before we came out this morning they that wait upon the Lord shall renew their strength'), 'Isaiah 40:31');
eq('a word dropped and one mis-heard', ref('I can do things through Christ which strengthened me'), 'Philippians 4:13');
eq('ordinary talk', ref('the men are meeting on Saturday at nine for breakfast and we need volunteers to help with the chairs and the parking'), null);
eq('too short', ref('the Lord is'), null);
console.log(`lexical-index: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
