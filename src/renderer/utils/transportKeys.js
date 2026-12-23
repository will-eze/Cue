// Pure decision rules for the operator's live-transport keys (OperatorView keydown).
// No React / DOM / window deps, so the on-air safety rules are unit-testable in plain
// node (transportKeys.test.mjs). OperatorView owns the side effects; these only decide.

// Bare (no-modifier) key → operator action name, or null when the key does nothing.
//   sc = { go, logo, armBare } — the configurable bare keys (lower-case) + the Hotkeys arm.
//   mods = { shift } — Shift is the only modifier that reaches here. Shift+Esc is
//   "clear everything" (words + every graphic, audit S1); other keys ignore Shift.
// Deliberately absent: an Outputs on/off key. The old bare `O` (keyboard_live) closed
// every output window and NDI sender on one stray press (audit S2, Dec 2026); outputs
// are the transport-bar button only. A legacy `sc.live` is ignored on purpose.
export function bareKeyAction(key, sc = {}, mods = {}) {
  if (key === ' ') return 'nextLive';
  if (key === 'ArrowDown') return 'nextPreview';
  if (key === 'ArrowUp') return 'prevPreview';
  if (key === 'Escape') return mods.shift ? 'escapeAll' : 'escape';
  const k = String(key || '').toLowerCase();
  if (sc.go && k === sc.go) return sc.armBare ? 'go' : 'disarmedGo';
  if (sc.logo && k === sc.logo) return 'logo';
  if (k === 's') return 'search';
  return null;
}

// ⌘/Ctrl transport (audit S6): the deliberate, always-on path. With the bare Hotkeys
// off there used to be NO keyboard GO or Clear at all. A modifier combo can't be hit by
// a stray press, so these work whether Hotkeys are on or off:
//   ⌘G / Ctrl+G   → GO
//   ⌘. / Ctrl+.   → Clear (forced: always clears, like Esc — S1)
//   ⌘⇧. / Ctrl+Shift+. → Clear everything (words + all graphics)
// ⌘C is NEVER Clear: it is copy, and an operator copying with nothing selected would
// blank the screen. `.` is matched by physical key (`code` 'Period') too, because
// Shift changes `key` to '>' on many layouts. The caller has already checked that the
// OS modifier (⌘ on macOS, Ctrl elsewhere) is held and Alt isn't.
//   ev = { key, code, shift }
export function modKeyAction({ key, code, shift = false } = {}) {
  const k = String(key || '').toLowerCase();
  if (k === 'g' && !shift) return 'go';
  if (k === '.' || k === '>' || code === 'Period') return shift ? 'clearAll' : 'clear';
  return null;
}

// Text size on screen: ⌥+ / ⌥− / ⌥0 (Alt on Windows), beside ⌘+ / ⌘− / ⌘0 for Cue itself.
// Returns 1, -1, 0 (back to 100%) or null. macOS turns ⌥ keys into symbols, so the physical
// key and the symbol both count.
export function textSizeKey({ key, code } = {}) {
  if (['+', '=', '≠', '±'].includes(key) || code === 'Equal' || code === 'NumpadAdd') return 1;
  if (['-', '–', '—', '_'].includes(key) || code === 'Minus' || code === 'NumpadSubtract') return -1;
  if (code === 'Digit0' || code === 'Numpad0') return 0;
  return null;
}
// One press: to the next ten, within the screen's own limits.
export function stepTextSize(pct, dir, min, max) {
  if (dir === 0) return 100;
  const next = dir > 0 ? (Math.floor(pct / 10) + 1) * 10 : (Math.ceil(pct / 10) - 1) * 10;
  return Math.max(min, Math.min(max, next));
}

// Actions that change or toggle what the audience sees in one press. A HELD key must
// not repeat them: a held L flips the logo on/off/on, and a held G re-airs. (Esc now
// always clears, S1, so its repeat is harmless, but one press is still one action.)
// Stepping keys (Space, arrows) still repeat so a held arrow scrolls through slides.
const NO_REPEAT = new Set(['escape', 'escapeAll', 'go', 'disarmedGo', 'logo', 'clear', 'clearAll']);
export function ignoreAutoRepeat(action) {
  return NO_REPEAT.has(action);
}

