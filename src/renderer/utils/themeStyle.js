// What a song or verse stores about its look, and what each screen makes of it. The one rule behind the output
// payload (OperatorView.buildPayload), the operator's monitors and the editors. See plan/master-reference/08.
//
// A stored style is one of two things:
//   • CHANGES, marked `follow: true`: only what was changed. Everything else comes from the theme, live. With no `lt`
//     the lower third MATCHES the full screen: every change to the words is on both. With an `lt`, even an empty one, the
//     two are SEPARATE: a change at the top is the full screen's alone, a change in `lt` the lower third's alone.
//     Inline `runs` (bold or coloured words) and a dragged `textBox` need no mark: an older Cue already reads those as
//     following the theme.
//   • A COMPLETE LOOK, unmarked: saved by Cue 37.13 or older, or a theme loaded into the song. It is used as it is,
//     whatever the theme, until "Reset to theme". Its `lt` can be the loaded theme's, so what says the two are separate is
//     `matched`: the `lt` to go back to. `lt` then holds the lower third's whole look.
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

// Settings of the words, which both screens have. The bar and the accent line are drawn on the lower third only.
const TEXT_KEYS = LT_OVERRIDE_KEYS.filter((k) => k !== 'ltBar' && k !== 'accent');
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
export const hasOwnStyle = (s) => isCompleteLook(s) || (isMarked(s) && Object.keys(s).some((k) => k !== 'follow' && !CONTENT_ONLY_KEYS.has(k) && (k !== 'lt' || Object.keys(s.lt || {}).length > 0)));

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
  const band = { ...theme?.lt };
  for (const k of TEXT_KEYS) {
    if (!(k in changes)) continue;
    if (!lt) band[k] = changes[k]; // matching
    else if (!(k in band) && !LT_OWN_KEYS.includes(k)) band[k] = theme?.[k] ?? null; // the full screen's change stops there
  }
  Object.assign(band, lt);
  if (Object.keys(band).length) merged.lt = band;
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

const tidy = ({ follow, ...style }) => (Object.entries(style).some(([k, v]) => k !== 'textBox' || !v) ? { follow: true, ...style } : style);

// ── "Match full screen": does the lower third have a look of its own?
export const isSeparate = (style) => (isCompleteLook(style) ? 'matched' in style : !!style?.lt);

// Off: the lower third stays as it looks now, whatever happens to the full screen.
export function separate(style, theme, base = DEFAULT_STYLE) {
  if (isSeparate(style)) return style;
  const out = { ...ownStyle(style) };
  if (!isCompleteLook(style)) return tidy({ ...out, lt: Object.fromEntries(TEXT_KEYS.filter((k) => k in out).map((k) => [k, out[k]])) });
  const now = shownStyle(style, theme, 'lowerthird', base);
  return { ...out, matched: out.lt ?? null, lt: { form: null, anchor: null, anim: null, maxLines: null, ...out.lt, ...Object.fromEntries(LT_OVERRIDE_KEYS.map((k) => [k, now[k] ?? null])) } };
}

// On: back to matching.
export function match(style) {
  if (!isSeparate(style)) return style;
  const { lt, matched, ...out } = ownStyle(style);
  return isCompleteLook(style) ? { ...out, ...(matched ? { lt: matched } : {}) } : tidy(out);
}

// The controls for one screen changed what shownStyle() gave them into `next`: what to store now.
// A value that is back to the theme's is no longer a change. The first change on the lower third makes it separate.
export function changeStyle(style, theme, next, screen = 'fullscreen', base = DEFAULT_STYLE) {
  const was = shownStyle(style, theme, screen, base), usual = shownStyle(null, theme, screen, base), follows = !isCompleteLook(style);
  const changed = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].filter((k) => !same(a?.[k], b?.[k]));
  const put = (to, k, v, plain) => { if (follows && same(v, plain)) delete to[k]; else to[k] = v ?? null; };
  if (screen === 'lowerthird') {
    const keys = changed(was, next).filter((k) => LT_OVERRIDE_KEYS.includes(k)), place = changed(was.lt, next.lt); // place: shape, position, entrance, lines
    if (!keys.length && !place.length) return style;
    const out = { ...separate(style, theme, base) }, lt = { ...out.lt };
    for (const k of keys) put(lt, k, next[k], usual[k]);
    for (const k of place) put(lt, k, next.lt?.[k], usual.lt?.[k]);
    return { ...out, lt };
  }
  const out = { ...ownStyle(style) };
  for (const k of changed(was, next)) {
    if (k === 'lt' || k === 'runs' || k === 'matched') continue;
    put(out, k, next[k], usual[k]);
    // A complete look's lower third takes the change too, now or when it matches again.
    if (follows || !TEXT_KEYS.includes(k)) continue;
    const at = 'matched' in out ? 'matched' : 'lt', { [k]: old, ...band } = out[at] || {};
    if (LT_OWN_KEYS.includes(k)) band[k] = next[k] ?? null;
    if (Object.keys(band).length) out[at] = band; else if (at === 'lt') delete out.lt; else out.matched = null;
  }
  return follows ? tidy(out) : out;
}

