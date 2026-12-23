// The one list of keyboard shortcuts, shown by the ? overlay and Settings › Shortcuts.
// Keys are formatted for the platform: macOS uses symbols with no separator (⌘⇧C),
// Windows/Linux spell them out (Ctrl+Shift+C). Keep this in step with the real
// handlers (OperatorView keydown, App.jsx, SongEditor handleEditorKeyDown,
// utils/lyricsClipboard.js) — it is what operators learn the app from.

export const isMac = window.cue?.platform === 'darwin';

const NAMES = isMac
  ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃' }
  : { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', ctrl: 'Ctrl' };

// combo('mod', 'shift', 'C') → '⌘⇧C' / 'Ctrl+Shift+C'
export function combo(...parts) {
  const out = parts.map((p) => NAMES[p] || p);
  return out.join(isMac ? '' : '+');
}

export const TEXT_SIZE_KEYS = { bigger: combo('alt', '+'), smaller: combo('alt', '−'), reset: combo('alt', '0') };

// `sc` = the operator's configurable bare keys { go, logo }. The Outputs on/off
// toggle has no key on purpose (one stray press closed every output and NDI sender);
// it is the transport-bar button only.
export function shortcutGroups(sc = { go: 'g', logo: 'l' }) {
  const up = (s) => (s || '').toUpperCase();
  return [
    {
      title: 'Going live',
      rows: [
        { keys: ['Space'], desc: 'Next slide on live. Stops before media, which waits for GO' },
        { keys: [up(sc.go)], desc: 'GO (Hotkeys on)' },
        { keys: [combo('mod', 'G')], desc: 'GO, with Hotkeys off too' },
        { keys: ['Esc'], desc: 'Clear the words, graphics stay up (Hotkeys on)' },
        { keys: [combo('shift', 'Esc')], desc: 'Clear everything, graphics too' },
        { keys: [combo('mod', '.')], desc: 'Clear the words, with Hotkeys off too' },
        { keys: [combo('mod', 'shift', '.')], desc: 'Clear everything, with Hotkeys off too' },
        { keys: [up(sc.logo)], desc: 'Logo' },
        { keys: [TEXT_SIZE_KEYS.bigger, TEXT_SIZE_KEYS.smaller], desc: 'Bigger / smaller text on the screen' },
        { keys: [TEXT_SIZE_KEYS.reset], desc: 'Screen text back to 100%' },
        { keys: ['Q', 'W', 'E…'], desc: 'Go live with slide 1, 2, 3… (Jump on)' },
        { keys: ['1–9'], desc: 'Scene 1 to 9' },
      ],
    },
    {
      title: 'Moving around',
      rows: [
        { keys: ['↓', '↑'], desc: 'Next / previous. Changes the screen when following live' },
        { keys: ['S', combo('mod', 'F')], desc: 'Search songs' },
        { keys: [combo('mod', 'K'), combo('mod', 'N')], desc: 'Find and add anything' },
        isMac
          ? { keys: [combo('ctrl', 'Tab'), combo('ctrl', '.')], desc: 'Next Library tab (⌃⇧Tab or ⌃, for previous)' }
          : { keys: [combo('ctrl', 'Tab')], desc: 'Next Library tab (Ctrl+Shift+Tab for previous)' },
        { keys: ['`'], desc: 'Stage controls' },
        { keys: [combo('mod', ',')], desc: 'Settings' },
        { keys: ['?'], desc: 'This list' },
        { keys: [combo('mod', '+'), combo('mod', '−')], desc: 'Make Cue bigger / smaller' },
        { keys: [combo('mod', '0')], desc: 'Cue at normal size' },
      ],
    },
    {
      title: 'Song editor',
      rows: [
        { keys: [combo('mod', 'Enter')], desc: 'New slide here' },
        { keys: ['Enter'], desc: 'After typing "Chorus", start that section' },
        { keys: [combo('alt', '↑'), combo('alt', '↓')], desc: 'Previous / next section' },
        { keys: [combo('mod', 'S')], desc: 'Save' },
        { keys: [combo('mod', 'B'), combo('mod', 'I'), combo('mod', 'U')], desc: 'Bold / italic / underline' },
      ],
    },
    {
      title: 'Copy and edit',
      rows: [
        { keys: [combo('mod', 'C')], desc: 'Copy lyrics with section labels' },
        { keys: [combo('mod', 'shift', 'C')], desc: 'Copy lyrics only' },
        { keys: [combo('mod', 'X'), combo('mod', 'V')], desc: 'Cut / paste' },
        { keys: [combo('mod', 'Z'), combo('mod', 'shift', 'Z')], desc: 'Undo / redo' },
        { keys: [combo('mod', 'A')], desc: 'Select all rundown items' },
        { keys: [combo('mod', 'D')], desc: 'Duplicate the selected rundown items' },
        { keys: ['Delete', 'Backspace'], desc: 'Remove from rundown' },
      ],
    },
  ];
}
