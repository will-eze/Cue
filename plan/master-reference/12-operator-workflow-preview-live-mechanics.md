## 12. Operator Workflow — Preview / Live Mechanics

Preview and live are fully independent buses. A different song can be in preview while another is live.

### State variables (in `OperatorView.jsx`)
```
previewItemId    — service_items.id currently loaded in preview
previewSlideIdx  — which section index is highlighted in preview
liveItemId       — service_items.id currently on output
liveSlideIdx     — which section index is currently on output
selectedIds      — Set of service_items.id for bulk operations (multi-select),
                   independent of preview/live; selectionAnchorRef seeds Shift-range
```

### Interaction table

| Action | Result |
|---|---|
| Single-click rundown item | Sets `previewItemId`, resets `previewSlideIdx=0`, **clears the multi-select set** and reseeds the range anchor. No live change. |
| Ctrl/Cmd-click rundown item | Toggles it in `selectedIds` (multi-select); moves the range anchor. Does not change preview/live. |
| Shift-click rundown item | Selects the contiguous range from the anchor to the clicked item. |
| Drag on the rundown list (not the drag handle) | Marquee-select: hit-tests each row's rect, replacing `selectedIds`. dnd-kit reorder is unaffected (its listeners live only on the `.drag-handle`). |
| ⌘A / Ctrl+A | Selects **all** rundown items. Keyed on the OS clipboard modifier; defers to native select-all only when text is selected (clipboard rule). |
| Esc (with a selection) | **Clears first** (armed/flash gate), keeping `selectedIds`; the NEXT Esc — once the screen is `cleared` (or `idle`, nothing aired) — drops the selection. The emergency key has no hidden precondition (audit S5, Dec 2026; it used to only deselect), and a panicked double-press goes clear → deselect, never clear → un-clear. Disarmed: deselects and flashes the "Clear is off" pill. Rules: `utils/transportKeys.js escapeAction` (unit-tested). |
| Click outside the rundown panel | Clears `selectedIds` (disabled while the bulk-background picker — a portal'd modal operating on the selection — is open). |
| Double-click rundown item | Sets `previewItemId`, sends slide 0 to live. |
| Single-click in Preview Slides list | Updates `previewSlideIdx`. Preview monitor only. |
| Double-click in Preview Slides list | Sends that slide to live. |
| Single-click in Live Slides list | Sends that slide to live immediately. |
| GO button / bare G key | Sends `previewItem[previewSlideIdx]` to live. The bare `G` fires only when the keys are **armed** (see below); disarmed it's ignored. |
| Space | Advances **live** forward (`handleNextLiveSlide`): next live slide; at the last slide it rolls into the next rundown item **only if that item is words** (song / scripture / slide / presentation). It **stops before** `media` (video or image), `youtube` and `live-input` items (audit S3, Dec 2026): nothing airs, the item is staged in preview (when preview was following live or empty) and a toast says to press GO. Crossing never overwrites a DIFFERENT item the operator staged in preview. A one-line hint under the live slide list (shown on the last slide) says what the next Space does (`Space → Name`, `Space stops here…`, `Last item`). Auto-advance (opt-in loops) still crosses into media. Rules: `utils/transportKeys.js spaceBoundary / previewMovesWithLive / spaceHint` (unit-tested). If nothing is live, GOes the current preview. |
| ↓ arrow | `previewSlideIdx++`. Auto-GOes to live if `previewItemId === liveItemId`. At last slide → loads next rundown item. |
| ↑ arrow | `previewSlideIdx--`. Auto-GOes to live if `previewItemId === liveItemId`. At first slide → loads previous rundown item at its last slide. |
| (preview = live) | While `previewItemId === liveItemId` (`transportKeys.previewFollowsLive`; two null ids — scripture — never count) and the item has more than one slide, the preview column's header row turns red and reads "Following live · ↓↑ change the screen" (`PreviewLivePanel` prop `previewFollowsLive`), so the arrows' auto-GO is never silent (audit S4). |
| Escape (bare) | `output:clear({ force: true })` — the KEY always clears and never un-clears (audit S1, Dec 2026: a panicked double Esc used to bring the words back). Lands on `cleared` from `content` or `logo`; idle stays idle. Hides the words only: background stays, and broadcast graphics (independent overlay bus) stay up. GO or the Clear button restores. Fires only when armed; disarmed it's ignored (and flashes a "disarmed" notice). |
| Shift+Esc | **Clear everything** (S1): force-clear the words AND take every broadcast graphic off every destination (`utils/clearAllGraphics.js`, the Graphics tab's "Clear all" path). Armed only. Shift+click on the transport-bar Clear button does the same. |
| Clear button / remote `clear` | Still a TOGGLE (`content ↔ cleared`, `logo → cleared`): a second click brings the words back. Rules in `shared/program-mode.js nextClearMode` (unit-tested). |
| L key | `output:logo`. |
| ⌥+ / ⌥− / ⌥0 (Alt on Windows) | Bigger / smaller / 100% Content Size on the selected full-screen output. Works in `fixed` text size only; otherwise a notice says so (§13). |
| ⌘Z / Ctrl+Z | Runs the Undo in the newest notice (`toast.undo()`), so a removed rundown item comes back with its theme, loop, auto-advance and notes (`insertItem` in `db/services.js`). |
| S key | Focuses the song search input in LibraryPanel (the GHS number field when the GHS folder is active). |
| ⌘G / Ctrl+G · ⌘. / Ctrl+. · ⌘⇧. | **The always-on transport path** (audit S6, Dec 2026): GO, Clear (forced, never a toggle) and Clear everything. They fire whether the bare Hotkeys are armed or not, so with Hotkeys off there is still a deliberate keyboard GO/Clear. `.` is matched by `code === 'Period'` too (Shift turns `key` into `>`). Behind the input-focus guard; operator view only; a held combo doesn't repeat. Rules: `utils/transportKeys.js modKeyAction`. |
| ⌘/Ctrl + anything else | No transport. ⌘C is copy and is **never** Clear (an operator copying with nothing selected would blank the screen). The OS modifier otherwise does standard app shortcuts (clipboard, undo, ⌘K, ⌘F, ⌘N, ⌘D, ⌘A). |
| Outputs on/off | **No key** (the bare `O` was removed, audit S2 Dec 2026: it closed every output window and NDI sender on one stray press). Transport-bar Outputs button only, plus the remote's explicit `live` command. The old `keyboard_live` setting is ignored. |
| Number key 1–9 | Recalls the scene bound to that hotkey (`window.cue.scenes.apply` → `applyScene`, §13). No modifier; only fires when a scene holds that `hotkey`. |
| ⌘K / Ctrl+K | Toggles the command palette (`CommandPalette.jsx`) — works from anywhere, even mid-typing. |
| Ctrl+Tab / Ctrl+Shift+Tab (and ⌃. / ⌃, on macOS) | Next / previous Library tab (`LibraryPanel` cycles via an imperative `cycleTabRef`). |
| Q W E R T Y U I P A D F H J K (armed) | Positional verse/slide jump — airs slide N of the **live** item (`handleJumpLiveSlide`). Armed via `shortcut_arm_jump` (default off); the set skips S/G/L, O (the retired Outputs key — kept out so the learned letters don't shift) and the 1–9 scene keys. The live `SlideList` shows each slide's letter. |
| ? | Toggles the keyboard-shortcut overlay (`ShortcutsOverlay.jsx`). |
| Library, every tab (audit L1 + E3, Dec 2026) | **One click model** (`utils/libraryClick.js`): click = select / peek, double-click = add to the rundown. Nothing in the library airs or opens an editor on a click. A click opens a pop-up with the real thing at full size (`components/LibraryPreview.jsx`): a song's words with **Copy song**, a media item, a theme, a presentation's slides. Looking never airs. The media pop-up has **Add to rundown** and **Use as background** (the old double-click: the selected rundown item(s), else the **previewed** song/scripture item, via `services.setItemBackground` with an Undo toast; locked songs and other item types are skipped with a notice); drag onto a rundown item still sets its background. Presentations: click selects, **Edit** is a button on the card (a click used to open the full-screen editor). Live inputs: click previews the feed. Scripture: double-click adds the verse to the rundown (it used to go live); **Enter / Go Live still send it live** (Decision Q2), ↑/↓ in the list unchanged. |

### Keyboard shortcuts
Registered as a `keydown` listener on `document` inside `OperatorView`. **Not** `globalShortcut`. The listener checks `document.activeElement` — suppressed when an `INPUT`, `TEXTAREA`, or `contenteditable` has focus.

Two ref patterns used to avoid stale closures:
- `shortcutRef.current` — assigned on every render (not in `useEffect`) so the handler always captures the latest state
- `shortcutsRef.current` — holds configurable key bindings loaded from settings DB (incl. `armBare`); reloads on `bgRefreshTick` changes
- `scenesRef.current` — the scene list for number-key recall; reloaded on `bgRefreshTick` and on the `cue:scenes-changed` window event the Scenes panel dispatches after a mutation
- `overlayOpenRef.current` — set on every render to `helpOpen || paletteOpen`; while an overlay is open the handler returns early so operator shortcuts don't fire underneath it (the overlay owns Esc/arrows).

**OS-modifier globals first.** `⌘K`/`Ctrl+K` (command palette) and the Library tab nav (`Ctrl+Tab`/`Ctrl+Shift+Tab`, plus `⌃.`/`⌃,` on macOS) are handled at the very top of the keydown, *before* the input guard — so they work even while typing. `⌘K` is checked before the overlay guard (so it can toggle the palette closed); the tab-nav keys after it.

**Modifier priority:** OS-modifier combos (`⌘` on macOS, `Ctrl` elsewhere) are checked first and do app actions plus the fixed ⌘G / ⌘. / ⌘⇧. transport; if any modifier other than Shift is held, the bare-key transport is skipped (Shift reaches it for Shift+Esc).

**Bare-key dispatch is pure.** `utils/transportKeys.js bareKeyAction(key, sc)` maps a bare key to an action name (there is deliberately no Outputs action; a legacy `keyboard_live` value is ignored) and OperatorView only runs the side effect. **A held Esc / G / L (or ⌘G / ⌘.) does not auto-repeat** (`ignoreAutoRepeat`): Logo is a toggle, so OS key repeat flickered it on and off; one press is one action. Space and the arrows still repeat. Unit tests: `transportKeys.test.mjs` (in `npm test`).

**Arm bare GO / Clear (`shortcut_arm_bare`, default true).** When armed, the bare `G` (GO) and `Esc` (Clear) fire on a single press. When disarmed, those two bare keys are ignored — a stray keystroke can't reach air — and the operator shows a brief "disarmed" pill; the operator uses ⌘G / ⌘. (Ctrl+G / Ctrl+. on Windows) or the on-screen GO / Clear buttons (S6). Space, the arrows and the Logo key are never gated. Toggle lives on the operator's Hotkeys chip and in Settings → Shortcuts. (Earlier double-press arming was replaced by this on/off arm switch.)

**Command palette & cheatsheet.** `CommandPalette.jsx` (⌘K) is a cross-category launcher: one query searches Songs (`songs.search`), Scripture (`bible.resolve` on a typed ref like "John 3:16"), Scenes, Presentations and Media; Enter runs the result's primary action (add to rundown, or apply a scene) reusing the operator's existing `handleAdd*` handlers, then closes. `ShortcutsOverlay.jsx` (`?` key, or the `?` button beside the Hotkeys/Jump chips; also Settings → Shortcuts "View All") and the Settings › Shortcuts list both render from ONE source, `utils/shortcuts.js shortcutGroups(sc)`, formatted per platform by `combo()` (`⌘⇧C` on macOS, `Ctrl+Shift+C` elsewhere). A new or changed shortcut must be added there. On Windows the Library tab-cycling keys avoid `Ctrl+,` (no clash with Settings).

**Hotkeys / Jump chips** are always rendered in the operator (not only when armed), each with a tooltip explaining what arming does, so the feature is discoverable.

**Clipboard accelerators pass through.** Transport never uses ⌘C/⌘X/⌘V/⌘Z: the modifier branch only claims ⌘A (select all rundown items, deferring to native select-all when text is selected), ⌘Z (only when a notice offers Undo), ⌘F, ⌘N, ⌘D and the ⌘G / ⌘. transport; every other combo returns without `preventDefault`, so Chromium performs the native clipboard/undo op. (Before the Dec 2026 keyboard rework the default Clear was ⌘C with a selection check; that binding is gone and must not come back.)

**⌘A / Ctrl+A → select-all rundown items.** Handled near the top of the keydown (after the input guard, keyed on the OS clipboard modifier so it is independent of the configured shortcut modifier) — it `preventDefault`s and selects every rundown item via `handleSelectAll`, **unless** there is an active text selection, in which case it returns to let native select-all win. The input guard already excludes text fields, so ⌘A in an input is native.

**Verse/slide jump keys (`shortcut_arm_jump`, default off).** When armed, the positional set `Q W E R T Y U I O P A D F H J K` airs slide 1, 2, 3 … of the **live** item (`handleJumpLiveSlide`) — direct on-air navigation, not stepping. The set is fixed and positional (same muscle memory every service) and deliberately skips the bare operator keys (S/G/L) and the 1–9 scene keys; out-of-range presses are no-ops. The live-column `SlideList` renders each slide's assigned letter when armed. Toggle in Settings → Shortcuts.

**Zoom (⌘/Ctrl `+` `−` `0`)** is not a renderer shortcut: `main/app-menu.js` handles it in the operator window's `before-input-event` (before the page and the menu), matching physical key codes (`Equal`/`NumpadAdd`, `Minus`/`NumpadSubtract`, `Digit0`/`Numpad0`) plus the produced character, so it works on every keyboard layout, with or without Shift, and inside text fields. Electron's default zoom roles are not used — their "CommandOrControl+Plus" accelerator never matched an unshifted `=` on Windows. The menu's zoom items display the shortcuts with `registerAccelerator:false`. Zoom applies to the operator window only; output windows stay 1:1.

**Do not use `globalShortcut`** — it captures at OS level and prevents typing G, L, Space in any input field system-wide.

### Resuming after an operator-window reload
Output windows survive an operator crash and stay on air. `OperatorView` saves its place to main (`operatorSession.save`) as it changes, and on mount `resumePlan` restores the rundown, preview and live markers that still hold: a deleted item, an idle output or a slide past the end is dropped. It never sends anything to air, and it never overwrites the saved session before reading it back. After repeated crashes main shows a dialog (Try again / Quit) parented to the window, because an unparented box blocks the main process and freezes every output.

### Live look re-send (theme changes)
When the resolved theme cascade changes while a song or scripture is live, OperatorView re-sends the live payload so the audience output picks up the new look. `themeMap` is rebuilt as a new object on every `serviceData` reload, so the effect compares a signature of the live item's `effectiveTheme(...)` against the look it went live with (recorded on every live item change) and re-sends only when it differs. It never re-sends while `displayMode !== 'content'` — `output.go` always switches main to `content`, so a re-send under Logo / Clear would take them off air.

### Auto-advance / timed loops
A rundown item can carry a per-slide auto-advance interval (`service_items.advance_seconds`, set from the RundownPanel context menu → Auto-Advance modal). When that item is live, a `useEffect` keyed on `(liveItemId, liveSlideIdx, liveScripture, liveAdvanceSecs, displayMode)` arms one `setTimeout`; on fire it calls `handleAutoAdvance` via `shortcutRef.current`. The effect re-runs on every live slide/item change, so each advance restarts the countdown. It is keyed on the live item's interval VALUE, not `serviceData`, so a rundown reload (adding/reordering items) does not restart the countdown. It only arms while `displayMode === 'content'` — Logo / Clear pause it (an advance would `output.go` and knock them off air) and returning to content restarts a full interval; scripture-live (synthetic, not in the rundown) and items without an interval are skipped. `handleAutoAdvance` reads the live item's `advance_loop`/`advance_wrap`: `'item'` bounces back to slide 0 of the same item (forever); `'rundown'` steps forward like Space and, at the end of the rundown, wraps to the first item or stops based on `advance_wrap` (stopping = no state change = no new timer). The whole feature is renderer-side — it reuses the same handlers as the keyboard/remote, never resolving slides in main.

### Section labels (numbered verses)
`utils/sectionLabels.js` is the single source of truth. A section type is numbered only when it repeats within the song — three verses → "Verse 1 / Verse 2 / Verse 3", a lone chorus stays "Chorus" (numbering is derived from the ordered list, never stored). `buildPayload`/`nextSlideInfo` use `labelForSlide()` so the stage/confidence display gets the numbered `sectionLabel`; `SlideList` (abbrev forms) and the song editor's ordinal badge use it too. Scripture/media slides pass through unchanged (each "type" is unique → no number). For songs, `getSlides()` first runs `expandSongSections()` (§8) so a split section becomes several navigable slides (GO/NEXT/PREV/SELECT operate per-slide, so parts are free); each carries a per-part `_label`/`_labelAbbr` that `labelForSlide`/`slidesForRemote`/`SlideList` prefer over the recomputed ordinal — all parts of a split verse keep the same label.

### Network remote integration
`OperatorView` listens for `remote:command` and routes go/clear/logo/next/prev/live/select to the same handlers as the keyboard (the remote is a "virtual operator", so UI state stays in sync — it is always mounted, CSS-hidden when off-view). `handlePrevLiveSlide` mirrors the space-driven `handleNextLiveSlide` backwards; `handleRemoteSelect(itemId, slideIdx?)` jumps live to an item (or a specific slide). A `useEffect` pushes the rundown (`slidesForRemote` per item) + selection to the server via `window.cue.remote.pushNavState` whenever it changes.

### Rundown multi-select & bulk operations
`OperatorView` owns `selectedIds` (a Set) and the bulk handlers; `RundownPanel` renders the interactions and bar. Selection is built by Ctrl/Cmd-click (toggle), Shift-click (range from `selectionAnchorRef`), marquee drag (viewport-coord rectangle hit-testing each row's `data-item-id` rect), and ⌘A (all). A marquee sets `suppressClickRef` so the trailing click doesn't reset the selection; it starts on any list mousedown **except** the `.drag-handle` (dnd-kit's only drag source), so reorder and marquee never conflict. Selected rows get a blue inset ring (distinct from preview's left-tally and live's red). A **bulk-action bar** appears at 2+ selected: *Background* (reuses `MediaPickerModal` → `handleBulkSetBackground`, applying `services.setItemBackground` per item, **skipping locked songs and non-song/scripture**, reporting the skipped count) and *Delete* (inline two-step confirm → `handleBulkDelete`). Selection clears on Esc, on a click outside the panel root (disabled while the bulk picker is open), or after a bulk delete. There is deliberately **no bare-key bulk delete** (live-show safety) — deletion is only via the bar's confirm.

### Editor undo/redo (`utils/useEditHistory.js`)
All four editors (`SongEditor`, `ScriptureEditor`, `GraphicsEditor`, `PresentationEditor`) share `useEditHistory(initial)` → `{ state, set, reset, undo, redo, canUndo, canRedo }`: a bounded (50-deep) past/present/future stack holding the editor's working document, committed to the DB only on Save (session-local, no IPC). `set(updater, coalesceTag)` merges a rapid run of same-tag edits (typing, slider drags) into one undo step; `reset()` seeds the initial DB load without recording a step. **The reducer must stay pure — coalesce bookkeeping happens in the `set`/`undo`/`redo` function bodies, never inside the `setHist` updater, because React StrictMode double-invokes the updater in dev and a ref mutation there clobbers the first snapshot** (the bug that made coalesced lyric typing record no undo step). `useUndoRedoKeys(undo, redo)` binds ⌘Z / ⌘⇧Z at the document capture phase (`stopPropagation`, Z only — never ⌘C/⌘X/⌘A) so it beats both the operator keydown and native text undo. `UndoRedoButtons.jsx` is the shared toolbar pair. SongEditor's contentEditable is uncontrolled: lyric input flushes into `sections` through history (coalesced per section), and undo/redo bump a `domSyncTick` that re-renders the active section's DOM from the restored state.

### Customisable top bar (`App.jsx` + `TopBarTabs.jsx`)
The top nav is data-driven: fixed Operator/Multiview/Stream/Settings tabs plus operator-pinned **extra** tabs (deep-links to Settings subsections, `settings:<id>`), persisted in the `topbar_tabs` settings key (capped at 6). `TopBarTabs` renders the extras (dnd-kit horizontal reorder, 5px activation so a click still navigates; ×-to-unpin) and a `+` picker of unpinned `SECTIONS` (exported from `SettingsView`) with a Reset-to-default. `navigateTo(tabId)` routes base views and `settings:<section>` deep-links (preserving the leave-Settings `bgRefreshTick` bump); `SettingsView` accepts `initialSection` + a `sectionNonce` and smooth-scrolls to that section (the nonce re-fires the scroll on re-click).

---


### Section headers (v37, audit W2)

A rundown can hold `header` items: slim divider rows ("Worship", "Word") with the label in `content`. They never air and never enter preview (a click only selects the row; double-click renames inline). Space, ↓/↑, the remote's NEXT/PREV/SELECT and auto-advance all step over them (`nextAirableIndex`, and `spaceBoundary` looks past them), and the auto-advance wrap target is the first non-header item. Add one from the command palette ("Add section header: …") or a row's context menu ("Add Section Header Above", which inserts it and opens the rename). Renames go through `services.setItemContent`, which main allows only for `header` and `slide` items. The footer item count excludes headers.

### Quick text slides (audit W4) and Duplicate rundown (W1)

**Quick text:** type a notice in the command palette and pick "Quick text slide: …" — `QuickTextModal` opens pre-filled (multi-line; ⌘/Ctrl+Enter adds). It adds a `slide` item (`content` = the text, tidied by `utils/quickText.js normaliseQuickText`), styled by the slide theme like any slide. Right-click a slide row → "Edit Text…" reopens it; the save goes through `services.setItemContent` (header/slide only). Editing a slide that is on air does not re-send it: the new text shows on the next GO, so nothing changes on screen unasked.

**Duplicate rundown:** the copy icon in the rundown header (`services.duplicate`, rules in `shared/rundown-copy.js`) makes "<title> (copy)" dated today with every item and its per-item settings plus the rundown theme, and switches to it. YouTube cues are single-use and are left out (the toast says how many).

### Item settings row (audit H1)

Under the preview slide list, `components/ItemSettingsRow.jsx` shows chips for the item in PREVIEW: background override (songs/scripture; "Locked" for a locked song), per-item theme (songs/scripture), auto-advance (every item but headers) and loop (media/YouTube). Each opens the same picker/modal as the rundown context menu (`MediaPickerModal`, the theme list, `AutoAdvanceModal`) and writes through the same services calls; the background write is shared (`utils/itemSettings.js setItemBackgroundOverride`, item override + the song's own background, as the context menu always did). It sits at the foot of the preview column so the two slide lists still start level. Nothing here airs.

### Transport over the editors (audit E1)

The song, scripture, presentation and graphics editors are full-screen and register `useEditorGuard()` (not `useModalGuard()`): still a modal for the bare keys (Space types, Esc closes the editor, G types), but while the only things open are editors (`guardState.onlyEditorsOpen()`), `components/EditorTransportStrip.jsx` floats a pill at the bottom centre above them (on-air state, live item + slide n/N, Prev / Next on the live item, Logo, Clear) and the ⌘G / ⌘. / ⌘⇧. chords still GO / Clear / Clear everything, even with the caret in a field. A picker or menu opened inside an editor makes it "more than editors" and the chords stand down until it closes. The strip's buttons never take focus, so the editor keeps its caret. Decision: bare Space/Esc are NOT let through the editor (the audit offered it); Esc closing the editor and also blanking the screen is the exact mistake the modal guard exists to stop.
