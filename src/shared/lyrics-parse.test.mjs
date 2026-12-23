// Unit tests for the shared lyrics → sections parser. Run with:
//   node --experimental-detect-module src/shared/lyrics-parse.test.mjs
import { parseLyrics, parseHeaderLine, isDirectiveLine, cleanSectionText, singerNamesIn } from './lyrics-parse.js';

let pass = 0, fail = 0;
const ok = (label, cond, extra) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`, extra !== undefined ? JSON.stringify(extra) : ''); } };
const types = (r) => r.sections.map((s) => s.type).join(',');
const allText = (r) => r.sections.map((s) => s.content).join('\n');

// ── Header recognition: annotated / decorated forms ─────────────────────────
const HEADERS = [
  ['Verse 1', 'verse', 1], ['Verse 1:', 'verse', 1], ['VERSE 2', 'verse', 2], ['[Chorus]', 'chorus', null],
  ['Verse 1 — Mary', 'verse', 1], ['Verse 1 - Mary', 'verse', 1], ['Verse 1 – Mary & John', 'verse', 1],
  ['Verse 1: Mary', 'verse', 1], ['Verse 1 (Mary)', 'verse', 1], ['Verse 1 Mary', 'verse', 1],
  ['Mary - Verse 1', 'verse', 1], ['Mary & John: Chorus', 'chorus', null], ['(Mary) Verse 2', 'verse', 2],
  ['*Verse 1*', 'verse', 1], ['**CHORUS**', 'chorus', null], ['_Bridge_', 'bridge', null],
  ['*Verse 1 - Mary*', 'verse', 1], ['--- Chorus ---', 'chorus', null], ['## Verse 2', 'verse', 2],
  ['V1', 'verse', 1], ['V2:', 'verse', 2], ['Vs. 3', 'verse', 3], ['Ch', 'chorus', null], ['C1', 'chorus', 1],
  ['Pre-Chorus', 'pre-chorus', null], ['Pre Chorus 2', 'pre-chorus', 2], ['Prechorus', 'pre-chorus', null],
  ['Chorus x2', 'chorus', null], ['Chorus (x2)', 'chorus', null], ['Chorus 2x', 'chorus', null],
  ['Chorus (Men) x2', 'chorus', null], ['Chorus - All', 'chorus', null], ['Chorus – Unison', 'chorus', null],
  ['Verse One', 'verse', 1], ['1st Verse', 'verse', 1], ['Second Verse', 'verse', 2], ['Verse II', 'verse', 2],
  ['Middle 8', 'bridge', null], ['Bridge', 'bridge', null], ['Bridge:', 'bridge', null], ['Tag', 'tag', null],
  ['Vamp', 'tag', null], ['Ending', 'outro', null], ['Outro', 'outro', null], ['Intro', 'intro', null],
  ['Refrain', 'refrain', null], ['Repeat Chorus', 'chorus', null], ['Back to the chorus', 'chorus', null],
  ['Chorus again', 'chorus', null], ['(Repeat Chorus)', 'chorus', null], ['Verse 1a Solo- Devine', 'verse', 1],
  ['Verse 2 (sung by Mary and the choir)', 'verse', 2], ['Post-Chorus', 'tag', null], ['Channel', 'pre-chorus', null],
  ['Verse 1 - Mary/Esther', 'verse', 1], ['VERSE 1 [ADA]', 'verse', 1],
];
for (const [line, type, num] of HEADERS) {
  const h = parseHeaderLine(line);
  ok(`header: ${line}`, h && h.type === type && (num == null || h.num === num), h);
}

// Misspelt keywords on header-shaped lines.
for (const [line, type] of [['Chrous:', 'chorus'], ['[Vrese 2]', 'verse'], ['Corus 2', 'chorus'], ['Brigde:', 'bridge'], ['Refrian:', 'refrain']]) {
  const h = parseHeaderLine(line);
  ok(`typo header: ${line}`, h && h.type === type, h);
}
for (const line of ['Close to You', 'Verses:', 'Course of life:']) {
  const h = parseHeaderLine(line);
  ok(`typo guard: ${line}`, line === 'Verses:' ? !!h : h === null, h);
}

// ── Lyric lines that must NOT be read as headers ────────────────────────────
const LYRICS = [
  'Bridge over troubled water', 'Verse by verse I read Your word', 'Way maker, miracle worker',
  'C\'mon and praise Him', 'B-I-B-L-E', 'Lift Jesus higher', 'Lift Him up', 'Chorus of angels singing loud',
  'Tag, you\'re it', 'End of the road', 'Amazing grace how sweet the sound', 'C', 'Intro to the King of glory',
  'Time is filled with swift transition', 'Building on the rock',
];
LYRICS.push('Another stanza', 'Holy Chorus of angels', 'Joyful verse');
for (const line of LYRICS) ok(`not a header: ${line}`, parseHeaderLine(line) === null, parseHeaderLine(line));

// Inline header + lyric: the lyric survives as the section's first line.
{
  const h = parseHeaderLine('Chorus: Way maker, miracle worker');
  ok('inline header keeps lyric tail', h && h.type === 'chorus' && /Way maker, miracle worker/.test(h.tail || ''), h);
}

// ── The choir case: names on headers never reach lyrics ─────────────────────
{
  const text = `Verse 1 — Mary
