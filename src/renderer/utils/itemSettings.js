import { safeParse } from './safeParse.js';

// Per-item settings shown in the preview's settings row (operator audit H1): auto-advance and
// loop. The theme is the rundown's one Theme button, or right-click on the item (RundownTheme.jsx).

// Which settings apply to an item. Mirrors the rundown context menu.
export function itemSettingsFor(item) {
  const t = item?.item_type;
  if (!t || t === 'header') return { loop: false, advance: false };
  return {
    loop: t === 'media' || t === 'youtube',
    advance: true,
  };
}

// Short state text for each chip.
export function advanceSummary(item) {
  const s = Number(item?.advance_seconds) || 0;
  if (s <= 0) return 'Off';
  return item.advance_loop === 'item' ? `${s}s · loop` : `${s}s`;
}

export const stem = (filename) => String(filename || '').replace(/\.[a-z0-9]{2,5}$/i, '');
export const itemTitle = (item) => item?.song?.title || item?.scripture?.reference || item?.presentation?.title || item?.title || 'this item';

// Does a song carry a look saved into it by an older version, or its own background? "Reset to rundown theme" strips
// it (db/themes.js resetSongToTheme, which this mirrors).
export function songHasBakedStyle(item) {
  if (item?.item_type !== 'song') return false;
  if (item.song?.default_background_id || item.song?.background_locked) return true;
  return (item.sections || []).some((sec) => { const s = safeParse(sec.style_json, null); return s && typeof s === 'object' && Object.keys(s).some((k) => k !== 'runs' && k !== 'textBox'); });
}
// Anything that keeps an item from looking like the rest of its rundown.
export const hasOwnLook = (item) => !!(item?.theme_override_id || item?.background_override_id || songHasBakedStyle(item));
