// A theme with its text or its background swapped for another: "Harbour Blue with Cinzel and Fire".
// It is always built again from the theme it started from, so going back to that theme's own text or
// background gives exactly that theme. Styles here are text styles (normalizeLookStyle), not presentation tokens.

const TEXT_KEYS = ['fontFamily', 'bold', 'italic', 'uppercase', 'fontSize', 'letterSpacing', 'lineSpacing'];
const BACKGROUND_KEYS = ['bgMotion', 'bgRef', 'bgCss', 'bgSpeed', 'bgScrim', 'bg'];
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const lightness = (css) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(css || ''); return m ? parseInt(m[1], 16) * 0.3 + parseInt(m[2], 16) * 0.59 + parseInt(m[3], 16) * 0.11 : null; };

export const textOf = (style) => ({ ...pick(style, TEXT_KEYS), ltFontSize: style.lt?.fontSize });
const ALL_CAPS = ['Bebas Neue']; // has no small letters: "capitals" would be the same text twice
export const textName = (s) => `${s.fontFamily || 'Default text'}${s.bold ? ' bold' : ''}${s.italic ? ' italic' : ''}${s.uppercase && !ALL_CAPS.includes(s.fontFamily) ? ' capitals' : ''}`;

// One of each font, weight and case used by these styles, by name.
export function textStyles(styles) {
  const all = new Map();
  for (const s of styles) if (s?.fontFamily && !all.has(textName(s))) all.set(textName(s), textOf(s));
  return [...all].map(([name, text]) => ({ name, ...text })).sort((a, b) => a.name.localeCompare(b.name));
}

// text: one of textStyles, or null for the theme's own.
// background: { name, picture } a file in Media (picture: a photo or video, not a moving background Cue draws), { name, motion }
// or { name, css }, or null for the theme's own. The file itself is the theme's background_id.
export function mixStyle(base, { text = null, background = null } = {}) {
  let style = { ...base };
  if (text) {
    const { name, ltFontSize, ...own } = text;
    for (const k of TEXT_KEYS) delete style[k];
    Object.assign(style, own);
    if (style.lt) style.lt = { ...style.lt, fontFamily: text.fontFamily, fontSize: ltFontSize ?? style.lt.fontSize };
  }
  if (background) {
    for (const k of BACKGROUND_KEYS) delete style[k];
    if (background.motion) style.bgMotion = background.motion; else if (background.css) style.bgCss = background.css;
    // The shade and tint were made for the old picture. The panel behind the words belongs to the words.
    const treatment = { ...(base.treatment?.glass ? { glass: base.treatment.glass } : {}), ...(background.picture ? { scrim: 'flat', scrimStrength: 0.35 } : {}) };
    delete style.treatment; if (Object.keys(treatment).length) style.treatment = treatment;
    // Words that would vanish: dark ones on anything but a light colour, light ones on a light colour.
    const onLight = (lightness(background.css) ?? 0) > 140, dark = (lightness(style.color) ?? 255) < 128;
    if (dark !== onLight) { style.color = onLight ? '#14171c' : '#ffffff'; style.textShadow = { enabled: !onLight, x: 0, y: 2, blur: 22, color: 'rgba(0,0,0,0.55)' }; }
  }
  return style;
}

export const partsName = (mix) => [mix?.text?.name, mix?.background?.name].filter(Boolean).join(' and ');
export const mixName = (baseName, mix) => { const parts = partsName(mix); return parts ? `${baseName} with ${parts}` : baseName; };
// What "Save as new theme" suggests: the parts that make it different.
export const suggestName = (baseName, mix) => (mix?.text && mix?.background ? `${mix.text.name} on ${mix.background.name}` : `${baseName}, ${partsName(mix)}`);
