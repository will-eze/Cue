## 8. Section Style JSON

`song_sections.style_json` is a nullable TEXT column. The settings `scripture_style_json` (verses) and `scripture_ref_style_json` (the reference line) hold the same thing. `null` means everything comes from the theme.

### What is stored, and what each screen shows
All of it is in `src/renderer/utils/themeStyle.js`, tested by `themeStyle.test.mjs`. A stored style is one of two things:

| Stored | Marked | What it means |
|---|---|---|
| **Changes** | `follow: true` | Only what was changed. The rest comes from the theme, live. With no `lt` the lower third **matches**: a change to the words is on both screens. With an `lt`, even an empty one, the two are **separate**: a key at the top is the full screen's alone, a key in `lt` the lower third's alone. |
| **A complete look** | no mark | Saved by Cue 37.13 or older, or a theme loaded into the song. Used as it is, whatever the theme, until "Reset to theme". Its `lt` can come from the loaded theme, so `matched` says the two are separate: it holds the `lt` to go back to, and `lt` then holds the lower third's whole look. |

- Inline `runs` (bold or coloured words) and a dragged `textBox` need no mark. The runs show on both screens.
- An older style holding only defaults and `runs` follows its theme. Older Cues saved every empty field with one bold word, and that hid the theme.
- An older Cue opens a marked style: it shows the words, with the changes and no theme under them. If it saves the song again it writes every field and keeps the mark, and Cue then reads that as a complete look (`isMarked`).

| Function | Does |
|---|---|
| `mergeSlideStyle(stored, theme)` | What the screens are sent. Matching, it writes each change to the words into `lt` too, over the theme's own `lt`. Separate, it writes the theme's value there, so the lower third doesn't move. |
| `resolveLtStyle(style)` | The lower third's style: the full screen's, with `style.lt` over it. Word for word in `output/lt-core.js`; the test compares them. |
| `shownStyle` / `changeStyle` / `resetStyle` | What an editor's controls show for one screen, what to store after a change there, and one screen back to the theme. A value put back to the theme's is no longer stored. |
| `isSeparate` / `separate` / `match` | The "Match full screen" switch. `separate` keeps the lower third as it looks at that moment. `changeStyle` on the lower third calls it. |
| `hasOwnWords` / `setOwnWords` / `changeWords` / `shownWords` | The same switch for a theme's lower third. Turning it off copies every text setting into `lt`, so a later change to the full screen's words leaves the lower third alone. |
| `refLook` / `refChanges` | The reference line. Its base is right-aligned with no theme. When the rundown or item has a theme it keeps its place and size, in the theme's font and colour. |

`lt` takes every text setting the lower third can show (`LT_OVERRIDE_KEYS`), the bar (`ltBar`), the accent line, and `form`, `anchor`, `anim` and `maxLines`. `null` in `lt` means "the usual", not "the same as the full screen". Lists and paragraph gaps (`listStyle`, `bulletSpacing`, `paragraphSpacing`) are never taken from a full screen look that was saved before this: they showed there and not on the lower third, and nobody's songs should change by themselves. A list added now, while matching, is written into `lt` and shows on both.

### The fields

```json
{
  "align":         "center",   // "left" | "center" | "right"
  "bold":          false,
  "italic":        false,
  "underline":     false,
  "uppercase":     false,
  "fontFamily":    null,       // CSS family string matching fonts.css, or null for default
  "fontSize":      null,       // number (px) or null
  "color":         null,       // hex string or null
  "lineSpacing":   null,       // CSS line-height multiplier or null
  "letterSpacing": null,       // em value or null
  "verticalAlign": null,       // "top" | "center" | "bottom" or null (fullscreen only)
  "textShadow":    null,       // { enabled, x, y, blur, color } or null
  "textStroke":    null,       // { enabled, width, color } or null
  "textBox":       null,       // { x, y, w, h } percent of 1920×1080 canvas (fullscreen only)
  "ltBar":         null,       // { color, opacity, solid, css? } — lower-third bar; null = transparent
  "bgCss":         null,       // CSS background string (gradient/solid) — theme background with no media asset (§9)
  "bgScrim":       null,       // 0..1 black overlay opacity between background and text (legibility); null/0 = off
  "bgRef":         null,       // media-library manifest item id — a media theme's background, resolved lazily on apply (§9)
  "bgThumb":       null,       // hotlinked poster URL — PREVIEW-ONLY (theme cards/SlidePreview), never written to a section
  "family":        null,       // built-in themes: the design this is a version of ("Harbour"), with "version": "Blue"
  "bgMotion":      null,       // a motion background's settings (§6); saved as a media asset on first use, like bgRef
  "autoScale":     null,       // Auto fit only: how big this theme's words may go, in % of usual (50-200, default 100)
  "bgSpeed":       null,       // background <video>.playbackRate (0.1–2, default 1×); NOT the transport clock (§9)
  "treatment":     null,       // coordinated legibility/grade stack (§9): { scrim, scrimStrength, vignette, grain, tint:{color,amount,blend}, glass:{enabled,blur,radius,pad,tint,opacity}, kenBurns }
  "accent":        null,       // { enabled, color } — the theme's accent rule (section labels, LT accent bar)
  "follow":        undefined,  // true = only changes are stored here, see above
  "lt":            null,       // the lower third's own values, see above: any of LT_OVERRIDE_KEYS, plus form/anchor/anim/maxLines. Absent = the same as the full screen
  "collection":    null,       // tag marking a flagship Collection theme (leads the gallery via themeKind)
  "maxLines":      undefined,  // number>0 — theme's per-section auto-pagination cap (§16); absent/0 = unlimited
  "runs":          []          // [{start, end, bold, italic, underline, color, fontFamily, fontSize}]
}
```

