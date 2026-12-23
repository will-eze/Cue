// The operator's monitors must size words exactly like the output window, which can't import.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const output = read('../../output/fullscreen.js'), monitor = read('./FittedText.jsx');
const part = (src, start) => { const i = src.indexOf(start); assert.ok(i >= 0, `${start} is missing`); return src.slice(i, src.indexOf('\n}\n', i)); };
for (const fn of ['function fitFont(', 'function textRoom(', 'function autoFit(']) assert.equal(part(output, fn), part(monitor, fn), `${fn} differs`);
const max = (src) => src.match(/const AUTO_MAX = (\d+)/)[1];
assert.equal(max(output), max(monitor));
console.log('text fitting: output and monitor match');
