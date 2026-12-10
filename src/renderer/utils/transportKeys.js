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

// Actions that change or toggle what the audience sees in one press. A HELD key must
// not repeat them: a held L flips the logo on/off/on, and a held G re-airs. (Esc now
// always clears, S1, so its repeat is harmless, but one press is still one action.)
// Stepping keys (Space, arrows) still repeat so a held arrow scrolls through slides.
const NO_REPEAT = new Set(['escape', 'escapeAll', 'go', 'disarmedGo', 'logo']);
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
