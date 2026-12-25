import { ensureThemeBg } from './ensureThemeBg';

// Every open list of themes reloads when one changes, wherever that happened.
export const themesChanged = () => window.dispatchEvent(new Event('cue-themes'));
export function onThemes(fn) { window.addEventListener('cue-themes', fn); return () => window.removeEventListener('cue-themes', fn); }

export async function putInRundown(serviceId, theme, toast, onChanged) {
  await ensureThemeBg(theme, toast); // its background first, or it goes on black
  const was = (await window.cue.services.get(serviceId))?.theme_id || null;
  const set = async (id) => { await window.cue.services.setServiceTheme(serviceId, id); themesChanged(); onChanged?.(); };
  await set(theme.id);
  toast.show({ message: `“${theme.name}” is now this rundown’s theme`, kind: 'success', duration: 6000, action: { label: 'Undo', onClick: () => set(was) } });
}

// A new theme around a background, ready for the editor and not saved yet.
// from: { asset } a file in Media, { motion, name } a ready-made moving one, { css, name } a colour, or nothing.
export function themeDraft(from = {}) {
  const picture = from.asset && !/\.motion$/i.test(from.asset.path);
  // Dark words on a light colour.
  const [r, g, b] = (/^#[0-9a-f]{6}$/i.test(from.css || '') ? from.css.match(/[0-9a-f]{2}/gi) : ['0', '0', '0']).map((x) => parseInt(x, 16)), light = r * 0.3 + g * 0.59 + b * 0.11 > 140;
  const style = {
    fontFamily: 'Montserrat', bold: true, color: light ? '#14171c' : '#ffffff', fontSize: 92, lineSpacing: 1.12, align: 'center', verticalAlign: 'center',
    textShadow: { enabled: !light, x: 0, y: 2, blur: 22, color: 'rgba(0,0,0,0.55)' },
    ltBar: { color: '#06080e', opacity: 0.9, solid: false },
    ...(picture ? { treatment: { scrim: 'flat', scrimStrength: 0.35 } } : {}),
  };
  return withBackground({ name: from.name || from.asset?.filename?.replace(/\.[a-z0-9]{2,5}$/i, '') || '', category: 'song', builtin: 0, style_json: JSON.stringify(style) }, from);
}

// The same theme with another background: the old one goes completely, whichever kind it was.
export function withBackground(theme, { asset = null, motion, css } = {}) {
  const { bgMotion, bgRef, bgCss, bg, ...style } = JSON.parse(theme.style_json || '{}');
  if (motion) style.bgMotion = motion; else if (css) style.bgCss = css;
  return { ...theme, style_json: JSON.stringify(style), background_id: asset?.id ?? null, background_path: asset?.path ?? null, background_filename: asset?.filename ?? null };
}
