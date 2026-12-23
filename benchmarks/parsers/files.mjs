// Song FILES of every kind → one song each, with its words, section kinds and play order.
//   node --experimental-detect-module benchmarks/parsers/files.mjs [format]
// Writes real files (zip, SQLite, UTF-16 …) from 40 public-domain hymns and reads them with
// the importer the app uses. Right = title, words, kinds and sung order all correct.
import { registerHooks } from 'module';
import fs from 'fs'; import os from 'os'; import path from 'path'; import zlib from 'zlib';
import { DatabaseSync } from 'node:sqlite';
globalThis.__Sqlite = DatabaseSync;
registerHooks({
  resolve(s, c, n) { return s === 'better-sqlite3' ? { url: 'stub:sqlite', shortCircuit: true } : n(s, c); },
  load(u, c, n) { return u === 'stub:sqlite' ? { format: 'module', shortCircuit: true, source: 'export default class{constructor(p){this.d=new globalThis.__Sqlite(p,{readOnly:true})}prepare(q){return this.d.prepare(q)}close(){this.d.close()}}' } : n(u, c); },
});
const { parseSongFiles } = await import('../../src/main/import/songs-import.js');

const items = JSON.parse(fs.readFileSync(new URL('../../resources/ghs/ghs-hymnal.json', import.meta.url))).items;
const LABEL = /^\s*(verse|chorus|chrous|refrain|bridge)\s*(\d*)\s*:?\s*$/i;
const songs = items.map((h) => {
  const secs = []; for (const l of h.lyrics.split(/\r?\n/)) { const m = LABEL.exec(l); if (m) secs.push({ type: m[1].toLowerCase().replace('chrous', 'chorus'), lines: [] }); else if (l.trim() && secs.length) secs[secs.length - 1].lines.push(l.trim()); }
  let v = 0; for (const s of secs) s.n = s.type === 'verse' ? ++v : null;
  return { title: h.name.trim(), author: 'Frances Crosby', secs };
}).filter((s) => s.secs.length >= 3 && s.secs.every((x) => x.lines.length > 1) && s.secs.filter((x) => x.type === 'chorus').length === 1 && s.secs.every((x) => ['verse', 'chorus'].includes(x.type))).filter((_, i) => i % 3 === 0).slice(0, 40);

