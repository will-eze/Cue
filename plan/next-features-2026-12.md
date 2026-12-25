# Next features: plan, 23 December 2026

**Where it stands (25 December 2026, v37.12.0):** every part is built and released from `main`. Part 7 at the end is Will's feedback on 37.10.0 and what was
done. 37.12.0 rebuilt the built-in motion themes on the new backgrounds: 17 designs, 51 colours, general subjects only.

Build order: **0 Benchmark, 1 Stage, 2 Text size, 3 Memory, 4 Motion backgrounds, 5 Themes.**
Themes go last because they need the text size rules and the motion backgrounds.

## What Will decided, 23 December

- **Auto fit depends on the font and on how long the lyrics are.** It fits all the words on screen with
  sensible padding. Some difference between fonts is fine, as long as it isn't massive.
- **Themes can set their own text size.** One theme may be meant to look much larger than the others.
- **Weak themes are cut**, Valley Road first.
- **Lighter mode never turns itself on.** When memory runs short, a pop-up recommends it.
- **Benchmark before fixing memory:** find what is going badly and why.
- One Cue, no second installer.

---

## 0. Benchmark: what uses the memory, and why

No memory fix is written until this is done. It ends in one table, worst first:
**what, how much, why, the fix, what the operator would lose.**

**Step 1: measure one thing at a time.** Start Cue on the test library, record, add one thing, record
again. The difference is what that thing costs.

| Situation | What it shows |
|---|---|
| Just opened, nothing live | The cost of Cue itself |
| Song, photo and video in Preview, then Live, outputs off | The operator monitors |
| One screen, then two, then a stage display | The cost of each output |
| Video background on one screen, then two | Whether the same video is decoded again each time |
| 1080p, 4K and very large photos | Whether originals are held at full size |
| NDI with nobody watching, then watched | The NDI copy |
| Stream tab open, then streaming | The stream window and ffmpeg |
| Multiview open | Screenshots |
| Detection on, then off again | The speech models, and whether they are really let go |
| Each editor and importer opened, then closed | What stays behind after closing |

Record memory per process, processor use and dropped video frames. Repeat each one three times.

**Step 2: find out why.** For the worst five, look inside: a heap snapshot for the app's own data, and
Chromium's memory trace for pictures, video and graphics memory.

**Step 3: look for leaks.** Run a pretend service: 200 slide changes, 20 background changes, a theme
change every few minutes. Memory should settle. If it keeps climbing, that comes first.

**Step 4: a weak Windows laptop.** Will's MacBook Air covers 8 GB on a Mac. Old Windows machines are where
people struggle, and they share memory with the graphics chip. Will needs to lend or name one.

- Scripts go in `benchmarks/memory/`, so the same run gives the "after" figures. Each situation takes
  under a minute. The leak run is longer.
- Use a copy of `out/look/test-library`, never Will's real library. Picture paths in its `cue.db` are
  absolute, so rewrite them in the copy. Launch helpers are in `out/look/tools`.
- One reading so far, from the open Cue Preview on 23 Dec: about 417 MB. Graphics process 180, operator
  window 114, main 66, a second window 31, the rest 26. The Stream tab was probably open. It is one
  reading in an unknown state, so don't use it as the "before".

---

## 1. Stage display: one renderer instead of three

### What is wrong

The stage is drawn by three separate pieces of code. Multiview is a screenshot of the real
window, so it is the honest one. The other two are imitations with their own numbers.

| | Real screen (and Multiview) | Operator monitor | Stage editor |
|---|---|---|---|
| Code | `src/output/stage.js` | `StageMonitor` in `PreviewLivePanel.jsx:292` | `ElementContent` in `StageLayoutEditor.jsx` |
| Clock size | fills its box, 79 | always 48 | small, capped at 40 on the canvas |
| Timer size | 70 | always 48 | as above |
| Next line | 40 | always 26 | capped at 26 on the canvas |
| Timer and message | live | always "00:00" and "NO MESSAGES" | sample text |
| Next line at the end of a song | first line of the next item | blank | sample text |
| After Clear | words dim to 25% | words disappear | n/a |

Sizes are px on a 1080-high frame, default layout, four-line verse. The real-screen figures
were measured in the real template. The others are read from the code.

