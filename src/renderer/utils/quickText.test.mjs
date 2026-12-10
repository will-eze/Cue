// Unit tests for quick text slides (audit W4). Run with: node src/renderer/utils/quickText.test.mjs
import { normaliseQuickText, quickTextLabel, QUICK_TEXT_MAX } from './quickText.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };
ok('plain text kept', normaliseQuickText('Wi-Fi: Guest') === 'Wi-Fi: Guest');
ok('trailing spaces trimmed per line', normaliseQuickText('a   \nb  ') === 'a\nb');
ok('blank runs collapse to one', normaliseQuickText('a\n\n\n\nb') === 'a\n\nb');
ok('leading / trailing blank lines dropped', normaliseQuickText('\n\n a\n\n') === ' a');
ok('CRLF normalised', normaliseQuickText('a\r\nb\rc') === 'a\nb\nc');
ok('whitespace only → empty', normaliseQuickText('  \n \n') === '');
ok('null → empty', normaliseQuickText(null) === '');
ok('capped length', normaliseQuickText('x'.repeat(QUICK_TEXT_MAX + 50)).length === QUICK_TEXT_MAX);
ok('label is the first line', quickTextLabel('Please silence\nyour phones') === 'Please silence');
ok('label shortened', quickTextLabel('y'.repeat(60), 10) === 'yyyyyyyyy…');
console.log(`quickText: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
