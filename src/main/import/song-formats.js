// One song file → { format, songs: [{ title, author, copyright, sections, arrangement }] }.
//   OpenLyrics, OpenSong, ProPresenter 5/6 (XML) · SongSelect .usr and text · ChordPro, OnSong
//   and plain text · Word .docx, .rtf · PowerPoint .pptx (its words, one song per title slide).
// Pure (bytes in, no DB). XML is read with regexes, as in db/bible-import.js: there is no XML
// dependency. benchmarks/parsers/files.mjs writes a real file of every kind and checks it.
import { parseLyrics, parseHeaderLine } from '../../shared/lyrics-parse.js';
import { readDocxText, decodeXmlEntities as decode } from './sermon-import.js';
import { openZip } from './zip.js';
import { rtfToRich } from './rtf.js';

const SLIDE_BREAK = '⁂'; // keep equal to utils/sectionLabels.js

// ── Reading text ──────────────────────────────────────────────────────────────

// Old Windows programs save Windows-1252, and Notepad's "Unicode" is UTF-16.
function readText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  if (buf.length > 3 && !buf[1] && !buf[3] && buf[0]) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

const tag = (xml, name) => decode((new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(xml)?.[1] || '').replace(/<[^>]+>/g, '')).trim();
const attr = (s, name) => { const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(s || ''); return m ? decode(m[1] ?? m[2]).trim() : ''; };
const credit = (copyright, ccli) => [copyright, ccli && `CCLI ${ccli}`].filter(Boolean).join(' · ') || null;
const tidy = (t) => t.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();

// Named sections + the order the file says they are sung in → positions. Names we don't
// have are skipped; natural order is null.
function arrange(names, order) {
  const at = order.map((n) => names.indexOf(n)).filter((i) => i >= 0);
  return at.length && at.some((v, i) => v !== i) ? at : null;
}
const LETTER = { v: 'verse', c: 'chorus', p: 'pre-chorus', b: 'bridge', r: 'refrain', i: 'intro', e: 'outro', o: 'outro', t: 'tag' };
const letterType = (name) => LETTER[String(name)[0]?.toLowerCase()] || 'verse';
const labelType = (label) => parseHeaderLine(label || '')?.type || null;

// ── XML ───────────────────────────────────────────────────────────────────────

function openLyrics(raw) {
  const props = /<properties\b[\s\S]*?<\/properties>/i.exec(raw)?.[0] || '';
  const lyrics = /<lyrics\b[\s\S]*?<\/lyrics>/i.exec(raw)?.[0] || raw;
  const authors = [...props.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)].map((m) => decode(m[1].replace(/<[^>]+>/g, '')).trim()).filter(Boolean);
  const plain = (x) => tidy(decode(x.replace(/\s*\n\s*/g, ' ').replace(/<comment\b[\s\S]*?<\/comment>/gi, '').replace(/<br\s*\/?>|<\/line>/gi, '\n').replace(/<[^>]+>/g, '')));
  const names = [], sections = [];
  for (const [, a, xml] of lyrics.matchAll(/<verse\b([^>]*)>([\s\S]*?)<\/verse>/gi)) {
    const name = (attr(a, 'name') || `v${sections.length + 1}`).toLowerCase();
    if (names.includes(name)) continue; // the same verse in another language
    const parts = [...xml.matchAll(/<lines\b[^>]*>([\s\S]*?)<\/lines>/gi)].map((m) => plain(m[1])).filter(Boolean);
    const content = parts.length ? parts.join('\n') : plain(xml);
    if (content) { names.push(name); sections.push({ type: letterType(name), content }); }
  }
  return { title: tag(props, 'title'), author: authors.join(', ') || null, copyright: credit(tag(props, 'copyright'), tag(props, 'ccliNo')),
    sections, arrangement: arrange(names, tag(props, 'verseOrder').toLowerCase().split(/\s+/)) };
}

// Lines start with "." for chords, ";" for a note, or " " for words. "[V1]" opens a section;
// inside a bare "[V]", "1words" / "2words" are verses 1 and 2 line by line.
function openSong(raw) {
  const names = [], sections = [];
  let name = 'V1';
  const add = (n, line) => {
    let i = names.indexOf(n);
    if (i < 0) { i = names.push(n) - 1; sections.push({ type: letterType(n), content: '' }); }
    sections[i].content += `${line}\n`;
  };
  for (const line of decode(/<lyrics\b[^>]*>([\s\S]*?)<\/lyrics>/i.exec(raw)[1]).split(/\r\n?|\n/)) {
    const h = /^\s*\[([^\]]+)\]/.exec(line);
    if (h) { name = h[1].trim().toUpperCase(); continue; }
    if (/^[.;]/.test(line) || !line.trim()) continue;
    const n = /^(\d)(?=\D)/.exec(line);
    const text = line.slice(n ? 1 : 0).replace(/_+/g, '').replace(/^\s*(\|\||---)\s*$/, SLIDE_BREAK).replace(/\s*\|\|?\s*/g, '\n');
    add(n && !/\d$/.test(name) ? name + n[1] : name, text);
  }
  return { title: tag(raw, 'title'), author: tag(raw, 'author') || null, copyright: credit(tag(raw, 'copyright'), tag(raw, 'ccli')),
    sections: sections.map((s) => ({ ...s, content: tidy(s.content) })), arrangement: arrange(names, tag(raw, 'presentation').toUpperCase().split(/\s+/)) };
}

