// Pure decision rules for the operator's live-transport keys (OperatorView keydown).
// No React / DOM / window deps, so the on-air safety rules are unit-testable in plain
// node (transportKeys.test.mjs). OperatorView owns the side effects; these only decide.

// Bare (no-modifier) key → operator action name, or null when the key does nothing.
//   sc = { go, logo, armBare } — the configurable bare keys (lower-case) + the Hotkeys arm.
// Deliberately absent: an Outputs on/off key. The old bare `O` (keyboard_live) closed
// every output window and NDI sender on one stray press (audit S2, Dec 2026); outputs
// are the transport-bar button only. A legacy `sc.live` is ignored on purpose.
export function bareKeyAction(key, sc = {}) {
  if (key === ' ') return 'nextLive';
  if (key === 'ArrowDown') return 'nextPreview';
  if (key === 'ArrowUp') return 'prevPreview';
  if (key === 'Escape') return 'escape';
  const k = String(key || '').toLowerCase();
  if (sc.go && k === sc.go) return sc.armBare ? 'go' : 'disarmedGo';
  if (sc.logo && k === sc.logo) return 'logo';
  if (k === 's') return 'search';
  return null;
}

// Actions that change or toggle what the audience sees in one press. A HELD key must
// not repeat them: OS auto-repeat on a held Esc toggled Clear on/off/on (the words
// flickered back), and a held L flipped the logo the same way. Stepping keys (Space,
// arrows) still repeat so a held arrow scrolls through slides as before.
const NO_REPEAT = new Set(['escape', 'go', 'disarmedGo', 'logo']);
export function ignoreAutoRepeat(action) {
  return NO_REPEAT.has(action);
}

// What one Esc press does (audit S5). Esc is the emergency key, so it must never have a
// hidden precondition: with rundown items selected it CLEARS first (it used to only
// drop the selection, so nothing reached air). The selection is dropped by the next
// Esc, once the screen is already clear (or nothing has aired yet), so a panicked
// double-press goes "clear, deselect" rather than "clear, un-clear" (Clear is a toggle,
// S1). Disarmed (Hotkeys off) Esc can't clear; it drops a selection and flashes the
// "Clear is off" notice so the operator knows nothing happened on screen.
//   displayMode: main's 'idle' | 'content' | 'cleared' | 'logo'
// Returns { clear, deselect, flashDisarmed }.
export function escapeAction({ hasSelection = false, displayMode = 'idle', armed = true } = {}) {
  if (!armed) return { clear: false, deselect: hasSelection, flashDisarmed: true };
  const screenAlreadyClear = displayMode === 'cleared' || displayMode === 'idle';
  if (hasSelection && screenAlreadyClear) return { clear: false, deselect: true, flashDisarmed: false };
  return { clear: true, deselect: false, flashDisarmed: false };
}

// Preview is "following live" when it holds the very item that is on air. Then ↓/↑
// step the AUDIENCE too (they auto-GO), so the preview column must say so (audit S4).
// A synthetic scripture preview/live has no rundown id (null), and null === null must
// not count as following.
export function previewFollowsLive(previewItemId, liveItemId) {
  return previewItemId != null && previewItemId === liveItemId;
}
