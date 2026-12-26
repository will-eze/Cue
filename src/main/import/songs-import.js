// Song import: EasyWorship libraries (here) and single song files (song-formats.js), into
// Cue's section model. Parsing never writes, so the renderer can show a preview first.

import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { parseLyrics } from '../../shared/lyrics-parse.js';
import { rtfToRich } from './rtf.js';
import { parseSongFile } from './song-formats.js';

// The only section types song_sections.type allows (schema CHECK constraint).
const ALLOWED_TYPES = new Set(['verse', 'chorus', 'refrain', 'bridge', 'pre-chorus', 'tag', 'intro', 'outro']);

// Slide-break marker stored inline in a section's content — splits one logical
// section into variable-size display parts. MUST match SLIDE_BREAK in the renderer
// (src/renderer/utils/sectionLabels.js). Symbol-only, so it stays invisible to the
// song FTS index and the lyric matchers.
const SLIDE_BREAK = '⁂';

// ── EasyWorship (SQLite + RTF) ────────────────────────────────────────────────

// Recover Cue formatting from the styled RTF source for one final section.
// Sound because the entire EW pipeline (per-line trim, blank-run collapse,
// parseSections/cleanLine, chord strip) only ever DELETES characters — so the
// cleaned `content` is always a subsequence of `srcText`, and a greedy
// two-pointer walk maps each surviving char back to its source style. Attributes
// uniform across the whole section are promoted to section-level style; only
// intra-section variation becomes runs. Returns a style_json STRING, or null
// when nothing was captured (preserving the all-default ⇒ null invariant).
function deriveStyleJson(content, srcText, srcStyles) {
  if (!content) return null;
  const cs = new Array(content.length);
  let p = 0;
  for (let k = 0; k < content.length; k++) {
    const ch = content[k];
    // The slide-break marker is injected after the fact (it's not in the RTF
    // source), so it has no style and must not advance the source pointer — else
    // the subsequence alignment derails for every char after it.
    if (ch === SLIDE_BREAK) { cs[k] = null; continue; }
    while (p < srcText.length && srcText[p] !== ch) p++;
    cs[k] = p < srcText.length ? srcStyles[p] : null;
    p++;
  }
  // Promote attributes uniform across every non-whitespace char to section level.
  const nz = [];
  for (let k = 0; k < content.length; k++) if (!/\s/.test(content[k]) && cs[k]) nz.push(cs[k]);
  if (!nz.length) return null;
  const base = {};
  if (nz.every((s) => s.bold)) base.bold = true;
  if (nz.every((s) => s.italic)) base.italic = true;
  if (nz.every((s) => s.underline)) base.underline = true;
  const c0 = nz[0].color;
  if (c0 && nz.every((s) => s.color === c0)) base.color = c0;
  // Residual (non-promoted) formatting → coalesced runs over content offsets.
  const runs = [];
  let run = null;
  for (let k = 0; k < content.length; k++) {
    const s = cs[k];
    const r = s ? {
      bold: s.bold && !base.bold,
      italic: s.italic && !base.italic,
      underline: s.underline && !base.underline,
      color: s.color && s.color !== base.color ? s.color : null,
    } : null;
    const active = r && (r.bold || r.italic || r.underline || r.color);
    if (!active) { if (run) { runs.push(run); run = null; } continue; }
    const key = `${r.bold}|${r.italic}|${r.underline}|${r.color || ''}`;
    if (run && run._key === key) { run.end = k + 1; continue; }
    if (run) runs.push(run);
    run = { start: k, end: k + 1, _key: key };
    if (r.bold) run.bold = true;
    if (r.italic) run.italic = true;
    if (r.underline) run.underline = true;
    if (r.color) run.color = r.color;
  }
  if (run) runs.push(run);
  runs.forEach((r) => delete r._key);
  if (!Object.keys(base).length && !runs.length) return null;
  // Changes on both screens, not a whole look: the rest is the theme's (renderer/utils/themeStyle.js).
  const style = Object.keys(base).length ? { follow: true, ...base, lt: base } : {};
  return JSON.stringify(runs.length ? { ...style, runs } : style);
}

