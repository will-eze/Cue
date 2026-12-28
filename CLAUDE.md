# Cue

One Electron app for a live service: worship lyrics (instead of EasyWorship or ProPresenter) and broadcast graphics (instead of UNO), both running at once. An audience is watching what it puts out, so a rule here usually marks something that went wrong on air.

This file holds the rules you would break without being told. The detail and the reasons are in `plan/notes/`. **Before you change a part of the app, read its note** (table at the end). Deep reference: `plan/master-reference/00-index.md`.

## Before you start

- **Check you have version 37 or later.** If `src/output/text-fit.js` is missing you are in an old checkout, and this file describes code you don't have. Stop and work from `main`.
- **`npm start` opens the real library** (`~/Library/Application Support/Cue/cue.db`, the installed app's own). To try things, start a packaged build with `--user-data-dir=<test folder>`, the way `benchmarks/memory/release-check.mjs` does. Never test on the installed Cue or its library.
- **The repository is public.** No names, contact details, keys, church documents or lyrics fetched online, here or in the notes.
- Push, tag and release only when Will asks for it.
- Leave uncommitted work you did not make as it is.

## Commands

Node 22 (`.nvmrc`).

- `npm start`: dev app. `npm run package`: bundle, the quick packaging check. `npm run make`: installer.
- `npm test`: every unit test. A new test file runs only once you add it to that script.
- `npm run check:text`, `npm run check:themes`, `npm run check:motion`: after changing text sizing, a theme or a motion background.
- `npm run rebuild`: after an Electron version bump.
- Checks in the real app: `benchmarks/memory/README.md`. Run `bad-sunday-check.mjs` there after touching displays, media serving, disk writes or the stream. Parser scores: `benchmarks/parsers/*.mjs`.

## Never

### Security
- `nodeIntegration: false` in every window. Pages reach Node and the database only through `window.cue` (`src/main/preload.js`).
- The remote server (`src/main/remote/`) listens on `127.0.0.1` unless the operator opts in to the network. Every `/api/*` request needs the control token, and it only calls manager and IPC functions, never Node or the database directly. View-only `/output*` has its own `remote_view_token`. Keep the two tokens separate.
- Keep the `isUnderUserData()` check in `cue-media://` and `cue-thumb://` (`src/main/index.js`) and in `src/main/remote/media-serve.js`. Without it a crafted address reads any file on the computer.
- The Content-Security-Policy in `src/main/index.js` exists only in packaged builds. If a page fetches from a new address, add it there, or it works in `npm start` and fails for everyone else. Keep `modulePreload: { polyfill: false }` in `vite.renderer.config.js`.

### Media
- Never `file://` for media. Always `cue-media://localhost/path`, built with `src/renderer/utils/mediaUrl.js`. Three slashes fail silently.
- Stream files from disk. Never read a video, or a fixed-size piece of one, into a `Buffer`.
- A new place that stores a media id must be added to `findUnused()` in `src/main/db/media.js`, or the cleanup tool deletes the file.
- Show pictures with `<Picture>`, and thumbnails with `<MediaThumb>`. Preview never plays a video.

### On air
- No effect or timer may call `output.go` while Logo or Clear is up. It puts the words back on screen.
- Never `capturePage()` an NDI window, and never capture the screen for the operator's monitors. They draw from the payload.
- Never close and remake an output window to switch what a lower third shows. It drops the NDI connection.
- Never destroy an NDI receiver while it is reading a frame. The whole app dies with no error.
- Room sound and stream sound are separate. Never join them, and never use `createMediaElementSource()`.
- Speech heard part-way through a sentence never goes on air by itself.
- Nothing opens by itself over a service: Space and Esc stand down while a window is open.
- Esc always clears. ⌘C is always copy, never Clear. Never use `globalShortcut`.

### Data
- Songs, themes and backgrounds are looked up live. Never copy a theme or a default background into a song.
- A song's played order is stored as positions, never section ids: ids change on every save.
- YouTube videos are never kept: not in `media_assets`, not in backups, not after a restart.
- The copy Cue makes when it quits (`autoSnapshot()`) is the database only. Adding media would hang the quit.

### Downloads and other sites
- Never make Cue fetch a speech model unasked. The graphics-chip models download only from their button in Settings.
- Never get round a site that refuses apps (Genius is one). The operator opens it in their own browser.

## One place for each job

Change these. Never write a second copy.

| Job | Where |
|---|---|
| Size of the words on screen | `src/output/text-fit.js` |
| Stage display | `src/output/stage-core.js` |
| Lower third | `src/output/lt-core.js` |
| What the operator is told is wrong | `checkTroubles` in `src/main/output/manager.js`, words in `src/shared/troubles.js` |
| Writing a file | `src/main/disk.js` (the disk can be full) |
| Lyrics into verses and choruses | `src/shared/lyrics-parse.js` |
| Verses into slides (the `⁂` break) | `src/renderer/utils/sectionLabels.js` |
| Set list matching | `src/shared/setlist-match.js` |
| List of themes, theme editor | `src/renderer/components/ThemeBrowser.jsx`, `src/renderer/components/ThemeEditor.jsx` |
| Shortcut list operators see | `src/renderer/utils/shortcuts.js` |
| Buttons | the classes in `src/renderer/index.css` |

Output pages can't import from the app, so a few pieces are kept in two places on purpose. Change both sides: `programFit` (`plan/notes/streaming.md`), `resolveLtStyle` and the theme treatments (`plan/notes/themes.md`), and the drawing of presentation slides (`plan/notes/outputs.md`).

## How it should look and read

- Improve the parts, never the layout. Don't move or regroup the operator screen's controls.
- Dark and flat, like broadcast hardware. No purple, indigo, slate, amber or brown. Buttons are flat blocks of colour.
- Red is on air or deletes something. Blue is preview, selected or the main action. Green is GO or success. Yellow is a warning.
- No sentences explaining a control, and no small label above a heading.
- Operators read "Theme" and "Rundown", never "Look" or "Service". The database keeps its own names.
- Every control must be reachable in a small window.
- Every removal offers `Undo`, and every editor asks before losing work.
- It must run well on an 8 GB computer with a slow processor.

## Which note to read

| You are changing | Read | Then run |
|---|---|---|
| Pictures, videos, thumbnails, motion backgrounds, the remote server | `plan/notes/media.md` | `npm run check:motion` |
| Output windows, NDI out, transitions, graphics, stage, text size, memory | `plan/notes/outputs.md` | `npm run check:text` |
| Streaming, NDI in, sound, camera | `plan/notes/streaming.md` | `benchmarks/memory/ndi-check.mjs` |
| YouTube | `plan/notes/youtube.md` | |
| Operator screen, shortcuts, buttons, toolbars | `plan/notes/operator-ui.md` | `npm test` |
| Themes and backgrounds | `plan/notes/themes.md` | `npm run check:themes`, `npm run check:text` |
| Songs, lyrics, imports, sheet music, set lists | `plan/notes/songs.md` | `npm test`, `benchmarks/parsers/files.mjs` |
| Listening for scripture | `plan/notes/scripture-detection.md` | `npm test`, `benchmarks/parsers/spoken.mjs` |
| Packages, version numbers, the updater, a release | `plan/notes/release.md` | `npm run package` |
| Database tables | `plan/master-reference/05-database.md` | |

When a change makes a line here or in a note untrue, fix that line in the same commit.
