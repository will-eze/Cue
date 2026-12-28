# Output windows, NDI out, graphics, stage and text size

Read before changing this part of Cue. Paths are shortened: `db/` and `remote/` are in `src/main/`, `output/` is `src/output/` (or `src/main/output/` for `manager.js` and the NDI files), `components/`, `panels/` and `utils/` are in `src/renderer/`, and `shared/` is in `src/`. More detail: `plan/master-reference/13-output-windows.md` and `plan/master-reference/14-ndi.md`.

## Windows and displays

- **Which display an output belongs on is decided in `shared/screen-match.js`**: by position, except while one is unplugged, when an output stays with the display it is already on (Windows slides the others into the gap).
- **macOS Sequoia ignores `fullscreen:true` in the BrowserWindow constructor when `alwaysOnTop` is also set** — call `win.setFullScreen(true)` explicitly in `did-finish-load` AND re-assert it in the `leave-full-screen` event, or output windows open as floating panels on Sequoia.
- Display matching: always `display_bounds` JSON, never `display_index`.
- Output windows receive slides via `webContents.send('slide:update', payload)`.
- **Do not recreate a channel window for a lower-third content-mode switch** — send `content:mode` IPC to the existing window; recreating drops the NDI sender.
- **A song with an all-default style saves `style_json = null`** (centre align is the default). Output/monitor `applyStyle` must treat null as `{}` and default `text-align` to **centre** — never early-return on null, or default-styled lower-third lyrics render left. Applies to `lt-core.js`, `graphics-overlay.js`, `PreviewLivePanel`.

## NDI out and hidden windows

- **Offscreen windows (NDI, stream) need `fullSize()` after they are made** (`output/manager.js`): Windows trims a new window to the desktop less the taskbar, hidden ones too, so NDI went out at 1920x1008. `benchmarks/memory/ndi-check.mjs` checks the size and frame rate.
- **Never `capturePage()` on NDI windows** — 4s+ latency. NDI uses the `paint` event; moving content paints itself at the frame rate, and `invalidate()` only repeats a STILL picture (5 fps watched, 1 fps with no receivers). Don't go back to `invalidate()` every frame: the NDI SDK compresses every frame on the CPU, ~45% of a core per idle output. An output nobody watches is drawn once a second, and goes back to full rate with an immediate repaint when a receiver joins (`setWatched` in `startNdiCapture`).
- **Offscreen windows draw only as fast as someone looks:** NDI with no viewer runs at 1 fps, the stream window at the preview's 10 fps until Go Live. Both go to full rate the moment that changes.
- **Every offscreen `paint` image must be read (`toBitmap()`) even if the frame is skipped**: unread frames are invisible to the garbage collector and piled up to 700 MB.
- **Do not reintroduce a per-frame operator capture loop.** The live monitor renders from the payload, not screen capture.
- **`capturePage()` stutters live playback** (full GPU readback contends with the program window). Multiview keeps screen-tile capture to ~1fps with an in-flight guard — don't raise the cadence or drop the guard. (NDI tiles use the cached paint frame; never `capturePage()` an NDI window.)

## Transitions, clips and backgrounds

- **Slide transitions live in the output template (`transitions.js`), gated by main.** Two rules an "improvement" must not break: (1) a fade/zoom **keeps the new background fully opaque and fades/scales only the foreground (`#content`) in** — fading the whole stage dips the background to black on every same-bg advance; (2) **any video on either side hard-cuts** (`{type:'none'}`) — two live decoders + the single-element transport clock can't cross-fade. The op live monitor renders from payload and never animates. Don't move transitions into the operator or a capture loop.
- Media transport is a single main-process clock `{active, startAt, pausedAt, loop, muted, rate}`; position = `((pausedAt ?? now) - startAt)/1000 * rate`. Every player (`media-player.js`, preview `SyncedVideo`, `transportPosition`) multiplies by `rate`; `mediaSetRate` rebases `startAt` so position stays continuous across a speed change. Do NOT add per-window `currentTime` reporting. A clip played as an item loops with the native `loop` attribute, never two elements taking turns. (Looping *backgrounds* are different: they blend with a second `<video>`, see "Background video loop blend" below.)
- **Background video loop blend: one `<video>` until ~4 s before the blend**, then a second, then the old one is dropped with its decoder (`createLoopBlendBackground`). Don't keep a standby element alive for the whole clip.
- Program audio comes from ONE screen window only (`audibleMonitor()`: the first full-screen output that is really there). When that screen is unplugged the sound moves to the next, so a page's `mute` can change while it runs (`onAudible`): don't read it once and keep it. Stage and operator preview are always silent.
- **No effect/timer may `output.go` while Logo/Clear is up (`displayMode !== 'content'`)** — `go` always flips main back to content. And don't key a re-send/advance effect on `serviceData`/`themeMap` identity: both are rebuilt on every rundown reload (adding a song), which is how Logo kept getting knocked off air. The theme re-send compares the live item's resolved-look signature; auto-advance keys on the interval value and pauses off-content.

## Graphics

