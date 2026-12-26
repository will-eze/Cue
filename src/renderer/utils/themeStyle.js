// What a song or verse stores about its look, and what each screen makes of it. The one rule behind the output
// payload (OperatorView.buildPayload), the operator's monitors and the editors. See plan/master-reference/08.
//
// A stored style is one of two things:
//   • CHANGES, marked `follow: true`: only what was changed. Everything else comes from the theme, live. A change at the
//     top is the full screen's alone, a change in `lt` the lower third's alone. Inline `runs` (bold or coloured words)
//     and a dragged `textBox` need no mark: an older Cue already reads those as following the theme.
//   • A COMPLETE LOOK, unmarked: saved by Cue 37.13 or older, or a theme loaded into the song. It is used as it is,
//     whatever the theme, until "Reset to theme".
// The one older style that isn't taken at its word holds nothing but defaults and inline formatting: one bold word used
// to save every empty field too, and that hid the theme.

export const DEFAULT_STYLE = {
  fontFamily:       null,
  fontSize:         null,
  color:            null,
  bold:             false,
  italic:           false,
  underline:        false,
  strikethrough:    false,
  uppercase:        false,
  align:            'center',
  verticalAlign:    'center',
  lineSpacing:      null,
  letterSpacing:    null,
  textShadow:       null,
  textStroke:       null,
  textBox:          null,
  boxFill:          null,  // {enabled,color,opacity,radius,pad} — fill panel behind the text box
  ltBar:            null,
  lt:               null,  // the lower third's own values, see resolveLtStyle()
  accent:           null,  // { enabled: bool, color: '#rrggbb' } — a rule under the lower third's words
  listStyle:        null,  // null|'disc'|'decimal'
  bulletSpacing:    null,  // em — gap after each bullet item
  paragraphSpacing: null,  // em — gap between \n\n-separated blocks
};

// ── The lower third's style. output/lt-core.js has this block word for word (themeStyle.test.mjs compares them).
// Any of these in `style.lt` replaces the full screen's value; one that isn't there is the same as the full screen's.
const LT_OVERRIDE_KEYS = [
  'fontFamily', 'color', 'uppercase', 'align', 'bold', 'italic', 'underline', 'strikethrough',
  'letterSpacing', 'lineSpacing', 'textShadow', 'textStroke', 'fontSize',
  'listStyle', 'bulletSpacing', 'paragraphSpacing', 'ltBar', 'accent',
];
// Never taken from the full screen: a list there has never shown on the band, and must not start to by itself.
const LT_OWN_KEYS = ['listStyle', 'bulletSpacing', 'paragraphSpacing'];
function resolveLtStyle(style) {
  if (!style) return style;
  const out = { ...style };
  for (const k of LT_OWN_KEYS) delete out[k];
  if (style.lt) for (const k of LT_OVERRIDE_KEYS) if (k in style.lt) out[k] = style.lt[k];
  return out;
}
// ── end of the shared block
export { LT_OVERRIDE_KEYS, resolveLtStyle };

// Text settings both screens have. The bar and the accent line are drawn on the lower third only.
const SHARED_KEYS = LT_OVERRIDE_KEYS.filter((k) => !LT_OWN_KEYS.includes(k) && k !== 'ltBar' && k !== 'accent');
const CONTENT_ONLY_KEYS = new Set(['runs', 'textBox']);
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

// An older Cue that saves a marked style again writes every field and keeps the mark. What it then showed is what was meant.
const isMarked = (s) => !!s?.follow && !Object.keys(DEFAULT_STYLE).every((k) => k in s);

function isDefault(k, v) {
  return !v || ((k === 'align' || k === 'verticalAlign') && v === 'center') || (k === 'boxFill' && !v.enabled) || (k === 'bgSpeed' && v === 1);
}

export function isCompleteLook(s) {
  if (!s || isMarked(s)) return false;
  const keys = Object.keys(s).filter((k) => k !== 'runs' && k !== 'follow');
  return keys.some((k) => k !== 'textBox') && keys.some((k) => !isDefault(k, s[k]));
}

// Does this style change the look, on either screen? Bold words and a moved text box don't.
export const hasOwnStyle = (s) => isCompleteLook(s) || (isMarked(s) && Object.keys(s).some((k) => k !== 'follow' && !CONTENT_ONLY_KEYS.has(k)));

// A style without its look: for an item given a theme of its own, which beats a look saved in the song.
export function contentOnly(style) {
  const kept = Object.entries(style || {}).filter(([k]) => CONTENT_ONLY_KEYS.has(k));
  return kept.length ? Object.fromEntries(kept) : null;
}

// What an editor keeps in memory: the stored changes without `runs`, {} when there are none.
export function ownStyle(stored) {
  const { runs, ...style } = stored || {};
  if (isCompleteLook(style) || isMarked(style)) return style;
  return style.textBox ? { textBox: style.textBox } : {};
}