Two real bugs underneath:

1. **Fixed size means a different size on every display.** Measured at "88": 132 on a 720p
   display, 88 on 1080p, 66 on 1440p, 44 on 4K. It should be 88 on all of them.
2. **Most size choices are thrown away on save.** `normStageElement` (`manager.js:2170`) keeps
   the Auto-fit switch only for Current Slide. Confirmed by running it: Clock, Timer, Elapsed,
   Video Countdown and Message lose both the switch and the size. Next Slide and Static Text
   lose the switch. The editor shows the choice, the screen never gets it.

### The fix

- Move the drawing code into `src/output/stage-core.js`, which exposes `CueStage.mount(element)`.
  The real window, the operator monitor and the editor all call it. Delete both imitations.
- Draw on a fixed 1920×1080 frame and scale the whole frame with CSS `zoom`, as Remote Output
  does. A size then means the same thing everywhere. A display that isn't 16:9 gets margins in
  the stage's own background colour.
- Feed the operator monitor the same payload, timer, message and schedule as the screen.
  Main already sends all of them to the operator window.
- The editor puts its drag boxes over the real rendering, showing what is live, or sample words
  when nothing is.
- Fix `normStageElement` to keep `fit` and `fontPx` on every element that has them.
- Multiview: show the whole picture (`object-contain`). It currently crops displays that aren't 16:9.
- One copy of the default layout, not four.

**Checked:** a small Vite build confirmed the operator bundle can import a plain output script.
`CLAUDE.md` says to keep mirrored copies because output scripts can't import from the app. True,
but the app can import from the output script, so the copies aren't needed. Update that rule.

**Done when:** one layout drawn in all four places gives the same px on a 1080 frame, within 1,
at 720p, 1080p, 1440p and 4K. Plus an automated check that every stage setting survives a save.

---

## 2. Text size: one meaning everywhere

### What is wrong

The same words were put through all 90 song themes in the real template.

| Words | Smallest to largest capital letter, today | Lines used |
|---|---|---|
| 2-line chorus | 109 to 146 (1.34 times) | 2 or 3 |
| 4-line verse | 71 to 113 (1.59 times) | 4 to 7 |
| 6-line verse | 52 to 93 (1.80 times) | 6 or 7 |
| John 3:16 | 78 to 119 (1.53 times) | 5 to 7 |

- **Auto fit** fills the box, so a narrow font comes out big and a wide one small. It also
  re-breaks lines per font, so changing theme can change where lines split.
- **Shrink to fit** and **Fixed size** start from the theme's own number, which runs from 60 to 116.
- "Auto-fit" on the stage is a third rule with its own limits.

### The new meaning

| Option | What it means, on every theme |
|---|---|
| **Auto fit** (default) | As large as these words go, in this font, with padding all round. All the words always show |
| **Shrink to fit** | The theme's own size. Goes smaller only when the words don't fit |
| **Fixed size** | The theme's own size times that screen's Content Size. Never changes by itself |

**Auto fit, exactly:**

1. Measure these words in this theme's own font, spacing and capitals.
2. Keep at least 5% of the screen clear on every side, and clear of the reference line. A theme's text
   area can add more padding, never less.
3. Take the largest size at which every word shows.
4. **Stop at a ceiling**, so narrow fonts don't balloon: letters no taller than the same words would be
   in the reference font (Inter).
5. Prefer whole lyric lines. Break one only when that makes the words at least 30% bigger, as now, and
   decide it from the words so that a theme change doesn't move the breaks.

Steps 1 to 4 were tried on all 90 song themes, with today's padding. The figures are capital letter height.

| Words | Middle theme, today | Middle theme, new | Largest vs smallest, today | New |
|---|---|---|---|---|
| 2-line chorus | 125 | 123 | 1.34 | 1.44 |
| 4-line verse | 84 | 90 | 1.59 | 1.42 |
| 6-line verse | 75 | 75 | 1.80 | 1.43 |
| John 3:16 | 93 | 93 | 1.53 | 1.36 |

So most themes stay about as large as they are now, and the worst gap drops from 1.8 to about 1.4. The
chorus gap widens a little because the trial kept it on 2 lines, where today some fonts use 3. What is left
comes from very wide fonts, mostly all-capitals ones. A lower ceiling closes it further (90% gives
1.22 to 1.31) but makes every theme smaller, so start at 100% and let Will look.

