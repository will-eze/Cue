// Sermon → Slides — turn a sermon document (PDF/.docx/.txt/.md) into a native
// Cue presentation: a title slide, one slide per point (heading + bullet
// sub-points), and scripture references broken out onto their own slides with the
// full verse text pulled from Cue's Bible.
//
// This file is the OFFLINE, rule-based half: text extraction (txt/md/docx) and the
// structure heuristic. Both `buildSermonStructure` and `findScriptureRefs` are pure
// (no DB, no Electron) so they unit-test in plain Node. PDF text is extracted in
// the renderer (pdfjs needs a DOM) and fed straight to buildSermonStructure via the
// generate IPC. The verse-resolve + theme + presentation build lives in
// sermon-build.js.

import fs from 'fs';
import path from 'path';
import { openZip } from './zip.js';
import { scanScriptureRefs } from '../../shared/scripture-ref.js';

// ── Text extraction ───────────────────────────────────────────────────────────

export function decodeXmlEntities(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

export function readDocxText(buf) {
  const xml = openZip(buf).read('word/document.xml');
  if (!xml) throw new Error('No word/document.xml inside the .docx.');
  return docxXmlToText(xml);
}

// WordprocessingML → plain text. Beyond tags-to-newlines this must drop content that is
// in the XML but NOT on the page, or it leaks into slides:
//   • <w:pPr> paragraph properties (their <w:tabs><w:tab/> tab-STOPS would each become a
//     stray tab character), <w:instrText> field codes (HYPERLINK "https://…"),
//     <w:delText> tracked-change deletions,
//   • <mc:Fallback> — Word stores text-box/shape text twice (Choice + Fallback), so the
//     whole box would otherwise be duplicated.
// Soft/non-breaking hyphens are kept readable too.
// Headings are kept as markdown ("## …" for a heading style, "**…**" for a short line that
// is bold throughout): in Word the style is often the only sign that a line is a heading.
function markDocxHeading(p) {
  const style = /<w:pStyle\b[^>]*w:val="(title|heading\s*\d)"/i.exec(p)?.[1];
  const runs = (p.match(/<w:r\b(?!P)[\s\S]*?<\/w:r>/g) || []).filter((r) => /<w:t\b[^>]*>\s*[^<\s]/.test(r));
  const text = runs.join('').replace(/<[^>]+>/g, '').trim();
  if (!text) return p;
  const wrap = (a, b) => p.replace(/^(<w:p\b[^>]*>(?:\s*<w:pPr\b[\s\S]*?<\/w:pPr>)?)([\s\S]*)<\/w:p>$/, `$1${a}$2${b}</w:p>`);
  if (style) return wrap(/title/i.test(style) ? '# ' : '## ', '');
  const bold = (r) => /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/.test(r);
  return text.length <= 70 && !/[.,;]$/.test(text) && runs.every(bold) ? wrap('**', '**') : p;
}
export function docxXmlToText(xml) {
  const text = String(xml)
    .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
    .replace(/<w:p(?:\s[^>]*[^/])?>[\s\S]*?<\/w:p>/g, markDocxHeading)
    .replace(/<w:p(?:\s[^>]*)?\/>/g, '\n')
    .replace(/<w:pPr\b[\s\S]*?<\/w:pPr>/g, '')
    .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<w:delText\b[\s\S]*?<\/w:delText>/g, '')
    .replace(/<w:noBreakHyphen\b[^>]*\/?>/g, '-')
    .replace(/<w:softHyphen\b[^>]*\/?>/g, '')
    .replace(/<w:tab\b[^>]*\/?>/g, '\t')
    .replace(/<w:br\b[^>]*\/?>/g, '\n')
    .replace(/<w:cr\b[^>]*\/?>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(text);
}

// Extract plain text from a sermon file. PDFs are handled in the renderer (pdfjs);
// this covers the formats main can read directly.
export function extractText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.txt' || ext === '.text' || ext === '.md' || ext === '.markdown') {
    return fs.readFileSync(filePath, 'utf8');
  }
  if (ext === '.docx') {
    return readDocxText(fs.readFileSync(filePath));
  }
  if (ext === '.pdf') {
    throw new Error('PDF text is extracted in the renderer; call generate with text.');
  }
  if (ext === '.doc') {
    throw new Error('Legacy .doc isn’t supported — save it as .docx, PDF, or text.');
  }
  throw new Error(`Unsupported file type: ${ext || 'unknown'}`);
}

