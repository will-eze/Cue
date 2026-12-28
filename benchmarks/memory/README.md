# Memory benchmark

Runs the real packaged Cue, adds one thing at a time, and records what each step costs.
Needs Node 22, `ffmpeg` and `sqlite3`. Use the same work folder for every command:

    export CUE_BENCH=~/cue-bench
    node run.mjs setup                          # once per build; about 2 minutes, 1.2 GB
    node run.mjs video photos --rounds 3        # any situations listed in situations.mjs
    node run.mjs table                          # medians, with the lowest and highest total
    node run.mjs video photos --rounds 3 --label after

After a new build, delete the app copy in `$CUE_BENCH`, set `CUE_APP` to the new app, and run setup again.
`probe.mjs` checks that the hidden windows really draw. Run it after changing `shim.cjs`.

## What is real and what isn't

- **Real:** Cue's own code, its windows, video decoding, NDI, the stream encoder. The library is a copy.
- **Pretend:** the screens. They are 1920x1080 windows far off the desktop, at normal (1x) sharpness, so a run
  never covers the screen or takes focus. `--dsf 2` runs everything at Retina sharpness instead.
- A real new version of Cue doesn't open its window over a check.
- Sound goes nowhere (`disable-audio-output`): nothing is heard and the speaker isn't held, but the sound inside Cue is real and `bad-sunday-check.mjs` measures it. Cue is told it has no camera permission. A stream run has no camera in it.

## Reading the numbers

- On a Mac, memory is the "memory footprint" Activity Monitor shows. It counts pages that were compressed or
  swapped out, so other apps using memory don't make Cue look smaller. On Windows it is private bytes.
- "macOS video decoder" is a system process that decodes Cue's video. Activity Monitor doesn't list it
  under Cue. Only ones that appeared after Cue started are counted.
- Processor use is a percentage of one core. It and dropped frames depend on what else is running, so check
  `load` in the results before comparing them. Memory is much steadier.
- Run one situation at a time. Two copies of Cue would share the memory being measured.

## The real-app checks

`build.sh` builds the app and sets up a check copy in `$CUE_BENCH`. Then `node <name>-check.mjs`: stage, text, theme-flash, themes, motion,
slides, copy, remote. Each opens Cue hidden, does the thing, and says pass or fail. `sweep-check.mjs` runs a whole service: songs, scripture,
slides, media, graphics, scenes, stage, phone remote, then quits and reopens. `--online` adds the parts that need the internet. `bad-sunday-check.mjs`
has a service go wrong: a screen unplugged, a picture or video deleted while it is up, a full disk (a small pretend one), the internet gone
during a song search and a stream, and a new version announced. It also reads what the operator is told after each. Name `screens`, `files`, `disk` or `net` to run one, about a minute each. `--long` keeps the stream down for a minute and a half. `motion-size-check.mjs` checks that motion backgrounds stay full HD on two screens. `theme-make-check.mjs` makes a theme from a background, moves its words and compares the three theme lists. `rundown-theme-check.mjs` follows the rundown's one Theme button: text, background, saving, one item, verses, Undo. `styles-check.mjs` gives a song and a verse a different look on each screen and compares the windows with every preview, the stream and the Remote Output page. `editors-check.mjs` sets every control in the song and scripture editors, on both tabs, and compares the two screens: name `song`, `verse`, `reference` or `rules` to run one part. `theme-open-check.mjs --dsf 2` times that window on a first run, before and after the pictures of motion backgrounds are made. `lag-check.mjs --dsf 2` times common clicks from cold on a sharp screen and what each leaves in memory. `finder-check.mjs` finds a song online and saves it. `paste-check.mjs` pastes a set list with songs the library lacks. `go-check.mjs` times GO to
a video's first frame. `ndi-check.mjs` checks the size and frame rate of NDI (`--4k` for a 4K one). `two-hour-check.mjs` is a whole two-hour service with all of those faults in it (`--short`: 15 minutes). Start it detached. Not covered:
anything behind a file picker, YouTube, PowerPoint, microphone, camera, and how it looks on a real second screen.

## On a Windows machine without developer tools

Nothing needs installing. In one folder (`C:\cue-bench`): the official Electron for Windows as `app\cue.exe`, Cue's `app.asar` from the Mac
build repacked with the Windows versions of better-sqlite3, @grandi/win32-x64, onnxruntime-node and @img/sharp-win32-x64, this folder under
`repo\benchmarks\memory`, the test media, and the files in `windows\`. Cue's own exe runs the scripts as Node. Over SSH, start it through a
scheduled task (`setup-task.ps1`), because programs started over SSH don't get the desktop.

**Testing a release** (from the downloaded installers, on both machines): copy `Cue.app` out of the dmg, and unpack the Windows Setup with
`7z x` instead of running it, because running it replaces the installed Cue. Then:

- `node release-check.mjs <Cue.app or unpacked folder> <work folder> <test library>`: the untouched app on a new library, then upgrading one
  from 36.0.0. Songs, rundowns and media must all still be there.
- `CUE_APP=<that app> node run.mjs setup`, then every check above.
- To run checks side by side, give each its own `CUE_BENCH` folder and `CUE_PORT` (9421, 9431), for `setup` too. Run `lag`, `go`, `copy` and
  `motion-size` alone.
