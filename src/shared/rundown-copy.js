// Pure rules for "Duplicate rundown" (operator audit W1). Main (db/services.js) does the
// SQL; this decides what is copied and what the copy is called, so it is unit-testable.

// Items a copy carries over, in running order with fresh consecutive order_index values.
// YouTube cues are single-use (their download is wiped every session, and startup purges
// them), so they are never copied. Everything else keeps its per-item settings:
// background override, theme override, loop and auto-advance.
export const COPY_COLUMNS = [
  'item_type', 'ref_id', 'notes', 'content', 'background_override_id', 'media_loop',
  'advance_seconds', 'advance_loop', 'advance_wrap', 'theme_override_id',
];
export function itemsToCopy(items) {
  const list = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.item_type !== 'youtube')
    .slice()
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0) || (a.id ?? 0) - (b.id ?? 0));
  return list.map((it, i) => {
    const row = { order_index: i };
    for (const c of COPY_COLUMNS) row[c] = it[c] === undefined ? null : it[c];
    if (row.media_loop == null) row.media_loop = 0;
    if (row.advance_wrap == null) row.advance_wrap = 1;
    return row;
  });
}

// "Sunday service" → "Sunday service (copy)", then "(copy 2)", "(copy 3)"… skipping any
// title already in use. A copy of a copy doesn't stack: "X (copy)" → "X (copy 2)".
export function copyTitle(title, existingTitles = []) {
  const base = String(title || 'Untitled rundown').replace(/\s*\(copy(?: \d+)?\)\s*$/, '').trim() || 'Untitled rundown';
  const taken = new Set(existingTitles.map((t) => String(t)));
  let n = 1;
  for (;;) {
    const t = n === 1 ? `${base} (copy)` : `${base} (copy ${n})`;
    if (!taken.has(t)) return t;
    n++;
  }
}

// How many items were left out (to tell the operator).
export function skippedCount(items) {
  return (Array.isArray(items) ? items : []).filter((it) => it && it.item_type === 'youtube').length;
}