// Read an EasyWorship song library. The picked file is either Songs.db or
// SongWords.db; its sibling is resolved in the same folder. Lyrics (RTF) live in
// SongWords.word keyed by song.rowid. Returns one preview row per song.
function parseEasyWorship(dbPath) {
  const dir = path.dirname(dbPath);
  const sibling = (name) => {
    // Case-insensitive sibling lookup (EasyWorship casing varies by platform).
    const target = name.toLowerCase();
    const hit = fs.readdirSync(dir).find((f) => f.toLowerCase() === target);
    return hit ? path.join(dir, hit) : path.join(dir, name);
  };
  const songsPath = path.basename(dbPath).toLowerCase() === 'songwords.db' ? sibling('Songs.db') : dbPath;
  const wordsPath = path.basename(dbPath).toLowerCase() === 'songwords.db' ? dbPath : sibling('SongWords.db');

  if (!fs.existsSync(songsPath)) throw new Error('Songs.db not found beside the selected file.');
  if (!fs.existsSync(wordsPath)) throw new Error('SongWords.db not found beside the selected file.');

  const songsDb = new Database(songsPath, { readonly: true, fileMustExist: true });
  const wordsDb = new Database(wordsPath, { readonly: true, fileMustExist: true });
  try {
    const words = new Map();
    for (const row of wordsDb.prepare('SELECT song_id, words FROM word').all()) {
      words.set(row.song_id, row.words);
    }
    // Plain SELECT only — the song table's title/author/etc. columns carry a custom
    // UTF8_U_CI collation that isn't registered in this SQLite build, so any SQL
    // comparison/ORDER BY on them throws "no such collation sequence". Retrieval
    // doesn't invoke the collation; we sort by title in JS afterwards.
    const songs = songsDb.prepare(
      'SELECT rowid, title, author, copyright, administrator FROM song'
    ).all();
    songs.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));

    return songs.map((s) => {
      const rtf = words.get(s.rowid);
      // EasyWorship pads lines with leading tabs / trailing spaces — trim per line
      // (worship lyrics never rely on indentation) and collapse blank-line runs so
      // the header/blank-block parser sees clean section boundaries. `rawText` +
      // `styles` keep the un-trimmed source for run recovery: every transform
      // below only deletes chars, so each section's content stays a subsequence
      // of rawText and deriveStyleJson can re-align it (see deriveStyleJson).
      const { text: rawText, styles } = rtf ? rtfToRich(rtf) : { text: '', styles: [] };
      const text = rawText
        ? rawText.split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
        : '';
      const { sections, arrangement } = text ? parseLyrics(text) : { sections: [], arrangement: null };
      const copyright = [s.copyright, s.administrator].map((x) => (x || '').trim()).filter(Boolean).join(' · ') || null;
      return {
        ok: sections.length > 0,
        file: 'EasyWorship',
        format: 'EasyWorship',
        title: (s.title || '').trim() || 'Untitled',
        author: (s.author || '').trim() || null,
        copyright,
        arrangement,
        sections: sections.map((x) => {
          // EasyWorship keeps a verse's multiple slides as blank-line-separated
          // stanzas under one header. Turn each internal blank line into a slide
          // break so the section imports as variable-size parts (one slide per
          // stanza) instead of a single oversized slide.
          const content = x.content.replace(/\n[ \t]*\n+/g, `\n${SLIDE_BREAK}\n`);
          return {
            type: ALLOWED_TYPES.has(x.type) ? x.type : 'verse',
            content,
            style_json: deriveStyleJson(content, rawText, styles),
          };
        }),
        error: sections.length ? undefined : 'No lyrics found for this song.',
      };
    });
  } finally {
    songsDb.close();
    wordsDb.close();
  }
}

// ── GHS hymnal (bundled) ──────────────────────────────────────────────────────

// Convert the bundled GHS hymnal items ({ number, name, lyrics }) into preview
// rows. Title is "GHS N - Name"; every row carries the 'GHS' tag so it lands in
// the GHS folder while still appearing under All Songs.
export function parseGhsItems(items) {
  return (items || []).map((it) => {
    const title = `GHS ${it.number}${it.name ? ' - ' + it.name : ''}`;
    const text = (it.lyrics || '').split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    const { sections, arrangement } = text ? parseLyrics(text) : { sections: [], arrangement: null };
    return {
      ok: sections.length > 0,
      arrangement,
      file: `GHS ${it.number}`,
      format: 'GHS',
      title,
      author: null,
      copyright: null,
      tags: ['GHS'],
      sections: sections.map((s) => ({ type: ALLOWED_TYPES.has(s.type) ? s.type : 'verse', content: s.content })),
      error: sections.length ? undefined : 'No lyrics found.',
    };
  });
}

// Parse a raw lyric blob (scraped from the web, or pasted) into Cue sections,
// reusing the SAME header/blank-line parser as file import + Paste Song so a
// scraped song splits into verses/chorus/etc. exactly like every other path.
// Returns { sections: [{ type, content }], arrangement }; empty sections when
// nothing usable parsed. `opts` passes through to parseLyrics (title, detectTitle).
export function parseLyricsToSections(rawText, opts) {
  const text = String(rawText || '')
    .replace(/\r\n?/g, '\n')
    .split('\n').map((l) => l.replace(/[ \t]+$/g, '')).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return { sections: [], arrangement: null };
  const parsed = parseLyrics(text, opts);
  return {
    ...parsed,
    sections: parsed.sections.map((s) => ({
      type: ALLOWED_TYPES.has(s.type) ? s.type : 'verse',
      content: s.content,
    })),
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

// Parse each file into preview rows (a library or a PowerPoint can hold many songs). Never
// throws: a file that fails is reported as { ok:false, error }, so it can't stop the others.
export function parseSongFiles(filePaths) {
  const results = [];
  for (const fp of (filePaths || [])) {
    const fallbackTitle = path.basename(fp).replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[_]+/g, ' ').trim() || 'Untitled';
    try {
      const buf = path.extname(fp).toLowerCase() === '.db' ? null : fs.readFileSync(fp);
      if (!buf || buf.toString('latin1', 0, 15) === 'SQLite format 3') {
        results.push(...parseEasyWorship(fp));
        continue;
      }
      const { format, songs } = parseSongFile(buf, path.extname(fp).toLowerCase(), fallbackTitle);
      for (const s of songs) {
        results.push({ ok: true, file: path.basename(fp), format, ...s,
          sections: s.sections.map((x) => ({ type: ALLOWED_TYPES.has(x.type) ? x.type : 'verse', content: x.content })) });
      }
    } catch (e) {
      results.push({ ok: false, file: path.basename(fp), format: null, title: fallbackTitle, author: null, copyright: null, sections: [], error: e.message });
    }
  }
  return results;
}