export function mergeSlideStyle(stored, theme) {
  if (!stored) return theme || null;
  if (isCompleteLook(stored)) return stored;
  const { follow, lt, ...changes } = ownStyle(stored);
  const merged = { ...theme, ...changes };
  if (stored.runs?.length) merged.runs = stored.runs;
  // The full screen's changes stop there: the lower third keeps the theme's own value.
  const own = {};
  for (const k of SHARED_KEYS) if (k in changes) own[k] = theme?.[k] ?? null;
  Object.assign(own, theme?.lt, lt);
  if (Object.keys(own).length) merged.lt = own;
  return merged;
}

// The style an editor's controls show for one screen ('fullscreen' or 'lowerthird'), every field filled in.
export function shownStyle(own, theme, screen = 'fullscreen', base = DEFAULT_STYLE) {
  const full = { ...base, ...mergeSlideStyle(own, theme) };
  if (screen !== 'lowerthird') return full;
  const out = { ...base, ...resolveLtStyle(full) };
  for (const k of LT_OVERRIDE_KEYS) out[k] ??= base[k];
  return out;
}

const tidy = ({ follow, ...style }) => {
  if (style.lt && !Object.keys(style.lt).length) delete style.lt;
  return Object.entries(style).some(([k, v]) => k !== 'textBox' || !v) ? { follow: true, ...style } : style;
};

// The controls for one screen changed what shownStyle() gave them into `next`: what to store now.
// A value that is back to the theme's is no longer a change.
export function changeStyle(own, theme, next, screen = 'fullscreen', base = DEFAULT_STYLE) {
  const was = shownStyle(own, theme, screen, base), usual = shownStyle(null, theme, screen, base), follows = !isCompleteLook(own);
  const changed = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((k) => !same(a?.[k], b?.[k]));
  const put = (to, k, v, plain) => { if (follows && same(v, plain)) delete to[k]; else to[k] = v ?? null; };
  const out = { ...ownStyle(own) }, lt = { ...out.lt };
  if (screen === 'lowerthird') {
    for (const k of changed(was, next)) if (LT_OVERRIDE_KEYS.includes(k)) put(lt, k, next[k], usual[k]);
    for (const k of changed(was.lt, next.lt)) put(lt, k, next.lt?.[k], usual.lt?.[k]); // shape, position, entrance, lines
  } else {
    for (const k of changed(was, next)) {
      if (k === 'lt' || k === 'runs') continue;
      // A complete look has no theme behind it, so the lower third writes down what it shows now.
      if (!follows && SHARED_KEYS.includes(k) && !(k in lt)) lt[k] = was[k] ?? null;
      put(out, k, next[k], usual[k]);
    }
  }
  out.lt = lt;
  if (follows) return tidy(out);
  if (!Object.keys(lt).length) delete out.lt;
  return out;
}

// Reset one screen to the theme, or null when there is nothing to reset. The lower third of a complete look goes back
// to looking like its full screen.
export function resetStyle(own, screen = 'fullscreen') {
  const { lt, follow, ...full } = ownStyle(own);
  if (screen === 'lowerthird') return !lt ? null : follow ? tidy(full) : full;
  return Object.keys(full).length ? tidy({ lt: lt || {} }) : null;
}

// Own style and inline runs as saved in the database, null for "all from the theme".
export function storedStyle(own, runs) {
  const style = { ...own, ...(runs?.length ? { runs } : {}) };
  return Object.keys(style).length ? JSON.stringify(style) : null;
}

// ── The scripture reference line ("John 3:16 (KJV)"). It has no theme behind it, so nothing here can hide one.

// A saved reference style as changes, so each screen can be edited alone. An older one looked the same on both.
export function refChanges(stored, base) {
  if (!stored || isMarked(stored)) return stored || {};
  const { follow, lt, ...old } = stored, out = {}, both = {};
  for (const [k, v] of Object.entries(old)) if (!same(v, base[k])) { out[k] = v; if (SHARED_KEYS.includes(k)) both[k] = v; }
  return tidy({ ...out, lt: { ...both, ...lt } });
}

// What the screens are sent. `themed`: the rundown or item has a theme, and the line keeps its place and size but takes
// the theme's font and colour, on both screens.
export function refLook(stored, themed, theme) {
  const own = isMarked(stored) ? mergeSlideStyle(stored, null) : stored || null;
  if (!themed) return own;
  const { color, lt, ...rest } = own || {}, fromTheme = theme?.refStyle || {};
  const ltOwn = Object.fromEntries(Object.entries(lt || {}).filter(([k]) => k !== 'color' && k !== 'fontFamily' && !(k in fromTheme)));
  const look = { ...rest, fontFamily: theme?.fontFamily, ...fromTheme };
  if (Object.keys(ltOwn).length) look.lt = { ...ltOwn, ...fromTheme.lt };
  return look;
}
