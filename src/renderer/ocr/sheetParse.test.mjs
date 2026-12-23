// Unit tests for the sheet-music OCR structuring parser. Run: node src/renderer/ocr/sheetParse.test.mjs
// These feed representative lines from the reader
// (syllable splits, chord rows, tempo noise, verse numbers, a Chorus label) and assert the
// structured song that autopopulates the Song Editor.
import assert from 'node:assert';
import { keepWords, structureSheet, structureSheets } from './sheetParse.js';

let pass = 0;
function test(name, fn) {
  try { fn(); pass++; console.log(`  ok  ${name}`); }
  catch (e) { console.error(`FAIL  ${name}\n      ${e.message}`); process.exitCode = 1; }
}

// ── 1. Amazing Grace: title, attribution, chord/tempo noise, numbered verses ──
test('extracts title, author, numbered verses; drops chords & tempo', () => {
  const lines = [
    'Amazing Grace',
    'Words: John Newton',
    'Music: American melody',
    'Moderato',            // tempo noise → dropped
    'G        C      G',   // chord row → dropped
    '76',                  // measure number → dropped
    "1. A- maz- ing grace! how sweet the sound",
    'That saved a wretch like me!',
    'I once was lost, but now am found,',
    'Was blind, but now I see.',
    "2. 'Twas grace that taught my heart to fear,",
    'And grace my fears re- lieved;',
    '© Public Domain',
  ];
  const r = structureSheet(lines);
  assert.strictEqual(r.title, 'Amazing Grace');
  assert.match(r.author, /John Newton/);
  assert.match(r.copyright, /Public Domain/i);
  assert.strictEqual(r.sections.length, 2, `got ${r.sections.length} sections`);
  assert.strictEqual(r.sections[0].type, 'verse');
  // Syllables rejoined, verse number stripped.
  assert.strictEqual(r.sections[0].content.split('\n')[0], 'Amazing grace! how sweet the sound');
  assert.match(r.sections[1].content, /'Twas grace that taught/);
  assert.match(r.sections[1].content, /fears relieved/); // "re- lieved" rejoined
  // No chord/tempo/number leaked into lyrics.
  assert.doesNotMatch(r.sections.map((s) => s.content).join('\n'), /Moderato|^76$/m);
});

// ── 1b. Real single-underlay hymn (matches test-fixtures/sheet-music/amazing-grace.png):
//        title, a bare composer+year credit (no "by" keyword), one continuous lyric line. ──
test('handles a bare composer credit and un-numbered single-underlay lyrics', () => {
  const lines = [
    'AMAZING GRACE',
    'John Newton, 1779',   // no keyword — caught by the year heuristic, not leaked into lyrics
    'A - maz - ing grace! How sweet the sound, That saved a wretch like me! I',
    "once was lost, but now I'm found, was blind, but now I see.",
  ];
  const r = structureSheet(lines);
  assert.strictEqual(r.title, 'AMAZING GRACE');
  assert.match(r.author, /John Newton, 1779/);
  assert.strictEqual(r.sections.length, 1);
  assert.strictEqual(r.sections[0].type, 'verse');
  assert.doesNotMatch(r.sections[0].content, /John Newton/); // credit didn't leak
  assert.match(r.sections[0].content, /^Amazing grace! How sweet/); // syllables rejoined
});

// ── 2. Explicit Chorus / Verse labels ──
test('splits on Chorus and Verse keyword labels', () => {
  const lines = [
    'Blessed Assurance',
    'Verse 1',
    'Blessed assurance, Jesus is mine!',
    'Oh, what a foretaste of glory divine!',
    'Chorus',
    'This is my story, this is my song,',
    'Praising my Saviour all the day long.',
    'Verse 2',
    'Perfect submission, perfect delight,',
  ];
  const r = structureSheet(lines);
  assert.strictEqual(r.title, 'Blessed Assurance');
  const types = r.sections.map((s) => s.type);
  assert.deepStrictEqual(types, ['verse', 'chorus', 'verse']);
  assert.match(r.sections[1].content, /This is my story/);
});

// ── 3. Inline "Chorus:" header with lyric on the same line ──
test('keeps lyric text that trails a section header', () => {
  const r = structureSheet([
    'How Great Thou Art',
    '1. O Lord my God, when I in awesome wonder',
    'Chorus: Then sings my soul, my Saviour God, to Thee',
    'How great Thou art, how great Thou art!',
  ]);
  const chorus = r.sections.find((s) => s.type === 'chorus');
  assert.ok(chorus, 'chorus section present');
  assert.match(chorus.content, /^Then sings my soul/);
});

// ── 4. No headers at all → one verse, still usable ──
test('falls back to a single verse when nothing is labelled', () => {
  const r = structureSheet([
    'Doxology',
    'Praise God from whom all blessings flow',
    'Praise Him all creatures here below',
  ]);
  assert.strictEqual(r.title, 'Doxology');
  assert.strictEqual(r.sections.length, 1);
  assert.strictEqual(r.sections[0].type, 'verse');
  assert.strictEqual(r.sections[0].content.split('\n').length, 2);
});

// ── 5. Never explodes on empty / all-noise input ──
test('empty and noise-only input yield no sections, no throw', () => {
  assert.deepStrictEqual(structureSheet([]).sections, []);
  const r = structureSheet(['G7', 'C/E', '4', 'mf', '••']);
  assert.strictEqual(r.sections.length, 0);
  assert.strictEqual(r.title, '');
});

// ── 6. Verse numbers alone on a line, or without a dot; bar numbers stay out ──
test('reads verse numbers printed alone or without a dot', () => {
  const r = structureSheet(['Hymn', '1.', 'First line sung', '9', 'Second line sung', '2.', 'Third line sung']);
  assert.deepStrictEqual(r.sections.map((s) => s.content), ['First line sung\nSecond line sung', 'Third line sung']);
  const q = structureSheet(['Hymn', '1 First line sung', '12 Bar number line', '2 Third line sung']);
  assert.strictEqual(q.sections.length, 2);
});

// ── 7. Placed text: [y, x, text, height?] on a page, as a PDF or a reader hands it over ──
const place = (rows, page = 0) => rows.map(([y, x, text, h = 0.012]) => ({ text, x, y, h, page }));
const shape = (r) => r.sections.map((s) => [s.type, s.content]);
const STACK = [
  [0.05, 0.3, 'Joys Are Flowing', 0.022],
  [0.10, 0.1, 'Manie P. Ferguson'],
  [0.200, 0.08, '1. Joys are'], [0.200, 0.30, 'flow - ing'],
  [0.215, 0.08, '2. Bring - ing'], [0.215, 0.30, 'life and health'],
  [0.330, 0.1, 'Since the Com - for - ter has come'],
  [0.345, 0.1, 'All a - round this Guest'],
  [0.460, 0.1, 'Bless - ed qui - et - ness'],
  [0.580, 0.1, 'What as - sur - ance in my soul'],
];
const JOYS = [
  ['verse', 'Joys are flowing\nSince the Comforter has come'],
  ['verse', 'Bringing life and health\nAll around this Guest'],
  ['chorus', 'Blessed quietness\nWhat assurance in my soul'],
];

test('verses stacked under each stave come out one after another', () => {
  const r = structureSheet(place(STACK));
  assert.strictEqual(r.title, 'Joys Are Flowing');
  assert.deepStrictEqual(shape(r), JOYS);
  assert.deepStrictEqual(shape(structureSheet(place([...STACK].reverse()))), JOYS); // any order in
});

test('stacked verses still separate when a scan loses the numbers', () => {
  const lost = STACK.map(([y, x, t, h]) => [y, x, t.replace(/^\d\. /, ''), h]);
  assert.deepStrictEqual(shape(structureSheet(place(lost))).slice(0, 2), JOYS.slice(0, 2));
});

test('stacked verses carry on over the page, and later verses printed as text follow', () => {
  const r = structureSheet([...place(STACK.slice(0, 6)), ...place([
    [0.10, 0.1, 'Since the Com - for - ter has come'], [0.115, 0.1, 'All a - round this Guest'],
    [0.23, 0.1, 'Bless - ed qui - et - ness'], [0.35, 0.1, 'What as - sur - ance in my soul'],
    [0.50, 0.1, '3. Like the rain that falls'], [0.515, 0.12, 'Like the sunlight from the sky'],
  ], 1)]);
  assert.deepStrictEqual(shape(r), [...JOYS, ['verse', 'Like the rain that falls\nLike the sunlight from the sky']]);
});

test('a label level with the chords is still a label', () => {
  const r = structureSheet(place([
    [0.05, 0.3, 'Written There', 0.022],
    [0.15, 0.08, 'Verse 1'], [0.15, 0.3, 'Em'], [0.15, 0.6, 'G/B'], [0.22, 0.1, 'I am bought not with rich - es'],
    [0.32, 0.08, 'Chorus'], [0.32, 0.3, 'C'], [0.39, 0.1, 'My name is writ - ten there'],
  ]));
  assert.deepStrictEqual(shape(r), [['verse', 'I am bought not with riches'], ['chorus', 'My name is written there']]);
});

test('a plain printed lyric sheet keeps its order', () => {
  const lines = ['1. First line sung', 'Second line sung', 'Third line sung', '2. Fourth line sung', 'Fifth line sung', 'Sixth line sung'];
  const r = structureSheet(place([[0.05, 0.3, 'Plain Hymn', 0.022], ...lines.map((t, i) => [0.15 + i * 0.016 + (i > 2 ? 0.03 : 0), 0.1, t])]));
  assert.deepStrictEqual(shape(r), [['verse', 'First line sung\nSecond line sung\nThird line sung'], ['verse', 'Fourth line sung\nFifth line sung\nSixth line sung']]);
});

// As the picture reader gives them: whole rows, `sung` under a stave.
const row = (text, y, more = {}) => ({ text, y, x: 0.1, h: 0.012, page: 0, sung: true, sure: 0.98, ...more });
const said = (song) => song.sections.map((s) => `${s.type}: ${s.content.replace(/\n/g, ' / ')}`);

test('a book page: bracketed chorus, lines that run on, music read as letters', () => {
  const [song] = structureSheets(keepWords([
    row('No. 43. He Only Knows.', 0.02, { h: 0.022, sung: false }),
    row('n 1. Nobody knows what I have in my heart, A foun-tain of', 0.13), row('2. Nobody knows what I have in my heart, Since Christ turned my', 0.145),
    row('LEL', 0.25, { sure: 0.7 }), row('raptur-ous joys;', 0.3), row('dark-ness to light;', 0.315),
    row('He only knows,', 0.305, { together: true }), row('He only knows what I have in my heart.', 0.5),
  ]));
  assert.strictEqual(song.title, 'He Only Knows');
  assert.deepStrictEqual(said(song), ['verse: Nobody knows what I have in my heart, / A fountain of rapturous joys;',
    'verse: Nobody knows what I have in my heart, / Since Christ turned my darkness to light;', 'chorus: He only knows, / He only knows what I have in my heart.']);
});

test('two hymns on one page are two songs', () => {
  const hymn = (n, title, y) => [row(`No. ${n}. ${title}.`, y, { h: 0.025 }), row('Mrs. E. W. Griswold.', y + 0.03), row(`1. First of ${title} here`, y + 0.08), row(`2. Second of ${title} here`, y + 0.093), row('a Third line of it all', y + 0.2), row('Fourth line of it all', y + 0.213)];
  const got = structureSheets(keepWords([...hymn(87, 'Onward', 0.03).map((r, i) => (i < 2 ? { ...r, sung: false } : r)), ...hymn(88, 'Hold Fast', 0.6)]));
  assert.deepStrictEqual(got.map((s) => [s.title, s.author, s.sections.length]), [['Onward', 'Mrs. E. W. Griswold.', 2], ['Hold Fast', 'Mrs. E. W. Griswold.', 2]]);
  assert.ok(got[0].sections[0].content.endsWith('Third line of it all') && !/ a\b|\ba /.test(got[0].sections[0].content));
});

test('songs side by side, cut into two pages, are two songs', () => {
  const side = (page, title) => [row(title, 0.03, { page, sung: false }), row('F. E. Belden.', 0.06, { page, sung: false }), row(`1. One of ${title}`, 0.12, { page }), row(`2. Two of ${title}`, 0.135, { page }),
    row('D. S.—One of it', 0.2, { page }), row('Third line of it', 0.3, { page }), row('Fourth line of it', 0.315, { page })];
  const got = structureSheets(keepWords([...side(0, '80 COVER WITH HIS LIFE'), ...side(1, '81 WHY NOT NOW?')]));
  assert.deepStrictEqual(got.map((s) => [s.title, s.sections.length, s.sections[0].content.split('\n').length]), [['COVER WITH HIS LIFE', 2, 2], ['WHY NOT NOW?', 2, 2]]);
});

test('verse 3 under the next stave, then later verses in columns', () => {
  const [song] = structureSheets(keepWords([row('Winter Quarters', 0.02, { h: 0.02, sung: false }),
    row('1. Come, come, ye Saints', 0.11), row('2. Why should we mourn', 0.124), row('3. We will find the place', 0.195),
    row('Though hard to you', 0.344), row('Why should we think', 0.358), row('Where none shall come', 0.425),
    row('4. And should we die', 0.6, { sung: false, column: true }), row('Happy day, all is well', 0.614, { sung: false, column: true }), row('5. We then are free', 0.6, { sung: false, column: true })]));
  assert.deepStrictEqual(said(song), ['verse: Come, come, ye Saints / Though hard to you', 'verse: Why should we mourn / Why should we think', 'verse: We will find the place / Where none shall come',
    'verse: And should we die / Happy day, all is well', 'verse: We then are free']);
});

test('one verse running under the staves; a page from the middle has no title', () => {
  const [song] = structureSheets(keepWords([row('Thro’ the trees, The nod-ding trees, and', 0.1), row('mn rall.', 0.2), row('all the drow-sy trees.', 0.3)]));
  assert.strictEqual(song.title, '');
  assert.deepStrictEqual(said(song), ['verse: Thro’ the trees, / The nodding trees, and all the drowsy trees.']);
});

console.log(`\n${pass} passed`);