You are here, moving in our midst
I worship You, I worship You

Chorus — All
Way maker, miracle worker
Promise keeper, light in the darkness

Verse 2 — Mary
You are here, touching every heart

Mary - Chorus

Bridge (John & Esther)
Even when I don't see it, You're working`;
  const r = parseLyrics(text);
  ok('choir: types', types(r) === 'verse,chorus,verse,bridge', types(r));
  ok('choir: no singer names in lyrics', !/Mary|John|Esther|— All/.test(allText(r)), allText(r));
  ok('choir: "Mary - Chorus" with no body = repeat of chorus', JSON.stringify(r.arrangement) === '[0,1,2,1,3]', r.arrangement);
  ok('choir: names learned', r.names.includes('mary') && r.names.includes('john'), r.names);
}

// Speaker cue lines + speaker prefixes on lyric lines.
{
  const text = `Verse 1 - Ada
Ada: I lift my hands
All: To the King of kings
Men:
Holy, holy
(Women)
Worthy is the Lamb
Leader: Hallelujah`;
  const r = parseLyrics(text);
  ok('speaker: prefixes stripped', allText(r) === 'I lift my hands\nTo the King of kings\nHoly, holy\nWorthy is the Lamb\nHallelujah', allText(r));
}

// WhatsApp-formatted choir message with bold headers and emphasis.
{
  const text = `*WAY MAKER*

*Verse 1 (Sopranos)*
You are here moving in our midst

*Chorus x2*
_Way maker, miracle worker_`;
  const r = parseLyrics(text, { detectTitle: true });
  ok('whatsapp: title detected', r.title === 'WAY MAKER', r.title);
  ok('whatsapp: types', types(r) === 'verse,chorus', types(r));
  ok('whatsapp: emphasis stripped', r.sections[1]?.content === 'Way maker, miracle worker', r.sections[1]);
}

// Repeat directives with no body + chorus written out twice → arrangement, no dupes.
{
  const text = `Verse 1
Line a

Chorus
Chorus line

Verse 2
Line b

Repeat Chorus

Bridge
Bridge line

