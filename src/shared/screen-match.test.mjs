// node --experimental-detect-module src/shared/screen-match.test.mjs
import assert from 'node:assert/strict';
import { displayFor } from './screen-match.js';

const at = (n) => ({ x: n * 1920, y: 0, width: 1920, height: 1080 });
const A = { id: 'a', bounds: at(1) }, B = { id: 'b', bounds: at(2) }, C = { id: 'c', bounds: at(3) };
const outs = (...ids) => ids.map((displayId, i) => ({ id: i + 1, bounds: at(i + 1), displayId }));
const where = (outputs, displays) => outputs.map((o) => displayFor(o, outputs, displays)?.id ?? null);

assert.deepEqual(where(outs(null, null, null), [A, B, C]), ['a', 'b', 'c'], 'at the start: by position');
assert.deepEqual(where(outs('a', 'b', 'c'), [B, C]), [null, 'b', 'c'], 'one unplugged, the others stay put');
const slid = [{ ...B, bounds: at(1) }, { ...C, bounds: at(2) }];
assert.deepEqual(where(outs('a', 'b', 'c'), slid), [null, 'b', 'c'], 'one unplugged, the others slide along');
assert.deepEqual(where(outs('a', 'b', 'c'), [A, B, C]), ['a', 'b', 'c'], 'and back');
assert.deepEqual(where(outs('b', 'c', null), [A, B, C]), ['a', 'b', 'c'], 'opened while one was missing: right once it is back');
assert.deepEqual(where(outs('a', 'b'), [{ ...A, bounds: at(2) }, { ...B, bounds: at(1) }]), ['b', 'a'], 'two displays swapped in the settings: position still decides');
assert.deepEqual(where(outs('a'), [{ ...A, bounds: { ...at(1), width: 1280, height: 720 } }]), ['a'], 'a new resolution: same display');
assert.deepEqual(where(outs('a', 'b'), [{ id: 'a2', bounds: at(1) }, { id: 'b2', bounds: at(2) }]), ['a2', 'b2'], 'new ids after a graphics restart: by position');
assert.deepEqual(where([{ id: 1, bounds: at(1), displayId: 'a' }, { id: 2, bounds: at(1), displayId: 'a' }], [A]), ['a', 'a'], 'two outputs set up on one display both keep it');
assert.deepEqual(where([{ id: 1, bounds: null, displayId: null }], [A]), [null], 'never given a display');
console.log('screen-match: all passed');
