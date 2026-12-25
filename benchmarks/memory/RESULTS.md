# What uses the memory, and why

Measured 24 December 2026 on an 8 GB MacBook Air (M1) and a 16 GB Windows laptop (i5-1335U, Intel graphics). "Before" is v37.2.0, three
runs each, middle value. "After" is v37.3.1 on the Mac, one or two runs, and v37.5.1 to v37.6.1 on Windows, two to four runs, average. Total for the whole app, in MB. How to repeat it: README.md.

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

## Since v37.7.0 (one run each)

| What | Without | With | What changed |
|---|---|---|---|
| 4K video background, two full HD screens | 1,560 | 719 | Screens and the operator play a full HD copy, made once while nothing is live (62 s for a 60 s clip) |
| The photo after it, 5 s later | 906 | 565 | The same |
| Windows: the 4K background, two screens | 1,643 | 1,049 | The same. Processor 57% to 45% of a core |

The copy scores 0.994 of 1 against the original scaled to full HD (SSIM). Preview is a still picture. GO to a video's first frame: 0.04 to 0.22 s on the Mac,
0.06 to 0.38 s on Windows, also while a copy is being made (`go-check.mjs`).

## Windows, before and after

| What | Memory | Processor |
|---|---|---|
| 24-megapixel photo | 968 to 699 | same |
| Small photo, 30 s after a big one | 750 to 636 | same |
| 4K video, then a photo, after 30 s | 939 to 844 | same |
| 1080p video background, two screens | 991 to 968 | 78% to 88% |
| NDI with video, nobody watching | 907 to 963 | 113% to 49% |
| NDI with video, watched | 915 to 929 | 167% to 57% |
| Stream tab open, not streaming | 792 to 764 | 73% to 40% |
| Streaming | 772 to 747 | 74% to 79% |

- **Video costs about 10% of a core more than before**, nearly all in the operator window. Likely cause, not confirmed: Preview now copies
  Live's picture instead of decoding the clip again. The Mac doesn't show it.
- **The first Windows video figures were wrong.** The test clip was damaged and restarted every 1.7 s, which looked like a busy main process
  (80% or more). With a good clip it uses about 5%. The 1 MB pieces made no difference that shows.
- **NDI and streams went out at 1920x1008** on a 1080p Windows laptop: Windows trims a new window to fit above the taskbar. Fixed in v37.6.1,
  checked at 1920x1080 and 3840x2160 (`ndi-check.mjs`). NDI video at 1080p arrives at 27 to 30 frames a second, at 4K about 5 on this laptop.

## Motion backgrounds against video

| Two screens, 1080p | Memory | Processor |
|---|---|---|
| Video background, before | 797 | 30% |
| Video background, after | 726 | 28% |
| Motion background, 960x540 (v37.4) | 497 | 43% |
| Motion background, full HD (v37.6) | 547 | 30% |
| Windows: video | 968 | 88% |
| Made from two shapes, full HD (v37.9), two rounds | 521 | 22% |
| One of the 24 in the same build, two rounds | 524 | 27% |
| Windows: motion, full HD | 784 | 92% |
| Worship backgrounds from layers, full HD (v37.10): Silk, Northern lights | 595, 630 | 51%, 55% |

The two windows alone, without Cue: 19 MB more than an empty page for a moving gradient, 203 for a video.

## The operator window on a sharp screen (v37.11, `lag-check.mjs --dsf 2`)

With a motion background live, MB. The steps follow on from each other, so later rows include what earlier ones left. Runs differ by about 40.

| | v37.10 | v37.11 |
|---|---|---|
| Song live | 696 | 300 to 363 |
| Themes scrolled through | 952 | 645 |
| Motion chooser open | 1,098 | 743 |
| Motion editor open | 987 | 747 |
| Settings, Themes | 878 | 763, and it now shows the whole list, not four themes |
| Opening the motion chooser, longest freeze | 300 ms | 19 ms |
| Opening the Themes tab the first time, longest freeze | 533 ms | 50 to 84 ms |

## Windows on v37.11.2 (25 December, `lag-check.mjs`)

Windows never made small pictures for photos: its thumbnail service refuses a path with forward slashes, so every grid loaded the originals
(one 12000x8000 photo in a 151 pixel tile). Fixed in v37.11.2.

| What | v37.11.0 | v37.11.2 |
|---|---|---|
| Just opened | 812 | 381 |
| Song live over a motion background | 654 | 433 |
| Themes scrolled through | 954 | 493 |
| Motion editor open | 1179 | 703 |
| Longest freeze opening Media | 618 ms | 17 ms |

- **Motion backgrounds on the i5-1335U's Iris Xe:** full HD on one screen, even the dearest. On two screens the light ones stay full HD and the
  detailed ones drop to 1574 wide (1286 before v37.11.2, which steps down more gently). Always 30 frames a second.
- **First opening after an install still freezes:** the motion chooser about 1 s, Themes about 0.6 s, while the chip prepares its drawing
  programs. With those saved there is no freeze.

## Not fixed

| What | How much | Why | Options |
|---|---|---|---|
| Windows, just opened | 381 since v37.11.2, was 600 to 800. 185 on the Mac | About 340 is the graphics process, 150 the main process starting up, gone once in use. A trace accounts for only about 200 of the 340, mostly pictures and drawing buffers of 40 MB or so each. The rest is probably Intel's driver | Smaller pictures in the operator did save most of it (above) |
| A decoder per screen | About 190 a screen at 1080p, 460 at 4K | Each window plays its own video | Motion backgrounds don't need one. 4K clips now play as full HD copies |
| Speech models while detection is on | About 520 | The larger model is used on every Apple Silicon Mac | Lighter mode picks the smaller one (78% against 90% on 60 recordings). Saving not measured |

## Looked at, not a problem

- **Leaks:** none seen in 200 slides and 25 backgrounds. Memory rose in the first lap and stayed level. The themes didn't change in that
  run, because the test clicked them wrongly. That is fixed for next time.
- **Video behind Settings:** stops by itself, and its decoder is gone within 30 s.
- **Sheet music reader:** about 100 while reading, given back a minute later.
- **Editors and Settings:** leave 20 to 50 behind.
