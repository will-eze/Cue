import assert from 'node:assert/strict';
import { troubles, list } from './troubles.js';
const says = (f, now) => troubles(f, now).map((t) => t.message).join(' | ');
assert.deepEqual(troubles({}), []);
assert.equal(list(['A']), 'A'); assert.equal(list(['A', 'B', 'C']), 'A, B and C');

const gone = { screens: [{ id: 1, name: 'Main' }] };
assert.match(says(gone), /^Main has no screen\./); assert.doesNotMatch(says(gone), /sound/);
assert.match(says({ ...gone, sound: { from: 1, to: 'Foyer' } }), /The sound now comes from Foyer\./);
assert.match(says({ ...gone, sound: { from: 1, to: null } }), /No other screen can play the sound/);
assert.doesNotMatch(says({ ...gone, sound: { from: 2, to: 'Foyer' } }), /sound/, 'only the screen that played it');
assert.match(says({ screens: [{ id: 1, name: 'Main', stopped: true }] }), /has been stopped/);
assert.match(says({ ...gone, check: ['Foyer', 'Stage'] }), /Foyer and Stage are on the right screens/); assert.equal(says({ check: ['Foyer'] }), '');

const f = { path: '/a', name: 'hills.jpg', kind: 'background', missing: true, lostOn: [] };
assert.match(says({ files: [f] }), /still on the screens for now/); assert.doesNotMatch(says({ files: [f] }), /plain background/);
assert.match(says({ files: [{ ...f, lostOn: ['Main', 'Foyer'] }] }), /can’t be found\. Main and Foyer show the words on a plain background/);
assert.match(says({ files: [{ ...f, lostOn: ['Main'] }] }), /Main shows the words/); assert.match(says({ files: [{ ...f, missing: false, lostOn: ['Main'] }] }), /can’t be opened/);
assert.match(says({ files: [{ ...f, kind: 'clip', lostOn: ['Main'] }] }), /Main has nothing to show/);

assert.match(says({ disk: 'full' }), /disk is full/); assert.match(says({ disk: 'low' }), /2 GB/); assert.equal(troubles({ disk: 'low' })[0].id, troubles({ disk: 'full' })[0].id, 'one notice about the disk');
const now = new Date(2026, 11, 27);
assert.match(says({ backup: { full: true, last: new Date(2026, 11, 20, 12, 40) } }, now), /because the disk was full\. The last good one is from Sunday 20 December at 12:40\.$/);
assert.match(says({ backup: { last: new Date(2025, 0, 5, 9, 5) } }, now), /Sunday 5 January 2025 at 09:05/); assert.match(says({ backup: { last: null } }), /no older one/);
assert.equal(troubles({ ...gone, files: [f], disk: 'full' }).length, 3, 'faults at once each get their own');
console.log('troubles: passed');
