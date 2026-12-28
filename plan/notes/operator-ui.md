# Operator screen

Read before changing this part of Cue. Paths are shortened: `db/` and `remote/` are in `src/main/`, `output/` is `src/output/` (or `src/main/output/` for `manager.js` and the NDI files), `components/`, `panels/` and `utils/` are in `src/renderer/`, and `shared/` is in `src/`. More detail: `plan/master-reference/10-design-system.md`, `plan/master-reference/11-operator-ui-layout.md` and `plan/master-reference/12-operator-workflow-preview-live-mechanics.md`.

## Shortcuts and undo

- **Don't hijack the OS clipboard accelerators in the operator keydown handler.** Transport is BARE keys (`G` GO, `Esc` Clear, `L` Logo — gated by the Hotkeys arm `shortcut_arm_bare`, except Logo) plus a fixed always-on modifier path: **⌘G / Ctrl+G = GO, ⌘. / Ctrl+. = Clear, ⌘⇧. = Clear everything** (`utils/transportKeys.js modKeyAction`). **⌘C is copy and must never be Clear** — an operator copying with nothing selected would blank the screen. Every other ⌘/Ctrl combo returns before `preventDefault` so copy/cut/paste/undo stay native. ⌘A is repurposed to **select all rundown items**, but MUST still defer to native select-all when text is selected (`window.getSelection()` non-empty) and stays behind the input-focus guard. Don't "simplify" these guards away.
- **The Esc KEY always clears (never un-clears); the Clear BUTTON and the remote's `clear` toggle** (`shared/program-mode.js nextClearMode`, main `clear({ force })`). Don't make the key a toggle again: a panicked double Esc brought the words back. Shift+Esc / Shift+click Clear also takes every graphic off (`utils/clearAllGraphics.js`).
- **⌘Z in the operator view runs the Undo in the newest notice** (`toast.undo()`), so give every removal a `toast.show` with an action labelled exactly `Undo`. Put items back by passing the whole removed item to `services.addItems` (`insertItem` in `db/services.js` keeps theme, loop, auto-advance and notes), never a hand-picked list of fields.
- **Every editor closes through `useDiscardGuard(dirty, onClose)`**: Esc, Cancel, ✕ and a click outside ask before unsaved work is lost.
- **Do not use `globalShortcut`** — captures at OS level, breaks typing. Shortcuts are `keydown` on `document`, suppressed when an `INPUT`/`TEXTAREA`/`contenteditable` has focus.
- **Operator zoom (⌘/Ctrl `+` `−` `0`) is owned by `main/app-menu.js` (`before-input-event`, matched by physical key code), NOT Electron's default menu roles.** The default `zoomIn` accelerator ("CommandOrControl+Plus") only matches Ctrl+Shift+= on Windows and never on layouts where `+` is its own key, so zoom-in silently died and the UI got stuck zoomed out. The app menu's zoom items use `registerAccelerator:false` so nothing double-steps; the level persists as `settings.ui_zoom_factor` and is (re)applied on every load. Keep a custom `Edit` menu with the clipboard/undo roles or ⌘C/⌘V break on macOS. Windows has no native menu bar (custom titlebar) — its titlebar menu button pops the same menu via `app-menu:popup`.
- **The shortcut list operators see (`?` overlay + Settings › Shortcuts) comes from ONE place, `utils/shortcuts.js`** (platform-formatted: `⌘⇧C` on macOS, `Ctrl+Shift+C` elsewhere). Adding/changing a shortcut? Update it there too.

## Look