// A group ("Verse 1") holds slides, and each slide's words are base64 RTF.
function proPresenter(raw) {
  const root = /<RVPresentationDocument\b[^>]*>/i.exec(raw)[0];
  const slideText = (xml) => tidy([...xml.matchAll(/RTFData(?:"\s*>|=")([^<"]+)/g)]
    .map((m) => rtfToRich(Buffer.from(m[1], 'base64').toString('latin1')).text.trim()).filter(Boolean).join('\n'));
  const groups = [...raw.matchAll(/<RVSlideGrouping\b([^>]*)>([\s\S]*?)<\/RVSlideGrouping>/gi)].map(([, a, xml]) => ({
    type: labelType(attr(a, 'name')), id: attr(a, 'uuid'),
    slides: xml.split(/<RVDisplaySlide\b/i).slice(1).map(slideText).filter(Boolean),
  })).filter((g) => g.slides.length);
  const about = { title: attr(root, 'CCLISongTitle'), author: attr(root, 'CCLIAuthor') || attr(root, 'CCLIArtistCredits') || null,
    copyright: credit([attr(root, 'CCLICopyrightYear') || attr(root, 'CCLICopyrightInfo'), attr(root, 'CCLIPublisher')].filter(Boolean).join(' '), attr(root, 'CCLISongNumber') || attr(root, 'CCLILicenseNumber')) };
  if (!groups.some((g) => g.type)) return { ...about, ...pick(parseLyrics(groups.flatMap((g) => g.slides).join('\n\n'))) };
  const order = [...(/<RVSongArrangement\b[\s\S]*?<\/RVSongArrangement>/i.exec(raw)?.[0] || '').matchAll(/<NSString\b[^>]*>([^<]+)</g)].map((m) => m[1].trim());
  return { ...about, sections: groups.map((g) => ({ type: g.type || 'verse', content: g.slides.join(`\n${SLIDE_BREAK}\n`) })), arrangement: arrange(groups.map((g) => g.id), order) };
}

// ── Text ──────────────────────────────────────────────────────────────────────

const pick = ({ sections, arrangement }) => ({ sections, arrangement });

// "Title / Writer / Key: G" on top of a labelled song. Nothing sung sits above "Verse 1", so
// only that shape counts; a lone title line is parseLyrics' own detectTitle.
const NAME_RE = /^[A-ZÀ-Þ][\p{L}.'’-]*(?:\s+(?:[A-ZÀ-Þ][\p{L}.'’-]*|de|van|von|and|&)|\s*[,|/&]\s*[A-ZÀ-Þ][\p{L}.'’-]*){1,12}$/u;
function takeHead(lines) {
  const top = lines.findIndex((l) => l.trim());
  let end = top;
  while (end < lines.length && lines[end].trim() && !parseHeaderLine(lines[end])) end++;
  const h = parseHeaderLine(lines.slice(end).find((l) => l.trim()) || '');
  const head = lines.slice(top, end);
  if (head.length < 2 || !h || !['verse', 'intro'].includes(h.type) || (h.num ?? 1) !== 1) return { lines };
  const named = NAME_RE.test(head[1].trim());
  if (!head.slice(named ? 2 : 1).every((l) => /^[A-Za-z #]{2,20}:\s*\S/.test(l))) return { lines };
  return { title: head[0].trim(), author: named ? head[1].trim() : null, lines: [...head.filter((l) => /^(?:ccli|copyright|author|artist)/i.test(l)), ...lines.slice(end)] };
}

function lyricText(raw, fallbackTitle) {
  const head = takeHead(raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/^#{1,6}\s+/, ''))); // a Word heading
  const p = parseLyrics(head.lines.join('\n'), { detectTitle: !head.title });
  return { title: head.title || p.title || fallbackTitle, author: head.author || p.author, copyright: p.copyright, ...pick(p) };
}

const CHORDPRO_RE = /^\s*\{\s*[a-z_]+\s*(?::[^}]*)?\}/im;
const ENV = { v: 'Verse', c: 'Chorus', b: 'Bridge', verse: 'Verse', chorus: 'Chorus', bridge: 'Bridge' };
function chordPro(raw, fallbackTitle) {
  const meta = {}, out = [];
  let skip = false, outside = false; // outside: past an {end_of_…}, where bare stanzas are verses
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const d = /^\s*\{\s*([a-z_]+)(?:-[a-z]+)?\s*(?:[:\s]\s*([\s\S]*?))?\s*\}\s*$/i.exec(line);
    if (d) {
      let key = d[1].toLowerCase(), val = d[2] || '';
      if (key === 'meta') [, key, val] = /^(\S+)\s*(.*)$/.exec(val) || [];
      const open = /^(?:start_of_(\w+)|so(\w))$/.exec(key), shut = /^(?:end_of_\w+|eo\w)$/.test(key);
      const env = open && ENV[open[1] || open[2]];
      if (open) {
        skip = /^(?:tab|t|grid|g|abc|ly|svg|textblock)$/.test(open[1] || open[2]);
        outside = false;
        if (!skip) out.push('', parseHeaderLine(val) ? val : env || 'Verse');
      } else if (shut) { outside = !skip; skip = false; out.push(''); }
      else if (key === 'chorus') out.push('', 'Chorus', '');
      else if (/^(?:c|ci|cb|comment\w*|highlight)$/.test(key)) { if (parseHeaderLine(val)) { out.push('', val); outside = false; } }
      else if (val) meta[key] ||= val;
      continue;
    }
    if (skip || /^#/.test(line)) continue;
    // [Verse 1] alone on a line is a label; every other bracket is a chord or a cue.
    const label = parseHeaderLine(line);
    if (label) outside = false;
    if (outside && line.trim() && !out.at(-1)?.trim()) out.push('Verse');
    out.push(label ? line : line.replace(/\[[^\]]*\]/g, ''));
  }
  const p = lyricText(out.join('\n'), fallbackTitle);
  return { ...p, title: meta.title || meta.t || p.title, copyright: credit(meta.copyright, meta.ccli || meta.ccli_no) || p.copyright,
    author: meta.artist || meta.composer || meta.lyricist || meta.author || meta.subtitle || meta.st || p.author };
}

function songSelect(raw) {
  const v = Object.fromEntries([...raw.matchAll(/^([A-Za-z]+)=(.*?)\r?$/gm)].map((m) => [m[1].toLowerCase(), m[2]]));
  const fields = (v.fields || '').split('/t');
  const sections = (v.words || '').split('/t').map((w, i) => ({ type: labelType(fields[i]?.replace(/^vers\b/i, 'Verse')) || 'verse', content: tidy(w.replace(/\/n/g, '\n')) }));
  return { title: v.title, author: v.author?.split(/\s*\|\s*/).filter(Boolean).join(', ') || null,
    copyright: credit([v.copyright, v.admin].filter(Boolean).join(' · '), /^\[S A?(\d+)\]/m.exec(raw)?.[1]), sections, arrangement: null };
}

// ── PowerPoint ────────────────────────────────────────────────────────────────

const para = (xml) => tidy(decode([...xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)]
  .map((m) => (m[1].replace(/<a:fld\b[\s\S]*?<\/a:fld>/g, '').match(/<a:br\b|<a:t>[^<]*/g) || []).map((t) => (t.startsWith('<a:t>') ? t.slice(5) : '\n')).join('')).join('\n')));

// Slides in show order → [{ title, body, cover }]. A cover is a title slide: a title (and
// maybe a writer) with no words under it.
function pptxSlides(buf) {
  const zip = openZip(buf);
  const rels = Object.fromEntries([...(zip.read('ppt/_rels/presentation.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)].map(([r]) => [attr(r, 'Id'), attr(r, 'Target')]));
  return [...(zip.read('ppt/presentation.xml') || '').matchAll(/<p:sldId\b[^>]*>/g)].map(([s]) => {
    const xml = zip.read(`ppt/${(rels[attr(s, 'r:id')] || '').replace(/^\/?(?:ppt\/)?/, '')}`) || '';
    if (/<p:sld\b[^>]*\bshow="0"/.test(xml)) return null; // hidden slide
    const out = { title: '', sub: '', body: [] };
    for (const [sp] of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
      const type = attr(/<p:ph\b[^>]*>/.exec(sp)?.[0], 'type'), text = para(sp);
      if (!text || /^(?:ftr|sldNum|dt|hdr)$/.test(type)) continue;
      if (/title$/i.test(type) && type !== 'subTitle') out.title = text; else if (type === 'subTitle') out.sub = text; else out.body.push(text);
    }
    return { ...out, body: out.body.join('\n') };
  }).filter((s) => s && (s.title || s.sub || s.body));
}

function powerPoint(buf, fallbackTitle) {
  const slides = pptxSlides(buf);
  const cover = (s) => !s.body && s.title && !labelType(s.title) && s.title.split('\n').length <= 2;
  // Words typed into the title boxes: only a first slide with a single line can be the title.
  const covers = slides.some((s) => s.body) ? slides.filter(cover) : slides.filter((s, i) => !i && cover(s) && !s.title.includes('\n') && slides[1]?.title.includes('\n'));
  const songs = [];
  for (const s of slides) {
    if (covers.includes(s)) { songs.push({ title: s.title.replace(/\s*\n\s*/g, ' '), author: s.sub.split('\n')[0] || null, text: [] }); continue; }
    if (!songs.length) songs.push({ title: '', author: null, text: [] });
    const song = songs.at(-1);
    // The song's name on every slide is a caption, not words.
    const label = labelType(s.title), caption = !label && s.title && s.body;
    if (caption) song.title ||= s.title.replace(/\s*\n\s*/g, ' ');
    const same = label && song.last === s.title.toLowerCase();
    song.text.push([label ? (same ? SLIDE_BREAK : s.title) : caption ? '' : s.title, s.body || (label ? '' : s.sub)].filter(Boolean).join('\n'));
    if (label) song.last = s.title.toLowerCase(); else song.last = null;
  }
  return songs.filter((s) => s.text.length).map((s) => {
    const p = parseLyrics(s.text.join('\n\n').replace(new RegExp(`\\n\\n${SLIDE_BREAK}`, 'g'), `\n${SLIDE_BREAK}`), { detectTitle: !s.title });
    return { title: s.title || p.title, author: s.author || p.author, copyright: p.copyright, ...pick(p) };
  });
}

// ── Which format ──────────────────────────────────────────────────────────────

export function parseSongFile(buf, ext, fallbackTitle) {
  const magic = buf.toString('latin1', 0, 8);
  let format, songs;
  if (magic.startsWith('PK\x03\x04')) {
    if (ext === '.pptx' || ext === '.ppsx') { format = 'PowerPoint'; songs = powerPoint(buf, fallbackTitle); }
    else if (ext === '.docx') { format = 'Word'; songs = [lyricText(readDocxText(buf), fallbackTitle)]; }
    else throw new Error('Cue can’t read this kind of file.');
  } else if (magic.startsWith('\xd0\xcf\x11\xe0')) throw new Error(`Old Office file. Save it as ${/^\.pp/.test(ext) ? '.pptx' : '.docx'} first.`);
  else if (magic.startsWith('%PDF')) throw new Error('Use Import Sheet Music for a PDF.');
  else if (magic.startsWith('{\\rtf')) { format = 'Rich text'; songs = [lyricText(rtfToRich(buf.toString('latin1')).text, fallbackTitle)]; }
  else {
    const raw = readText(buf);
    if (raw.includes('\0') || (ext === '.pro' && raw.includes('{\\rtf'))) throw new Error(ext === '.pro' ? 'ProPresenter 7 file. Copy its words into Paste song list instead.' : 'Cue can’t read this kind of file.');
    const head = raw.slice(0, 3000);
    if (/<RVPresentationDocument\b/i.test(head)) { format = 'ProPresenter'; songs = [proPresenter(raw)]; }
    else if (/^\s*<\?xml|^\s*<song\b/i.test(head) || ext === '.xml') {
      if (/<verse\b/i.test(raw)) { format = 'OpenLyrics'; songs = [openLyrics(raw)]; }
      else if (/<lyrics\b/i.test(raw)) { format = 'OpenSong'; songs = [openSong(raw)]; }
      else throw new Error('No song in this XML file.');
    } else if (/^\s*\[File\]/i.test(head) && /^Words=/im.test(raw)) { format = 'SongSelect'; songs = [songSelect(raw)]; }
    else if (CHORDPRO_RE.test(raw) || /\[[A-G][#b]?(?:maj|min|sus|dim|aug|add|m|M)?\d*(?:\/[A-G][#b]?)?\]\S/.test(raw)) { format = 'ChordPro'; songs = [chordPro(raw, fallbackTitle)]; }
    else { format = 'Text'; songs = [lyricText(raw, fallbackTitle)]; }
  }
  songs = songs.map((s) => ({ ...s, title: s.title || fallbackTitle, sections: s.sections.filter((x) => x.content) })).filter((s) => s.sections.length);
  if (!songs.length) throw new Error('No words found in this file.');
  return { format, songs };
}
