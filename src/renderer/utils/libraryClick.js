// One click model for every library tab (operator audit L1 + E3). Before, each tab had
// its own rules: a presentation click opened its full-screen editor, a media double-
// click set a background, a scripture double-click went LIVE. Now:
//
//   click        → select / peek (never opens an editor, never airs, changes nothing)
//   double-click → add to the rundown
//   other actions (Edit, Use as background, Go live) → explicit buttons on the selection
//
// Scripture keeps Enter / the Go Live button = live (Decision Q2); only its double-click
// changed. Pure so the table is unit-tested (libraryClick.test.mjs) and the tooltips
// can't drift from the handlers.

export const LIBRARY_TABS = ['songs', 'media', 'presentations', 'liveInputs', 'scripture'];

export function libraryAction(tab, gesture) {
  if (!LIBRARY_TABS.includes(tab)) return null;
  if (gesture === 'click') return 'select';
  if (gesture === 'doubleClick') return 'add';
  if (gesture === 'enter') return tab === 'scripture' ? 'live' : 'add';
  return null;
}

export const LIBRARY_HINT = {
  songs: 'Click to preview the words · double-click to add to the rundown',
  media: 'Click to select · double-click to add to the rundown · drag onto a rundown song or verse to set its background · right-click for more',
  presentations: 'Click to select · double-click to add to the rundown · Edit to change the slides',
  liveInputs: 'Click to preview the feed · double-click to add to the rundown',
  scripture: 'Click to select · double-click to add to the rundown · Enter or Go Live sends it live',
};

// The media selection toggles: clicking the selected asset again deselects it.
export function nextSelection(currentId, clickedId) {
  return currentId === clickedId ? null : clickedId;
}
