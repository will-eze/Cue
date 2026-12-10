// Pure rules for the program bus's display mode under Clear (audit S1). No Electron /
// DOM deps so main (output/manager.js) and the unit tests share one truth.
//   displayMode: 'idle' | 'content' | 'cleared' | 'logo'
//
// Two ways to clear:
//   toggle (the transport-bar Clear BUTTON and the network remote's `clear`): content ↔
//     cleared, logo → cleared. A second click brings the words back, as before.
//   force  (the Esc / Shift+Esc KEYS): always lands on 'cleared'. A panicked double Esc
//     used to un-clear the words on the second press; now every press clears and only
//     GO (or the button) brings them back.
// Idle stays idle either way: nothing has been GO'd, so there is nothing to clear.
// Returns the next mode (which may equal the current one).
export function nextClearMode(displayMode, { force = false } = {}) {
  if (displayMode === 'idle') return 'idle';
  if (force) return 'cleared';
  if (displayMode === 'content') return 'cleared';
  if (displayMode === 'cleared') return 'content';
  if (displayMode === 'logo') return 'cleared';
  return displayMode;
}