**A theme's own size:**

- Shrink to fit and Fixed size use the theme's size, as they do today.
- In Auto fit, a theme can carry a percentage that moves its ceiling. 100% is normal and 140% is a theme
  meant to be big. The words must still fit, so long lyrics may not reach it.
- The theme editor shows the one that applies. Today the size box just says "Auto" and is locked.
- Built-in themes run from 60 to 116 today without meaning to. Bring them closer together in part 5, except
  where large is the point. Themes people made themselves are not touched.
- A size set on one song still wins over the theme.

**Also:**

- Put the fitting code in one shared file, `src/output/text-fit.js`, the same way as part 1.
  Delete the copy in `FittedText.jsx`.
- The stage uses the same words, Auto fit and Fixed size, and the same code.
- Lower thirds and slide text boxes keep their own sizes.
- Existing songs: sizes picked for single words stay in proportion.

**Done when:** a test runs every built-in theme on the four samples and fails if a word is cut off, the padding
is under 5%, a line breaks in a different place, or the largest is more than 1.5 times the smallest (leaving
out themes with their own percentage). Then Will looks at ten themes side by side.

---

## 3. Memory: one Cue, with a Lighter mode

**Recommendation: no second app.** A Cue Light installer means two builds, two updaters and two sets
of bugs. The same Cue can hold less. An Electron app can't be given one hard memory limit, but Cue
can watch its own use (`app.getAppMetrics()`) and let go of things in a set order.

Already done in v37.2.0: speech models freed when detection is off, one decoder per looping
background, fewer NDI repeats of still pictures, scripts optimised for size.

Suspects from reading the code. **Part 0 confirms or clears each one, and may find others.** Fix in the order
its table gives, not this one.

| Holding memory now | Can Cue do without it? | Function lost |
|---|---|---|
| The same background video decoded separately for each screen, for Live, and for Preview | Preview shows a still frame. Live keeps moving | Preview doesn't move |
| Operator screen stays loaded behind Settings, Stream, Stage and Multiview (`App.jsx:436`), videos included | Pause its videos while hidden | None |
| Speech detection picks the larger model on every Apple Silicon Mac whatever its memory (`whisper-bin.js:66`). The two models hold about 700 MB, by the note in that file | Pick the smaller one at 8 GB | Some accuracy: 78% against 90% on 60 recordings |
| Large photos drawn from the original file on every surface | Keep one screen-sized copy | None. Measure first, Chromium may already do this |
| Settings, Stream, editors and importers load with the app | Load on first use | None |
| Speech and PDF readers after use | Release after a minute idle, as the sheet music reader does | A short wait next time |

**Built 24 December 2026 (v37.7.0), as Will decided:** for everyone, a still Preview, the normal speech model and full HD copies of 4K clips. Lighter mode
only picks the smaller speech model. The pop-up shows only while scripture detection is using the larger one, since nothing else would change.
Dropped-frame triggers and naming other apps were left out. The text below is the original plan.

**Lighter mode** is one switch in Settings, off until the operator turns it on. It turns on the rows that
lose something together: still Preview, small speech model, motion backgrounds at lower detail. The rows
that lose nothing apply to everyone.

**The pop-up.** When the computer is short of memory or video starts dropping frames, and it lasts for more
than a few seconds, Cue says: "This computer is running low on memory. Lighter mode can help." Two buttons:
**Switch to Lighter mode** and **Not now**.

- It says which other cause is likely if Cue isn't the one using the memory.
- It never covers GO or the monitors, never takes the keyboard, and never appears on a screen or the stream.
- Not now keeps it quiet for the rest of that session.
- Switching must not interrupt anything on air.
- Set the trigger levels from part 0. Free memory alone misleads on a Mac, so use memory pressure there.

**Regardless of mode, when memory runs short:** drop thumbnails and hidden previews, then idle readers. Never
touch anything on a screen, the stream or NDI.

**Done when:** Will's 8 GB Air runs two screens, stage and a video background for an hour with no growth
in memory. Set the target number after part 0.

---

## 4. Motion backgrounds

