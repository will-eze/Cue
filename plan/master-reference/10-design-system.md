## 10. Design System

### Design philosophy
Mission-control broadcast engineering: dark, precise, information-dense. Not a consumer app. Material Design 3 semantic roles.

### Colour tokens (Tailwind custom colours in `tailwind.config.js`)

| Token | Hex | Semantic use |
|---|---|---|
| `background` / `surface` | `#0f1011` | Page background |
| `surface-container-lowest` | `#0a0b0c` | Input fields |
| `surface-container-low` | `#1a1b1d` | Panel backgrounds, modal shells |
| `surface-container` | `#1f2022` | Cards, section rows |
| `surface-container-high` | `#28292c` | Panel headers, footers, toolbars |
| `surface-container-highest` | `#333539` | Active states |
| `surface-variant` | `#303236` | Hover background |
| `outline-variant` / `outline` | `#43464b` / `#8f9298` | Dividers / secondary borders |
| `on-surface` / `on-surface-variant` | `#ededee` / `#b6b8bc` | Primary / secondary text |
| `primary` / `primary-container` | `#7db4ff` / `#2869d8` | Preview, selected, main action (blue) |
| `secondary` / `secondary-container` | `#ff8582` / `#c3222a` | On air (red) |
| `danger` | `#ff8582` | Deletes, removes or discards (the same red) |
| `tertiary` / `tertiary-container` | `#5bd885` / `#2aa953` | GO, success, active output (green) |
| `error` / `error-container` | `#ffcf5a` / `#4a4633` | Warnings and faults (yellow; the token keeps its old name) |

Red means one of two things: on air, or this removes something. Clear is neither and stays white.

**Never use:** `bg-slate-*`, `border-slate-*`, `text-indigo-*`, `bg-indigo-*`, or any purple/violet accent.

### Typography tokens

| Token | Font | Size | Weight | Treatment |
|---|---|---|---|---|
| `text-headline-md` | Cue UI | 20px / 28px | 600 | — |
| `text-display-lg` | Cue UI | 32px / 40px | 700 | tracking -0.02em |
| `text-body-md` | Cue UI | 14px / 20px | 400 | — |
| `text-label-sm` | Cue UI | 12px / 16px | 500 | — |
| `font-label-sm` | Cue UI | — | — | Pairs with `text-label-sm` |

The operator UI uses **`Cue UI` everywhere**: Atkinson Hyperlegible Next, bundled as `CueUI-*.woff2` and size-adjusted to Inter's metrics (`src/fonts/fonts.css`). The `mono`, `label-sm` and `timecode-lg` Tailwind families all resolve to it (they are names kept for existing usages, not a monospace face); use `tabular-nums` where digits must align. Slide content never uses it: output templates and every preview of a slide default to Inter.

Icons are Material Symbols, bundled in `src/renderer/assets/icons/`. Nothing is fetched from Google Fonts, and the packaged CSP has no entry for it.

Oswald is reserved for output window templates only. Do not use in operator UI.

### Spacing tokens
`xs=4px` `sm=8px` `md=16px` `lg=24px` `xl=32px` `gutter=12px`

### CSS utility classes (`src/renderer/index.css`)

| Class | Effect |
|---|---|
| `.monitor-preview` / `.monitor-live` / `.monitor-idle` | 2px blue / red / grey monitor frame. The frame is the only marking: no text label sits on the picture (the frame carries an `aria-label`). |
| `.tally-live` / `.tally-preview` | Dark red / dark blue fill on rundown rows, with a `.state-plate` badge |
| `.slide-card` + `-preview` / `-live` | Slide row in the Preview and Live lists |
| `@keyframes cue-ticker-crawl` | `translateX(0)`→`translateX(-100%)` horizontal crawl; ticker previews (gallery tiles, editor, live monitor, card thumbs) animate with it, duration = `scrollWidth/speed`, mirroring the output crawl |
| `.drag-handle` | `cursor: grab` |
| `.titlebar-drag` | `-webkit-app-region: drag` |
| `.titlebar-nodrag` | `-webkit-app-region: no-drag` |
| `.section-chip` | Section-label chip; per-type colour via `utils/lyricsClipboard.js sectionChipClass` |
| `.btn` + variant | Flat block of colour, 6px corners. `btn-primary` (blue, main action), `btn-go` (green add/apply/save), `btn-secondary` (grey), `btn-ghost` (Cancel/Close), `btn-danger` (dark red, asks first), `btn-danger-solid` (red, final delete or discard), `btn-air` (red, puts something on air). Sizes: 32px default, `btn-sm` 28px, `btn-xs` 24px. |
| `.key` | Transport keys (GO, Clear, Logo, Outputs, Stage): black until it matters, then fully lit with black lettering. `key-go` green, `key-clear` white, `key-logo` / `key-stage` blue, `key-air` red, `key-warn` yellow; `key-lit` = on. |
| `.btn-toggle` | On/off and pick-one control; `is-on` (blue, selected) / `is-on-go` (green, armed mode) / `is-on-air` (red); `btn-toggle-outline` when standalone. |
| `.btn-icon` / `.btn-icon-sm` | Icon-only button (28 / 24px); modifiers `btn-icon-outline`, `btn-icon-danger`, `is-on`. Always carries a `title`. |
| `.kit-window` family | The pop-up window from `ui/kit.jsx` (scrim, head, body, foot, 16:9 stage) |
| `.field` | Text input |
| Custom scrollbar | 6px, `surface-container-low` track, `surface-container-highest` thumb; `.no-scrollbar` hides it (output strip) |

