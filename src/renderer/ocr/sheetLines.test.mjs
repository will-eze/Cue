// Run: node --experimental-detect-module src/renderer/ocr/sheetLines.test.mjs
import assert from 'node:assert';
import { findInk, findLines } from './sheetLines.js';
import { flattenPages } from './flattenPage.js';

// A page 1800 wide on shaded grey paper: four staves, each with two rows of "words" under it,
// spread out, the first word cut by a syllable hyphen. `tilt`: how far it drops from left to right.
const W = 1800, H = 1500, STAVES = [200, 500, 800, 1100];
const words = [[150, 110, 60, 20], [250, 110, 50, 20], [900, 110, 80, 20], [150, 150, 90, 20], [960, 150, 70, 20]];
function page(tilt) {
  const lum = Float32Array.from({ length: W * H }, (_, i) => 150 + ((i % W) / W) * 80);
  const box = (x, y, w, h) => { for (let xx = x; xx < x + w; xx++) { const d = Math.round(((xx - W / 2) / W) * tilt); for (let yy = y + d; yy < y + d + h; yy++) lum[yy * W + xx] = 40; } };
  // Letters with a gap in the middle, so a word isn't one solid block.
  const word = (x, y, w, h) => { for (let k = 0; k + 8 <= w; k += 10) { box(x + k, y, 2, h); box(x + k + 5, y, 2, h); box(x + k, y, 7, 2); box(x + k, y + h - 2, 7, 2); } };
  for (const top of STAVES) {
    for (let i = 0; i < 5; i++) box(80, top + i * 15, 1640, 2);
    box(300, top, 2, 90); // a stem
    box(500, top + 5, 24, 15); // a note
    for (const [x, y, w, h] of words) word(x, top + y, w, h);
    box(225, top + 119, 10, 3); // the hyphen between the first two
  }
  return lum;
}

for (const tilt of [0, 60, -90]) {
  const lum = page(tilt), pages = flattenPages(lum, W, H);
  assert.strictEqual(pages.length, 1);
  const [p] = pages;
  assert.strictEqual(p.staves.length, 4, `every stave found, tilt ${tilt}`);
  const lines = findLines(p.lum, p.dark, p.W, p.H, p.staves);
  assert.strictEqual(lines.length, 8, `two rows under each stave, tilt ${tilt}`);
  assert.ok(lines.every((l) => l.sung && l.h < 40), 'level rows, under the music');
  assert.ok(lines[0].w < 260 && lines[1].w < 240, 'syllables joined, gaps closed');
  assert.ok(lines.every((l) => l.pixels.length === l.w * l.h && l.pixels.includes(255) && l.pixels.some((v) => v < 120)));
}

// Two songs side by side: a gap down the middle that no stave crosses makes two pages.
const pair = page(0);
for (let y = 0; y < H; y++) pair.fill(200, y * W + 830, y * W + 850);
assert.strictEqual(flattenPages(pair, W, H).length, 2);

// Shaded paper: only the print is ink.
const lum = page(0), ink = findInk(lum, W, H);
assert.ok(ink[(200 + 1) * W + 700] && !ink[(200 + 8) * W + 700] && !ink[50 * W + 50] && !ink[50 * W + 1750]);

// No staves, no crash.
const blank = new Float32Array(W * 300).fill(240);
assert.deepStrictEqual(flattenPages(blank, W, 300), []);
assert.deepStrictEqual(findLines(blank, findInk(blank, W, 300), W, 300), []);

// Later verses printed in two columns: the left one first.
const text = new Float32Array(W * 400).fill(240);
for (let r = 0; r < 5; r++) for (const x of [200, 1000]) for (let k = 0; k < 40; k++) { const X = x + k * 14 + (k % 5 ? 0 : 4); for (let y = 0; y < 20; y++) for (let d = 0; d < 9; d++) if (y < 3 || d < 3) text[(40 + r * 40 + y) * W + X + d] = 20; }
const cols = findLines(text, findInk(text, W, 400), W, 400);
assert.strictEqual(cols.length, 10);
assert.ok(cols.slice(0, 5).every((l) => l.column && l.x < 300) && cols.slice(5).every((l) => l.x > 900));
console.log('sheetLines: all passed');