// ── Scripture reference detection ─────────────────────────────────────────────

// All reference grammar (book spellings, chapter/verse lists, ranges, false-positive
// guards) lives in shared/scripture-ref.js; the helpers below only locate references at the
// ends of strings. No second regex grammar here.

// A scripture reference sitting at the very END of a line (optionally introduced by a
// dash/colon) — used to peel the anchor ref off a main-point heading ("… SINNERS Jude 1:14-15").
// Returns { head, ref } (head = the text before it, separator stripped) or null.
function splitTrailingRef(line) {
  const s = String(line || '').replace(/\s+$/, '');
  const refs = scanScriptureRefs(s);
  for (let i = refs.length - 1; i >= 0; i--) {
    const r = refs[i];
    if (s.slice(r.end).trim() === '') {
      return { head: s.slice(0, r.index).replace(/[\s\-–—:]+$/, ''), ref: r.ref };
    }
  }
  return null;
}

// Find scripture references in `text`, de-duplicated in order of first appearance.
// Returns [{ ref, bookNum, bookName, chapter, vStart, vEnd, endChapter, segments, index }].
// The grammar (cross-chapter ranges, comma lists, "II Timothy", "First John", Jude 5 =
// Jude 1:5, ambiguous short abbreviations needing a verse) is shared/scripture-ref.js.
export function findScriptureRefs(text) {
  const out = [];
  const seen = new Set();
  for (const r of scanScriptureRefs(text || '')) {
    const key = r.ref.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    // vEnd mirrors vStart for a single verse (null for a whole chapter), as before.
    out.push({ ref: r.ref, bookNum: r.bookNum, bookName: r.bookName, chapter: r.chapter,
      vStart: r.vStart, vEnd: r.vEnd, endChapter: r.endChapter, segments: r.segments, index: r.index, end: r.end });
  }
  return out;
}

// ── Structure heuristic ───────────────────────────────────────────────────────

const BULLET_RE = /^\s*(?:[-–—*•·▪◦]|\d{1,2}[.)]|[a-z][.)]|[IVXLC]{1,4}[.)])\s+/i;

function isMarkdownHeading(line) {
  return /^\s{0,3}#{1,6}\s+\S/.test(line);
}

function isBoldOnly(line) {
  const m = /^\s*\*\*(.+?)\*\*\s*:?\s*$/.exec(line) || /^\s*__(.+?)__\s*:?\s*$/.exec(line);
  return m ? m[1].trim() : null;
}

// A "point" heading: a short, title-ish line. Numbered/roman points, a trailing
// colon, or a short Title-Case / ALL-CAPS line. Deliberately conservative so body
// prose isn't mistaken for headings.
function headingText(line) {
  const t = line.trim();
  if (!t) return null;
  if (isMarkdownHeading(line)) return t.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/\s*#*\s*$/, '').trim();
  const bold = isBoldOnly(line);
  if (bold) return bold;
  if (t.length > 70) return null;
  // Numbered / roman / lettered point: "1. The Cross", "II) Grace", "First,".
  const pt = /^(?:(?:point|part|step)\s+)?(?:\d{1,2}|[IVXLC]{1,4}|[A-Z])[.):]\s+(.+)$/i.exec(t);
  if (pt) return t.replace(/\s*[:]\s*$/, '');
  if (/^(first|second|third|fourth|fifth|sixth|seventh|finally|lastly|conclusion|introduction)\b(?:[\s,:.-]|$)/i.test(t)) return t.replace(/[,:.]$/, '');
  // Trailing-colon label (no sentence punctuation inside): "The Promise:".
  if (/:\s*$/.test(t) && !/[.!?]/.test(t.slice(0, -1))) return t.replace(/:\s*$/, '');
  // Short ALL-CAPS line (≥3 letters, not a scripture ref handled elsewhere).
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 3 && t === t.toUpperCase() && t.length <= 50) return t.replace(/[:]\s*$/, '');
  return null;
}

// The heading marks that markdown and markDocxHeading put around a line.
const unmark = (line) => line.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*(\*\*|__)(.+)\1\s*$/, '$2');

