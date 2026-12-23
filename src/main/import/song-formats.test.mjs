// node --experimental-detect-module src/main/import/song-formats.test.mjs
// The odd shapes. benchmarks/parsers/files.mjs covers a whole file of every kind.
import assert from 'node:assert/strict';
import { parseSongFile } from './song-formats.js';

const read = (text, ext = '.txt', name = 'file name') => parseSongFile(Buffer.isBuffer(text) ? text : Buffer.from(text), ext, name).songs[0];
const flat = (s) => s.sections.map((x) => `${x.type}: ${x.content.replace(/\n/g, ' / ')}`);
let n = 0; const eq = (what, got, want) => { assert.deepEqual(got, want, what); n++; };

const cho = read('{title: Grace}\n\n[G]Amazing [C]grace\nHow sweet\n\n{soc}\nMy [F#m7b5]chains\n{eoc}\n\nTwas grace\nThat taught\n\n{chorus}\n\nThe Lord\nHas promised\n{sot}\ne|--3--|\n{eot}\n', '.cho');
eq('ChordPro: bare stanzas after a chorus block are verses', flat(cho), ['verse: Amazing grace / How sweet', 'chorus: My chains', 'verse: Twas grace / That taught', 'verse: The Lord / Has promised']);
eq('ChordPro: {chorus} sings it again', cho.arrangement, [0, 1, 2, 1, 3]);
eq('OpenSong: verses written line by line', flat(read('<song><title>D</title><lyrics>[V]\n.G   C\n1Amazing grace\n2Twas grace\n1How sweet\n2My heart\n[C]\n My chains || are gone\n</lyrics></song>', '')), ['verse: Amazing grace / How sweet', 'verse: Twas grace / My heart', 'chorus: My chains / are gone']);
const on = read('My Song\nJohn Newton\nKey: G\nTime: 3/4\n\nVerse 1:\n[G]one two\n\nChorus:\nla la\n', '.onsong');
eq('OnSong: title, writer and key stay out of the words', [on.title, on.author, ...flat(on)], ['My Song', 'John Newton', 'verse: one two', 'chorus: la la']);
eq('a first line that is also the file name is still sung', flat(read('Holy, holy, holy\nLord God Almighty\n\nEarly in the morning\nOur song shall rise', '.txt', 'Holy Holy Holy'))[0], 'verse: Holy, holy, holy / Lord God Almighty');
eq('two sung lines above the chorus are not a title and writer', flat(read('Come Thou Fount\nLord God Almighty\n\nChorus\nla la'))[0], 'verse: Come Thou Fount / Lord God Almighty');
eq('TextEdit line breaks and Word quotes in RTF', flat(read('{\\rtf1\\ansi one\\\ndon\\rquote t two\\\n\\\nthree\\\nfour}', '.rtf')), ['verse: one / don’t two', 'verse: three / four']);
eq('Windows quotes', flat(read(Buffer.from('one\ndon\x92t two', 'latin1'))), ['verse: one / don’t two']);
const pp = (g) => `<RVPresentationDocument CCLISongTitle="T">${g}</RVPresentationDocument>`, sl = (t) => `<RVDisplaySlide><RVTextElement RTFData="${Buffer.from(`{\\rtf1 ${t}}`).toString('base64')}"/></RVDisplaySlide>`;
const p6 = read(pp(`<RVSlideGrouping name="Group" uuid="a">${sl('one\\par two')}${sl('la la\\par la')}${sl('three')}${sl('la la\\par la')}</RVSlideGrouping>`), '.pro5');
eq('ProPresenter with no labels: a slide sung twice is the chorus', [flat(p6), p6.arrangement], [['verse: one / two', 'chorus: la la / la', 'verse: three'], [0, 1, 2, 1]]);
for (const [what, buf, ext] of [['ProPresenter 7', '\x0a\x05{\\rtf1 hi}', '.pro'], ['a picture', '\x89PNG\r\n\x1a\n\0\0\0', '.txt'], ['old Word', '\xd0\xcf\x11\xe0\xa1\xb1', '.doc'], ['a PDF', '%PDF-1.7', '.pdf'], ['an empty file', '', '.txt'], ['another XML', '<?xml version="1.0"?><note/>', '.xml']]) {
  assert.throws(() => parseSongFile(Buffer.from(buf, 'latin1'), ext, 'f'), undefined, what); n++;
}
console.log(`song-formats: ${n} passed`);