### Component rules
- **Buttons:** use the shared `.btn*` classes above, never hand-rolled padding/colour/radius strings. Exempt: the `.key` transport, tabs, list rows, cards and switches. Buttons in one row share one height, including a search box or select beside them.
- **Pop-ups:** `PopupWindow` in `ui/kit.jsx`. Esc closes the pop-up and goes no further, because on the operator screen Esc also clears the live words.
- **Editors:** close through `useDiscardGuard(dirty, onClose)`, which asks before unsaved work is lost.
- **Status dots** are steady. An endless CSS animation makes Chromium draw 60 frames a second for the whole service; animate only while something loads.
- **Copy:** sentence case, no forced uppercase/letter-spacing on labels, no text below ~11px in chrome, no em dashes in user-facing messages, no explanatory sentences: a control makes sense from its name.
- **Borders:** `border border-outline-variant/30` on containers. `/20`–`/40` opacity suffixes preferred.
- **Border radius:** `rounded-lg` (0.25rem) for cards/panels. `rounded-xl` (0.5rem) for modals.
- **No box shadows on flat surfaces.** Depth is expressed via surface lightness levels.
- **Modals:** `fixed inset-0 bg-background/80 backdrop-blur-sm`. Container: `bg-surface-container-low rounded-xl border border-outline-variant/30 shadow-2xl ring-1 ring-white/5`.
- **Inputs:** `bg-surface-container-lowest border border-outline-variant/50 rounded-lg focus:border-primary focus:ring-1 focus:ring-primary/30`.
- **Toasts:** the one transient-notification system is `components/Toast.jsx` — a `ToastProvider` mounted once at the root (`main.jsx`) exposing `useToast()` with `success`/`error`/`info`/`show`. `show({ message, kind, duration, action: { label, onClick } })` supports an action button. A notice whose action is labelled exactly `Undo` stays at least 10 s, and `toast.undo()` runs the newest one (⌘Z in the operator view). Settings pages and the operator use it; do **not** reintroduce per-page inline toast `<div>`s. The rundown remove/clear undo and the operator's add-confirmations route through it.
- **Error boundaries:** `components/ErrorBoundary.jsx` wraps each top-level view in `App.jsx` separately, so a render throw in one view shows a recoverable fallback ("Reload UI") instead of blanking the operator — output windows are separate processes and keep running. `main.jsx` also installs `window.onerror`/`unhandledrejection` loggers.

### Responsive toolbars (`components/ResponsiveToolbar.jsx`)
Cue runs full-screen on any monitor, including small/laptop panels, so a horizontal row of controls must never render buttons off-screen. `ResponsiveToolbar` is the shared "priority-plus" primitive for dense button rows: it measures each item's natural width in a hidden off-screen row, compares it to the container's content width (via `ResizeObserver`), then adapts in two stages — (1) drop button labels to icon-only (items with `keepLabel` opt out), then (2) collapse the trailing, non-`pinned` items into a "⋯" overflow menu (an `AnchoredMenu`, portaled + clamped on-screen). It is **descriptor-driven** (an `items` array of `{ kind: 'button'|'divider'|'spacer'|'custom', id, icon, label, onClick, pinned, keepLabel, active, danger, className, render, menuRender }`) so a collapsed item can render a proper menu row. `pinned` items stay inline (primary actions like GO / Save); the menu always shows each collapsed item's icon + label so nothing reachable on a big screen becomes unreachable on a small one. Currently drives the Presentation Editor element toolbar and the Library tab bar (active tab pinned). For rows that aren't worth a full descriptor conversion, the lighter equivalent is: give the flexible middle (title/subtitle) `min-w-0 truncate` and mark action clusters `shrink-0`, so the label shrinks and the buttons keep their space — never the reverse.

---
