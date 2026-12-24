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
- Sound is muted, and Cue is told it has no camera permission. A stream run has no camera in it.

## Reading the numbers

- On a Mac, memory is the "memory footprint" Activity Monitor shows. It counts pages that were compressed or
  swapped out, so other apps using memory don't make Cue look smaller. On Windows it is private bytes.
- "macOS video decoder" is a system process that decodes Cue's video. Activity Monitor doesn't list it
  under Cue. Only ones that appeared after Cue started are counted.
- Processor use is a percentage of one core. It and dropped frames depend on what else is running, so check
  `load` in the results before comparing them. Memory is much steadier.
- Run one situation at a time. Two copies of Cue would share the memory being measured.