const cap = (t) => t[0].toUpperCase() + t.slice(1);
const name = (x) => (x.n ? `${cap(x.type)} ${x.n}` : cap(x.type));
const code = (x, up) => { const c = x.type[0] + (x.n || (up ? '' : 1)); return up ? c.toUpperCase() : c; };
const xml = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const body = (x) => x.lines.join('\n');
// Verse, chorus, verse, chorus: what a file that states its order says.
const sung = (s) => { const c = s.secs.find((x) => x.type === 'chorus'); return s.secs.filter((x) => x.type === 'verse').flatMap((v) => [v, c]); };
const chord = (l) => l.replace(/^(\S+) /, '[G]$1 [C/E]').replace(/ (\S+)$/, ' [F#m7b5]$1');
const over = (l) => `G${' '.repeat(Math.max(2, l.length - 6))}C/E\n${l}`;
const labelled = (s, f = (l) => l) => s.secs.map((x) => `${name(x)}\n${x.lines.map(f).join('\n')}`).join('\n\n');
const rtf = (t, extra = '') => `{\\rtf1\\ansi\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red255\\green255\\blue255;}\\f0\\fs60\\cf1${extra} ${t.replace(/[\\{}]/g, '\\$&').replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0)}?`).split('\n').join('\\par\n')}}`;
function zip(files) {
  const parts = [], dir = []; let off = 0;
  for (const [n, t] of Object.entries(files)) {
    const nb = Buffer.from(n), raw = Buffer.from(t), d = zlib.deflateRawSync(raw), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4); h.writeUInt32LE(zlib.crc32(raw), 10); h.writeUInt32LE(d.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(nb.length, 22);
    parts.push(Buffer.from('PK\x03\x04'), h, nb, d);
    const c = Buffer.alloc(16); c.writeUInt32LE(off, 12);
    dir.push(Buffer.from('PK\x01\x02\x14\x00'), h.subarray(0, 24), Buffer.alloc(2), c.subarray(2), nb); off += 30 + nb.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(18), n = Object.keys(files).length;
  e.writeUInt16LE(n, 4); e.writeUInt16LE(n, 6); e.writeUInt32LE(cd.length, 8); e.writeUInt32LE(off, 12);
  return Buffer.concat([...parts, cd, Buffer.from('PK\x05\x06'), e]);
}
const wp = (t, bold) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${xml(t)}</w:t></w:r></w:p>`;
const docx = (ps) => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${ps.join('')}</w:body></w:document>` });
const shape = (t, type) => `<p:sp><p:nvSpPr><p:nvPr>${type ? `<p:ph type="${type}"/>` : ''}</p:nvPr></p:nvSpPr><p:txBody>${t.split('\n').map((l) => `<a:p><a:r><a:rPr lang="en-GB"/><a:t>${xml(l)}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
// Slides are stored out of file-name order, as PowerPoint does after a drag.
function pptx(slides) {
  const f = { '[Content_Types].xml': '<Types/>' }, n = slides.length, id = (i) => n - i;
  slides.forEach((s, i) => { f[`ppt/slides/slide${id(i)}.xml`] = `<?xml version="1.0"?><p:sld><p:cSld><p:spTree>${s.join('')}</p:spTree></p:cSld></p:sld>`; });
  f['ppt/presentation.xml'] = `<p:presentation><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst></p:presentation>`;
  f['ppt/_rels/presentation.xml.rels'] = `<Relationships>${slides.map((_, i) => `<Relationship Id="rId${i + 10}" Type="x/slide" Target="slides/slide${id(i)}.xml"/>`).join('')}</Relationships>`;
  return zip(f);
}
const foot = (s) => shape(`CCLI Licence 123456 · ${s.title}`, 'ftr') + shape('3', 'sldNum');
const pro6 = (s) => `<?xml version="1.0" encoding="utf-8"?><RVPresentationDocument CCLISongTitle="${xml(s.title).replace(/"/g, '&quot;')}" CCLIAuthor="${s.author}" CCLIPublisher="X Music" CCLICopyrightYear="1880" CCLISongNumber="22025"><array rvXMLIvarName="groups">${s.secs.map((x) => `<RVSlideGrouping name="${name(x)}" uuid="U${code(x)}" color="0 0 0 1"><array rvXMLIvarName="slides">${[x.lines.slice(0, 2), x.lines.slice(2)].filter((p) => p.length).map((p) => `<RVDisplaySlide><array rvXMLIvarName="displayElements"><RVTextElement displayName="Default"><NSString rvXMLIvarName="PlainText">${Buffer.from(p.join('\n')).toString('base64')}</NSString><NSString rvXMLIvarName="RTFData">${Buffer.from(rtf(p.join('\n'))).toString('base64')}</NSString></RVTextElement></array></RVDisplaySlide>`).join('')}</array></RVSlideGrouping>`).join('')}</array><array rvXMLIvarName="arrangements"><RVSongArrangement name="A" uuid="A1"><array rvXMLIvarName="groupIDs">${sung(s).map((x) => `<NSString>U${code(x)}</NSString>`).join('')}</array></RVSongArrangement></array></RVPresentationDocument>`;