`null` on any property means "use template defaults." `textBox` and `verticalAlign` apply only to fullscreen channels. `ltBar` applies only to lower-third channels (`null` = transparent background, no bar); a built-in theme may set `ltBar.css` (a gradient/solid string) which wins over the computed rgba fade. `bgCss` and `bgScrim` count as a look of their own.

**Theme-pack additions** (`bgCss`, `bgScrim`, `bgRef`, `bgMotion`, `family`, `version`, and the v34 `treatment`/`bgSpeed`/`accent`/`lt`/`collection`) ride inside `style_json` rather than new DB columns. Under the v34 cascade a theme's style is resolved **live** (`mergeSlideStyle`, §9) rather than baked. `bgThumb` exists only in preview props. Scripture themes additionally carry a top-level `refStyle` object (the reference-line style), applied to `scripture_ref_style_json` on theme load — it is not a section style key.

**The lower third is drawn in one place,** `src/output/lt-core.js` (`CueLowerThird.mount(el).show(payload)`): the output window, the stream's lyric band, the Live and Preview monitors and the editors' previews all call it with the payload main would send, the Settings percentage (`ltFontScale`) included. `style.lt.form` (`band`/`box`/`pill`/`none`), `.anchor` (`bottom`/`top`/`center`) and `.anim` (`fade`/`slide-up`/`slide-left`/`slide-down`) are the lower third's only. `verticalAlign` and `textBox` do nothing there: the band is as tall as its words. `benchmarks/memory/styles-check.mjs` compares every screen and preview in the real app.

`renderWithRuns(text, runs)` is exported from `SongEditor.jsx` and draws runs in the full-screen previews and monitors. The output scripts have their own copy (`fullscreen.js`, `lt-core.js`).

**Max-lines auto-pagination (schema v33).** `style_json.maxLines` (this file), `songs.max_lines` (per-song, DB column), and the `song_max_lines` global setting form a most-specific-wins cascade — see §16 for the full pagination mechanics and the cascade order.

**Variable-size section splitting.** A single section can render as multiple display slides while staying **one logical section** in `song_sections`. The split point is an inline `⁂` (U+2042) marker in `content` — symbol-only, so it is invisible to `songs_fts` (unicode61 tokenizer) and the lyric matchers (`db/songs.js` `_norm`, paste-list, future song detection), and needs **no schema change**. `utils/sectionLabels.js` owns the logic: `splitSectionContent(content)` → parts, `expandSongSections(sections)` → the flat slide list `getSlides()` returns for songs (one slide per part; labels are computed at the section level so all parts share "Verse 1", with `_partIndex`/`_partCount` for the operator's "1/2" chip). The editor stores the canonical glyph but renders it as a styled non-editable divider; the EW importer turns a verse's blank-line-separated slides into `⁂` markers (§4 `songs-import.js`).

---

**Built-in themes (25 Dec 2026):** 185. Twenty-one families (66 themes) lead the picker. Seventeen sit on motion backgrounds and are written by `scripts/build-motion-themes.mjs` (change them there, not in the `motion-*.json` files): Harbour, Northlight, Firmament, Canopy, Vigil Light, First Light, Ridgeline, Kindle, Nightwatch, Threshold, Rosette, Crossway, Assembly, Prism, Overture, Fathom and Quietude. They use only the general backgrounds, so one theme works any week. Special Sundays have backgrounds in Media but no built-in theme. Headland, Broadsheet, Marquee and Wayside are plain colours or photos. Each must read at 4.5:1 or better: `npm run check:themes`. Since v37.11 the words are centred in all of them, and `align`, `verticalAlign` and `textBox` come from the position picked for the theme (`shared/text-layouts.js`, `themes.setLayout`): centre, top, bottom, left, top left, bottom left. A shade on one side moves with them. `treatment.scrim` also takes `left` and `right`. The copyright line turns dark on a theme with dark words (`CueTextFit.smallPrint`). One theme covers songs, scripture, slides and, through `lt`, the lower third.
