// The order of every list of themes: your own first, then the current built-in ones, then the older ones.
export function themeKind(theme) {
  if (!theme.builtin) return -2;
  let style = {};
  try { style = theme.style_json ? JSON.parse(theme.style_json) : {}; } catch {}
  if (style.collection) return -1; // flagship Collections (art-directed) lead the gallery
  return (style.bgRef || theme.background_id) ? 0 : 1;
}

// Every theme is listed, the older packs last. A dropped one that a rundown still uses (db/themes.js RETIRED) only shows there.
export function browsableThemes(themes, keepIds = []) {
  const keep = new Set(keepIds.map(Number));
  return themes.filter((t) => keep.has(Number(t.id)) || !/"retired":true/.test(t.style_json || ''));
}

// Returns [{ t, kind }] sorted media → gradient → custom (stable within a group).
export function sortThemes(themes) {
  return themes
    .map((t) => ({ t, kind: themeKind(t) }))
    .sort((a, b) => a.kind - b.kind
      || (a.t.sort_order ?? 0) - (b.t.sort_order ?? 0)
      || a.t.name.localeCompare(b.t.name));
}

// A family is one design in several colour versions, shown as one card. Takes sortThemes() output; `pick` is the
// version to show for a family (its id), else the first. Everything else passes through with itself as its only version.
export function groupFamilies(sorted, pick = {}) {
  const out = [], seen = new Map();
  for (const it of sorted) {
    const family = familyOf(it.t);
    const at = family && seen.get(family);
    if (at) { at.versions.push(it.t); continue; }
    const entry = { ...it, family, versions: [it.t] };
    if (family) seen.set(family, entry);
    out.push(entry);
  }
  return out.map((e) => ({ ...e, t: e.versions.find((t) => t.id === pick[e.family]) || e.t }));
}
export function familyOf(theme) {
  if (!theme.builtin) return null;
  try { return JSON.parse(theme.style_json || '{}').family || null; } catch { return null; }
}

// What a theme shows behind the words, for the filter above every theme list. Its own background file comes first:
// that is what it draws, whatever the theme was made from.
export const BACKGROUNDS = [['motion', 'Motion graphics'], ['video', 'Video'], ['photo', 'Photo'], ['gradient', 'Gradient'], ['plain', 'Plain colour']];
export function backgroundOf(theme) {
  let s = {};
  try { s = JSON.parse(theme.style_json || '{}') || {}; } catch {}
  const file = theme.background_path || (s.bgMotion ? '.motion' : s.bgRef);
  if (file) return /\.motion$/i.test(file) ? 'motion' : theme.background_type === 'video' || /\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(file) ? 'video' : 'photo';
  return /gradient\(/.test(s.bgCss || s.bg || '') ? 'gradient' : 'plain';
}
