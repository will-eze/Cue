// Per-item settings shown in the preview's settings row (operator audit H1) — the same
// settings the rundown context menu has had (background override, per-item theme,
// auto-advance, loop), now visible for the item in preview. Pure rules + the two
// background/theme writers, shared with RundownPanel so both paths do the same thing.

// Which settings apply to an item. Mirrors the rundown context menu.
export function itemSettingsFor(item) {
  const t = item?.item_type;
  if (!t || t === 'header') return { background: false, theme: false, loop: false, advance: false };
  return {
    background: t === 'song' || t === 'scripture',
    theme: t === 'song' || t === 'scripture',
    loop: t === 'media' || t === 'youtube',
    advance: true,
  };
}

// Short state text for each chip.
export function backgroundSummary(item) {
  if (item?.song?.background_locked) return 'Locked';
  const o = item?.background_override;
  return o ? (o.filename || 'Custom') : 'From theme';
}
export function themeSummary(item, themes = []) {
  if (!item?.theme_override_id) return 'Same as rundown';
  const t = (themes || []).find((x) => x.id === item.theme_override_id);
  return t ? t.name : 'Custom';
}
export function advanceSummary(item) {
  const s = Number(item?.advance_seconds) || 0;
  if (s <= 0) return 'Off';
  return item.advance_loop === 'item' ? `${s}s · loop` : `${s}s`;
}

// The context menu's "Set Background Override": the item override AND, for a song, the
// song's own background (as before). `mediaId` null clears.
export async function setItemBackgroundOverride(item, mediaId) {
  await window.cue.services.setItemBackground(item.id, mediaId);
  if (item.item_type === 'song' && item.song?.id) await window.cue.songs.setBackground(item.song.id, mediaId);
}