const O = true; // the file states verse, chorus, verse, chorus
const F = {
  'OpenLyrics': ['xml', O, (s) => `<?xml version="1.0" encoding="UTF-8"?>\n<song xmlns="http://openlyrics.info/namespace/2009/song" version="0.9"><properties><titles><title>${xml(s.title)}</title></titles><authors><author type="words">${s.author}</author></authors><verseOrder>${sung(s).map((x) => code(x)).join(' ')}</verseOrder></properties><lyrics>${s.secs.map((x) => `<verse name="${code(x)}"><lines>${x.lines.map((l) => xml(l).replace(' ', ' <chord name="D7"/>')).join('<br/>')}</lines></verse>`).join('')}</lyrics></song>`],
  'OpenLyrics, single quotes, split lines, translation': ['xml', O, (s) => `<?xml version='1.0' encoding='UTF-8'?>\n<song xmlns='http://openlyrics.info/namespace/2009/song'><properties><titles><title lang='en'>${xml(s.title)}</title><title lang='de'>Andere</title></titles><authors><author>${s.author}</author></authors><verseOrder>${sung(s).map((x) => code(x)).join(' ')}</verseOrder></properties><lyrics>${s.secs.map((x) => `<verse name='${code(x)}' lang='en'>\n  <lines>\n    ${x.lines.slice(0, 2).map(xml).join('<br/>\n    ')}\n  </lines>\n  <lines>${x.lines.slice(2).map(xml).join('<br/>')}</lines></verse><verse name='${code(x)}' lang='de'><lines>Andere Sprache<br/>hier</lines></verse>`).join('')}</lyrics></song>`],
  'OpenSong': ['', O, (s) => `<?xml version="1.0" encoding="UTF-8"?>\n<song>\n  <title>${xml(s.title)}</title>\n  <author>${s.author}</author>\n  <presentation>${sung(s).map((x) => code(x, 1)).join(' ')}</presentation>\n  <lyrics>${s.secs.map((x) => `[${code(x, 1)}]\n${x.lines.map((l) => `.G    C\n ${xml(l).replace(/ /, ' _ ')}`).join('\n')}\n;a note`).join('\n\n')}</lyrics></song>`],
  'SongSelect .usr': ['usr', false, (s) => `[File]\r\nType=SongSelect Import File\r\nVersion=3.0\r\n[S A22025]\r\nTitle=${s.title}\r\nAuthor=${s.author} | John Newton\r\nCopyright=1880 X Music\r\nAdmin=\r\nThemes=Praise/tJoy\r\nKeys=G\r\nFields=${s.secs.map(name).join('/t')}\r\nWords=${s.secs.map((x) => x.lines.join('/n')).join('/t')}\r\n`],
  'SongSelect text': ['txt', false, (s) => `${s.title}\r\n\r\n${labelled(s).replace(/\n/g, '\r\n')}\r\n\r\n${s.author} | John Newton\r\nCCLI Song # 22025\r\n© 1880 X Music\r\nFor use solely with the SongSelect® Terms of Use. All rights reserved. www.ccli.com\r\nCCLI License # 123456\r\n`],
  'ChordPro, chorus blocks': ['cho', false, (s) => `# made by hand\n{title: ${s.title}}\n{artist: ${s.author}}\n{key: G}\n${s.secs.map((x) => (x.type === 'chorus' ? `{soc}\n${x.lines.map(chord).join('\n')}\n{eoc}` : `{start_of_verse: ${name(x)}}\n${x.lines.map(chord).join('\n')}\n{end_of_verse}`)).join('\n\n')}`],
  'ChordPro, comments as labels, {chorus}': ['pro', O, (s) => { let c = 0; return `{t:${s.title}}\n{st:${s.author}}\n${sung(s).map((x) => (x.type === 'chorus' ? (c++ ? '{chorus}' : `{c: Chorus}\n${x.lines.map(chord).join('\n')}`) : `{comment: ${name(x)}}\n${x.lines.map(chord).join('\n')}`)).join('\n\n')}\n{start_of_tab}\ne|--3--|\nB|--0--|\n{end_of_tab}\n`; }],
  'OnSong': ['onsong', false, (s) => `${s.title}\n${s.author}\nKey: G\nTempo: 72\nTime: 3/4\nCCLI: 22025\n\n${s.secs.map((x) => `${name(x)}:\n${x.lines.map(chord).join('\n')}`).join('\n\n')}`],
  'Chords above the words': ['txt', false, (s) => `${s.title}\n${s.author}\n\n${labelled(s, over)}`],
  'Text, Windows characters': ['txt', false, (s) => Buffer.from(`${s.title.replace(/'/g, '\u2019')}\r\n\r\n${labelled(s).replace(/'/g, '\u2019').replace(/\n/g, '\r\n')}\r\n\r\nChorus: caf\u00e9`.replace(/\r\n\r\nChorus: caf\u00e9$/, '').replace(/\u2019/g, '\x92'), 'latin1')],
  'Text, UTF-16': ['txt', false, (s) => Buffer.from(`\ufeff${s.title}\r\n\r\n${labelled(s).replace(/\n/g, '\r\n')}`, 'utf16le')],
  'Rich text': ['rtf', false, (s) => rtf(`${s.title}\n\n${labelled(s)}`)],
  'Word, bold labels': ['docx', false, (s) => docx([wp(s.title, 1), wp(''), ...s.secs.flatMap((x) => [wp(name(x), 1), ...x.lines.map((l) => wp(l)), wp('')])])],
  'PowerPoint, labels as slide titles': ['pptx', false, (s) => pptx([[shape(s.title, 'ctrTitle'), shape(s.author, 'subTitle')], ...s.secs.map((x) => [foot(s), shape(name(x), 'title'), shape(body(x), 'body')])])],
  'PowerPoint, words only, chorus repeated': ['pptx', O, (s) => pptx([[shape(s.title, 'title')], ...sung(s).map((x) => [shape(body(x)), foot(s)])]), 'kinds'],
  'ProPresenter 6': ['pro6', O, pro6],
};
const plain = (t) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-files-'));
function judge(s, r, ordered, noKinds) {
  if (!r?.ok) return `failed: ${r?.error || 'nothing'}`;
  if (plain(r.title) !== plain(s.title)) return `title "${r.title}"`;
  const got = r.sections.map((x) => plain(x.content.replace(/⁂/g, ''))), want = s.secs.map((x) => plain(body(x)));
  if (/^\[|\{|\\|_|\ufffd/m.test(r.sections.map((x) => x.content).join('\n'))) return 'marks left in the words';
  if (r.sections.some((x, i) => want.includes(got[i]) && x.content.split('\n').filter((l) => l.trim() && !/⁂/.test(l)).length !== s.secs[want.indexOf(got[i])].lines.length)) return 'line breaks';
  const order = (r.arrangement || got.map((_, i) => i)).map((i) => got[i]).join('|');
  const wantOrder = (ordered ? sung(s) : s.secs).map((x) => plain(body(x))).join('|');
  if ([...got].sort().join('|') !== [...want].sort().join('|')) return `words (${got.length} sections, want ${want.length})`;
  if (!noKinds && r.sections.some((x) => s.secs[want.indexOf(plain(x.content.replace(/⁂/g, '')))].type !== x.type)) return `kinds ${r.sections.map((x) => x.type)}`;
  return order === wantOrder ? '' : 'order';
}
let bad = 0;
const report = (n, right, total, why) => { console.log(`${String(right).padStart(3)}/${total}  ${n}`); bad += total - right; for (const [w, c] of [...why].slice(0, 3)) console.log(`         ${c}× ${w}`); };
for (const [n, [ext, ordered, make, noKinds]] of Object.entries(F)) {
  if (process.argv[2] && !n.toLowerCase().includes(process.argv[2].toLowerCase())) continue;
  let right = 0; const why = new Map();
  songs.forEach((s, i) => {
    const f = path.join(dir, `file ${i}${ext ? '.' + ext : ''}`); fs.writeFileSync(f, make(s));
    const w = judge(s, parseSongFiles([f])[0], ordered, noKinds);
    if (w) { why.set(w, (why.get(w) || 0) + 1); if (process.argv[3] === '-v') console.log(s.title, w); } else right++;
  });
  report(n, right, songs.length, why);
}
if (!process.argv[2]) { // EasyWorship: one library, every song
  const a = new DatabaseSync(path.join(dir, 'Songs.db')), b = new DatabaseSync(path.join(dir, 'SongWords.db'));
  a.exec('CREATE TABLE song (title TEXT, author TEXT, copyright TEXT, administrator TEXT)'); b.exec('CREATE TABLE word (song_id INTEGER, words TEXT)');
  songs.forEach((s, i) => { a.prepare('INSERT INTO song (rowid,title,author) VALUES (?,?,?)').run(i + 1, s.title, s.author); b.prepare('INSERT INTO word VALUES (?,?)').run(i + 1, rtf(labelled(s))); });
  a.close(); b.close();
  const rows = parseSongFiles([path.join(dir, 'Songs.db')]), why = new Map(); let right = 0;
  for (const s of songs) { const w = judge(s, rows.find((r) => r.title === s.title), false); if (w) why.set(w, (why.get(w) || 0) + 1); else right++; }
  report('EasyWorship library', right, songs.length, why);
}
fs.rmSync(dir, { recursive: true });
process.exit(bad ? 1 : 0);