// What one Esc press does (audits S1 + S5). Esc is the emergency key, so it must never
// have a hidden precondition: with rundown items selected it CLEARS first (it used to
// only drop the selection, so nothing reached air). The KEY always clears, never
// un-clears (S1): main's clear({ force: true }), so a mashed Esc keeps the words off.
// With a selection and the screen already clear (or nothing aired yet), the press
// drops the selection instead, so a double Esc goes "clear, deselect".
// Shift+Esc (`all`) clears everything: the words AND every broadcast graphic. It is
// explicit, so it never stops to deselect.
// Disarmed (Hotkeys off) Esc / Shift+Esc can't clear; Esc drops a selection and both
// flash the "Clear is off" notice so the operator knows nothing happened on screen.
//   displayMode: main's 'idle' | 'content' | 'cleared' | 'logo'
// Returns { clear, clearGraphics, deselect, flashDisarmed }.
export function escapeAction({ hasSelection = false, displayMode = 'idle', armed = true, all = false } = {}) {
  if (!armed) return { clear: false, clearGraphics: false, deselect: hasSelection && !all, flashDisarmed: true };
  if (all) return { clear: true, clearGraphics: true, deselect: false, flashDisarmed: false };
  const screenAlreadyClear = displayMode === 'cleared' || displayMode === 'idle';
  if (hasSelection && screenAlreadyClear) return { clear: false, clearGraphics: false, deselect: true, flashDisarmed: false };
  return { clear: true, clearGraphics: false, deselect: false, flashDisarmed: false };
}

// Preview is "following live" when it holds the very item that is on air. Then ↓/↑
// step the AUDIENCE too (they auto-GO), so the preview column must say so (audit S4).
// A synthetic scripture preview/live has no rundown id (null), and null === null must
// not count as following.
export function previewFollowsLive(previewItemId, liveItemId) {
  return previewItemId != null && previewItemId === liveItemId;
}

// ── Space at an item boundary (audit S3) ─────────────────────────────────────
// At the live item's last slide, Space rolls into the next rundown item. It keeps doing
// that for words (song / scripture / slide / presentation) but STOPS before an item
// that plays sound or shows a camera — a video or image (`media`), a YouTube clip, a
// live input — so one press of the "next lyric" key can't start a video with audio or
// cut to a camera. The operator airs those deliberately with GO. Auto-advance (opted in
// per item, for unattended loops) is not Space and keeps crossing.
const SPACE_STOPS_BEFORE = new Set(['media', 'youtube', 'live-input']);
export function spaceStopsBefore(item) {
  return !!item && SPACE_STOPS_BEFORE.has(item.item_type);
}

// Section headers (v37, audit W2) are dividers: no slides, never airs. Every step
// (Space, ↓/↑, auto-advance, the remote) passes over them.
export function isHeaderItem(item) {
  return !!item && item.item_type === 'header';
}
// Index of the next item from `fromIdx` (exclusive) in direction `dir` (+1 / -1) that
// isn't a header, or -1. `fromIdx` = -1 with dir +1 finds the first airable item.
export function nextAirableIndex(items, fromIdx, dir = 1) {
  const list = Array.isArray(items) ? items : [];
  for (let i = fromIdx + dir; i >= 0 && i < list.length; i += dir) {
    if (!isHeaderItem(list[i])) return i;
  }
  return -1;
}

// What Space does once the live item is on its last slide.
//   'cross' — air `next` (slide 1)      'stop' — don't air; `next` needs GO
//   'end'   — live item is the last one  'none' — live isn't a rundown item (scripture)
export function spaceBoundary(items, liveItemId) {
  const list = Array.isArray(items) ? items : [];
  const curIdx = liveItemId == null ? -1 : list.findIndex((i) => i.id === liveItemId);
  if (curIdx < 0) return { action: 'none', next: null };
  const nextIdx = nextAirableIndex(list, curIdx, 1); // headers are stepped over
  const next = nextIdx >= 0 ? list[nextIdx] : null;
  if (!next) return { action: 'end', next: null };
  return { action: spaceStopsBefore(next) ? 'stop' : 'cross', next };
}

// Crossing (or stopping at) the boundary may move PREVIEW onto the next item only when
// preview was following live or empty. A DIFFERENT item the operator staged in preview
// is never overwritten by Space (it used to be).
export function previewMovesWithLive(previewItemId, liveItemId) {
  return previewItemId == null || previewItemId === liveItemId;
}

// Kind word for the 'stop' hint ("Space stops before the video Notices").
export function stopKindWord(item) {
  if (!item) return 'item';
  if (item.item_type === 'youtube') return 'YouTube clip';
  if (item.item_type === 'live-input') return 'live input';
  if (item.item_type === 'media') {
    const t = item.asset?.type;
    return t === 'video' ? 'video' : t === 'image' ? 'image' : t === 'audio' ? 'audio' : 'media';
  }
  return 'item';
}

// The one-line hint under the live slide list, shown while the live item is on its last
// slide so the operator knows what the next Space will do. null = no hint.
//   boundary: spaceBoundary(...)   label: itemDisplayName(boundary.next)
export function spaceHint(boundary, label) {
  if (!boundary) return null;
  const name = label || 'the next item';
  if (boundary.action === 'cross') return { tone: 'cross', text: `Space → ${name}` };
  if (boundary.action === 'stop') return { tone: 'stop', text: `Space stops here. Next is the ${stopKindWord(boundary.next)} ${name}: press GO to play it` };
  if (boundary.action === 'end') return { tone: 'end', text: 'Last item in the rundown' };
  return null;
}