Moving abstract shapes, drawn live by the graphics chip, with colours, speed, size and position the
operator can change.

### What others do

| Option | Verdict |
|---|---|
| **Paper Shaders** (`@paper-design/shaders`) | **Use this.** Apache 2.0, no dependencies, about 30 designs: mesh gradient, waves, metaballs, god rays, smoke ring, swirl, dot grid. Has a limit on pixels drawn and can be told which frame to show, which keeps screens in step. Still 0.0.x, so pin 0.0.84 |
| **FreeShow** (open-source church software) | Proof that churches use this. Has waves, bubbles, stars, aurora, mesh gradient, fog, rays, rain, snow and more, each with colour, size and speed. GPL-3.0, so take the ideas and not the code |
| **Resolume, VDMX and ISF shaders** | How large venues do it. Hundreds of designs, but licences vary by file and quality is uneven. Later, if ever |
| **Ready-made video loops** | What Cue has now. A decoder per surface, large files, fixed colours |
| **ProPresenter** | Found colour shifting on video loops and nothing that generates shapes. Not proof it doesn't exist |

Sources: [Paper Shaders](https://github.com/paper-design/shaders),
[FreeShow](https://github.com/ChurchApps/FreeShow),
[ISF files](https://github.com/vidvox/ISF-FILES),
[ProPresenter loop colours](https://www.churchmotiongraphics.com/blog/how-to-change-the-color-of-moving-backgrounds-in-propresenter/),
[WebGL advice](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

### How it fits into Cue

- **A motion background is a media item.** It then works everywhere a picture does: a song, one rundown
  item, a locked background, a theme, a rundown. Check whether `media_assets.type` needs a migration (v38).
- **One drawing file**, `src/output/motion-bg.js`, used by screens, NDI, stream, Remote Output and the
  operator. Same approach as part 1.
- **Screens stay in step** because each works out its frame from the clock. No messages between windows.
- **Cheap by design:** draw at 960×540 and 30 frames a second, then scale up. The shapes are soft, so it
  shouldn't show. Preview gets a still.
- **No usable graphics chip:** show a still gradient in the same colours. Never a black screen.
- **Clear keeps it moving**, as with video backgrounds. Logo stops it.

**NDI cost:** v37.2.0 saves work by not resending still pictures. A moving background undoes that, at
about 45% of a processor core per watched output by the note in `manager.js`. Lighter mode should halve
the NDI frame rate for these.

### The designs: 24 to start (Will asked for 20 to 25)

He pointed at Pew Beam, shadergradient.co and ui.wensity.com. What they showed, 24 December:

- **Wensity Background Studio** is built on Paper Shaders too. 224 looks made from a much smaller set of shaders, plus recolouring and a
  grain layer. Its licence doesn't allow its backgrounds to be resold as a pack, so take the ideas and make our own.
- **ShaderGradient** (MIT) gives soft 3D gradients, but brings a 3D engine with it. Get the look from Paper's gradients instead.
- **Pew Beam** says almost nothing in public about its backgrounds. Will has seen it in use: ask him for a screenshot of the ones he likes.

| Group | Designs | Made with |
|---|---|---|
| Soft colour | Soft mesh, Silk, Grain drift, Aurora, Dawn | mesh gradient, warp, grain gradient |
| Light | Rays from above, Rays from the side, Halo, Bokeh, Candle glow | god rays, smoke ring, our own |
| Flow | Liquid, Swirl, Smoke, Ink, Marble, Waves, Ribbons | warp, swirl, neuro noise, simplex, Perlin, our own |
| Shapes | Floating circles, Panels, Orbit, Stained glass, Slow spiral | metaballs, colour panels, dot orbit, Voronoi, spiral |
| Sky | Starfield, Drifting snow | our own |

About six need a small shader of our own. Drop any that can't pass the checks and replace it: quality over the count, but not below 20.

**How the operator uses them** (the good part of Wensity): start from a finished look, never a blank canvas. Real moving previews. One
click recolours the whole design while keeping dark parts dark. A Shuffle button. "Colours from theme".

**Controls:** up to four colours, speed, size, position, angle, softness, darkness, grain. Each comes with 3 or 4 ready colour sets.

**Every one must:** keep white words readable at its brightest moment (checked over a full minute, not one frame), move slowly enough not
to pull eyes off the words, have no flashing, loop without a visible jump, and stay under the cost set by the test below.

Not included: reacting to music, importing shader files.

**First step is a test, not the feature:** mesh gradient against a 1080p video loop on the 8 GB Air,
memory and processor side by side. If it isn't lighter than video, stop and rethink.

---

## 5. Themes: fewer weak ones, more real range

### What is there

130 built in: 90 song, 30 presentation, 10 scripture. **Every one is centred text in the same full-width
box.** None sets alignment, position or a text area. Only font, colour and background change, which is why
130 feels like fewer.

### Cut these

Judged from thumbnails. The videos among them have not been watched.

| Theme | What the picture is |
|---|---|
| **Valley Road** | The word SLOW painted on a road. This is the "stop sign" one |
| **Overcast** (presentation) | A drone |
| Fallen Leaves | Pavement beside a wall |
| Lisbon Dawn | A house and a lamp post |
| Chapel | A town under a volcano, no chapel |
| Beacon | A tower in silhouette |
| Wild Meadow | Deer far off on a dry field |
| Autumn Praise | Plain bushes |
| Desert Dawn (scripture) | A road running up the middle |
| Graphite | Looks the same as Minimal Dark |

- Deleting the files only affects new installs. `seedBundledThemes` also needs a list of retired names, so
  existing copies of Cue lose them too.
- **If a rundown, an item or a default is using one, leave it there** and just hide it from the picker, so
  nobody's Sunday changes. Remove it once nothing uses it.
- Take the SLOW and drone pictures out of the background library as well.
- Eight other backgrounds are shared by two or three themes (Candlelit and Emberlight, for one). Give each its
  own picture.

### Add range

- **Layouts, the biggest gain:** left-aligned, lower half, upper half, one side with the picture on the
  other, boxed panel, large single line.
- **Families:** about 12, each with song, scripture, slide and lower third that match, and 3 or 4 colour
  versions. The operator picks a family, then a version.
- **Four or five families built on motion backgrounds.**
- **Church seasons:** Advent, Christmas, Lent, Easter, Pentecost, Harvest.
- Picker filters by use (song, scripture, slide), mood and moving or still.

Rules for each one: readable at the back of a room, contrast checked automatically over the brightest part of
its background, no signs, vehicles, brands or readable text in the picture, and it passes the part 2 size test
unless it sets its own size on purpose.
Design with `impeccable`, then check with `avoid-ai-design`.

**Show Will three finished families before making the rest.**

---

## 6. A motion background maker

**Rebuilt 24 December 2026 (v37.10.0).** Will tried 37.9.0: the backgrounds weren't worship backgrounds, looked low-res on a big screen, and needed
more settings with a number beside each slider, like DaVinci Resolve. His editor reference was the "Backdrops" reel by worshipmetrics: a big picture, a
strip of layers, filters and colours under it, and the settings on the right. The 24 designs, Paper Shaders and the shape-and-movement maker are gone.
How it works now is in `plan/master-reference/06`. Not done from the reference: reacting to sound, and video inside a layer. Not tried on Windows yet.
What follows is the plan and result of the version before.

**Built 24 December 2026 (v37.9.0).** Will agreed the layout below, wanted "More like this" on the 24 designs too, and asked for all of it in one go.
How it works is in `plan/master-reference/06`. Two things differ from the plan: the grid became dots, and each pair of shapes gets its own small
shader, which is why two layers cost no more than one of the 24 (521 MB with two screens, against 524). Not tried on Windows yet.
The rest of this part is the plan as it was written.

**Start here:** `src/output/motion-shaders.js` (the 24 designs), `src/output/motion-bg.js` (draws them, `DESIGNS`, `LIMITS`, `normalize()`),
`src/renderer/components/MotionStudio.jsx` (today's editor, with the sliders and Shuffle). Checks: `npm run check:motion` (look and speed of each
design), `benchmarks/memory/motion-check.mjs` (in the finished app, after `build.sh`). Will doesn't like any of Pew Beam's backgrounds, and found the
first set not sharp enough: they are drawn in full HD since v37.6.0, so keep that.

**What Cue has now:** 24 finished designs. Each can be recoloured and its speed, size, softness, position, angle and grain changed. Shuffle
picks a design and settings at random. What it can't do is make a shape or a movement that isn't one of the 24.

**What the maker adds:** build one from parts, with the picture changing as you go.

| Step | Choices |
|---|---|
| Shape | Waves, ribbons, circles, rays, clouds, lines, grid, or plain colour |
| Movement | Drift, rise, turn, breathe, ripple. Direction and speed |
| Second layer | Any shape over the first, with how strongly it shows |
| Light | Glow, soft edge, darker edges, a clear area behind the words |
| Colour | 2 to 5 colours. Pick them, use the theme's, or take them from a logo or photo |

- **"More like this":** nine variations of what is on screen. Click one to go on from there. For most people this is the whole feature.
- **Readable by default:** it checks white words against the brightest moment as you change things, and offers to darken it.
- **Saved like any other background**, so it works in songs, themes, rundowns, NDI, the stream and backups with nothing new to build.
- **Share:** export and import one as a small file.

**How:** one shader with these parts switched on and off, beside the 24. The `.motion` file gets a `layers` list. `normalize()` already keeps
old files working. No new package and no database change.

**Limits to keep:** two layers at most, and the same speed test as the 24, so nobody can make one that stutters. No typing a description
and having AI draw it: that needs the internet and a paid service.

**Build order:** (1) the shader and one layer, (2) More like this, (3) second layer and light, (4) colours from a picture, export.

**Suggested to Will, and agreed on 24 December:** inside Media › Motion, not a page of its own. A few big choices (shape, movement, colour)
and a "More like this" button with nine variations. The finer sliders sit under "More". He has seen "More like this" suggested as the first
thing to build.

---

## 7. Song finder: a new source

Since the afternoon of 24 December 2026 Genius answers every search with an "are you a human" page, from the Mac and the laptop. Don't try to get past
it. LRCLIB (lrclib.net) is open to apps, needs no key, and found all four songs tried (Amazing Grace, Way Maker, Goodness of God, Oceans).
Built in v37.7.2: the best match opens by itself, with verse, chorus and bridge worked out from what repeats. 24 worship songs tried, 24 found with a
chorus. "Find on Genius" stays as a fallback for a song LRCLIB lacks.
Paste Song List since v37.8.0: a song the library lacks is found online by its title, waits unticked, and is saved only on Add. 32 titles tried without an
artist, 32 gave a song of that name (mostly the worship one: titles like Oceans or Holy Spirit also need the second search with "worship").

---

## Starting the build

1. Open the session in `.claude/worktrees/component-refresh`, not the main checkout. Read this file and start
   with part 0. If Will wants something to see first, part 1 doesn't depend on it.
2. One commit per part, version bumped in both places. A new migration resets to v38.0.0.
3. After each part, `npm test`, then a packaged build opened once. Output scripts can work in `npm start`
   and fail in the installed app.
4. Update `CLAUDE.md`: the stage, text-fit and "mirrored copies" rules change in parts 1 and 2.

## 7. After Will tried 37.10.0 (25 December 2026, v37.11.0)

He called the motion section fantastic. What he asked for, and what was done:

- **Laggy.** Grids drew every moving background live. They are small pictures now and move only under the mouse. The live monitor
  drew at 4K on a Retina screen and doesn't any more. Unused graphics memory is given back. Figures in `benchmarks/memory/RESULTS.md`.
- **Background or theme?** "Make a theme" on every media item and in the motion editor. It opens the theme editor, which can save and use it in the rundown in one step.
- **Theme windows that didn't match.** One list everywhere, with All, In use, Favourites and Yours. Collections and "Show legacy" are gone; a search still finds the older themes.
- **Centred words.** Every theme is centred, and has six text positions to pick from.
- **Busy editors.** The rarer settings are folded away in the theme editor and the motion editor.
- **Backgrounds for the big occasions.** 24 more, 67 in all: Christmas, New Year, Easter, and other Sundays (Pentecost, harvest, remembrance, baptism, communion).

Also removed: the three "Set as Global Background" entries in Media's right-click menu. They sat below any theme, so they usually did nothing.
Still open: Windows, a real 4K screen, and Will's own hardware checks.
