## 11. Operator UI Layout

```
┌─── Titlebar (38px, draggable) ───────────────────────────────────┐
│ ◯▷  │ [Operator] [Multiview] [Stream] [Stage layout] [Settings]    │  ← titlebar tabs
│ ● Live 10:42:07  [Streaming 1:12:04] [Graphics · 2 on ✕]  GO Clear Logo │ Outputs  Stage 04:12 ● │  ← transport bar (40px)
├───────────────────────────────────────────────────────────────────┤
│                                                                   │
│  ┌─── Rundown ──────┐  │  ┌─── Preview/Live ──────────────────┐ │
│  │  Service select   │  │  │ PREVIEW mon.  │  LIVE mon.        │ │
│  │  [DnD item list]  │  │  ├───────────────┼───────────────────┤ │
│  │                   │  │  │ Preview slides│  Live slides      │ │
│  └───────────────────┘  │  └───────────────────────────────────┘ │
│                                                                   │
├─── horizontal resize ─────────────────────────────────────────────┤  ← 3px drag
│  ┌─── Library (full width) ──────────────────────────────────────┐ │
│  │  [Songs][Media][Scripture][Presentations][Graphics][Scenes]   │ │  ← Ctrl+Tab / Ctrl+Shift+Tab (⌃. / ⌃, on macOS)
│  └───────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────┘
```

**Title bar mark:** `logo/cue-logo.svg` at 24px.

**Row under the monitors:** the output buttons (`OutputStrip`, one per channel, one line, scrolling sideways with no visible scrollbar) sit level with **Fit** (`TextFitButton`), **Hotkeys**, **Jump** and `?`. Fit is a menu with the three text sizes (§13); its label hides on narrow windows and it is disabled while the selected output isn't full screen.

**Monitors** fill the width of their column with no black bars and carry no "Preview" or "Live" text: the blue or red frame and the rundown badge say it.

**"Stage layout" vs "Stage"** (audit V4): the titlebar tab is the stage-display LAYOUT designer (`StageView`, View menu "Stage Layout"); the transport-bar **Stage** button is the live timer + messages popover. They used to share the name "Stage".

**Transport bar — "on air, but not on this screen"** (operator audit V1–V3, Dec 2026; `components/OnAirStatus.jsx`, decisions in the pure, unit-tested `shared/operator-status.js`). Chips sit in the bar's flexible `min-w-0` middle (they truncate; GO/Clear/Logo/Outputs/Stage keep their space):
- **Stream chip** (V1): red `Streaming 1:12:04` while live (elapsed from main's `startedAt`), yellow `Starting stream…` / `Reconnecting…` before it has been live, `Stream off for 0:45, reconnecting` after, error-red `Stream error` (never got on air after 5 tries) or `Stream stopped` (compositor gave up, `stoppedOnError` — held until clicked). Hidden when idle. Click → Stream tab.
- **Graphics chip** (V3): `Graphics · N on` — distinct broadcast graphics on air across every slot and destination kind, matched by graphic **`id`** (never text). Program Clear (Esc) doesn't touch the overlay bus, so the chip has its own ✕ → `Clear all?` Yes/No → `utils/clearAllGraphics.js`, the SAME path as the Graphics tab's "Clear all".
- **Stage button** (V2): shows the running presenter timer (`Stage 04:12`, red when over) and a red dot while a message — typed or a scheduled one inside its window — is on the stage display. Reads the same `stage:timer` / `stage:message` / `stage:schedule` pushes as the popover.

**Rundown panel header/footer** (audit H2/H3/W3, Dec 2026): the picker lists each rundown as date + title, newest first, with today's marked (`Today · Sunday service`; `utils/rundownLabel.js`, unit-tested; an auto-named rundown isn't prefixed with its own date twice). Beside it, the outlined **+ New** button creates a new RUNDOWN (it used to be an unlabelled filled `+` that read as "add item"). Items are added from the footer's **Add…** button, which opens the command palette (⌘K). Media and YouTube rows show the clip length in their sub-label (`Media · 3:42`, from `media_assets.duration_ms` / the YouTube resolver's `durationMs`).

Panel boundaries are user-resizable:
- **Horizontal** (Rundown width / Preview+Live width): default 25% / 75%, clamped 22–72%.
- **Vertical** (top panels / Library): default 62% / 38%, clamped 35–80%.
- Resize state is **persisted to `localStorage`** (`layout_h_pct`, `layout_v_pct`) — survives reloads.

---

### Shot box (audit G1, Dec 2026)

A slim, collapsible strip between the preview/live area and the Library (`components/ShotBox.jsx`): every Scene (click = recall, the same as its 1–9 key) and the broadcast graphics pinned in the Graphics tab (the pin icon on each card; settings key `shotbox_graphic_ids`, an id list, no schema change). With nothing pinned it lists every graphic. A graphic button takes it to air and, while it shows red (live, matched by graphic **id**), takes it off. It fires through `utils/graphicsFire.js`, the Graphics tab's own take/clear path, so the destination override (`cue.graphics.destOverride`), theme brand and live state are identical. Collapsed state: `localStorage cue.shotbox.collapsed`; collapsed, it still shows "N on" when graphics are live. The Graphics tab dispatches `cue:graphics-changed` after every reload and `cue:shotbox-pins` on pin changes; Scenes use `cue:scenes-changed`.

### First-run display picker (audit W5, Dec 2026)

`components/FirstRunDisplayPicker.jsx` (mounted in OperatorView) asks "Choose your output screen" on a **first install only**, when no screen channel has a monitor and no NDI output is on. `setup_display_done` is saved the moment it opens, and `initDb` saves it for any library that isn't brand new, so a relaunch or an update never brings it back. Picking a display makes a full-screen output on it. Cue's own screen is shown but can't be picked. Say "output screen", not "projector": churches use TVs and LED walls too. Rules in `utils/firstRun.js`.

**What's New** (`components/WhatsNewModal.jsx`, words in `shared/whats-new.js`) opens once after an update, never on a first install and never over a service (the same rule as the update window). `whats_new_seen` holds the last version seen. It is also in the Help menu and beside the version in Settings. **Every release with something people will notice adds an entry**, in plain words that start with what it does for them.