- **The lower third is drawn in ONE place: `src/output/lt-core.js` (`CueLowerThird.mount(el)`)**, for the output window, the stream, the monitors and every preview (`components/LowerThirdBand.jsx`). Never draw it anywhere else.
- Broadcast-graphics overlay is an independent bus — never coupled to the program slide bus. Each slot (`nameTitle`/`ticker`/`custom`/`countdown`) holds **one occupant per destination kind** (`{screen, ndi, stream}`) so a different graphic can run In-Room vs Online vs Stream; a fire's `target` may be `'all'`, one kind, or **an array of kinds** (any combination); each window gets `overlayForKind(kind)`. The operator UI must match "what's live" by the graphic's **`id`** carried in the slot, never by text content (two graphics sharing a body would both light up).
- **Countdown/clock graphics tick in the output template, not the operator.** Main resolves an absolute anchor (`endsAt`/`startAt`) once; `graphics-overlay.js` recomputes the digits from `Date.now()`. Never stream per-second time updates over the overlay bus. The countdown overlay slot ALSO retains its authoring spec (`source`/`targetClock`/`durationSec`) alongside the resolved anchor — `applyScene` needs it to re-resolve a FRESH anchor on Scene recall (a stored absolute anchor would be stale). Don't drop those fields as unused.

## Remote Output

- **Remote Output (`remote/output-page.js`) mirrors the live PROGRAM to a browser by re-rendering the screen-kind buses with the UNMODIFIED output templates** — don't fork their logic into the shim. It hosts them in a fixed 1920×1080 `#cue-frame` CSS-`zoom`ed uniform-fit + centred (letterbox) so any-aspect device matches the auditorium screen pixel-for-pixel: keep `zoom` not `transform: scale` (re-rasterises crisp), keep `#slide-elements{transform:none!important}` to neutralise `fullscreen.js`'s `scaleSlideCanvas`, and re-home `#cue-gfx` into the frame. The page string is a backtick template literal — no stray backticks in its HTML/CSS/JS or the main build silently fails to produce `.vite/build/index.js`.

## Stage display

- **The stage display is drawn in ONE place: `src/output/stage-core.js` (`CueStage.mount(host)`).** The real window (`stage.js`), the operator monitor and the Stage layout editor (`components/StageFrame.jsx`) all mount it, so never draw a stage element anywhere else. It lays out a fixed 1920×1080 frame in a shadow root and scales it with a **transform, not zoom** (zoom re-lays text out at the small size and can move a line break). An output script can't import from the app, but the app CAN import an output script for its side effect: prefer that to a mirrored copy. Layout defaults and clean-up live in `src/shared/stage-layout.js`: a setting missing from `SETTINGS` there is silently lost on save (`stage-layout.test.mjs` checks every editor control). `benchmarks/memory/stage-check.mjs` compares all three in the real app.

## Presentation slides

- Presentation slides are drawn twice: `renderElements` in `src/output/fullscreen.js` for the screens and `PresentationCanvas` in `src/renderer/panels/PreviewLivePanel.jsx` for the operator. Change both.

## Text size

- **Words are clipped only when they are too long for their box** (`keepIn` in `text-fit.js`, run after the size is set): slanted letters, outlines and shadows reach past it. Never give a text box a fixed `overflow: hidden`. `benchmarks/memory/clip-check.mjs` checks every screen and preview.
- **`viewportScale()` in `fullscreen.js` goes by `#stage`, not the window**: the stream and Remote Output zoom a 1920×1080 stage, and the window's size there scales the words twice.
- **Three ways, one for every full-screen output: `settings.text_fit`** = `auto` (default: a comfortable size, the same all through a song) / `max` (each slide as big as its words go) / `shrink` (a line of a song never breaks: the longest line sets the size). Will chose these three. Fixed size is gone, so a theme's `fontSize` no longer sets full-screen words: `style.autoScale` (%) makes one theme bigger or smaller. Main sends the mode as `textFit` on every payload (`manager.textSizing()`). Each output's Content Size moves `auto` and `shrink`, never `max`. Slide text boxes and lower thirds keep their own sizes.
- **All fitting code is in `src/output/text-fit.js`** (`fitWords`), loaded by the output pages and imported by `FittedText.jsx`: never copy it. All three keep 5% of the screen clear and never break a word. Line breaks are picked with an Inter measurement so a theme change doesn't move them: a lyric line breaks once at most, at the space nearest its middle, and in `auto` only when that makes the words at least 25% bigger. **Every slide of a song is one size** in auto and shrink: the payload's `songText` (all its slides' words) is measured once and the fullest slide decides (`forSong`). A slide that needs less than `READABLE` (64) shrinks alone, so one long line doesn't shrink the song (Proclaim's users complain of exactly that), and under `ONE_LINE_MIN` (40) shrink breaks the line after all. `AUTO_MAX` (105) keeps short songs near long ones: raise it and songs, and narrow fonts, drift apart. After changing it, or adding a theme, run `npm run check:text` (every song theme, all three ways, real template).

## Memory

- **Keep `--optimize-for-size`** (`main/index.js`): the switch covers pages, `v8.setFlagsFromString` covers the main process.
- Measure with `footprint -p <pid>`, not RSS.