// ── In the theme editor, where the style is the theme itself. Has its lower third words of its own?
export const hasOwnWords = (style) => TEXT_KEYS.some((k) => k in (style?.lt || {}));
const ltWords = (style) => { const now = resolveLtStyle(style); return Object.fromEntries(TEXT_KEYS.map((k) => [k, now[k] ?? null])); };
export const shownWords = (style, base = DEFAULT_STYLE) => { const now = ltWords(style); return { ...base, ...Object.fromEntries(TEXT_KEYS.map((k) => [k, now[k] ?? base[k]])) }; };
// Own: the lower third keeps the words it has now, whatever the full screen does next. Not own: it matches again.
export function setOwnWords(style, own) {
  const { lt, ...rest } = style, band = Object.fromEntries(Object.entries(lt || {}).filter(([k]) => !TEXT_KEYS.includes(k)));
  if (own) Object.assign(band, ltWords(style));
  return { ...rest, lt: Object.keys(band).length ? band : null };
}
// The controls changed what shownWords() gave them into `next`. The first change makes the words its own.
export function changeWords(style, next, base = DEFAULT_STYLE) {
  const was = shownWords(style, base), keys = TEXT_KEYS.filter((k) => !same(was[k], next[k]));
  if (!keys.length) return style;
  const out = hasOwnWords(style) ? style : setOwnWords(style, true);
  return { ...out, lt: { ...out.lt, ...Object.fromEntries(keys.map((k) => [k, next[k] ?? null])) } };
}

// Reset one screen to the theme, or null when it already looks like the theme. While the lower third matches, resetting
// the full screen resets both.
const LOOK_ONLY = ['bgCss', 'bgScrim', 'treatment', 'bgSpeed', 'bgMotion', 'bgThumb', 'autoScale'];
export function resetStyle(style, screen = 'fullscreen') {
  const { lt, matched, follow, ...full } = ownStyle(style), apart = isSeparate(style), complete = isCompleteLook(style);
  if (screen !== 'lowerthird') return Object.keys(full).length ? tidy(apart ? { lt } : {}) : null;
  if (complete) { // the full screen keeps its whole look, now as changes
    const { ltBar, accent, ...kept } = full;
    return tidy({ ...Object.fromEntries(LOOK_ONLY.map((k) => [k, null])), ...kept, lt: {} });
  }
  const textChanged = TEXT_KEYS.some((k) => k in full);
  if (apart ? !Object.keys(lt).length : !textChanged) return null;
  return tidy(textChanged ? { ...full, lt: {} } : full);
}

// Own style and inline runs as saved in the database, null for "all from the theme".
export function storedStyle(own, runs) {
  const style = { ...own, ...(runs?.length ? { runs } : {}) };
  return Object.keys(style).length ? JSON.stringify(style) : null;
}

// ── The scripture reference line ("John 3:16 (KJV)"). It has no theme behind it, so nothing here can hide one.

// A saved reference style as changes. An older one looked the same on both screens, so it matches.
export function refChanges(stored, base) {
  if (!stored || isMarked(stored)) return stored || {};
  const { follow, lt, matched, ...old } = stored, out = Object.fromEntries(Object.entries(old).filter(([k, v]) => !same(v, base[k])));
  return tidy(lt ? { ...out, lt: { ...Object.fromEntries(TEXT_KEYS.filter((k) => k in out).map((k) => [k, out[k]])), ...lt } } : out);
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
