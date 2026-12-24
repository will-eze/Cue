# What uses the memory, and why

Measured 24 December 2026 on an 8 GB MacBook Air (M1) and a 16 GB Windows laptop (i5-1335U, Intel graphics). "Before" is v37.2.0, three
runs each, middle value. "After" is v37.3.1 on the Mac, one or two runs. Total for the whole app, in MB. How to repeat it: README.md.

## Fixed, nothing lost (worst first)

| What | Before | After | Why it happened | What changed |
|---|---|---|---|---|
| Speech detection, hearing speech | 2,915 | 733 | Preparing the sound leaves 1.2 GB of finished buffers, and nothing cleared them once people stopped talking | Cleared before the first word and at the end of each phrase, about 20 ms each. Same words heard |
| 4K video, then a photo | 1,284 | 575 | The video was decoded twice for the operator, and let go slowly | Preview copies Live's picture when both show the same clip |
| 24-megapixel photo on one screen | 960 | 341 | Kept fully unpacked, 92 MB a copy, about seven copies, and still there after it left the screen | Big photos come as a screen-sized copy. Average difference 0.5 out of 255 |
| Small photo after a big one | 864 | 405 | The same copies, kept as a cache | The same fix |
| 4K video background, two screens | 1,897 | 1,562 | A decoder for every place it shows | One fewer. The screens still need their own |
| 1080p video background, two screens | 797 | 726 | The same | The same |

| Processor, in % of one core | Before | After | What changed |
|---|---|---|---|
| NDI with video, nobody watching | 68 | 19 | Draws once a second until someone connects |
| Stream tab open, not streaming | 43 | 28 | Draws as often as its preview shows, 10 a second. Full rate on Go Live |

## Motion backgrounds against video

| Two screens, 1080p | Memory | Processor |
|---|---|---|
| Video background, before | 797 | 30% |
| Video background, after | 726 | 28% |
| Motion background | 497 | 43% |

The two windows alone, without Cue: 19 MB more than an empty page for a moving gradient, 203 for a video. On Windows not measured yet.

## Not fixed

| What | How much | Why | Options |
|---|---|---|---|
| Video backgrounds on Windows | Two 1080p screens: 1.6 cores. Cue's main process alone 0.5 to 1.5 | It hands the video file over in 64 KB pieces | Now 1 MB pieces. **Not measured on Windows yet** |
| Windows, just opened | 510 to 690, against 185 on the Mac | About 330 to 390 of it is the graphics process. 150 more is the main process starting up, gone within seconds | Needs a look on the laptop |
| A decoder per screen | About 190 a screen at 1080p, 460 at 4K | Each window plays its own video | Motion backgrounds don't need one. Or smaller copies of 4K clips on 1080p screens |
| Preview playing its own video | About 100 at 1080p | It shows a different clip from Live | Lighter mode: a still picture |
| Speech models while detection is on | About 520 | The larger model is used on every Apple Silicon Mac | Lighter mode: the smaller one (78% against 90% on 60 recordings) |

## Looked at, not a problem

- **Leaks:** none seen in 200 slides and 25 backgrounds. Memory rose in the first lap and stayed level. The themes didn't change in that
  run, because the test clicked them wrongly. That is fixed for next time.
- **Video behind Settings:** stops by itself, and its decoder is gone within 30 s.
- **Sheet music reader:** about 100 while reading, given back a minute later.
- **Editors and Settings:** leave 20 to 50 behind.
