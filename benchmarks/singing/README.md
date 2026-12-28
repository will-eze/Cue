# Can Cue follow the singing?

An experiment, not part of the app. Given a recording of a known song, how often would Cue offer the right next slide at the right moment?

**December 2026: not often enough to build.** On seven hymns it wasn't tuned on, the best way offered 22% of changes right and in time, and a
third of its offers were wrong. The bar was 85% and 3%. With better hearing than is possible live it reached 38%.

- `follow.mjs` hears a few seconds of words at a time and offers a slide. Three ways: `words` alone, `order` (with the usual order of the
  song), `timed` (the same, held back until about when the next slide should begin).
- `sheet.mjs` makes the answer sheet, twice: from a large speech model's words, and from the letters in the sound. Only what both say is
  scored.
- `score.mjs` counts offers right and in time (2 seconds before the slide's first line to 1 second after), early, late, wrong and never.
- `listen.mjs` runs the speech models. Its top says how.

`node benchmarks/singing/score.test.mjs` checks the counting on made-up words and times. For real recordings, put everything in one scratch
folder outside this repository and delete it afterwards. Never commit recordings, lyrics, names or links.

    export SING=/some/scratch/folder           # <song>.wav (16 kHz mono) and songs.json (listen.mjs says how)
    node benchmarks/singing/listen.mjs words 101; node benchmarks/singing/listen.mjs sound 101
    node benchmarks/singing/listen.mjs sheet 101                                                   # the answer sheet
    node benchmarks/singing/listen.mjs hear 101 --model base.en                                    # as it would be live
    node benchmarks/singing/results.mjs                                                            # the table
