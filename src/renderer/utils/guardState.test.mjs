// Unit tests for the modal / editor guard counts (audit E1). Run with:
//   node src/renderer/utils/guardState.test.mjs
import { createGuardState } from './guardState.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };

const g = createGuardState();
let ticks = 0; const un = g.subscribe(() => ticks++);
ok('nothing open', !g.hasOpenModal() && !g.onlyEditorsOpen() && g.editorsOpen() === 0);
const closeEd = g.open({ editor: true });
ok('editor open: still a modal for bare keys', g.hasOpenModal());
ok('editor open: strip + chords live', g.onlyEditorsOpen() && g.editorsOpen() === 1);
const closePicker = g.open();
ok('picker inside editor: chords stand down', !g.onlyEditorsOpen() && g.hasOpenModal());
closePicker();
ok('picker closed: chords live again', g.onlyEditorsOpen());
closePicker();
ok('double close is a no-op', g.onlyEditorsOpen() && g.hasOpenModal());
closeEd();
ok('all closed', !g.hasOpenModal() && !g.onlyEditorsOpen() && g.editorsOpen() === 0);
const closeM = g.open();
ok('plain modal: not editors', g.hasOpenModal() && !g.onlyEditorsOpen());
closeM();
ok('listeners told of every change', ticks === 6);
un(); g.open()();
ok('unsubscribe stops ticks', ticks === 6);
console.log(`guardState: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
