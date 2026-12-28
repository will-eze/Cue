// Tests for What's New: node src/shared/whats-new.test.mjs
import { newsSince, RELEASES } from './whats-new.js';
let pass = 0, fail = 0; const ok = (n, c) => { if (c) pass++; else { fail++; console.error('FAIL', n); } };
const R = [{ version: '38.0.0' }, { version: '37.14.0' }, { version: '37.9.0' }], v = (s) => newsSince(s, R).map((r) => r.version).join();
ok('an update shows what is newer', v('37.13.0') === '38.0.0,37.14.0');
ok('numbers, not letters: 37.9 is older than 37.14', v('37.9.0') === '38.0.0,37.14.0');
ok('a relaunch shows nothing', v('38.0.0') === '');
ok('a fix with no news shows nothing', v('38.0.1') === '');
ok('from before the page existed: the newest only', v(null) === '38.0.0');
ok('newest first, each with something to say', RELEASES.every((r, i) => r.items.length && (!i || newsSince(r.version, [RELEASES[i - 1]]).length)));
console.log(`whatsNew: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
