// RTF → text (and its bold / italic / colour), for EasyWorship, ProPresenter and .rtf files.

// Windows-1252 high range (0x80–0x9F) — the encoding EasyWorship emits in \'xx
// escapes. Outside this range, byte value == Unicode code point (Latin-1).
const CP1252 = {
  0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡',
  0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘',
  0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—',
  0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ',
};

// Punctuation Word writes as a word: "don\rquote t".
const RTF_CHARS = { rquote: '’', lquote: '‘', rdblquote: '”', ldblquote: '“', emdash: '—', endash: '–', bullet: '•' };

// Control destinations whose text content is never lyrics — skipped wholesale.
// (colortbl is NOT in this set: it is handled specially below so \cf colour
// references can resolve to hex when recovering formatting runs.)
const RTF_SKIP_DEST = new Set([
  'fonttbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer',
  'pnseclvl', 'listtable', 'revtbl', 'generator', 'datastore', 'themedata',
  'colorschememapping', 'latentstyles', 'rsidtbl',
]);

// Resolve a colour-table index to a #rrggbb string, or null when output should
// defer to the template: index 0 (auto/default), an unknown index, or the
// near-universal EW defaults black/white — emitting those as runs would fight
// Cue's theme on every slide.
function resolveRtfColour(palette, idx) {
  if (!idx || idx < 0 || idx >= palette.length) return null;
  const hex = palette[idx];
  if (!hex) return null;
  const lc = hex.toLowerCase();
  return (lc === '#000000' || lc === '#ffffff') ? null : hex;
}

// RTF → { text, styles }. `text` is identical to the old plain-text output;
// `styles` is a parallel array — one entry per UTF-16 code unit of `text` —
// each { bold, italic, underline, color } (color = hex or null). Newlines/tabs
// carry the current style so a multi-line emphasised block stays one run.
// Tracks \b \i \ul (scoped to RTF {…} groups via the brace stack) and \cf,
// parsing \colortbl so \cf resolves. \fs/\f (size/family) are intentionally
// ignored — EW absolute metrics fight Cue's template/theme-driven sizing.
export function rtfToRich(rtf) {
  if (!rtf) return { text: '', styles: [] };
  let out = '';
  const styles = [];
  const palette = [];         // colour table; index 0 == auto
  const cur = { b: false, i: false, u: false, cf: 0 };
  const stack = [];
  let ignore = false;         // current destination produces no text
  let ucSkip = 1;             // \uc — chars to skip after each \u
  let skip = 0;               // remaining unicode-fallback chars to swallow
  let inColorTbl = false;     // inside \colortbl — collect triplets, emit no text
  let colorTblDepth = -1;     // brace depth at which \colortbl opened
  let trip = {};              // colour triplet being accumulated
  let i = 0;
  const n = rtf.length;

  const snap = () => ({ bold: cur.b, italic: cur.i, underline: cur.u, color: resolveRtfColour(palette, cur.cf) });
  const emit = (s) => { out += s; const st = snap(); for (let k = 0; k < s.length; k++) styles.push(st); };

  while (i < n) {
    const c = rtf[i];

    if (c === '{') { stack.push({ ignore, ucSkip, style: { ...cur } }); i++; continue; }
    if (c === '}') {
      const s = stack.pop();
      if (s) { ignore = s.ignore; ucSkip = s.ucSkip; cur.b = s.style.b; cur.i = s.style.i; cur.u = s.style.u; cur.cf = s.style.cf; }
      if (inColorTbl && stack.length < colorTblDepth) inColorTbl = false;
      i++; continue;
    }

    if (c === '\\') {
      const next = rtf[i + 1];
      if (next === '\\' || next === '{' || next === '}') {
        if (skip > 0) skip--; else if (!ignore) emit(next);
        i += 2; continue;
      }
      if (next === '*') { ignore = true; i += 2; continue; } // ignorable destination
      if (next === '\n' || next === '\r') { if (!ignore) emit('\n'); i += 2; continue; } // TextEdit's line break
      if (next === '~' || next === '_') { if (!ignore) emit(next === '~' ? ' ' : '-'); i += 2; continue; }
      if (next === "'") {
        const code = parseInt(rtf.substr(i + 2, 2), 16);
        i += 4;
        if (skip > 0) { skip--; continue; }
        if (!ignore && !isNaN(code)) emit(CP1252[code] ?? String.fromCharCode(code));
        continue;
      }
      const m = /^\\([a-z]+)(-?\d+)?[ ]?/i.exec(rtf.slice(i));
      if (m) {
        const word = m[1].toLowerCase();
        const param = m[2] != null ? parseInt(m[2], 10) : null;
        i += m[0].length;
        if (inColorTbl) {
          if (word === 'red') trip.r = param ?? 0;
          else if (word === 'green') trip.g = param ?? 0;
          else if (word === 'blue') trip.b = param ?? 0;
          continue;
        }
        if (word === 'par' || word === 'line' || word === 'sect' || word === 'page') { if (!ignore) emit('\n'); }
        else if (word === 'tab') { if (!ignore) emit('\t'); }
        else if (RTF_CHARS[word]) { if (!ignore) emit(RTF_CHARS[word]); }
        else if (word === 'uc') { ucSkip = param ?? 1; }
        else if (word === 'u' && param != null) {
          if (!ignore) emit(String.fromCodePoint(param < 0 ? param + 65536 : param));
          skip = ucSkip;
        }
        else if (word === 'b') cur.b = param !== 0;        // \b on, \b0 off
        else if (word === 'i') cur.i = param !== 0;
        else if (word === 'ul') cur.u = param !== 0;       // \ul on, \ul0 off
        else if (word === 'ulnone') cur.u = false;
        else if (word === 'cf') cur.cf = param ?? 0;
        else if (word === 'plain') { cur.b = cur.i = cur.u = false; cur.cf = 0; }
        else if (word === 'colortbl') { ignore = true; inColorTbl = true; colorTblDepth = stack.length; trip = {}; }
        else if (RTF_SKIP_DEST.has(word)) { ignore = true; }
        continue;
      }
      i++; continue; // stray backslash
    }

    if (inColorTbl && c === ';') {
      palette.push(('r' in trip || 'g' in trip || 'b' in trip)
        ? '#' + [trip.r, trip.g, trip.b].map((v) => (v ?? 0).toString(16).padStart(2, '0')).join('')
        : null);                                            // bare ';' == auto entry
      trip = {};
      i++; continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; } // RTF line breaks aren't content
    if (skip > 0) { skip--; i++; continue; }
    if (!ignore) emit(c);
    i++;
  }
  return { text: out, styles };
}
