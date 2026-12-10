// Unit tests for the inline library song preview (audit E2). Run with:
//   node src/renderer/utils/songPreview.test.mjs
import { previewSections, nextPreviewSong } from './songPreview.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };

const secs = previewSections([
  { type: 'verse', content: 'Line a\nLine b⁂Line c' },
  { type: 'chorus', content: '   ' },
  { type: 'verse', content: 'Second verse' },
  { type: 'chorus', content: 'Sing' },
]);
ok('empty section dropped', secs.length === 3);
ok('slide breaks become blank lines', secs[0].text === 'Line a\nLine b\n\nLine c');
ok('labels number repeated verses', secs[0].label !== secs[1].label && /Verse/.test(secs[1].label));
ok('chorus labelled', /Chorus/.test(secs[2].label));
ok('index kept as key', secs[1].key === 2);
ok('no sections', previewSections(undefined).length === 0);

const a = { id: 1 }, b = { id: 2 };
ok('click opens', nextPreviewSong(null, a) === a);
ok('click same closes', nextPreviewSong(a, { id: 1 }) === null);
ok('click other replaces', nextPreviewSong(a, b) === b);
ok('null clears', nextPreviewSong(a, null) === null);
console.log(`songPreview: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