Chorus
Chorus line`;
  const r = parseLyrics(text);
  ok('repeat: no duplicated chorus section', r.sections.length === 4, r.sections);
  ok('repeat: arrangement', JSON.stringify(r.arrangement) === '[0,1,2,1,3,1]', r.arrangement);
}

// No repeats → no arrangement (natural order).
{
  const r = parseLyrics('Verse 1\nA\n\nChorus\nB');
  ok('no repeats → arrangement null', r.arrangement === null);
}

// Headerless paste: a block that recurs is the chorus.
{
  const r = parseLyrics('Line one\nLine two\n\nHoly holy\nHoly holy\n\nLine three\nLine four\n\nHoly holy\nHoly holy');
  ok('headerless: recurring block = chorus', types(r) === 'verse,chorus,verse', types(r));
  ok('headerless: arrangement', JSON.stringify(r.arrangement) === '[0,1,2,1]', r.arrangement);
}

// Headerless stays the historic blank-line split.
{
  const r = parseLyrics('Line a\nLine b\n\nLine c\nLine d');
  ok('headerless basic', r.sections.length === 2 && r.sections[1].content === 'Line c\nLine d');
}

// Chords: chord-only lines and inline [G] chords removed.
{
  const r = parseLyrics('Verse 1\nG       D        Em    C\nAmazing [G]grace how [C]sweet the sound\nD/F#  G\nThat saved a wretch');
  ok('chords stripped', allText(r) === 'Amazing grace how sweet the sound\nThat saved a wretch', allText(r));
}

// SongSelect footer → metadata, not lyrics.
{
  const text = `Verse 1
You are here

CCLI Song # 7115744
Osinachi Okoro
© 2016 Integrity Music Europe
For use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com
CCLI License # 123456`;
  const r = parseLyrics(text);
  ok('ccli: lyrics clean', allText(r) === 'You are here', allText(r));
  ok('ccli: copyright', /© 2016 Integrity/.test(r.copyright || '') && /CCLI 7115744/.test(r.copyright || ''), r.copyright);
  ok('ccli: author', r.author === 'Osinachi Okoro', r.author);
}

// Musician metadata lines dropped.
{
  const r = parseLyrics('Key: G\nTempo: 72\nCapo 2\nVerse 1\nTime is filled with swift transition');
  ok('meta lines dropped, lyric kept', allText(r) === 'Time is filled with swift transition', allText(r));
}

// Hymn-style numbered stanzas still work.
{
  const r = parseLyrics('1. Amazing grace how sweet the sound\nThat saved a wretch like me\n\n2. Twas grace that taught\nMy heart to fear');
  ok('hymn numbered stanzas', r.sections.length === 2 && r.sections[0].content.startsWith('Amazing grace'), r.sections);
}

// Title above the first header (paste flows only).
{
  const r = parseLyrics('Goodness of God - Bethel Music\n\nVerse 1\nI love You Lord', { detectTitle: true });
  ok('title + author from top line', r.title === 'Goodness of God' && r.author === 'Bethel Music', [r.title, r.author]);
  ok('title not a verse', r.sections.length === 1 && r.sections[0].content === 'I love You Lord', r.sections);
  const r2 = parseLyrics('Goodness of God\n\nVerse 1\nI love You Lord');
  ok('no detectTitle → leading line kept as verse', r2.sections.length === 2, r2.sections);
}

{
  const r = parseLyrics('Brand New Song - Ada\nVerse 1 — Ada\nWalking through the valley', { detectTitle: true });
  ok('singer on title line is not the author', r.title === 'Brand New Song' && r.author === null, [r.title, r.author]);
}

// Voice part + singer name lines (no section header naming them).
{
  const r = parseLyrics(`Verse 1
Solo - Tammi
The One who made the heavens, made my heart and soul
Before I drew a breath, I was loved and known

Verse 2
Duet - Tammi & Mary
I am His creation, the Maker's masterpiece
Tammi: And all that He designs will be done in me
All - Glory to God`);
  ok('role-name lines dropped', !/Tammi|Mary|Solo|Duet/.test(allText(r)), allText(r));
  ok('lyric with All - kept', /All - Glory to God/.test(allText(r)), allText(r));
  ok('learned names', r.names.includes('tammi') && r.names.includes('mary'), r.names);
}
for (const [l, yes] of [['Solo - Tammi', true], ['Duet – Tammi & Mary', true], ['Lead: John', true], ['Tammi - Solo', true], ['All (Choir)', true],
  ['All - Glory to God', false], ['Lord - You are good', false], ['Jesus - Saviour', false]]) {
  ok(`role+names: ${l}`, !!isDirectiveLine(l) === yes, isDirectiveLine(l));
}

