// node --experimental-detect-module src/main/stream/retry.test.mjs
import assert from 'node:assert/strict';
import { retryIn, watchFrames } from './retry.js';

assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => retryIn(n, false)), [3000, 6000, 12000, 24000, 30000, null], 'never got through: five tries');
assert.deepEqual([1, 2, 3, 4, 500].map((n) => retryIn(n, true)), [3000, 6000, 10000, 10000, 10000], 'was on air: never given up, and never long after the internet is back');

const w = watchFrames(0);
w.saw('frame=   30 fps=30 q=2.0 size=     512KiB\rframe=   45 fps=30', 1000); assert.equal(w.stuck(15000), false);
w.saw('frame=   45 fps= 9', 14000); assert.equal(w.stuck(15900), false); assert.equal(w.stuck(16100), true, 'it still talks, but the count stands still');
w.saw('frame=   46 fps= 9', 16200); assert.equal(w.stuck(16300), false, 'slow is not stuck');
w.saw('[flv @ 0x1] a warning with no count', 40000); assert.equal(w.stuck(40000), true);
console.log('stream retry: all passed');
