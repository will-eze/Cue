// Unit tests for the Clear display-mode rules (audit S1). Run with:
//   node src/shared/program-mode.test.mjs
import { nextClearMode } from './program-mode.js';

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`); } };

// Button / remote: still a toggle
ok('toggle: content → cleared', nextClearMode('content') === 'cleared');
ok('toggle: cleared → content', nextClearMode('cleared') === 'content');
ok('toggle: logo → cleared', nextClearMode('logo') === 'cleared');
ok('toggle: idle stays idle', nextClearMode('idle') === 'idle');

// Key: always clears
ok('force: content → cleared', nextClearMode('content', { force: true }) === 'cleared');
ok('force: cleared stays cleared (double Esc never un-clears)', nextClearMode('cleared', { force: true }) === 'cleared');
ok('force: logo → cleared', nextClearMode('logo', { force: true }) === 'cleared');
ok('force: idle stays idle', nextClearMode('idle', { force: true }) === 'idle');

// A mashed key: any number of presses ends cleared
let m = 'content';
for (let i = 0; i < 7; i++) m = nextClearMode(m, { force: true });
ok('force: seven presses still cleared', m === 'cleared');
// …whereas the button toggles back on an even count
m = 'content';
for (let i = 0; i < 2; i++) m = nextClearMode(m);
ok('toggle: two clicks restore the words', m === 'content');

ok('unknown mode is left alone by the toggle', nextClearMode('weird') === 'weird');
ok('missing opts tolerated', nextClearMode('content', undefined) === 'cleared');

console.log(`program-mode: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