// Library cleanup of stored sections (runs remapped).
{
  const v1 = 'Solo - Tammi\nThe One who made the heavens\nBefore I drew a breath';
  const v2 = 'Duet - Tammi & Mary\nTammi: I am His creation\nAll - Glory to God';
  const names = singerNamesIn([v1, v2]);
  const a = cleanSectionText(v1, [{ start: 13, end: 20, bold: true }], names); // "The One"
  ok('cleanup: line dropped', a && a.content === 'The One who made the heavens\nBefore I drew a breath', a);
  ok('cleanup: run follows its words', a && a.runs[0].start === 0 && a.runs[0].end === 7 && a.content.slice(0, 7) === 'The One', a?.runs);
  const b = cleanSectionText(v2, [], names);
  ok('cleanup: prefix stripped, lyric kept', b && b.content === 'I am His creation\nAll - Glory to God', b);
  ok('cleanup: nothing to do → null', cleanSectionText('Amazing grace\nHow sweet', [], names) === null);
  ok('cleanup: slide break untouched', cleanSectionText('Line\n⁂\nLine 2', [], names) === null);
}

// Over-reach guard: ordinary lyric lines are never singer notes.
for (const l of ['All the people', 'Hold on', 'Hold on, hold on', 'All in all', 'Echo', 'Only You', 'Call upon the Lord',
  'Children of God', 'Again and again', 'Stop', 'Sing it again', 'Everybody praise', 'Together we stand', 'Men and women of God',
  'All of the people', 'Hallelujah', 'Lord:', 'Glory, glory', 'Hold on to me', 'Time after time', 'In the end', 'Break every chain',
  'All for You', 'Again', 'Twice', 'Melody', 'Keys to the kingdom', 'Build', 'Fine', 'Jesus:', 'Everyone']) {
  ok(`lyric kept: ${l}`, !isDirectiveLine(l));
}
// …while real notes are still caught.
for (const l of ['All', 'All:', 'Men:', '(Women)', 'All - Unison', '(echo)', '(x2)', 'x2', 'Leader:', 'Solo - Tammi', 'Choir',
  'Instrumental', '(Men only)', 'Sopranos & Altos', '(sung by Mary and the choir)', 'Mary:', '[All]', 'Repeat', '(again)', 'Men & Women']) {
  ok(`note caught: ${l}`, isDirectiveLine(l, new Set(['mary'])), l);
}

// Directive line detection.
ok('directive: All', isDirectiveLine('All'));
ok('directive: Men & Women:', isDirectiveLine('Men & Women:'));
ok('directive: x2', isDirectiveLine('(x2)'));
ok('directive: Mary: (speaker cue)', isDirectiveLine('Mary:'));
ok('directive: learned name', isDirectiveLine('Mary', new Set(['mary'])));
ok('not directive: lyric', !isDirectiveLine('Men and women of God arise'));
ok('not directive: Hallelujah', !isDirectiveLine('Hallelujah'));

// Subsequence invariant (EasyWorship style recovery): every section's chars appear in order in the source.
{
  const src = 'Verse 1 - Mary\nAda: I [G]lift my hands\n*To the King*\n\nChorus x2\nHoly holy';
  const r = parseLyrics(src);
  const isSubseq = (needle, hay) => { let i = 0; for (const ch of hay) if (ch === needle[i]) i++; return i === needle.length; };
  ok('subsequence invariant', r.sections.every((s) => isSubseq(s.content, src)), r.sections);
}