const titleText = (line) => unmark(line).trim().replace(/^(?:sermon|title|topic|theme|message)(?:\s+title)?\s*[:–—-]\s*/i, '').replace(/\s*#*$/, '');

// An unmarked heading: a short line with no full stop that opens a run of sentences. In
// Title Case it can follow straight on (PDF text has no blank lines); otherwise it needs a
// blank line above it, or a plain list of phrases would turn into headings.
const MINOR_WORDS = /^(?:a|an|and|as|at|but|by|for|from|in|into|is|nor|of|on|or|our|over|the|to|with|you|your|what|who)$/i;
function plainHeading(lines, i, title) {
  const t = lines[i].trim();
  const ws = t.split(/\s+/);
  if (t.length > 60 || ws.length < 2 || ws.length > 9 || !/^[A-Z“"'‘]/.test(t) || /[.,;:!]$/.test(t) || BULLET_RE.test(t) || findScriptureRefs(t).length) return null;
  const next = lines.slice(i + 1).find((l) => l.trim())?.trim();
  if (!next || !(next.length > 60 || BULLET_RE.test(next) || /[.!?)”"]$/.test(next))) return null;
  const prev = lines[i - 1]?.trim();
  const titled = ws.every((w) => MINOR_WORDS.test(w) || /^[“"'‘(]?[A-Z0-9]/.test(w));
  return !prev || (titled && titleText(prev) === title) || (titled && !/[a-z,;–—-]$/.test(prev.replace(/\s*\([^)]*\)$|[\d:–-]+$/, '.'))) ? t : null;
}

// PDF text (and some .txt exports) breaks a sentence wherever the page ran out of width.
// Put those lines back together: the next word would not have fitted, and no sentence ended.
// Only when the document clearly does this (a line that carries on in lower case).
function joinWrapped(lines) {
  const width = Math.max(0, ...lines.map((l) => l.trim().length));
  if (width < 40 || width > 130) return lines;
  const broke = (a, b) => {
    const t = a.trim(), n = (b || '').trim();
    return t && n && !/[.!?:]["”)]?$/.test(t) && !(/\d$/.test(t) && /^[A-Z]/.test(n)) && !BULLET_RE.test(n) && !isMarkdownHeading(n) && !isBoldOnly(n)
      && t.length + 1 + n.split(/\s/)[0].length > width * 0.85;
  };
  if (!lines.some((l, i) => broke(l, lines[i + 1]) && /^\s*[a-z(\d]/.test(lines[i + 1]))) return lines;
  const out = [];
  lines.forEach((l, i) => { if (i && broke(lines[i - 1], l)) out[out.length - 1] += ` ${l.trim()}`; else out.push(l); });
  return out;
}

// Sentence splitter shared by the flat and outline paths. Splits after . ! ? when the next
// sentence opens with a capital / quote / bracket, then re-joins false splits caused by
// abbreviations and initials ("Dr. Jones", "Mr. Smith", "e.g. This", "C. S. Lewis").
const ABBREV_TAIL = /(?:^|[\s(“"'‘])(?:mr|mrs|ms|dr|st|jr|sr|prof|rev|fr|vs|cf|no|fig|vol|e\.g|i\.e|a\.m|p\.m)\.$/i;
const INITIAL_TAIL = /(?:^|\s)[B-HJ-Z]\.$/;
export function splitSentences(text) {
  const parts = String(text).split(/(?<=[.!?])\s+(?=[“"(A-Z])/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (prev && (ABBREV_TAIL.test(prev) || INITIAL_TAIL.test(prev))) out[out.length - 1] = prev + ' ' + p;
    else out.push(p);
  }
  return out;
}

// Split a body blob into bullet points. Honours existing bullet markers / line
// breaks; falls back to sentence-splitting a wall-of-text paragraph.
function toBullets(lines) {
  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  if (!cleaned.length) return [];
  const hasMarkers = cleaned.some((l) => BULLET_RE.test(l));
  let bullets;
  if (hasMarkers) {
    bullets = [];
    for (const l of cleaned) {
      if (BULLET_RE.test(l)) bullets.push(l.replace(BULLET_RE, '').trim());
      else if (bullets.length) bullets[bullets.length - 1] += ' ' + l; // wrapped continuation
      else bullets.push(l);
    }
  } else if (cleaned.length > 1) {
    bullets = cleaned;                                   // one line = one bullet
  } else {
    // A single paragraph — split into sentences so it isn't one giant block.
    bullets = splitSentences(cleaned[0]);
  }
  return bullets.filter((b) => b.length);
}

// Break an over-long bullet into slide-sized pieces at clause / word boundaries. (It used
// to be cut at 160 chars with an ellipsis — silently dropping the rest of the sentence.)
export function splitLongBullet(b, max = 160) {
  const out = [];
  let rest = String(b).trim();
  while (rest.length > max) {
    const win = rest.slice(0, max + 1);
    let cut = -1;
    const re = /[;:,—–]\s|[.!?]\s/g;
    let m;
    while ((m = re.exec(win))) if (m.index + 1 > max * 0.5) cut = m.index + 1;
    if (cut < 0) cut = win.lastIndexOf(' ');
    if (cut <= 0) cut = max;           // one unbroken token — hard cut
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// The largest type (px on the 1920x1080 slide) that fits `text` in a box given in % of the
// slide. Half an em per letter is wider than the bundled fonts, so it errs small.
export function fitFont(text, { w, h }, { min, max, lineHeight = 1.3 }) {
  const wide = (w / 100) * 1920, high = (h / 100) * 1080;
  for (let px = max; px > min; px -= 2) {
    const perLine = Math.floor(wide / (px * 0.5));
    const lines = String(text).split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0);
    if (lines * px * lineHeight <= high * 0.92) return px;
  }
  return min;
}

const MAX_BULLETS = 5;       // per point slide
const MAX_BULLET_CHARS = 160; // an over-long bullet is split (never truncated) into pieces this size
const MAX_SLIDES = 150;

// Line endings, NBSP → space, and invisible characters (BOM, zero-width space / joiner,
// soft hyphen) that .txt / Word / PDF exports carry and that would otherwise break the
// title match and heading rules.
function cleanText(raw) {
  return String(raw || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/[\ufeff\u200b-\u200d\u2060\u00ad]/g, '');
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// ── Hierarchical (outline) structure ──────────────────────────────────────────
// Many sermons (e.g. Deeper-Life Bible-study outlines) follow a strict three-tier
// shape: a TITLE, numbered MAIN POINTS ("1." / "2." …, usually ALL CAPS, each with an
// anchor reference), and parenthesised SUB-POINTS ("(i)" / "(ii)" …) that carry a
// teaching heading + a list of study references. When that shape is detected we build
// a faithful deck: a title slide, a title-styled slide per main point, a heading slide
// per sub-point (with its reference list), and a full verse slide per reference. Plain
// prose (the preacher's commentary) and the trailing boiler-plate are dropped.

const SUBPOINT_RE  = /^\s*\(\s*([ivxlcdm]{1,6}|[a-z]|\d{1,2})\s*\)\s*/i;
const MAINPOINT_RE = /^\s*(\d{1,2})\s*[.)]\s+(\S.*)$/;
// Trailing boiler-plate that isn't preaching content (quotes block, altar call, prayer,
// share links, footnote, video link). Everything from the first match on is dropped.
const FOOTER_RE = /^(?:quotes?\s+from\b|a\s+call\s+to\s+a\s+decision\b|connect\s+with\b|watch\s+the\s+gs\b|note\s*:|prayer\s+(?:of|for)\b|further\s+(?:reading|study)\b)/i;

function detectSermonTitle(lines) {
  for (let i = 0; i < Math.min(lines.length, 16); i++) {
    const t = lines[i].trim();
    if (!t) continue;
    if (MAINPOINT_RE.test(t) || SUBPOINT_RE.test(t)) break; // reached the body
    const letters = t.replace(/[^A-Za-z]/g, '');
    if (letters.length < 12 || t.length > 110) continue;
    const uppers = t.replace(/[^A-Z]/g, '').length;
    if (uppers / letters.length >= 0.8 && !findScriptureRefs(t).length) return t;
  }
  return null;
}

// A bracketed citation: "(Deuteronomy 33:2)", "(Amos 3:3,7)", "(see Daniel 7:9-10)" — the
// WHOLE parenthetical is exactly one reference. Returns the parenthetical text or null.
function parenRefOnly(t) {
  const m = /^\(\s*(?:see\s+)?([^()]+?)\s*\)\.?$/i.exec(String(t || '').trim());
  if (!m) return null;
  const refs = scanScriptureRefs(m[1]);
  return refs.length === 1 && refs[0].index === 0 && m[1].slice(refs[0].end).trim() === '' ? m[0] : null;
}
// A verbatim quoted verse immediately followed by its bracketed reference. We drop the
// quote itself (it's the Bible text) but KEEP the reference, so it can ride on the
// commentary sentence the quote was illustrating.
const QUOTE_THEN_PAREN_RE = /[“"][^“”"]*[”"]\s*(\([^()]*\))/g;
function collapseQuotedRefs(s) {
  return s.replace(QUOTE_THEN_PAREN_RE, (all, paren) => (parenRefOnly(paren) ? ' ' + paren : all));
}

// Pull the leading reference LIST off a sub-point body. The list runs from the start as
// "Book c:v; Book c:v; …" and ends at the first non-reference token (the start of the
// preacher's prose, usually glued on by a ". "). Returns { refs, body }.
function consumeRefList(rest) {
  const refs = [];
  let s = String(rest || '').trim();
  while (true) {
    // The next item must START the remaining text (the list is contiguous refs joined by ";").
    const r = scanScriptureRefs(s)[0];
    if (!r || r.index !== 0) break;
    if (/^\s+[a-z]/.test(s.slice(r.end))) break; // "Hebrews 11:6 tells us…" is a sentence, not a list
    refs.push(r.ref);
    s = s.slice(r.end);
    const sep = /^\s*;\s*/.exec(s);     // ";" → another ref follows
    if (sep) { s = s.slice(sep[0].length); continue; }
    break;                              // ". " / prose → the list has closed
  }
  s = s.replace(/^\s*[.;,–—-]+\s*/, '').trim();
  return { refs: dedupRefs(refs), body: s };
}

// A numbered MAIN-point marker: returns { num, rest } when a line begins with "1." / "2)"
// AND either stands alone (heading on the following line) or is followed by an ALL-CAPS-ish
// heading. Conservative so a numbered prose sentence ("1. We must pray.") isn't mistaken.
function mainMarker(line) {
  const m = /^\s*(\d{1,2})[.)]\s*(.*)$/.exec(line);
  if (!m) return null;
  const rest = m[2].trim();
  if (!rest) return { num: m[1], rest: '' };
  const core = splitTrailingRef(rest)?.head ?? rest;
  const letters = core.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3) return null;
  const uppers = core.replace(/[^A-Z]/g, '').length;
  return uppers / letters.length >= 0.6 ? { num: m[1], rest } : null;
}

// A line that is essentially nothing but scripture reference(s) — the anchor passage that
// sits on its own line under a main-point heading ("Jude 1:14-15").
function isRefOnlyLine(t) {
  const refs = scanScriptureRefs(t);
  if (!refs.length) return false;
  let leftover = String(t), cut = 0;
  for (const r of refs) { leftover = leftover.slice(0, r.index - cut) + leftover.slice(r.end - cut); cut += r.end - r.index; }
  return leftover.replace(/[^A-Za-z]/g, '').length <= 2;
}

// Minor words kept lower-case when softening an ALL-CAPS heading into a Title-Case subtitle.
const TITLE_MINOR = new Set(['of', 'the', 'and', 'against', 'for', 'in', 'to', 'with', 'a',
  'an', 'but', 'or', 'nor', 'on', 'at', 'by', 'from', 'as']);

// Soften an ALL-CAPS main-point heading into Title Case for the secondary subtitle line.
// Mixed-case text is left untouched (it already carries its own casing/proper nouns).
function titleCaseFromCaps(s) {
  if (!s || /[a-z]/.test(s)) return s;
  return s.toLowerCase().split(/\s+/)
    .map((w, i) => (i > 0 && TITLE_MINOR.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function dedupRefs(arr) {
  const out = [], seen = new Set();
  for (const r of arr) {
    if (!r) continue;
    const k = r.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(r); }
  }
  return out;
}

// Turn a body of sermon prose into one bullet PER SENTENCE. A verbatim quoted verse that
// is followed by its bracketed reference is collapsed to just that reference, which then
// rides on the preceding commentary sentence ("a sentence references the verse after it").
function bodyToBullets(text) {
  if (!text) return [];
  const s = collapseQuotedRefs(String(text)).replace(/\s+/g, ' ').trim();
  const parts = splitSentences(s);
  const bullets = [];
  for (const part of parts) {
    // A bare parenthetical reference merges onto the previous sentence's bullet (the
    // commentary the dropped quote was illustrating). With no preceding bullet it's the
    // passage citation itself (e.g. the intro's main ref) — that lives on the reference
    // line, so drop it rather than open the slide with a lone "(Jude 1:14-16)".
    if (parenRefOnly(part)) {
      // Tidy a PDF-wrapped citation ("(Jonah 3:4- 10)" → "(Jonah 3:4-10)") and attach it.
      const ref = part.replace(/\.\s*$/, '').replace(/\s*([:,–—-])\s*/g, '$1');
      if (bullets.length) bullets[bullets.length - 1] += ' ' + ref;
      continue;
    }
    if (part.replace(/[^A-Za-z]/g, '').length < 3) continue; // skip punctuation-only crumbs
    bullets.push(part);
  }
  return bullets;
}

// Pack sentence bullets onto content slides without overflowing the box: estimate each
// bullet's rendered line count (+ a small inter-bullet gap) and start a new slide before
// it would spill. The reference line + heading are repeated on each continuation slide.
// The content box runs from ~33%→95% of a 1080-tall canvas (~670px) at 34px/1.3 line
// spacing ≈ 15 rendered lines, so the budget below stays just under that.
const CONTENT_CHARS_PER_LINE = 95;
const CONTENT_LINES_PER_SLIDE = 14;
const CONTENT_MAX_BULLETS = 11;

function chunkBullets(bullets) {
  const out = [];
  let cur = [], lines = 0;
  for (const b of bullets) {
    const cost = Math.max(1, Math.ceil(b.length / CONTENT_CHARS_PER_LINE)) + 0.3;
    if (cur.length && (lines + cost > CONTENT_LINES_PER_SLIDE || cur.length >= CONTENT_MAX_BULLETS)) {
      out.push(cur); cur = []; lines = 0;
    }
    cur.push(b); lines += cost;
  }
  if (cur.length) out.push(cur);
  return out.length ? out : [[]];
}

// Pull the teaching heading, the leading reference LIST, and the exposition bullets out of
// a sub-point body. The heading is the text before the " – "; the reference list is the run
// of refs right after it (these feed the slide's reference line); everything after is the
// preacher's exposition, rendered one bullet per sentence by bodyToBullets.
function parseSubpoint(body) {
  let heading, rest;
  const dashIdx = body.search(/\s[–—-]\s/);
  if (dashIdx >= 0) {
    heading = body.slice(0, dashIdx).trim();
    rest = body.slice(dashIdx).replace(/^\s*[–—-]\s*/, '').trim();
  } else {
    const m = body.match(/^(.{3,90}?[.!?])(?:\s|$)/);
    if (m) { heading = m[1].replace(/[.!?]+$/, '').trim(); rest = body.slice(m[0].length).trim(); }
    else { heading = body.slice(0, 90).trim(); rest = body.slice(90).trim(); }
  }

  const { refs, body: prose } = consumeRefList(rest);
  return { heading: heading || body.slice(0, 80).trim(), refs, bullets: bodyToBullets(prose) };
}

// Segment the body (everything from the first main-point marker) into main points, each
// with its heading line(s), anchor reference, point preamble (commentary between the
// heading and the first sub-point), and parenthesised sub-points. Driven by the "1." /
// "(i)" MARKERS — never by blank lines, which PDFs don't emit reliably — so a sub-point's
// PDF-wrapped lines are gathered into ONE blob before sentence-splitting (the fix for the
// "every wrapped line became its own bullet" fragmentation).
function segmentMainPoints(bodyLines) {
  const mains = [];
  let cur = null, curSub = null, mode = null;     // mode: 'mainhead' | 'preamble' | 'sub'
  const flushSub = () => { if (cur && curSub) { cur.subs.push(curSub); curSub = null; } };
  const flushMain = () => { flushSub(); if (cur) { mains.push(cur); cur = null; } };

  for (const line of bodyLines) {
    const t = line.trim();
    if (!t) continue;
    if (FOOTER_RE.test(t)) break;                 // trailing boiler-plate → stop entirely

    const mm = mainMarker(line);
    if (mm) {
      flushMain();
      cur = { num: mm.num, headingLines: mm.rest ? [mm.rest] : [], anchor: null, preamble: [], subs: [] };
      mode = 'mainhead';
      continue;
    }
    if (SUBPOINT_RE.test(t)) { flushSub(); curSub = { lines: [t] }; mode = 'sub'; continue; }
    // The anchor passage on its own line under the main heading.
    if (cur && mode === 'mainhead' && !cur.anchor && isRefOnlyLine(t)) {
      const r = findScriptureRefs(t);
      if (r.length) { cur.anchor = r[0].ref; mode = 'preamble'; continue; }
    }
    if (curSub) { curSub.lines.push(t); continue; }
    if (cur && mode === 'mainhead') { cur.headingLines.push(t); continue; } // heading wrap
    if (cur && mode === 'preamble') { cur.preamble.push(t); continue; }
    // Stray text before the first main point is handled as the intro, not here.
  }
  flushMain();
  return mains;
}

function buildHierarchical(rawText, opts = {}) {
  const lines = rawText.split('\n').map((l) => unmark(l.replace(/[ \t]+$/, '')));

  // The body begins at the first main-point marker ("1."); everything above is the head
  // region (series banner, title, main passage, and the introductory commentary).
  let firstMain = -1;
  for (let i = 0; i < lines.length; i++) { if (mainMarker(lines[i])) { firstMain = i; break; } }
  const headLines = firstMain >= 0 ? lines.slice(0, firstMain) : lines.slice();
  const bodyLines = firstMain >= 0 ? lines.slice(firstMain) : [];

  let title = (opts.title || '').trim() || detectSermonTitle(headLines) || '';

  // Main reference — the standalone passage line near the top that the sermon expounds.
  let mainRef = null, mainRefIdx = -1;
  for (let i = 0; i < Math.min(headLines.length, 16); i++) {
    const t = headLines[i].trim().replace(/^[“"(]+|[”")]+$/g, '');
    if (!t) continue;
    const r = findScriptureRefs(t);
    if (r.length && t.length - (r[0].end - r[0].index) <= 4) { mainRef = r[0].ref; mainRefIdx = i; break; }
  }

  // Introductory commentary — head-region prose after the main-passage line (the opening
  // quote is dropped, its ref rides the first commentary sentence per the special case).
  const introBullets = mainRefIdx >= 0
    ? bodyToBullets(headLines.slice(mainRefIdx + 1).join(' '))
    : [];

  if (!title) title = opts.fileName || 'Sermon';
  // Title slide carries the main passage as its subtitle — no standalone verse slides; the
  // deck is title → (intro) → main-point divider + sub-point content slides.
  const slides = [{ role: 'title', title, subtitle: mainRef }];

  if (opts.includeIntro !== false && introBullets.length) {
    chunkBullets(introBullets).forEach((ch, ci) => slides.push({
      role: 'heading', subtitle: null,
      title: ci === 0 ? 'Introduction' : 'Introduction (cont.)',
      caption: mainRef, bullets: ch,
    }));
  }

  for (const mp of segmentMainPoints(bodyLines)) {
    if (slides.length > MAX_SLIDES) break;
    let heading = mp.headingLines.join(' ').replace(/\s+/g, ' ').trim();
    let anchor = mp.anchor;
    // A heading that carries its anchor inline ("… AGAINST ALL Jude 1:15") rather than on
    // its own line — peel the trailing ref off.
    if (!anchor) {
      const tr = splitTrailingRef(heading);
      if (tr) { anchor = tr.ref; heading = tr.head.trim(); }
    }
    const subtitle = `${mp.num}. ${titleCaseFromCaps(heading)}`;

    // Main-point divider slide (faithful ALL-CAPS title) + anchor subtitle.
    slides.push({ role: 'point', title: `${mp.num}. ${heading}`, subtitle: anchor });

    // Point preamble — commentary between the heading and the first sub-point.
    const preBullets = bodyToBullets(mp.preamble.join(' '));
    if (preBullets.length) {
      chunkBullets(preBullets).forEach((ch) => slides.push({
        role: 'heading', subtitle, title: null, caption: anchor, bullets: ch,
      }));
    }

    // Sub-points → content slides: parent point (subtitle) on top, the "(i)" heading below
    // it, the reference line (anchor + the sub-point's refs), then one-sentence-per bullets.
    for (const sub of mp.subs) {
      if (slides.length > MAX_SLIDES) break;
      const subText = sub.lines.join(' ').replace(/\s+/g, ' ').trim();
      const mk = subText.match(SUBPOINT_RE);
      const marker = mk && mk[1] ? `(${mk[1].toLowerCase()})` : null;
      const parsed = parseSubpoint(subText.replace(SUBPOINT_RE, '').trim());
      const refLine = dedupRefs([anchor, ...parsed.refs]).join('   ·   ') || null;
      chunkBullets(parsed.bullets).forEach((ch, ci) => slides.push({
        role: 'heading', subtitle, marker,
        title: ci === 0 ? parsed.heading : `${parsed.heading} (cont.)`,
        caption: refLine, bullets: ch,
      }));
    }
  }

  return { title, slides: slides.slice(0, MAX_SLIDES) };
}

// Build the slide plan from raw sermon text. Returns:
//   { title, slides: [ {role, title?, subtitle?, caption?, bullets?, reference?} ] }
// Scripture slides carry only `reference` here; sermon-build.js resolves the verse
// text. Pure + deterministic.
export function buildSermonStructure(source, opts = {}) {
  const rawText = cleanText(source);
  // Detect the three-tier outline shape (≥2 parenthesised sub-points) and, if present,
  // build the faithful hierarchical deck. Otherwise fall through to the flat heuristic.
  {
    // Count parenthesised sub-point markers by LINE (PDFs don't reliably blank-line-separate
    // them, so a paragraph-based count under-detects the outline shape).
    const subCount = rawText.split('\n')
      .filter((l) => SUBPOINT_RE.test(unmark(l).trim())).length;
    if (subCount >= 2) return buildHierarchical(rawText, opts);
  }

  const lines = joinWrapped(rawText.split('\n'));

  // Title: caller-supplied wins; else the first substantial non-reference line.
  let title = (opts.title || '').trim();
  if (!title) {
    for (const l of lines) {
      const t = titleText(l);
      if (t && t.length <= 90 && !findScriptureRefs(t).length) { title = t; break; }
    }
  }
  title = title || opts.fileName || 'Sermon';

  const slides = [{ role: 'title', title }];
  const usedRefs = new Set();

  // Emit scripture slides for every distinct ref in a chunk of text, in order.
  const emitRefsIn = (blob) => {
    for (const r of findScriptureRefs(blob)) {
      const key = r.ref.toLowerCase();
      if (usedRefs.has(key)) continue;
      usedRefs.add(key);
      slides.push({ role: 'scripture', reference: r.ref, bookNum: r.bookNum, chapter: r.chapter, vStart: r.vStart, vEnd: r.vEnd });
    }
  };

  // Walk the document as heading-delimited sections. Lines before the first
  // heading (other than the title line) form an opening section with no heading.
  let curHeading = null;
  let body = [];
  let pendingRefLines = []; // standalone ref lines seen under the current heading
  let titleConsumed = false;
  let emittedAny = false;

  const flush = () => {
    const bodyText = body.join('\n');
    const bullets = toBullets(body).filter((b) => !isRefOnlyLine(b)).flatMap((b) => splitLongBullet(b, MAX_BULLET_CHARS));
    if (curHeading) {
      // Split any monster bullet into its own slide group; cap bullets per slide.
      const groups = chunk(bullets, MAX_BULLETS);
      if (!groups.length) {
        slides.push({ role: 'point', title: curHeading, bullets: [] });
      } else {
        groups.forEach((g, i) => slides.push({
          role: 'point',
          title: i === 0 ? curHeading : `${curHeading} (cont.)`,
          bullets: g,
        }));
      }
      emitRefsIn(curHeading + '\n' + bodyText + '\n' + pendingRefLines.join('\n'));
      emittedAny = true;
    } else if (bullets.length) {
      // Headingless prose — group into untitled point slides.
      chunk(bullets, MAX_BULLETS).forEach((g) => slides.push({ role: 'point', bullets: g }));
      emitRefsIn(bodyText);
      emittedAny = true;
    }
    body = [];
    pendingRefLines = [];
  };

  for (const [i, line] of lines.entries()) {
    const t = line.trim();
    // Skip the line that IS the title (compare with markdown/heading marks stripped,
    // so "# The Power of Grace" doesn't also become a duplicate heading slide).
    if (!titleConsumed && t && titleText(t) === title) {
      titleConsumed = true; continue;
    }
    // A standalone scripture-reference line becomes a scripture slide directly.
    const isRefLine = t.length <= 60 && isRefOnlyLine(t);
    const h = isRefLine ? null : headingText(line) || plainHeading(lines, i, title);
    if (h) { flush(); curHeading = h; continue; }
    if (isRefLine) {
      // Under a heading the ref stays in the section body: it is filtered out of the
      // bullets and emitted AFTER the heading's slides. (Flushing here emitted an empty
      // copy of the heading and then a second, duplicate slide with the same title.)
      if (curHeading) { pendingRefLines.push(t); continue; }
      flush(); emitRefsIn(t); continue;
    }
    body.push(line);
    if (slides.length > MAX_SLIDES) break;
  }
  flush();

  // Nothing structured (e.g. a single blob with no headings or refs) → at least
  // chunk the whole text so the deck isn't just a title slide.
  if (!emittedAny && !usedRefs.size) {
    const bullets = toBullets(lines);
    chunk(bullets, MAX_BULLETS).forEach((g) => slides.push({ role: 'point', bullets: g }));
  }

  return { title, slides: slides.slice(0, MAX_SLIDES) };
}
