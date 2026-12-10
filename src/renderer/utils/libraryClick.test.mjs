// Unit tests for the library click model (audit L1 + E3). Run with:
//   node src/renderer/utils/libraryClick.test.mjs
import { libraryAction, LIBRARY_TABS, LIBRARY_HINT, nextSelection } from './libraryClick.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };

for (const t of LIBRARY_TABS) {
  ok(`${t}: click selects`, libraryAction(t, 'click') === 'select');
  ok(`${t}: double-click adds`, libraryAction(t, 'doubleClick') === 'add');
  ok(`${t}: has a hint naming double-click → rundown`, /double-click to add to the rundown/.test(LIBRARY_HINT[t]));
}
ok('no tab airs on click or double-click', LIBRARY_TABS.every((t) => libraryAction(t, 'click') !== 'live' && libraryAction(t, 'doubleClick') !== 'live'));
ok('presentations: click never edits', libraryAction('presentations', 'click') !== 'edit');
ok('scripture: Enter stays live (Decision Q2)', libraryAction('scripture', 'enter') === 'live');
ok('songs: Enter adds', libraryAction('songs', 'enter') === 'add');
ok('unknown tab → null', libraryAction('themes', 'click') === null);
ok('unknown gesture → null', libraryAction('songs', 'tripleClick') === null);
ok('select new', nextSelection(null, 3) === 3);
ok('select other', nextSelection(2, 3) === 3);
ok('click selected again deselects', nextSelection(3, 3) === null);
console.log(`libraryClick: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