- **NEVER use AI purple / indigo** (#6366F1, #4F6EF7, #818CF8, #A5B4FC or any violet/purple). No `text-indigo-*`, `bg-indigo-*`, or `bg-slate-*`. No warm amber/brown. No box shadows on flat dark surfaces. No `rounded` above `rounded-xl` in panels.
- Design language: dark, precise, mission-control broadcast engineering. Colour tokens are in `tailwind.config.js`.
- Colours mean one thing each:
  - **Red** = on air (`secondary`), or it deletes, removes or discards (`danger`: text, bins, `btn-danger`, `btn-danger-solid`, `btn-icon-danger`). Every destructive action uses it. Clear is not destructive and stays white. Warnings and faults (`error`) are yellow, never red.
  - **Blue (`primary`)** = preview / selected / main action
  - **Green (`tertiary`)** = GO / success / active output
  - **Yellow (`error`)** = errors and warnings (the token keeps its old name)
- The monitors carry no Preview or Live label (it covered lyrics): the blue or red frame and the rundown badge say it. Cue's own mark is `logo/cue-logo.svg`.
- Buttons are flat blocks of colour: no outline, gradient, bevel or shadow. Use the shared classes in `index.css`, never hand-rolled padding/colour/radius strings. Actions: `btn` + `btn-primary` (blue, main action) / `btn-go` (green add/apply/save) / `btn-secondary` (grey) / `btn-ghost` (Cancel/Close) / `btn-danger` (dark red, asks first) / `btn-danger-solid` (red, final delete or discard) / `btn-air` (red, puts something on air); sizes default 32px, `btn-sm` 28px, `btn-xs` 24px (segmented controls and chips only). On/off and pick-one: `btn btn-toggle` (+ `btn-toggle-outline` when standalone) with `is-on` (blue), `is-on-go` (green, armed) or `is-on-air` (red). Icon-only: `btn-icon` (28px) / `btn-icon-sm` (24px), with `btn-icon-outline`, `is-on`; always give them a `title`.
- The transport (GO, Clear, Logo, Outputs, Stage) uses `key`, words only, no icons: black until it matters, then fully lit with black lettering. GO green, Clear white, Logo and Stage blue, Outputs red when showing and yellow for "No screens". Tabs, list rows and cards are exempt from the button classes.
- On-air and status dots are steady, never pulsing: an endless CSS animation makes Chromium draw 60 frames a second for the whole service (measured 9.8% of a core against 1.5%). Animate only while something is loading. (Two short pulses exist today: an unconfirmed verse in `ScriptureDetectionPanel.jsx`, and a scene waiting for its key in `ScenesPanel.jsx`.)
- Typography: **`Cue UI` everywhere in the operator** (Atkinson Hyperlegible Next, bundled as `CueUI-*.woff2`, size-adjusted to Inter's metrics) — body, headlines, AND labels/chips/badges/buttons/timecodes (the `mono`/`label-sm`/`timecode-lg` tokens all map to it; use the `tabular-nums` utility where digits must align). It loads from `src/fonts/fonts.css`; keep a sans fallback. Slide content never uses it: any preview of a slide or graphic falls back to `'Inter'` explicitly, never to the inherited UI face. Preview and Live monitors are always full column width at 16:9 (no bars, no shrinking); lyrics get more room from the Library handle. Do NOT reintroduce JetBrains Mono or any monospace face for UI chrome. **Oswald is output templates only**, never the operator UI.

## Words

- **Anything wrong that is still true goes in `checkTroubles` (`output/manager.js`), with its words in `shared/troubles.js`**, never in a notice on a timer. The operator sees each until it is put right or closed. Say what the room sees, in names the operator knows, and check it is true: an output reports `up` when it still shows a file it can't load again.
- **No explanatory sentences.** A heading or control has to make sense from its name and what is around it. Under a control allow a few words at most, for a fact the operator can't see (file types, "0 = no limit"). Keep warnings about losing data, licences and access, in one short line.
- Operators read "Theme", never "Look", and "Rundown", never "Service". Change only what they read: tables, columns and code keep `services`, `service_items` and `theme_id`.
- No small label (eyebrow) above a heading, and don't swap it for a badge or a number. Delete it.

## Layout

- **The "Update Available" window never opens over a service** (`App.jsx`, only while `displayMode` is `idle`): Space and Esc stand down while any window is open. The same goes for anything else that opens by itself.
- **Refresh parts, never the layout.** Do not move or regroup the operator screen's controls to make it look better.
- **The operator view has one Fit button (a menu, beside Hotkeys and Jump), never a size bar or three buttons.** The size slider lives in Settings › Channels; ⌥+ / ⌥− / ⌥0 change it, except in `max`.
- **One height per button row** (24, 28 or 32px, including the search box or select beside the buttons). The output buttons under Live (`OutputStrip`) stay on one line, level with Hotkeys and Jump, and scroll sideways with no visible scrollbar, because a church can have many outputs.
- **Toolbars/headers must stay responsive — controls must never render off-screen on a small/laptop window.** The app shell is `overflow-hidden`, so a fixed, non-shrinking button row gets *clipped* (silently unreachable), not scrolled. A dense button row uses `components/ResponsiveToolbar.jsx` (descriptor-driven priority-plus: drops labels to icon-only, then collapses trailing non-`pinned` items into a "⋯" `AnchoredMenu`). A simpler title-plus-actions header instead gives the flexible middle `min-w-0 truncate` and marks action clusters `shrink-0` — the label shrinks, the buttons keep their space, never the reverse. Do not add a fixed-width, non-collapsing horizontal control row.

## Talking to the main process

- `window.cue.on()` returns an unsubscribe fn. Always call it in `useEffect` cleanup.
- The network remote is a virtual operator: nav commands (GO/NEXT/PREV/SELECT) are forwarded to the renderer as `remote:command` and run the SAME handlers as the keyboard. Do NOT resolve slide payloads in the main process — rundown/preview/live state lives in `OperatorView`.
- Give `dialog.showMessageBox` its window. Without one it blocks the main process on macOS, and the outputs with it.
