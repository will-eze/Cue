// Run: node --experimental-detect-module src/main/import/read-lines.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import { readLines, toInput, toText } from './read-lines.js';

const chars = ['', 'a', 'b', ' '];
const at = (...picks) => Float32Array.from(picks.flatMap((p) => chars.map((_, i) => (i === p ? 0.9 : 0.03))));
assert.deepStrictEqual(toText(at(1, 1, 0, 1, 3, 2, 2), 7, chars).text, 'aa b', 'repeats joined, unless a blank parts them');
assert.strictEqual(toText(at(0, 0), 2, chars).sure, 0);

const { data, W } = toInput({ w: 10, h: 24, pixels: new Uint8Array(240).fill(255) });
assert.strictEqual(W, 320);
assert.ok(Math.abs(data[0] - 1) < 1e-6 && data[100] === 0 && Math.abs(data[2 * 48 * 320] - 1) < 1e-6, 'white, padded, three channels');

for (const bad of [null, [{ w: 2, h: 2, pixels: new Uint8Array(3) }], [{ w: 1e5, h: 1e5, pixels: new Uint8Array(1) }], [{ w: 0, h: 1, pixels: new Uint8Array(0) }]]) await assert.rejects(readLines(bad, ''));

// The model that ships: a block-letter "HILL" must read as such.
const dir = new URL('../../../resources/line-reader/', import.meta.url).pathname;
assert.strictEqual(JSON.parse(fs.readFileSync(`${dir}chars.json`)).length, 438);
const w = 150, h = 48, pixels = new Uint8Array(w * h).fill(255);
const box = (x, y, bw, bh) => { for (let yy = y; yy < y + bh; yy++) pixels.fill(0, yy * w + x, yy * w + x + bw); };
box(12, 8, 5, 32); box(32, 8, 5, 32); box(12, 22, 25, 5); // H
box(46, 8, 5, 32); // I
for (const x of [60, 90]) { box(x, 8, 5, 32); box(x, 35, 20, 5); } // L L
const [read] = await readLines([{ w, h, pixels }], dir);
assert.match(read.text, /^H[Il1]LL$/);
assert.ok(read.sure > 0.7);
console.log('read-lines: all passed');
