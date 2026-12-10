// Unit tests for the rundown picker labels (audit W3). Run with:
//   node src/renderer/utils/rundownLabel.test.mjs
import { rundownOptionLabel, todayIso, itemDisplayName } from './rundownLabel.js';

let pass = 0, fail = 0;
const ok = (label, cond, got) => { if (cond) pass++; else { fail++; console.error(`✗ ${label} (got ${JSON.stringify(got)})`); } };
const T = '2026-12-10';
const eq = (label, got, want) => ok(label, got === want, got);

eq('today, custom title', rundownOptionLabel({ title: 'Sunday service', date: T }, T), 'Today · Sunday service');
eq('earlier this year', rundownOptionLabel({ title: 'Sunday service', date: '2026-12-06' }, T), 'Sun 6 Dec · Sunday service');
eq('another year shows the year', rundownOptionLabel({ title: 'Carols', date: '2024-12-13' }, T), 'Fri 13 Dec 2024 · Carols');
eq('auto-named today: no double date', rundownOptionLabel({ title: 'Thursday 10 December', date: T }, T), 'Today · Thursday 10 December');
eq('auto-named past: title only', rundownOptionLabel({ title: 'Sunday 6 December', date: '2026-12-06' }, T), 'Sunday 6 December');
eq('no date → title', rundownOptionLabel({ title: 'Old rundown', date: null }, T), 'Old rundown');
eq('bad date → title', rundownOptionLabel({ title: 'X', date: 'soon' }, T), 'X');
eq('datetime string uses its day', rundownOptionLabel({ title: 'Eve', date: '2026-12-10T18:00:00Z' }, T), 'Today · Eve');
eq('missing title', rundownOptionLabel({ title: '', date: '2026-12-06' }, T), 'Sun 6 Dec · Untitled rundown');
eq('null service', rundownOptionLabel(null, T), 'Untitled rundown');
eq('todayIso is the stored day form', todayIso(new Date('2026-12-10T09:30:00Z')), '2026-12-10');

eq('name: song title', itemDisplayName({ song: { title: 'Amazing Grace' } }), 'Amazing Grace');
eq('name: media filename', itemDisplayName({ asset: { filename: 'Notices.mp4' } }), 'Notices.mp4');
eq('name: live input', itemDisplayName({ liveInput: { name: 'Cam 1' } }), 'Cam 1');
eq('name: quick text first line', itemDisplayName({ content: '  Wi-Fi: Guest\nPassword: x' }), 'Wi-Fi: Guest');
eq('name: nothing', itemDisplayName({}), '');
eq('name: null', itemDisplayName(null), '');

console.log(`rundownLabel: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