// ── Lyrics that used to be deleted as labels or singer names ────────────────
{
  const r = parseLyrics('Verse 1\nLift Their Voice To Make His Glory Known, Singing\nLift Up Jesus by faith\nBuild Your Kingdom Here');
  ok('capitalised lyric after "Lift" / "Build" survives', r.sections.length === 1 && r.sections[0].content.split('\n').length === 3, r.sections);
  for (const [l, t] of [['Bridge by Mary', 'bridge'], ['Bridge (Mary)', 'bridge'], ['Bridge led by Mary', 'bridge']]) ok(`still a header: ${l}`, parseHeaderLine(l)?.type === t, parseHeaderLine(l));
}
{
  const r = parseLyrics('Verse 1\nImela, Imela\nOkaka, Onyekeruwa\n\nCall: Imela\nResponse: Eze mo');
  ok('call and response keeps the sung words', /Imela, Imela/.test(allText(r)) && /Eze mo/.test(allText(r)) && !/Call|Response/.test(allText(r)), r.sections);
}
// ── More input styles ───────────────────────────────────────────────────────
{
  const r = parseLyrics('V1\nLine one\n\nC\nSing it out\n\nV2\nMore words\n\nB\nBridge words');
  ok('V1 / C / V2 / B shorthand', types(r) === 'verse,chorus,verse,bridge', types(r));
  ok('a bare C is still a chord without V1-style labels', types(parseLyrics('Verse 1\nLine one\nC\nLine two')) === 'verse');
}
{
  const r = parseLyrics('Way Maker\nV1 C V2 C B C\n\nVerse 1\nYou are here\n\nChorus\nWay maker\n\nVerse 2\nTouching\n\nBridge\nEven when', { detectTitle: true });
  ok('sung-order line becomes the arrangement', JSON.stringify(r.arrangement) === '[0,1,2,1,3,1]' && r.title === 'Way Maker' && !/V1 C/.test(allText(r)), r);
  ok('an order naming a missing section is not applied', parseLyrics('V1 C B\n\nVerse 1\nOne\n\nChorus\nTwo').arrangement === null);
  ok('"Chorus x4" is a header, not an order', types(parseLyrics('Verse 1\nOne\n\nChorus x4\nTwo')) === 'verse,chorus');
}
{
  const r = parseLyrics('## Way Maker\n**Artist:** Sinach\n\n### Verse 1\nYou are here\n\n### Chorus\nWay maker', { detectTitle: true });
  ok('markdown title and artist', r.title === 'Way Maker' && r.author === 'Sinach' && types(r) === 'verse,chorus', r);
}
ok('numbers alone label verses', parseLyrics('1\nLine one\n\n2\nLine two').sections.length === 2);
ok('stanzas without a blank line', types(parseLyrics('1. Amazing grace\nHow sweet\nChorus: My chains are gone\n2. Twas grace\nThat taught')) === 'verse,chorus,verse');
ok('chat and karaoke prefixes', allText(parseLyrics('[12/10/2025, 14:03:22] Mary: Verse 1\n[00:12.30]You are here')) === 'You are here');
ok('site furniture and bullets', allText(parseLyrics('Verse 1\n• You are here\n\nYou might also like\n12Embed')) === 'You are here');
{
  const dbl = 'Line one is here\n\nLine two is here\n\nLine three here\n\nLine four here\n\n\n\nLine five here\n\nLine six is here';
  ok('double-spaced paste keeps its stanzas', parseLyrics(dbl, { detectTitle: true }).sections.length === 2, parseLyrics(dbl, { detectTitle: true }).sections);
  ok('file import never closes up spacing', parseLyrics(dbl).sections.length === 6);
}

// ── Sung words that look like singer names are never dropped ────────────────
for (const [text, line] of [['Verse 1: Jesus, All-Atoning Lamb,\nThine, and only Thine, I am;', 'Jesus, All-Atoning Lamb,'],
  ['Verse 1: Give Me Lord A Double Portion\nLong ago in days of old', 'Give Me Lord A Double Portion'],
  ['Chorus: Redeemed, redeemed,\nRedeemed by the blood of the Lamb', 'Redeemed, redeemed,'],
  ['VERSE 3\nSEE THE MIGHTY HOST ADVANCING,\nSATAN LEADING ON:\nMIGHTY MEN AROUND US FALLING', 'SATAN LEADING ON:']]) ok(`kept: ${line}`, allText(parseLyrics(text)).includes(line), parseLyrics(text).sections);
ok('singers after a label still dropped', allText(parseLyrics('Verse 1: Mary, John & Peter\nLine one here')) === 'Line one here');
ok('all-capitals singer cue still dropped', !allText(parseLyrics('VERSE 1\nSIS ADA:\nLINE ONE HERE\nLINE TWO HERE')).includes('ADA'));

console.log(`lyrics-parse: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
