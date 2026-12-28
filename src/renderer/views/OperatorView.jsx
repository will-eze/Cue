import React, { useState, useEffect, useCallback, useRef } from 'react';
import RundownPanel from '../panels/RundownPanel';
import PreviewLivePanel from '../panels/PreviewLivePanel';
import LibraryPanel from '../panels/LibraryPanel';
import ScriptureDetectionPanel from '../panels/ScriptureDetectionPanel';
import { useScriptureCapture } from '../audio/useScriptureCapture';
import { useScriptureAsr } from '../audio/useScriptureAsr';
import { sectionLabelAt, expandSongSections } from '../utils/sectionLabels';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { mergeSlideStyle, contentOnly, refLook } from '../utils/themeStyle';
import { EditorTheme } from '../utils/editorTheme';
import { hasOwnLook, stem } from '../utils/itemSettings';
import { resolveLtPages, ltDefaults as normLtDefaults } from '../../shared/presentation-lt-text';
import { useToast } from '../components/Toast';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import ShortcutsOverlay from '../components/ShortcutsOverlay';
import CommandPalette from '../components/CommandPalette';
import ShotBox from '../components/ShotBox';
import QuickTextModal from '../components/QuickTextModal';
import ItemSettingsRow from '../components/ItemSettingsRow';
import EditorTransportStrip from '../components/EditorTransportStrip';
import FirstRunDisplayPicker from '../components/FirstRunDisplayPicker';
import { hasOpenModal, onlyEditorsOpen } from '../utils/modalGuard';
import { useTextFit } from '../components/FittedText';
import { bareKeyAction, modKeyAction, textSizeKey, stepTextSize, ignoreAutoRepeat, escapeAction, previewFollowsLive, spaceBoundary, previewMovesWithLive, spaceHint, stopKindWord, isHeaderItem, nextAirableIndex } from '../utils/transportKeys';
import { itemDisplayName } from '../utils/rundownLabel';
import { combo } from '../utils/shortcuts';
import { safeParse } from '../utils/safeParse';
import { clearAllGraphics } from '../utils/clearAllGraphics';
import ErrorBoundary from '../components/ErrorBoundary';
import { makeSession, resumePlan } from '../../shared/operator-session.js';

const isMac = window.cue.platform === 'darwin';

const WIDGET_ROLES = new Set(['slider', 'spinbutton', 'combobox', 'listbox', 'menu', 'menuitem', 'textbox']);
const BUTTONISH_ROLES = new Set(['button', 'tab', 'option']);

// True when the focused element owns the key, so bare transport keys must NOT fire.
//  - text fields, contentEditable, SELECT: always.
//  - widget roles (slider/spinbutton/combobox/listbox/menu/menuitem/textbox), or anything
//    inside an open menu/dialog/aria-modal: always. Exception: rundown rows
//    (role=option inside the Rundown listbox) are transport targets, never widgets.
//  - BUTTON / role button|tab|option: SPACE is always transport (never activates a
//    focused button: programmatic focus restoration after a modal/menu closes can look
//    keyboard-focused to Chromium, and Space would reopen the editor instead of
//    advancing live). ENTER still activates a KEYBOARD-focused (:focus-visible) control;
//    a mouse-focused button never matches, so click-then-Enter falls through to
//    transport. Rundown rows are exempt regardless.
function shouldIgnoreTransportKey(el, e) {
  if (!el) return false;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
  const inRundownList = !!el.closest?.('[aria-label="Rundown items"]');
  if (inRundownList) return false;
  const role = el.getAttribute?.('role');
  if (role && WIDGET_ROLES.has(role)) return true;
  // The library preview pop-up is a dialog, but only for looking: GO, Space and the arrows
  // keep working over it (it handles its own Esc first).
  if (el.closest?.('[role="menu"],[role="dialog"]:not(.kit-window),[aria-modal="true"]')) return true;
  if (e.key === 'Enter' && (el.tagName === 'BUTTON' || (role && BUTTONISH_ROLES.has(role)))) {
    try { if (el.matches(':focus-visible')) return true; } catch { /* old engine: transport wins */ }
  }
  return false;
}

// Positional verse/slide jump keys. Pressing the Nth key airs slide N of the
// current LIVE item (Q = slide 1, W = slide 2, …). The set is fixed and
// positional so the muscle memory is the same every service; it deliberately
// skips the bare operator keys (S = search, G = GO, L = Logo) and never overlaps
// the 1–9 Scene keys. Armed via Settings (off by default — bare letters can fire
// mid-task). Lowercase for matching; rendered uppercase in the slide legend.
// Positional verse-jump letters. Excludes the bare transport keys (G/L/O/S) so a
// jump letter never shadows GO / Logo / Output-toggle / Search when jump is armed.
const JUMP_KEYS = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'p', 'a', 'd', 'f', 'h', 'j', 'k'];

// Display label for a slide. Songs get numbered section labels (Verse 1/Verse 2);
// scripture/media slides keep their own label (the reference / type).
function labelForSlide(item, slides, idx) {
  if (item?.item_type === 'song') return slides[idx]?._label ?? sectionLabelAt(slides, idx);
  return slides[idx]?.type || '';
}

// A short text preview of a presentation slide (its first text element) — used for
// the stage "coming next" text and the network-remote slide preview. Presentation
// slides carry no single `content` string (they're a multi-element canvas).
function presentationSlideText(slide) {
  const el = (slide?.elements || []).find((e) => e?.type === 'text' && e.text);
  return el ? el.text : '';
}

function useResizeH(containerRef, storageKey, defaultPct = 40) {
  const [pct, setPct] = useState(() => {
    const stored = storageKey && localStorage.getItem(storageKey);
    return stored ? parseFloat(stored) : defaultPct;
  });
  function start(e) {
    e.preventDefault();
    const startX = e.clientX;
    const startPct = pct;
    function move(ev) {
      const w = containerRef.current?.offsetWidth ?? window.innerWidth;
      const next = Math.max(22, Math.min(startPct + (ev.clientX - startX) / w * 100, 72));
      setPct(next);
      if (storageKey) localStorage.setItem(storageKey, next.toFixed(1));
    }
    function up() {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    }
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }
  return [pct, start];
}

function useResizeV(containerRef, storageKey, defaultPct, onFold) {
  const [pct, setPct] = useState(() => {
    const stored = storageKey && localStorage.getItem(storageKey);
    return stored ? parseFloat(stored) : defaultPct;
  });
  function start(e) {
    e.preventDefault();
    const startY = e.clientY;
    const box = containerRef.current.getBoundingClientRect();
    const startPct = (startY - box.top) / box.height * 100; // where the handle is, folded or not
    function move(ev) {
      const raw = startPct + (ev.clientY - startY) / box.height * 100;
      onFold(raw > 86);
      if (raw > 86) return;
      const next = Math.max(35, Math.min(raw, 80));
      setPct(next);
      if (storageKey) localStorage.setItem(storageKey, next.toFixed(1));
    }
    function up() {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
    }
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }
  return [pct, start];
}

export default function OperatorView({
  transportRef, onStateChange, displayMode = 'idle', liveMediaStartAt = null, bgRefreshTick = 0,
  activeServiceId, onServiceChange, onToggleLive, outputsEnabled = true, outputWindows = 0,
  viewActive = true,
}) {
  const toast = useToast();
  // Theme ids whose background download already failed (warn once per theme, not on every reload).
  const bgWarnedRef = useRef(new Set());
  const [helpOpen, setHelpOpen] = useState(false);       // ? keyboard-shortcut overlay
  const [paletteOpen, setPaletteOpen] = useState(false); // ⌘K command palette
  const [services, setServices] = useState([]);
  const [serviceData, setServiceData] = useState(null);
  const [songEditTick, setSongEditTick] = useState(0); // bumped when a song is edited from the rundown, to refresh the library
  const [channels, setChannels] = useState([]);
  const [liveChannelIdx, setLiveChannelIdx] = useState(0);

  const resumeRef = useRef(null);   // { session, done } — see the resume effect below
  const resumedAtRef = useRef(0);   // when live markers were restored after a reload
  const [previewItemId, setPreviewItemId] = useState(null);
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  // Multi-select set for bulk operations (Ctrl/Cmd-click, Shift-range, marquee).
  // Distinct from previewItemId/liveItemId — selection drives bulk delete/background,
  // not what's on air. The anchor seeds Shift-range selection.
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const selectionAnchorRef = useRef(null);
  const [liveItemId, setLiveItemId] = useState(null);
  const [liveSlideIdx, setLiveSlideIdxRaw] = useState(0);
  // Which lower-third PAGE of the live presentation slide is on air (0-based). Any move to a
  // slide (GO, jump, Next past the last page, remote select…) lands on page 0 — only the
  // page stepper below sets it higher, via setLiveLtPage after calling the raw setter.
  const [liveLtPage, setLiveLtPage] = useState(0);
  const setLiveSlideIdx = (i) => { setLiveSlideIdxRaw(i); setLiveLtPage(0); };
  // Global lower-third pagination defaults for presentations (settings
  // presentation_lt_max_lines / presentation_lt_max_chars; edited in the presentation editor).
  const [ltPageDefaults, setLtPageDefaults] = useState(() => normLtDefaults({}));
  // True while the stream compositor has its lyric band over the feed (it renders lower-third pages).
  const [streamLtBand, setStreamLtBand] = useState(false);
  // Scripture sent live directly from the Scriptures tab — a synthetic live source
  // that isn't a rundown item. Mutually exclusive with a live rundown item.
  const [liveScripture, setLiveScripture] = useState(null); // { item } | null
  const [previewScripture, setPreviewScripture] = useState(null); // { item, verse } | null — detected ref staged to preview

  // Global scripture appearance — style applied to every verse + default background.
  // Edited in the Scriptures tab (ScriptureEditor) / Settings; resolution mirrors songs.
  const [scriptureStyle, setScriptureStyle] = useState(null);     // verse style_json | null
  const [scriptureRefStyle, setScriptureRefStyle] = useState(null); // reference style_json | null
  const [scriptureBgPath, setScriptureBgPath] = useState(null);   // resolved media path | null
  // Split (compare) view — show every live verse in a SECOND translation alongside
  // the primary. Toggled in the Scriptures tab; read live like the styles above.
  const [scriptureSplit, setScriptureSplit] = useState({ enabled: false, versionId: null, abbrev: '', name: '' });
  const [slideBgPath, setSlideBgPath] = useState(null);           // global presentation/slide bg | null
  const [songGlobalBgPath, setSongGlobalBgPath] = useState(null); // live global song default bg | null
  const textFit = useTextFit();
  const [ltFontScale, setLtFontScale] = useState(1);              // global lower-third font scale (fraction)
  const [songMaxLines, setSongMaxLines] = useState(0);            // global max lines/slide for songs (0 = unlimited)
  // THEME CASCADE — a song's effective "look" resolves item override → service
  // theme → app default (settings.default_theme_id) → built-in, mirroring the
  // background cascade. Resolved LIVE (no baking): `defaultThemeId` is the app tier,
  // and `themeMap` caches each referenced theme's parsed style + resolved bg path.
  const [defaultThemeId, setDefaultThemeId] = useState(null);
  // Per-content-kind app defaults (songs vs scripture) override the general default at
  // the APP tier only; service + item overrides still win. Null = fall back to general.
  const [songDefaultId, setSongDefaultId] = useState(null);
  const [scriptureDefaultId, setScriptureDefaultId] = useState(null);
  const [slideDefaultId, setSlideDefaultId] = useState(null);
  // Bumped when a theme default / rundown assignment changes from the Library Themes
  // tab, so the live cascade (serviceData + defaults) re-reads and output updates.
  const [themeTick, setThemeTick] = useState(0);
  const [themeMap, setThemeMap] = useState({}); // theme id -> { name, style, bgPath, bgId }

  // Lower-third size (percent → fraction, mirrors output/lowerthird.js).
  async function loadTextSizing() {
    const ltPct = Number(await window.cue.settings.get('lowerthird_font_scale'));
    setLtFontScale(isFinite(ltPct) && ltPct > 0 ? ltPct / 100 : 1);
  }

  const loadScriptureDefaults = useCallback(async () => {
    const styleJson = await window.cue.settings.get('scripture_style_json');
    setScriptureStyle(styleJson || null);
    const refJson = await window.cue.settings.get('scripture_ref_style_json');
    setScriptureRefStyle(refJson || null);
    const bgId = await window.cue.settings.get('global_bg_scripture_id');
    const bg = bgId ? await window.cue.media.get(bgId) : null;
    setScriptureBgPath(bg?.path || null);
    const slideBgId = await window.cue.settings.get('global_bg_slide_id');
    const slideBg = slideBgId ? await window.cue.media.get(slideBgId) : null;
    setSlideBgPath(slideBg?.path || null);
    // Songs now read the global default LIVE (like scripture/slides) instead of
    // snapshotting it at creation — changing it applies to every unlocked song.
    const songBgId = await window.cue.settings.get('global_bg_song_id');
    const songBg = songBgId ? await window.cue.media.get(songBgId) : null;
    setSongGlobalBgPath(songBg?.path || null);
    await loadTextSizing();
    // Global max lines/slide for songs — auto-paginates every song in the rundown
    // that hasn't set its own cap. Read live (like the bg/scale defaults) so a
    // Settings change applies without a reload.
    setLtPageDefaults(normLtDefaults({
      maxLines: await window.cue.settings.get('presentation_lt_max_lines'),
      maxChars: await window.cue.settings.get('presentation_lt_max_chars'),
    }));
    const sml = Number(await window.cue.settings.get('song_max_lines'));
    setSongMaxLines(isFinite(sml) && sml > 0 ? sml : 0);
    // Split-verse (compare) setting — a second translation shown alongside the live
    // verse. Resolve the chosen version's abbrev/name once so the live path doesn't.
    const splitEnabled = (await window.cue.settings.get('scripture_split_enabled')) === '1';
    const splitVersionId = Number(await window.cue.settings.get('scripture_split_version_id')) || null;
    let split = { enabled: splitEnabled, versionId: splitVersionId, abbrev: '', name: '' };
    if (splitVersionId) {
      const sv = (await window.cue.bible.versions()).find((x) => x.id === splitVersionId);
      if (sv) { split.abbrev = sv.abbrev; split.name = sv.name; }
      else split.versionId = null; // version was deleted — fall back to single
    }
    setScriptureSplit(split);
  }, []);
  useEffect(() => { loadScriptureDefaults(); }, [loadScriptureDefaults, bgRefreshTick]);
  // The presentation editor's "Defaults for all presentations" control changed the L3 pagination.
  useEffect(() => {
    const h = () => loadScriptureDefaults();
    window.addEventListener('cue:lt-defaults-changed', h);
    return () => window.removeEventListener('cue:lt-defaults-changed', h);
  }, [loadScriptureDefaults]);
  // Does the stream compositor show a lyric band? (Studio layout + window open.) Refreshed on
  // mount, when this view regains focus and on every stream status change.
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const [studio, st] = await Promise.all([window.cue.output.stream.getStudio(), window.cue.output.stream.status()]);
        if (alive) setStreamLtBand(!!(studio?.layout?.lyricsOverFeed && (st?.active || st?.previewing)));
      } catch { if (alive) setStreamLtBand(false); }
    };
    check();
    const off = window.cue.on('stream:status', check);
    return () => { alive = false; off?.(); };
  }, [viewActive]);

  // Resolve the theme cascade: gather the app default + this service's theme + every
  // item override actually in use, load each once (parsed style + resolved bg path),
  // and cache in themeMap. effectiveTheme(item) then picks item → service → app.
  useEffect(() => {
    let alive = true;
    (async () => {
      const [defId, songDef, scrDef, slideDef] = (await Promise.all([
        window.cue.settings.get('default_theme_id'),
        window.cue.settings.get('default_theme_id_song'),
        window.cue.settings.get('default_theme_id_scripture'),
        window.cue.settings.get('default_theme_id_slide'),
      ])).map((v) => Number(v) || null);
      if (!alive) return;
      setDefaultThemeId(defId);
      setSongDefaultId(songDef);
      setScriptureDefaultId(scrDef);
      setSlideDefaultId(slideDef);
      const svcId = serviceData?.theme_id || null;
      const itemIds = (serviceData?.items || []).map((i) => i.theme_override_id).filter(Boolean);
      const ids = [...new Set([defId, songDef, scrDef, slideDef, svcId, ...itemIds].filter(Boolean))];
      if (!ids.length) { if (alive) setThemeMap({}); return; }
      const map = {};
      for (const id of ids) {
        const t = await window.cue.themes.get(id);
        if (!t) { map[id] = null; continue; } // looked for and gone, not still loading
        let style = null;
        // Normalise to the text-style shape so ANY theme — including a presentation
        // token theme — renders correctly as a song/scripture look (one look, any surface).
        { const parsed = safeParse(t.style_json, null); try { style = parsed ? normalizeLookStyle(parsed) : null; } catch { style = null; } }
        if (style?.mix) { const { mix, ...rest } = style; style = rest; } // where a changed theme came from: not part of the look
        let bgPath = t.background_path || null, bgId = t.background_id || null;
        if (!bgPath && style?.bgMotion) { const made = await window.cue.themes.resolveBackground(id).catch(() => null); bgPath = made?.background_path || null; bgId = made?.background_id || null; }
        // A media theme may carry an unresolved library ref — resolve it to a path.
        if (!bgPath && style?.bgRef) {
          try { const got = await window.cue.backgrounds.download(style.bgRef); bgPath = got?.path || null; bgId = got?.id || null; } catch { bgPath = null; }
          if (!bgPath && !bgWarnedRef.current.has(id)) {
            bgWarnedRef.current.add(id);
            toast.show({ message: `Couldn't download the background for ${t.name || 'a theme'}. Showing it without one.`, duration: 7000 });
          }
        }
        map[id] = { name: t.name, style, bgPath, bgId };
      }
      if (alive) setThemeMap(map);
    })();
    return () => { alive = false; };
  }, [serviceData, bgRefreshTick, themeTick]);

  // The effective theme for a rundown item: its own override, else the service look,
  // else the app default. Returns { style, bgPath } or null. Applies to every content
  // type (song, scripture, slide, presentation) — the theme is the one source of the
  // look; there is no separate per-surface "global background".
  // The app-default for a content kind: songs and scripture can each have their own
  // app default, falling back to the general default. (Slides/presentations use the
  // general default.)
  function appDefaultId(kind) {
    if (kind === 'song') return songDefaultId || defaultThemeId || null;
    if (kind === 'scripture') return scriptureDefaultId || defaultThemeId || null;
    if (kind === 'slide' || kind === 'presentation') return slideDefaultId || defaultThemeId || null;
    return defaultThemeId || null;
  }

  const lastThemeRef = useRef(new Map()); // item id -> the theme it last showed
  function effectiveTheme(item) {
    const id = item?.theme_override_id || serviceData?.theme_id || appDefaultId(item?.item_type) || null;
    if (!id) return null;
    // Just assigned and still loading: keep the item's last look, or its words flash up unstyled, on the screens too.
    if (!(id in themeMap)) return lastThemeRef.current.get(item?.id) || null;
    lastThemeRef.current.set(item?.id, themeMap[id]);
    return themeMap[id];
  }

  // A verse follows the rundown's theme like a song does. The verse style from Settings is for a rundown without one.
  // The reference keeps its place and size, in the theme's font and colour.
  const followsTheme = (item) => !!(item?.theme_override_id || serviceData?.theme_id);
  function verseLook(item) {
    const themed = followsTheme(item);
    return { style: themed ? null : scriptureStyle, ref: refLook(scriptureRefStyle, themed, effectiveTheme(item)?.style) };
  }

  // What a rundown row says about an item that doesn't look like the rest: { name, path, css }, or null.
  function itemLook(item) {
    if (!hasOwnLook(item)) return null;
    const t = effectiveTheme(item), file = item.background_override, path = resolveBackground(item);
    const name = file ? stem(file.filename) : item.theme_override_id ? t?.name : null;
    return { name: name || 'Its own look', path, css: path ? null : t?.style?.bgCss || null };
  }

  // The app-default theme alone (no item/service context) — used by non-rundown
  // synthetic sources (a verse sent straight from the Scriptures tab). Kind-aware.
  function appTheme(kind) {
    const id = appDefaultId(kind);
    return id ? (themeMap[id] || null) : null;
  }

  // ── Scripture detection (listen → suggest verse) ──────────────────────────
  // Detection is a virtual operator, like the network remote: main resolves a
  // candidate and sends 'scripture:detected'; OperatorView resolves the passage
  // via the EXISTING bible.resolve IPC and reuses handleScriptureLive — no new
  // payload building, no scripture preview machinery.
  const [detectCfg, setDetectCfg] = useState(null);
  const [detectArmed, setDetectArmed] = useState(false);
  const [detectTail, setDetectTail] = useState('');
  const [detectSuggestions, setDetectSuggestions] = useState([]);
  // candidateId currently staged into preview by detection — gates re-staging so a
  // commit confirming an interim doesn't flicker the preview monitor.
  const previewCandidateRef = useRef(null);
  // useScriptureAsr picks the engine (WebGPU worker vs main-process CPU) and owns the
  // engine-aware start/stop; useScriptureCapture feeds each frame to its pushFrame sink.
  const { engine: detectEngine, pushFrame: detectPushFrame } = useScriptureAsr(detectArmed, detectCfg);
  const { active: captureActive, error: captureError } = useScriptureCapture(detectArmed, detectCfg?.deviceId, detectPushFrame);

  useEffect(() => {
    window.cue.scriptureDetect.getConfig().then(setDetectCfg);
  }, [bgRefreshTick]);

  // Disarm if the feature is turned off in Settings.
  useEffect(() => { if (detectCfg && !detectCfg.enabled) setDetectArmed(false); }, [detectCfg?.enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // The Scriptures-tab mic toggle: enable on first use, kick off the ASR model
  // download if it isn't present yet, then arm (or disarm).
  const onToggleDetect = useCallback(async () => {
    if (detectArmed) { setDetectArmed(false); return; }
    let c = detectCfg;
    if (!c?.enabled) { c = await window.cue.scriptureDetect.setConfig({ enabled: true }); setDetectCfg(c); }
    // Arm; the engine-aware start() (driven by useScriptureAsr) provisions the CPU model
    // only when the CPU engine is actually chosen. GPU models are opt-in (downloaded from
    // Settings) and never auto-fetched here — so we don't call ensureAsrModel on arm.
    setDetectArmed(true);
  }, [detectArmed, detectCfg]);
  const detectDownloadPct = detectCfg?.download?.kind === 'asr' && detectCfg.download.percent != null
    ? Math.round(detectCfg.download.percent * 100) : null;

  const passageToVerse = (passage) => {
    const v0 = passage?.verses?.[0];
    if (!v0) return null;
    return {
      versionId: passage.versionId, versionAbbrev: passage.versionAbbrev, versionName: passage.versionName,
      bookNum: passage.bookNum, bookName: passage.bookName, chapter: v0.chapter, verse: v0.verse, text: v0.text,
    };
  };
  // Always call the LATEST handleScriptureLive (it closes over live scripture style /
  // background / split state, which load after mount) — mirrors shortcutRef below.
  const scriptureLiveRef = useRef(null);
  const goLiveFromPassage = useCallback((passage, opts) => {
    const v = passageToVerse(passage);
    if (v) scriptureLiveRef.current?.(v, opts);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const offTail = window.cue.on('scripture:transcript', (t) => {
      setDetectTail(`${t.committed || ''} ${t.tail || ''}`.trim().split(/\s+/).slice(-18).join(' '));
    });
    // action: 'live' → straight to air · 'preview' → stage to preview monitor ·
    // 'suggest' → strip only. Everything also lands in the suggestion strip so the
    // operator has a record and can re-fire or dismiss.
    //
    // Detection is progressive: an INTERIM hypothesis (heard mid-sentence) can
    // auto-Preview but NEVER auto-airs; the authoritative commit arrives with the
    // same `candidateId` and either confirms in place (no re-stage/flicker) or
    // corrects. We de-dupe + update by candidateId so the strip shows one evolving
    // entry per detection, not a stack of partials.
    const offDet = window.cue.on('scripture:detected', async (d) => {
      const passage = await window.cue.bible.resolve(d.versionId, d.ref, 1);
      if (!passage) return;
      const candidateId = d.candidateId || `${d.mode}:${passage.reference}`;
      const sugg = { id: candidateId, candidateId, mode: d.mode, ref: passage.reference, confidence: d.confidence, action: d.action, interim: !!d.interim, passage };
      setDetectSuggestions((prev) => {
        const exists = prev.some((s) => s.candidateId === candidateId);
        const next = exists
          ? prev.map((s) => (s.candidateId === candidateId ? { ...s, ...sugg } : s))
          : [sugg, ...prev.filter((s) => s.ref !== passage.reference && s.candidateId !== candidateId)];
        return next.slice(0, 4);
      });
      // Interim never auto-airs; only the confirmed commit can go live.
      if (!d.interim && d.action === 'live') {
        goLiveFromPassage(passage, { auto: true }); previewCandidateRef.current = null;
      } else if (d.action === 'preview') {
        // Stage only when this candidate isn't already in preview — the commit
        // confirming an interim must not re-stage (would flicker the monitor).
        if (previewCandidateRef.current !== candidateId) {
          const v = passageToVerse(passage);
          if (v) { stageScripturePreview(v); previewCandidateRef.current = candidateId; }
        }
      }
    });
    const offStatus = window.cue.on('scripture:status', (s) => setDetectCfg(s));
    return () => { offTail(); offDet(); offStatus(); };
  }, [goLiveFromPassage]);

  // Selecting any rundown item for preview clears a staged detected verse.
  useEffect(() => { if (previewItemId) setPreviewScripture(null); }, [previewItemId]);


  // Shortcut config — loaded from settings, reloaded when bgRefreshTick changes (i.e. on return from Settings)
  // armBare = the bare G/Esc keys are ARMED (hot): a single press goes straight to air.
  // Disarmed, those bare keys are ignored (the operator uses ⌘G / ⌘. or the on-screen
  // GO / Clear buttons instead, audit S6) so a stray keystroke can't air.
  // Default armed.
  // armJump mirrors armBare but for the positional verse-jump keys (Q W E …). Off
  // by default — kept as state too so the SlideList legend can show/hide the hints.
  const [jumpArmed, setJumpArmed] = useState(false);
  // Mirror of armBare in state so the operator UI can show/toggle the bare-key
  // arm button (same pattern as jumpArmed). Default armed.
  const [bareArmed, setBareArmed] = useState(true);
  // Configurable BARE transport keys (no modifier) + arm flags. Clear is fixed to
  // Esc; the ⌘/Ctrl combos (⌘G GO, ⌘. Clear, app shortcuts) aren't configurable.
  // The Outputs on/off toggle deliberately has NO key: it closes every output window
  // and NDI sender, so one stray press would blank the room and the online feed
  // (audit S2). It is the transport-bar button only (and the remote's explicit command).
  const shortcutsRef = useRef({ go: 'g', logo: 'l', armBare: true, armJump: false });
  useEffect(() => {
    Promise.all([
      window.cue.settings.get('keyboard_go'),
      window.cue.settings.get('keyboard_logo'),
      window.cue.settings.get('shortcut_arm_bare'),
      window.cue.settings.get('shortcut_arm_jump'),
    ]).then(([go, logo, armBare, armJump]) => {
      shortcutsRef.current = {
        go:       (go   ?? 'g').toLowerCase(),
        logo:     (logo ?? 'l').toLowerCase(),
        armBare:  armBare !== false, // default armed when unset
        armJump:  armJump === true,  // default disarmed when unset
      };
      setJumpArmed(armJump === true);
      setBareArmed(armBare !== false);
    });
  }, [bgRefreshTick]);

  // Arm/disarm the bare transport keys (G / Esc) from the operator UI, mirroring
  // the jump-arm button. Persists to the same setting Settings → Shortcuts reads.
  const toggleBareArmed = useCallback(async () => {
    const next = !shortcutsRef.current.armBare;
    setBareArmed(next);
    shortcutsRef.current.armBare = next;
    await window.cue.settings.set('shortcut_arm_bare', next);
  }, []);

  // Brief on-screen notice when a DISARMED bare key is pressed, so the no-op isn't silent.
  const noticeTimerRef = useRef(null);
  const [armNotice, setArmNotice] = useState(null); // 'go' | 'clear' | null
  const flashDisarmed = useCallback((kind) => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setArmNotice(kind);
    noticeTimerRef.current = setTimeout(() => setArmNotice(null), 1800);
  }, []);
  useEffect(() => () => { if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current); }, []);

  // Ref for imperatively focusing the library search bar (triggered by S key)
  const focusSearchRef = useRef(null);
  // Imperative cycler for the Library tabs (⌘. forward / ⌘, back).
  const cycleLibraryTabRef = useRef(null);

  // Scenes — one-press multi-output state recall (number keys 1–9). Kept in a ref so
  // the always-mounted keydown listener sees the latest set without re-binding. Reload
  // on return from Settings and whenever the Scenes panel mutates the set.
  const scenesRef = useRef([]);
  const loadScenes = useCallback(() => {
    window.cue.scenes.list().then((list) => { scenesRef.current = list || []; });
  }, []);
  useEffect(() => { loadScenes(); }, [loadScenes, bgRefreshTick]);
  // App-menu hand-off (App.jsx): File › Command Palette, Help › Keyboard Shortcuts.
  useEffect(() => {
    const h = (e) => {
      if (e.detail === 'palette') setPaletteOpen(true);
      else if (e.detail === 'shortcuts') setHelpOpen(true);
    };
    window.addEventListener('cue:menu', h);
    return () => window.removeEventListener('cue:menu', h);
  }, []);
  useEffect(() => {
    const h = () => loadScenes();
    window.addEventListener('cue:scenes-changed', h);
    return () => window.removeEventListener('cue:scenes-changed', h);
  }, [loadScenes]);

  useEffect(() => {
    Promise.all([window.cue.services.list(), resumeRef.current ? null : window.cue.operatorSession.get().catch(() => null)]).then(([list, session]) => {
      setServices(list);
      if (!resumeRef.current) resumeRef.current = { session, done: !session };
      // After a reload mid-service, go back to the rundown that was open.
      const resumeId = list.some((s) => s.id === session?.serviceId) ? session.serviceId : list[0]?.id;
      if (list.length > 0 && !activeServiceId) onServiceChange(resumeId);
      if (!list.length) resumeRef.current.done = true;
    });
    window.cue.output.channels.list().then(setChannels);
  }, [bgRefreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pick up where the operator was after this window crashed or was reloaded: the outputs
  // never stopped, so put the live and preview markers back on what is on air. Markers
  // only — nothing here sends to the outputs.
  useEffect(() => {
    const r = resumeRef.current;
    if (!r || r.done || !serviceData) return;
    r.done = true;
    window.cue.output.getState().then((state) => {
      const plan = resumePlan(r.session, state, serviceData.id === r.session.serviceId ? serviceData.items : [], (i) => getSlides(i).length || 1);
      if (plan.preview) { setPreviewItemId(plan.preview.itemId); setPreviewSlideIdx(plan.preview.slideIdx); }
      if (plan.live || plan.liveScripture) resumedAtRef.current = Date.now();
      if (plan.liveScripture) setLiveScripture(plan.liveScripture);
      else if (plan.live) {
        setLiveItemId(plan.live.itemId);
        setLiveSlideIdx(plan.live.slideIdx);
        setLiveLtPage(plan.live.ltPage);
      }
      if (plan.live || plan.liveScripture) toast.show({ message: 'Controls restarted. Screens kept running.', duration: 8000 });
    }).catch(() => {});
  }, [serviceData]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!resumeRef.current?.done) return; // never overwrite the session before it is read back
    window.cue.operatorSession.save(makeSession({ serviceId: activeServiceId, previewItemId, previewSlideIdx, liveItemId, liveSlideIdx, liveLtPage, liveScripture }));
  }, [activeServiceId, serviceData, previewItemId, previewSlideIdx, liveItemId, liveSlideIdx, liveLtPage, liveScripture]);

  // Keep the channel list (and thus the live monitor's content-mode awareness) in
  // sync when channels change anywhere — e.g. the Graphics panel's mode switcher.
  useEffect(() => {
    const off = window.cue.on('output:state-changed', () => {
      window.cue.output.channels.list().then(setChannels);
      loadTextSizing();
    });
    return off;
  }, []);

  useEffect(() => {
    if (!activeServiceId) { setServiceData(null); return; }
    window.cue.services.get(activeServiceId).then(setServiceData);
    // Ensure every downloadable font this rundown references is present (determinism
    // guard) — pre-fetch missing ones so text never falls back mid-service on a fresh
    // machine. Fire-and-forget; downloaded fonts re-inject via the fonts:refresh event.
    window.cue.fonts?.ensureService?.(activeServiceId).catch(() => {});
  }, [activeServiceId, bgRefreshTick, themeTick]);

  // Live YouTube download progress → patch the matching rundown cue in place (keyed
  // by URL), so the rundown status badge and buildPayload's ready path stay current
  // as a clip resolves/downloads without a full service reload.
  useEffect(() => {
    const off = window.cue.on('youtube:status', (snap) => {
      if (!snap || !snap.url) return;
      setServiceData((prev) => {
        if (!prev?.items) return prev;
        let changed = false;
        const items = prev.items.map((it) => {
          if (it.item_type === 'youtube' && it.content === snap.url) {
            changed = true;
            return { ...it, youtube: { ...snap } };
          }
          return it;
        });
        return changed ? { ...prev, items } : prev;
      });
    });
    return off;
  }, []);

  // Pre-fetch any YouTube cue that isn't downloading yet — covers a saved service
  // reopened in a new session (cache was wiped) and undo-re-added cues. Idempotent
  // per video id, and only fires for 'idle' cues so the status stream doesn't loop it.
  useEffect(() => {
    for (const it of serviceData?.items || []) {
      if (it.item_type === 'youtube' && it.content && (!it.youtube || it.youtube.status === 'idle')) {
        window.cue.youtube.prefetch(it.content);
      }
    }
  }, [serviceData]);

  // ⌥+ / ⌥− / ⌥0: text size of the output in the Live monitor, without leaving this view. It
  // moves the same setting as Settings (Content Size, or the lower third's Font Size). A stage
  // display fits its own text.
  const sizeNoticeRef = useRef(null);
  function handleTextSize(dir) {
    const ch = channels[liveChannelIdx] ?? channels[0];
    if (!ch || ch.template === 'stage') return;
    const lt = ch.template === 'lowerthird';
    if (!lt && textFit === 'max') { // always as big as it goes, so there is nothing to change
      toast.dismiss(sizeNoticeRef.current);
      sizeNoticeRef.current = toast.show({ message: 'Max fit is already as big as it goes', duration: 2500 });
      return;
    }
    const pct = lt ? stepTextSize(Math.round(ltFontScale * 100), dir, 10, 150) : stepTextSize(ch.content_font_scale ?? 100, dir, 50, 200);
    if (lt) {
      setLtFontScale(pct / 100);
      window.cue.output.lowerthird.setFontScale(pct);
    } else {
      setChannels((list) => list.map((c) => (c.id === ch.id ? { ...c, content_font_scale: pct } : c)));
      window.cue.output.channels.update(ch.id, { content_font_scale: pct });
    }
    toast.dismiss(sizeNoticeRef.current); // one notice, however many presses
    sizeNoticeRef.current = toast.show({ message: `${ch.name} text ${pct}%`, duration: 1500 });
  }

  const shortcutRef = useRef({});
  shortcutRef.current = { undoLast: toast.undo, handleNextSlide, handlePrevSlide, handleNextLiveSlide, handlePrevLiveSlide, handleGo, handleClear, handleClearAll, handleLogo, handleLiveToggle, handleRemoteSelect, handleAutoAdvance, handleJumpLiveSlide, handleSelectAll, handleEscape, handleDuplicateSelection, handleDeleteKey, handleTextSize };

  if (transportRef) {
    transportRef.current = { go: handleGo, clear: handleClear, clearAll: handleClearAll, logo: handleLogo };
  }

  // Mirror overlay state into a ref so the always-mounted keydown listener (deps: [])
  // sees current values without re-binding.
  const overlayOpenRef = useRef(false);
  overlayOpenRef.current = helpOpen || paletteOpen;

  // Mirror viewActive into a ref so the keydown listener sees it without re-binding.
  const viewActiveRef = useRef(viewActive);
  viewActiveRef.current = viewActive;

  // Debounce the "no output windows" toast so repeated GO presses don't stack toasts.
  const outputWarnRef = useRef(0);
  const autoStageToastRef = useRef(0); // last 'detected verse staged, not aired' toast

  useEffect(() => {
    // canGo is true for a staged rundown item OR a detected/previewed scripture verse.
    const hasPreview = !!(serviceData?.items?.find((i) => i.id === previewItemId)) || !!previewScripture;
    onStateChange?.({ isLive: !!liveItemId || !!liveScripture, canGo: hasPreview, micActive: detectArmed && !!captureActive });
  }, [liveItemId, liveScripture, previewItemId, previewScripture, serviceData, detectArmed, captureActive]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    function onKeyDown(e) {
      // Stand down while any modal owns the screen (editors, pickers, context menus)
      // so Esc/Space/G don't fire transport actions under an open overlay. Exception
      // (audit E1): when the only things open are full-screen editors, the deliberate
      // ⌘G / ⌘. / ⌘⇧. chords still GO / Clear, even with the caret in a lyric field —
      // fixing a typo on the live song must not cost the operator GO or Clear.
      if (hasOpenModal()) {
        if (onlyEditorsOpen() && viewActiveRef.current && (isMac ? e.metaKey : e.ctrlKey) && !e.altKey) {
          const modAct = modKeyAction({ key: e.key, code: e.code, shift: e.shiftKey });
          if (modAct) {
            e.preventDefault(); e.stopPropagation();
            if (e.repeat && ignoreAutoRepeat(modAct)) return;
            const h = shortcutRef.current;
            if (modAct === 'go') h.handleGo();
            else if (modAct === 'clear') h.handleClear(true);
            else if (modAct === 'clearAll') h.handleClearAll();
          }
        }
        return;
      }

      // Command palette — operator-view only (don't open it from Settings/Stream/etc.).
      // Uses the OS modifier (⌘/Ctrl) regardless of the configurable shortcut modifier.
      if (viewActiveRef.current && (isMac ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault(); setPaletteOpen((v) => !v); return;
      }
      // While the palette / help overlay is open it owns the keyboard (it handles its
      // own Esc/arrows); don't let operator shortcuts fire underneath it.
      if (overlayOpenRef.current) return;

      // Library tab cycling — Ctrl+Tab / Ctrl+Shift+Tab (the standard tab-switch
      // keys, same on macOS and Windows). Moved off ⌘./⌘, so ⌘, opens Settings and
      // the OS modifier is reserved entirely for standard app shortcuts.
      if (viewActiveRef.current && e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
        e.preventDefault(); foldLibrary(false); cycleLibraryTabRef.current?.(e.shiftKey ? -1 : 1); return;
      }
      // ⌃. / ⌃, — quick forward/back through the Library tabs. macOS only: there the
      // literal Ctrl key is free (⌘, opens Settings); on Windows Ctrl IS the OS
      // modifier, so Ctrl+, must stay Settings (App.jsx) — Ctrl+Tab covers it.
      if (isMac && viewActiveRef.current && e.ctrlKey && !e.altKey && !e.metaKey && (e.key === '.' || e.key === ',')) {
        e.preventDefault(); foldLibrary(false); cycleLibraryTabRef.current?.(e.key === '.' ? 1 : -1); return;
      }

      const el = document.activeElement;
      if (shouldIgnoreTransportKey(el, e)) return;

      // `?` opens the shortcut cheatsheet (Shift+/). Operator-view only.
      if (viewActiveRef.current && e.key === '?') { e.preventDefault(); setHelpOpen((v) => !v); return; }

      const h = shortcutRef.current;
      const sc = shortcutsRef.current;

      // Standard app shortcuts on the OS modifier (⌘ on macOS, Ctrl elsewhere). The
      // clipboard/undo accelerators (⌘C/X/V/Z…) pass straight through to the browser
      // untouched. We claim the app-nav combos plus the deliberate transport path
      // (audit S6): ⌘G GO, ⌘. Clear, ⌘⇧. Clear everything — they work whether the bare
      // Hotkeys are on or off, so there is always a keyboard GO/Clear. ⌘C is NEVER Clear.
      const osMod = isMac ? e.metaKey : e.ctrlKey;
      if (osMod && !e.altKey) {
        const k = e.key.toLowerCase();
        // ⌘A → select all rundown items; defers to native select-all when text is
        // selected (so ⌘A still works inside/over editable text).
        if (k === 'a' && !e.shiftKey) {
          if (window.getSelection()?.toString()) return;
          if (viewActiveRef.current) { e.preventDefault(); h.handleSelectAll(); }
          return;
        }
        if (!viewActiveRef.current) return; // remaining combos are operator-only
        const modAct = modKeyAction({ key: e.key, code: e.code, shift: e.shiftKey });
        if (modAct) {
          e.preventDefault();
          if (e.repeat && ignoreAutoRepeat(modAct)) return;
          if (modAct === 'go') h.handleGo();
          else if (modAct === 'clear') h.handleClear(true);
          else if (modAct === 'clearAll') h.handleClearAll();
          return;
        }
        if (k === 'f' && !e.shiftKey) { e.preventDefault(); focusSearchRef.current?.(); return; } // find → focus search
        if (k === 'n' && !e.shiftKey) { e.preventDefault(); setPaletteOpen(true);        return; } // new → command palette
        if (k === 'z' && !e.shiftKey) { if (h.undoLast()) e.preventDefault(); return; } // the Undo in the newest notice
        if (k === 'd' && !e.shiftKey) { e.preventDefault(); h.handleDuplicateSelection(); return; } // duplicate item(s)
        return; // any other ⌘/Ctrl combo → native (clipboard, undo, etc.)
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && viewActiveRef.current) {
        const dir = textSizeKey(e);
        if (dir != null) { e.preventDefault(); h.handleTextSize(dir); return; }
      }
      // A stray Alt / (Ctrl on macOS) modifier with no binding → let it pass so bare
      // handlers below never fire while a modifier is held.
      if (e.altKey || e.metaKey || e.ctrlKey) return;

      // Number keys 1–9 recall a Scene — active from any view so a director can
      // fire a scene without switching back to the Operator tab.
      if (/^[1-9]$/.test(e.key)) {
        const scene = scenesRef.current.find((s) => s.hotkey === e.key);
        if (scene) { e.preventDefault(); window.cue.scenes.apply(scene); return; }
      }

      // All remaining bare keys only fire when the operator view is visible —
      // prevents Space/Esc/G from invisibly changing the live program from
      // Settings, Stream, Multiview, or Stage views.
      if (!viewActiveRef.current) return;

      // Positional verse/slide jump (Q W E R …) — only when armed. Jumps the LIVE
      // item straight to slide N and airs it (direct on-air navigation). The key
      // set excludes the bare transport letters (G/L/S) so it never shadows them, and
      // O (the retired Outputs key) so the letters operators learned don't shift.
      if (sc.armJump) {
        const jIdx = JUMP_KEYS.indexOf(e.key.toLowerCase());
        if (jIdx >= 0) { e.preventDefault(); h.handleJumpLiveSlide(jIdx); return; }
      }

      // Delete / Backspace on a focused rundown row removes it (undo toast; never the live item).
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (h.handleDeleteKey(el)) e.preventDefault();
        return;
      }

      // Space always drives LIVE forward; arrow keys drive PREVIEW (auto-GOing
      // when preview and live are the same item). Bare Esc/G fire on a single press
      // only when ARMED; disarmed, they're ignored (a stray press can't air) and just
      // flash a notice. There is no Outputs key (audit S2) — see utils/transportKeys.
      const action = bareKeyAction(e.key, sc, { shift: e.shiftKey });
      if (!action) return;
      // A held Esc / G / L must not auto-repeat: Logo is a toggle, so OS key repeat
      // flickered it on and off; one press is one action.
      if (e.repeat && ignoreAutoRepeat(action)) { e.preventDefault(); return; }
      switch (action) {
        case 'nextLive':    e.preventDefault(); h.handleNextLiveSlide(); break;
        case 'nextPreview': e.preventDefault(); h.handleNextSlide(); break;
        case 'prevPreview': e.preventDefault(); h.handlePrevSlide(); break;
        case 'escape':      h.handleEscape(); break;
        case 'escapeAll':   e.preventDefault(); h.handleEscape(true); break;
        case 'go':          h.handleGo(); break;
        case 'disarmedGo':  flashDisarmed('go'); break;
        case 'logo':        h.handleLogo(); break;
        case 'search':      e.preventDefault(); focusSearchRef.current?.(); break;
        default: break;
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Network control remote (Stream Deck / Companion / phone). Commands arrive as
  // IPC and drive the SAME handlers the keyboard uses, so the operator UI stays
  // in sync — the remote is just a virtual operator. OperatorView is always
  // mounted (App CSS-hides it), so this listener is live across views.
  useEffect(() => {
    const off = window.cue.on('remote:command', (cmd) => {
      const h = shortcutRef.current;
      switch (cmd?.action) {
        case 'go':     h.handleGo(); break;
        case 'clear':  h.handleClear(); break;
        case 'logo':   h.handleLogo(); break;
        case 'next':   h.handleNextLiveSlide(); break;
        case 'prev':   h.handlePrevLiveSlide(); break;
        case 'live':   h.handleLiveToggle(); break;
        case 'select': h.handleRemoteSelect(cmd.itemId, cmd.slideIdx); break;
        default: break;
      }
    });
    return off;
  }, []);

  // Push the rundown (with each item's slides) + preview/live selection to the
  // remote server so remote clients can list items AND jump to a specific slide
  // (e.g. back to a particular verse) rather than only stepping with prev/next.
  // No-op when the server is disabled.
  useEffect(() => {
    const items = (serviceData?.items || []).map((i) => ({
      id: i.id,
      type: i.item_type,
      label: (i.item_type === 'header' ? (i.content || 'Section') : null) || i.song?.title || i.asset?.filename || i.scripture?.reference || i.youtube?.title
        || (i.item_type === 'scripture' ? 'Scripture' : i.item_type === 'media' ? 'Media' : i.item_type === 'youtube' ? 'YouTube' : 'Item'),
      slides: slidesForRemote(i),
    }));
    window.cue.remote?.pushNavState?.({ items, previewItemId, liveItemId, liveSlideIdx });
  }, [serviceData, previewItemId, liveItemId, liveSlideIdx, scriptureStyle, scriptureRefStyle, scriptureBgPath]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-advance / timed loops. When a rundown item is live and carries an
  // advance_seconds interval, schedule a single timer to step forward; the effect
  // re-runs on every live slide/item change, so each advance restarts the countdown.
  // Scripture-live (synthetic) and items without an interval are skipped. The timer
  // calls the latest handler via shortcutRef so it always sees current live state.
  //
  // Keyed on the live item's interval VALUE, not serviceData: a rundown reload
  // (adding a song) used to restart the countdown, and the restarted timer then
  // rolled the live bus into the newly-added item. Paused while Logo / Clear owns
  // the screen (displayMode !== 'content') — an advance there would `output.go`
  // and knock the logo off air; it restarts from a full interval on return.
  const [autoAdvanceStartAt, setAutoAdvanceStartAt] = useState(null);
  const liveAdvanceSecs = liveScripture ? null
    : (serviceData?.items?.find((i) => i.id === liveItemId)?.advance_seconds ?? null);
  useEffect(() => {
    if (liveScripture || !liveItemId) { setAutoAdvanceStartAt(null); return; }
    const secs = liveAdvanceSecs;
    if (!secs || secs <= 0 || displayMode !== 'content') { setAutoAdvanceStartAt(null); return; }
    setAutoAdvanceStartAt(Date.now());
    const t = setTimeout(() => shortcutRef.current.handleAutoAdvance(), secs * 1000);
    return () => clearTimeout(t);
  }, [liveItemId, liveSlideIdx, liveLtPage, liveScripture, liveAdvanceSecs, displayMode]);

  const refreshService = useCallback(() => {
    if (!activeServiceId) return;
    window.cue.services.get(activeServiceId).then(setServiceData);
  }, [activeServiceId]);

  const previewItem = previewScripture
    ? previewScripture.item
    : (serviceData?.items?.find((i) => i.id === previewItemId) ?? null);
  const liveItem    = liveScripture
    ? liveScripture.item
    : (serviceData?.items?.find((i) => i.id === liveItemId) ?? null);

  // CCLI usage log: record every song that goes live. Main dedupes re-airs of the
  // same song within a service window, so slide jumps / GO-backs count once.
  const liveSongId = liveItem?.item_type === 'song' ? liveItem.song?.id : null;
  useEffect(() => {
    if (liveSongId) window.cue.songs.logUsage(liveSongId).catch?.(() => {});
  }, [liveSongId]);

  // Live-input master enable (the mid-service NDI kill switch). When off,
  // buildPayload soft-blocks live-video cues from going live (like a YouTube cue
  // that isn't ready) — main also refuses at its end, this just keeps the UX honest.
  const liveInputsEnabledRef = useRef(true);
  useEffect(() => {
    window.cue.liveInput?.getEnabled().then((v) => { liveInputsEnabledRef.current = !!v; });
    return window.cue.on('liveinput:enabled', (v) => { liveInputsEnabledRef.current = !!v; });
  }, []);

  function getSlides(item) {
    if (!item) return [];
    // Songs expand each section into its display parts (variable-size splits on
    // the ⁂ break marker); a section with no marker is one part — unchanged.
    // An arrangement (played section order with repeats) reorders the expansion.
    if (item.item_type === 'song') {
      const slides = expandSongSections(item.sections || [], item.song?.arrangement_json, {
        songMaxLines: item.song?.max_lines || 0,
        globalMaxLines: songMaxLines,
      });
      // A theme set on this item beats a look saved in the song.
      return item.theme_override_id ? slides.map((s) => (s.style_json ? { ...s, style_json: JSON.stringify(contentOnly(safeParse(s.style_json, null))) } : s)) : slides;
    }
    if (item.item_type === 'scripture') {
      const slides = item.scriptureSlides || [];
      // Inject the global scripture verse style + reference style so the monitors
      // render scripture exactly as the audience output does.
      const look = verseLook(item);
      if (!look.style && !look.ref) return slides;
      const styleStr = look.style ? JSON.stringify(look.style) : null;
      return slides.map((s) => ({
        ...s,
        style_json: s.style_json ?? styleStr,
        _refStyle: look.ref,
      }));
    }
    if (item.item_type === 'media') return [{ id: item.id, type: 'media', content: '', asset: item.asset }];
    // A live video input cue is a single full-frame live slide (NDI source).
    if (item.item_type === 'live-input') return [{ id: item.id, type: 'live', content: '', liveInput: item.liveInput }];
    // A YouTube cue is a single full-frame video slide. Its file (when ready) lives
    // in the ephemeral cache; status rides along on item.youtube.
    if (item.item_type === 'youtube') return [{ id: item.id, type: 'youtube', content: '', youtube: item.youtube }];
    if (item.item_type === 'presentation') {
      return (item.slides || []).map((s, idx) => ({
        ...s,
        type: s.label || `Slide ${idx + 1}`,
        content: presentationSlideText(s),
      }));
    }
    if (item.item_type === 'slide') return [{ id: item.id, type: 'slide', content: item.content }];
    return [];
  }

  // A compact slide list for the network remote: a label (e.g. "Verse 2",
  // "Chorus", or a scripture reference) + a short preview per slide, so a phone
  // can show a song's verses and jump straight to one. Single-slide items
  // (media, one-line slides) return [] — nothing to expand.
  function slidesForRemote(item) {
    const slides = getSlides(item);
    if (!slides || slides.length <= 1) return [];
    return slides.map((s, idx) => {
      // Song slides carry a per-part label (`_label`); other items derive one.
      const label = s._label
        ?? (s.type || (item.item_type === 'scripture' ? `Verse ${idx + 1}` : `Slide ${idx + 1}`));
      const preview = (s.content || '').replace(/\s+/g, ' ').trim().slice(0, 70);
      return { index: idx, label, preview };
    });
  }

  // Resolve the slide that follows (item, slideIdx) — rolling into the next
  // rundown item's first slide at an item boundary. Used to feed the stage display.
  function nextSlideInfo(item, slideIdx) {
    const slides = getSlides(item);
    if (slideIdx < slides.length - 1) {
      const n = slides[slideIdx + 1];
      return { text: n.content || '', label: labelForSlide(item, slides, slideIdx + 1) };
    }
    const items = serviceData?.items || [];
    const curIdx = items.findIndex((i) => i.id === item.id);
    if (curIdx >= 0 && curIdx < items.length - 1) {
      const nextItem = items[curIdx + 1];
      const nextSlides = getSlides(nextItem);
      if (nextSlides.length) return { text: nextSlides[0].content || '', label: labelForSlide(nextItem, nextSlides, 0) };
    }
    return { text: '', label: '' };
  }

  // What a lower-third channel shows for a presentation slide (shared with the
  // editor and the operator LT monitor via shared/presentation-lt-text.js).
  function ltPresentationFields(item, slide, page) {
    const r = resolveLtPages(slide, item.presentation, ltPageDefaults);
    const count = Math.max(1, r.pages.length);
    const pg = Math.min(Math.max(0, page | 0), count - 1);
    const lines = r.pages[pg]?.lines || [];
    return {
      ltLines: lines, ltText: lines.join('\n'), ltTitle: r.title || null, ltMode: r.mode,
      ltPage: pg, ltPageCount: count,
    };
  }

  // Pages only matter when something can show them: an active lower-third channel (screen or
  // NDI) or the stream's lyric band. With none, Next moves slides exactly as it always did.
  const hasLtOutput = streamLtBand || channels.some((c) => c.active && c.template === 'lowerthird');
  // Number of lower-third pages for a rundown item's slide (1 = nothing to step through).
  function ltPageCountFor(item, slideIdx) {
    if (!hasLtOutput || !item || item.item_type !== 'presentation') return 1;
    const slide = getSlides(item)[slideIdx];
    if (!slide) return 1;
    return Math.max(1, resolveLtPages(slide, item.presentation, ltPageDefaults).pages.length);
  }

  // `page` = which lower-third page of a presentation slide to carry; `step` marks a page-step
  // re-send of the SAME slide, so fullscreen/stage/remote outputs hold instead of re-rendering.
  function buildPayload(item, slideIdx, page = 0, step = false) {
    const slides = getSlides(item);
    const slide = slides[slideIdx];
    if (!slide) return null;
    const next = nextSlideInfo(item, slideIdx);
    const base = {
      type: 'content',
      sectionLabel: labelForSlide(item, slides, slideIdx),
      nextText: next.text,
      nextSectionLabel: next.label,
      title: item.song?.title || item.presentation?.title || item.asset?.filename || item.youtube?.title || item.liveInput?.name || null,
    };
    // Live video input — full-frame NDI feed; output windows paint the frame bus.
    // Soft-blocked while the live-input master enable is off (GO does nothing).
    if (item.item_type === 'live-input') {
      const src = item.liveInput?.sourceName;
      if (!src || !liveInputsEnabledRef.current) return null;
      return {
        ...base,
        text: '', copyright: null, backgroundPath: null, styleJson: null,
        liveInput: { sourceName: src, name: item.liveInput?.name || src },
      };
    }
    // Foreground media item — full-frame video/audio/image, no text.
    if (item.item_type === 'media') {
      if (!item.asset) return null; // the file is gone: GO must not put black on air
      return {
        ...base,
        text: '', copyright: null, backgroundPath: null, styleJson: null,
        media: { path: item.asset.path, type: item.asset.type, loop: !!item.media_loop },
      };
    }
    // YouTube cue — once downloaded it's an ordinary local video, so it flows through
    // the identical media transport. Not ready yet → no payload (GO is soft-blocked
    // until the cue shows Ready in the rundown).
    if (item.item_type === 'youtube') {
      const ytPath = item.youtube?.status === 'ready' ? item.youtube.path : null;
      if (!ytPath) return null;
      return {
        ...base,
        text: '', copyright: null, backgroundPath: null, styleJson: null,
        media: { path: ytPath, type: 'video', loop: !!item.media_loop },
      };
    }
    // Presentation slide — a multi-element canvas (text/image/shape). The output
    // template + operator monitor render the `elements` array; `text` is populated
    // from the first text element so stage/confidence monitors can display content.
    if (item.item_type === 'presentation') {
      return {
        ...base,
        text: slide.content || '', copyright: null,
        // Lower-third channels can't show the canvas: they render this derived text
        // instead (lowerthird.js). `elements` below is untouched for fullscreen, whose
        // presentation branch runs before it ever reads styleJson. The look is the
        // effective theme as a TEXT style (effectiveTheme already normalises token
        // themes); null → lowerthird.js defaults (centre aligned).
        styleJson: mergeSlideStyle(null, effectiveTheme(item)?.style || null),
        ...ltPresentationFields(item, slide, page),
        // Stable identity of this slide: output templates compare it (with `ltPageStep`) to hold
        // the canvas when only the lower-third page changed.
        slideKey: `${item.id}:${slide.id ?? ''}:${slideIdx}`,
        ltPageStep: !!step,
        backgroundPath: resolveBackground(item, slide),
        elements: slide.elements || [],
      };
    }
    return {
      ...base,
      text: slide.content || '',
      songText: item.item_type === 'song' ? slides.map((s) => s.content || '') : null, // one size for the whole song
      // Scripture slides carry their own attribution (reference (version));
      // songs use the song's copyright line.
      copyright: slide.copyright ?? item.song?.copyright ?? null,
      // Scripture attribution sits bottom-right; song copyright stays centred.
      copyrightAlign: item.item_type === 'scripture' ? 'right' : undefined,
      copyrightStyle: item.item_type === 'scripture' ? verseLook(item).ref : undefined,
      // Split (compare) view baked into a rundown scripture item — output templates
      // render the two stacked translations; null for everything else.
      scriptureVerses: slide.splitVerses || null,
      backgroundPath: resolveBackground(item),
      // Songs AND scripture resolve their look through mergeSlideStyle: what the song or the
      // saved verse look changed, for each screen, over the effective theme (item → service →
      // app default), which is read LIVE. A complete look from an older Cue wins outright until
      // "Reset to theme".
      styleJson: (item.item_type === 'song' || item.item_type === 'scripture')
        ? mergeSlideStyle(safeParse(slide.style_json, null), effectiveTheme(item)?.style || null)
        : safeParse(slide.style_json, null),
      // The effective Max-Lines/slide cap (per-song → theme → global) — so the lower
      // third can INHERIT the same line budget as fullscreen and auto-fit to it (§A).
      slideMaxLines: item.item_type === 'song'
        ? (Number(item.song?.max_lines) || Number(effectiveTheme(item)?.style?.maxLines) || songMaxLines || 0)
        : 0,
    };
  }

  function resolveBackground(item, slide) {
    // Foreground media shows the asset itself in the preview/live monitors.
    if (item.item_type === 'media' && item.asset?.path) return item.asset.path;
    if (item.item_type === 'youtube') return item.youtube?.status === 'ready' ? item.youtube.path : null;
    // A locked song pins its own background at the top of the cascade — it ignores
    // the per-slot override and the live global default below.
    if (item.song?.background_locked) return item.song.default_background?.path || null;
    if (item.background_override?.path) return item.background_override.path;
    // Scripture: item override (above) → effective theme (item→service→app) → legacy
    // global scripture bg. A gradient theme returns null so its bgCss shows (the theme
    // style rides along in buildPayload's styleJson for scripture).
    if (item.item_type === 'scripture') {
      const et = effectiveTheme(item);
      if (et?.bgPath) return et.bgPath;
      if (et?.style?.bgCss) return null;
      return scriptureBgPath;
    }
    // Presentation: per-slide background → effective theme media bg → global slide
    // default. (Presentation payloads render `elements`, not the text style, so a
    // gradient theme falls through to the slide default rather than a black stage.)
    if (item.item_type === 'presentation') {
      if (slide?.background_path) return slide.background_path;
      const et = effectiveTheme(item);
      if (et?.bgPath) return et.bgPath;
      return slideBgPath || null;
    }
    // A one-line slide inherits the theme's media background, else the slide default.
    if (item.item_type === 'slide') {
      const et = effectiveTheme(item);
      if (et?.bgPath) return et.bgPath;
      return slideBgPath || null;
    }
    // Song: a theme set on this item → own default → rundown or default theme → live global → black.
    if (item.song?.default_background?.path && !(item.theme_override_id && effectiveTheme(item)?.style)) return item.song.default_background.path;
    if (item.item_type === 'song') {
      const et = effectiveTheme(item);
      if (et?.bgPath) return et.bgPath;                           // media theme
      if (et?.style) return null;                                // gradient theme → bgCss shows
      return songGlobalBgPath || null;                           // legacy global default
    }
    return null;
  }

  // Re-send the live song/scripture when the resolved theme cascade changes, so
  // audience output reflects the new look immediately (operator monitors re-render
  // reactively). Both content types inherit their look from the theme now.
  //
  // Two guards, both required: (1) themeMap is rebuilt as a NEW object on every
  // serviceData reload (adding/reordering a rundown item), so only re-send when the
  // live item's resolved look actually changed — a blind re-send re-aired the live
  // song on every rundown edit; (2) never re-send while the program is on Logo /
  // Clear / idle — `output.go` switches main back to 'content', which knocked the
  // logo off air whenever a song was added to the rundown.
  // The background as well: one dropped on the live item shows at once. Not the theme's name: saving it changes nothing on screen.
  const lookSig = (item) => { const t = effectiveTheme(item); return JSON.stringify([t?.style || null, resolveBackground(item)]); };
  const liveLookRef = useRef(null); // { key, sig } of the look last on air
  const displayModeRef = useRef(displayMode);
  displayModeRef.current = displayMode;
  // Record the look each newly-aired item went live with (GO built its payload from
  // the current cascade), so the effect below compares against what is really on air.
  useEffect(() => {
    if (!liveItem || (liveItem.item_type !== 'song' && liveItem.item_type !== 'scripture')) { liveLookRef.current = null; return; }
    const key = liveItem.item_type === 'scripture' ? liveItem : liveItem.id;
    liveLookRef.current = { key, sig: lookSig(liveItem) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItemId, liveScripture]);
  useEffect(() => {
    if (!liveItem || (liveItem.item_type !== 'song' && liveItem.item_type !== 'scripture')) {
      liveLookRef.current = null;
      return;
    }
    const key = liveItem.item_type === 'scripture' ? liveItem : liveItem.id;
    const sig = lookSig(liveItem);
    const prev = liveLookRef.current;
    if (!prev || prev.key !== key) { liveLookRef.current = { key, sig }; return; } // just aired with this look
    if (prev.sig === sig) return;                                                   // reload, same look
    // Just resumed after an operator reload: the themes are still loading, so this is the
    // look already on air arriving late, not a change. Re-sending would re-air the slide.
    if (Date.now() - resumedAtRef.current < 5000) { liveLookRef.current = { key, sig }; return; }
    if (displayModeRef.current !== 'content') return; // logo/clear owns the screen; keep prev so a later change still re-sends
    liveLookRef.current = { key, sig };
    const payload = buildPayload(liveItem, liveSlideIdx);
    if (payload) window.cue.output.go(payload);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeMap, defaultThemeId, songDefaultId, scriptureDefaultId, slideDefaultId]);

  function handleClickItem(item) {
    // A section header (W2) is a divider: clicking it focuses/selects the row but never
    // stages it in preview (it has nothing to show).
    if (!isHeaderItem(item)) {
      setPreviewItemId(item.id);
      setPreviewSlideIdx(0);
    }
    // A plain click resets multi-selection and reseeds the range anchor.
    setSelectedIds(new Set());
    selectionAnchorRef.current = item.id;
  }

  // Ctrl/Cmd-click toggles one item in the selection (and moves the range anchor).
  function handleToggleSelect(itemId) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
      return next;
    });
    selectionAnchorRef.current = itemId;
  }

  // Shift-click selects the contiguous range from the anchor to the clicked item.
  function handleRangeSelect(itemId) {
    const items = serviceData?.items || [];
    const anchor = selectionAnchorRef.current ?? previewItemId ?? items[0]?.id;
    const a = items.findIndex((i) => i.id === anchor);
    const b = items.findIndex((i) => i.id === itemId);
    if (a < 0 || b < 0) { handleToggleSelect(itemId); return; }
    const [lo, hi] = a < b ? [a, b] : [b, a];
    setSelectedIds(new Set(items.slice(lo, hi + 1).map((i) => i.id)));
  }

  // Marquee drag → replace the selection with the dragged-over ids.
  function handleSetSelection(ids) { setSelectedIds(new Set(ids)); }
  function handleClearSelection() { setSelectedIds(new Set()); }

  // ⌘A / Ctrl+A → select every rundown item.
  function handleSelectAll() {
    const items = serviceData?.items || [];
    if (!items.length) return;
    setSelectedIds(new Set(items.map((i) => i.id)));
  }

  // Undo of a removal: the same items with every setting, back in their old places.
  async function putItemsBack(serviceId, removed, before) {
    const ids = await window.cue.services.addItems(serviceId, removed);
    const back = new Map(removed.map((it, i) => [it.id, ids[i]]));
    await window.cue.services.reorderItems(serviceId, before.map((i) => back.get(i.id) ?? i.id));
    refreshService();
  }

  // Bulk delete every selected item (one confirm lives in the bulk-action bar).
  async function handleBulkDelete() {
    const ids = [...selectedIds];
    if (!ids.length) return;
    // Snapshot the items in their original order before deleting so undo can re-add.
    const before = serviceData?.items || [];
    const serviceIdAtRemoval = activeServiceId;
    for (const id of ids) await window.cue.services.removeItem(id);
    if (selectedIds.has(previewItemId)) setPreviewItemId(null);
    if (selectedIds.has(liveItemId)) setLiveItemId(null);
    setSelectedIds(new Set());
    refreshService();
    toast.show({
      message: `${ids.length} item${ids.length !== 1 ? 's' : ''} removed`,
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await putItemsBack(serviceIdAtRemoval, before.filter((i) => ids.includes(i.id)), before);
        },
      },
    });
  }

  // Bulk apply a background to the selected song/scripture items. Locked songs and
  // non-song/scripture items are skipped (per the cascade rules); the count is reported.
  async function handleBulkSetBackground(mediaId) {
    const items = (serviceData?.items || []).filter((i) => selectedIds.has(i.id));
    let applied = 0, skipped = 0;
    for (const it of items) {
      const eligible = (it.item_type === 'song' && !it.song?.background_locked) || it.item_type === 'scripture';
      if (!eligible) { skipped++; continue; }
      await window.cue.services.setItemBackground(it.id, mediaId);
      applied++;
    }
    refreshService();
    toast.show({
      message: `Background set for ${applied} item${applied !== 1 ? 's' : ''}${skipped ? ` · ${skipped} skipped` : ''}`,
      duration: 5000,
    });
  }

  function handleDoubleClickItem(item) {
    if (isHeaderItem(item)) return; // headers never air
    setPreviewItemId(item.id);
    const slides = getSlides(item);
    if (!slides.length) return;
    const payload = buildPayload(item, 0);
    if (payload) {
      window.cue.output.go(payload);
      setLiveItemId(item.id);
      setLiveSlideIdx(0);
      setLiveScripture(null);
    } else warnNotReady(item);
  }

  function handleSelectPreviewSlide(idx) { setPreviewSlideIdx(idx); }

  // Verse/slide jump (positional Q W E … keys). Jumps the LIVE item straight to
  // slide `idx` and airs it — direct on-air navigation, the way Space/arrows step
  // but to an arbitrary verse. Keeps preview in sync when it's the same item.
  // Out-of-range presses (a key past the last slide) are a no-op.
  function handleJumpLiveSlide(idx) {
    if (!liveItem) return;
    const slides = getSlides(liveItem);
    if (idx < 0 || idx >= slides.length) return;
    const payload = buildPayload(liveItem, idx);
    if (payload) {
      window.cue.output.go(payload);
      setLiveSlideIdx(idx);
      if (liveItemId === previewItemId) setPreviewSlideIdx(idx);
    }
  }

  function handleGoAtPreviewSlide(idx) {
    if (!previewItem) return;
    const payload = buildPayload(previewItem, idx);
    if (payload) {
      window.cue.output.go(payload);
      setLiveItemId(previewItem.id);
      setLiveSlideIdx(idx);
      setPreviewSlideIdx(idx);
      setLiveScripture(null);
    }
  }

  function handleSelectLiveSlide(idx) {
    if (!liveItem) return;
    const payload = buildPayload(liveItem, idx);
    if (payload) {
      window.cue.output.go(payload);
      setLiveSlideIdx(idx);
    }
  }

  function handleGo() {
    // A staged detected verse promotes through the scripture-live path, not the
    // rundown payload path (it's a non-rundown synthetic item).
    if (previewScripture) {
      handleScriptureLive(previewScripture.verse);
      warnIfNoOutputs();
      return;
    }
    if (!previewItem) return;
    const payload = buildPayload(previewItem, previewSlideIdx);
    if (payload) {
      window.cue.output.go(payload);
      setLiveItemId(previewItem.id);
      setLiveSlideIdx(previewSlideIdx);
      setLiveScripture(null);
      warnIfNoOutputs();
    } else warnNotReady(previewItem);
  }

  // GO on something that can't play says why, and leaves the screens as they are.
  function warnNotReady(item) {
    const why = { media: 'Missing file. Add it again from Media', youtube: 'This video isn’t ready yet', 'live-input': 'Live video is off' }[item.item_type];
    if (why) toast.show({ message: why, kind: 'error', duration: 5000 });
  }

  // Show a one-per-8s toast when GO fires but no output windows are open.
  function warnIfNoOutputs() {
    if (outputWindows !== 0) return;
    const now = Date.now();
    if (now - outputWarnRef.current < 8000) return;
    outputWarnRef.current = now;
    if (!outputsEnabled) {
      toast.show({
        message: "Outputs are off, so the audience can't see this.",
        duration: 6000,
        action: { label: 'Turn on outputs', onClick: () => onToggleLive?.() },
      });
    } else {
      toast.show({ message: 'No screens on. Check Output Channels.', duration: 6000 });
    }
  }

  // Build a synthetic single-verse scripture item (the same shape the monitors +
  // buildPayload expect) — shared by the live and preview-staging paths.
  function makeScriptureItem(v, idSuffix, splitVerses) {
    const ref = `${v.bookName} ${v.chapter}:${v.verse}`;
    const slide = {
      id: `scripture-${idSuffix}-${v.bookNum}-${v.chapter}-${v.verse}`,
      type: ref,
      content: v.text,
      copyright: `${ref} (${v.versionAbbrev})`,
      style_json: null,
      // When split (compare) is active, carry both translations so the live monitor
      // mirrors the audience output. Null in the normal single-version case.
      splitVerses: splitVerses || null,
    };
    return { id: `__scripture_${idSuffix}__`, item_type: 'scripture', scriptureSlides: [slide], scripture: { reference: ref } };
  }

  // Resolve the same verse in the split (secondary) translation. Returns the two-block
  // [{text,attribution}] array, or null when split is off / unavailable so callers fall
  // back to the single-version path. Verses are matched by number across translations.
  async function resolveSplitVerses(v) {
    const sp = scriptureSplit;
    if (!sp.enabled || !sp.versionId || sp.versionId === v.versionId) return null;
    const ref = `${v.bookName} ${v.chapter}:${v.verse}`;
    try {
      const data = await window.cue.bible.verses(sp.versionId, v.bookNum, v.chapter);
      const sv = data?.verses?.find((x) => x.verse === v.verse);
      if (!sv || !sv.text) return null;
      return [
        { text: v.text, attribution: `${ref} (${v.versionAbbrev})` },
        { text: sv.text, attribution: `${ref} (${sp.abbrev})` },
      ];
    } catch { return null; }
  }

  // Send a single scripture verse live, straight from the Scriptures tab. This is
  // a non-rundown live source, so it clears any live rundown item and renders the
  // live monitor from a synthetic scripture item.
  // `opts.auto` = triggered by detection (not an operator click). An automatic
  // trigger never airs while Logo/Clear owns the screen (displayMode 'logo'/'cleared';
  // 'idle' = nothing ever aired, so there is nothing to knock off) — `output.go` would knock it
  // off — so it stages to Preview instead; the operator's own Live/GO is unaffected.
  async function handleScriptureLive(v, opts) {
    if (opts?.auto && (displayModeRef.current === 'logo' || displayModeRef.current === 'cleared')) {
      stageScripturePreview(v);
      const now = Date.now();
      if (now - autoStageToastRef.current > 30000) {
        autoStageToastRef.current = now;
        toast.show({ message: `Detected ${v.bookName} ${v.chapter}:${v.verse}. Staged in Preview because ${displayModeRef.current === 'logo' ? 'the logo is' : 'Clear is'} on screen.`, duration: 6000 });
      }
      return;
    }
    const ref = `${v.bookName} ${v.chapter}:${v.verse}`;
    const splitVerses = await resolveSplitVerses(v);
    // A verse fired straight from the Scriptures tab isn't in the rundown but follows its
    // theme. With no rundown theme: the Scriptures tab's own style, then the default theme.
    const loose = { item_type: 'scripture' }, inTheme = followsTheme(loose), look = verseLook(loose);
    const at = inTheme ? effectiveTheme(loose) : appTheme('scripture');
    const payload = {
      type: 'content',
      sectionLabel: ref,
      nextText: '',
      nextSectionLabel: '',
      title: ref,
      text: v.text,
      copyright: `${ref} (${v.versionAbbrev})`,
      copyrightAlign: 'right',
      copyrightStyle: look.ref,
      backgroundPath: inTheme ? resolveBackground(loose) : scriptureBgPath || at?.bgPath || null,
      styleJson: mergeSlideStyle(look.style, at?.style || null),
      // Two-translation compare view; output templates render stacked blocks when
      // present, else fall back to `text`/`copyright`. Live monitor mirrors via the item.
      scriptureVerses: splitVerses,
    };
    window.cue.output.go(payload);
    setPreviewScripture(null);
    setLiveScripture({ item: makeScriptureItem(v, 'live', splitVerses) });
    setLiveItemId(null);
    setLiveSlideIdx(0);
  }
  scriptureLiveRef.current = handleScriptureLive;

  // Stage a detected verse into the PREVIEW monitor (high-confidence reference,
  // auto-action 'preview'). GO promotes it to live via handleScriptureLive.
  function stageScripturePreview(v) {
    setPreviewItemId(null);
    setPreviewSlideIdx(0);
    setPreviewScripture({ item: makeScriptureItem(v, 'preview'), verse: v });
  }

  // `force` = the Esc keys: always clear, never un-clear (audit S1). Without it (the
  // transport-bar button, the network remote) Clear stays a toggle.
  function handleClear(force = false) {
    window.cue.output.clear(force ? { force: true } : undefined);
    setLiveScripture(null);
  }

  // Clear everything: the words (forced, never a toggle) AND every broadcast graphic on
  // every destination. Shift+Esc and Shift+click on the Clear button (audit S1).
  function handleClearAll() {
    handleClear(true);
    clearAllGraphics();
  }

  // Esc is the emergency key, so it must never have a hidden precondition (audit S5):
  // with rundown items selected the first Esc CLEARS (it used to only deselect, so
  // nothing reached air) and the next one drops the selection. Rules live in
  // utils/transportKeys.js escapeAction (unit-tested). displayModeRef, not the prop
  // closure, so a quick second press sees the cleared screen.
  function handleEscape(all = false) {
    const act = escapeAction({
      hasSelection: selectedIds.size > 0,
      displayMode: displayModeRef.current,
      armed: shortcutsRef.current.armBare,
      all,
    });
    if (act.deselect) setSelectedIds(new Set());
    if (act.clearGraphics) handleClearAll();
    else if (act.clear) handleClear(true);
    if (act.flashDisarmed) flashDisarmed('clear');
  }

  function handleLogo() { window.cue.output.logo(); }

  function handleLiveToggle() { onToggleLive?.(); }

  function handleNextSlide() {
    if (!previewItem) {
      // Nothing in preview — load the first rundown item (headers are skipped)
      const items = serviceData?.items || [];
      const first = nextAirableIndex(items, -1, 1);
      if (first >= 0) { setPreviewItemId(items[first].id); setPreviewSlideIdx(0); }
      return;
    }
    const slides = getSlides(previewItem);
    if (previewSlideIdx < slides.length - 1) {
      const nextIdx = previewSlideIdx + 1;
      setPreviewSlideIdx(nextIdx);
      // Auto-GO when preview and live are on the same item (the preview column says
      // "Following live" while this is true — audit S4).
      if (previewFollowsLive(previewItemId, liveItemId)) {
        const payload = buildPayload(previewItem, nextIdx);
        if (payload) { window.cue.output.go(payload); setLiveSlideIdx(nextIdx); }
      }
    } else {
      // At last slide — advance to the next rundown item (stepping over headers)
      const items = serviceData?.items || [];
      const curIdx = items.findIndex((i) => i.id === previewItemId);
      const nextIdx = curIdx >= 0 ? nextAirableIndex(items, curIdx, 1) : -1;
      if (nextIdx >= 0) {
        setPreviewItemId(items[nextIdx].id);
        setPreviewSlideIdx(0);
      }
    }
  }

  function handlePrevSlide() {
    if (!previewItem) return;
    if (previewSlideIdx > 0) {
      const prevIdx = previewSlideIdx - 1;
      setPreviewSlideIdx(prevIdx);
      // Auto-GO when preview and live are on the same item (see handleNextSlide).
      if (previewFollowsLive(previewItemId, liveItemId)) {
        const payload = buildPayload(previewItem, prevIdx);
        if (payload) { window.cue.output.go(payload); setLiveSlideIdx(prevIdx); }
      }
    } else {
      // At first slide — go to previous rundown item (at its last slide), over headers
      const items = serviceData?.items || [];
      const curIdx = items.findIndex((i) => i.id === previewItemId);
      const prevIdx = curIdx > 0 ? nextAirableIndex(items, curIdx, -1) : -1;
      if (prevIdx >= 0) {
        const prevItem = items[prevIdx];
        const prevSlides = getSlides(prevItem);
        setPreviewItemId(prevItem.id);
        setPreviewSlideIdx(Math.max(prevSlides.length - 1, 0));
      }
    }
  }

  // Step the live presentation slide's lower-third page by `dir` (+1 / -1). Returns true when it
  // handled the press (there was a page to step to), false when the caller should move slides.
  // The page re-sends the SAME slide with `step` set, so fullscreen/stage/remote outputs hold.
  // Like every other Next, it goes through output.go (which also returns Logo/Clear to content),
  // so behaviour under Logo/Clear is identical to a normal slide advance.
  function stepLtPage(dir) {
    if (!liveItem || liveScripture || liveItem.item_type !== 'presentation') return false;
    const count = ltPageCountFor(liveItem, liveSlideIdx);
    const target = liveLtPage + dir;
    if (count <= 1 || target < 0 || target > count - 1) return false;
    const payload = buildPayload(liveItem, liveSlideIdx, target, true);
    if (!payload) return false;
    window.cue.output.go(payload);
    setLiveLtPage(target);
    return true;
  }

  // Space bar — advance the LIVE item forward. Within the live item it sends the
  // next slide; at the last slide it rolls into the next rundown item — unless that
  // item is a video/image, YouTube clip or live input (audit S3): Space stops there and
  // stages it for GO. Preview follows only if it was following live or empty; a
  // different item the operator staged is never overwritten. Scripture-live
  // (synthetic, not in the rundown) just advances within its own slides.
  // `auto` = the auto-advance timer (an opted-in unattended loop), which keeps crossing.
  function handleNextLiveSlide({ auto = false } = {}) {
    if (!liveItem) {
      // Nothing live yet — GO the current preview to start the live bus.
      if (previewItem) handleGo();
      return;
    }
    const slides = getSlides(liveItem);
    // Presentation lower-third pages: step through the slide's pages first (screens hold the
    // same slide), then move on to the next slide below.
    if (stepLtPage(1)) return;
    if (liveSlideIdx < slides.length - 1) {
      const nextIdx = liveSlideIdx + 1;
      const payload = buildPayload(liveItem, nextIdx);
      if (payload) {
        window.cue.output.go(payload);
        setLiveSlideIdx(nextIdx);
        if (liveItemId === previewItemId) setPreviewSlideIdx(nextIdx);
      }
      return;
    }
    // At the last slide — the boundary (scripture-live is not in the rundown:
    // spaceBoundary says 'none' and we stop). Rules: utils/transportKeys.js.
    const boundary = spaceBoundary(serviceData?.items, liveItemId);
    if (boundary.action !== 'cross' && !(auto && boundary.action === 'stop')) {
      if (boundary.action === 'stop') {
        const next = boundary.next;
        const name = itemDisplayName(next) || 'the next item';
        if (previewMovesWithLive(previewItemId, liveItemId)) {
          setPreviewItemId(next.id);
          setPreviewSlideIdx(0);
          toast.show({ message: `Space stops before the ${stopKindWord(next)}. ${name} is in preview: press GO to play it.`, duration: 5000 });
        } else {
          toast.show({ message: `Space stops before the ${stopKindWord(next)} ${name}. Select it and press GO to play it.`, duration: 5000 });
        }
      }
      return;
    }
    const nextItem = boundary.next;
    const payload = buildPayload(nextItem, 0);
    if (payload) {
      const movePreview = previewMovesWithLive(previewItemId, liveItemId);
      window.cue.output.go(payload);
      setLiveItemId(nextItem.id);
      setLiveSlideIdx(0);
      setLiveScripture(null);
      if (movePreview) {
        setPreviewItemId(nextItem.id);
        setPreviewSlideIdx(0);
      }
    }
  }

  // Mirror of handleNextLiveSlide for the remote's PREV button — steps the LIVE
  // item backward, rolling into the previous rundown item's last slide at the
  // boundary. Scripture-live (not in the rundown) just steps within its slides.
  function handlePrevLiveSlide() {
    if (!liveItem) { if (previewItem) handleGo(); return; }
    const slides = getSlides(liveItem);
    // Mirror of Next: back through this slide's lower-third pages first. (The previous slide
    // then lands on page 1 — predictable, same as GO.)
    if (stepLtPage(-1)) return;
    if (liveSlideIdx > 0) {
      const idx = liveSlideIdx - 1;
      const payload = buildPayload(liveItem, idx);
      if (payload) {
        window.cue.output.go(payload);
        setLiveSlideIdx(idx);
        if (liveItemId === previewItemId) setPreviewSlideIdx(idx);
      }
      return;
    }
    const items = serviceData?.items || [];
    const curIdx = items.findIndex((i) => i.id === liveItemId);
    const prevIdx = curIdx > 0 ? nextAirableIndex(items, curIdx, -1) : -1;
    if (prevIdx >= 0) {
      const prevItem = items[prevIdx];
      const prevSlides = getSlides(prevItem);
      const idx = Math.max(prevSlides.length - 1, 0);
      const payload = buildPayload(prevItem, idx);
      if (payload) {
        window.cue.output.go(payload);
        setLiveItemId(prevItem.id);
        setLiveSlideIdx(idx);
        setLiveScripture(null);
        setPreviewItemId(prevItem.id);
        setPreviewSlideIdx(idx);
      }
    }
  }

  // Auto-advance tick — fired by the per-slide timer when the live item has an
  // advance_seconds interval. Steps the live bus forward exactly like Space, but at
  // the very end of the rundown it wraps back to the first item so an unattended
  // pre-roll announcement loop cycles indefinitely. Scripture-live (synthetic, not
  // in the rundown) is excluded by the scheduler, so liveItem is always a rundown item.
  function handleAutoAdvance() {
    if (!liveItem) return;
    const slides = getSlides(liveItem);
    const atItemEnd = liveSlideIdx >= slides.length - 1;
    // Finish a presentation slide's lower-third pages before looping/advancing the item.
    if (liveItem.item_type === 'presentation' && liveLtPage < ltPageCountFor(liveItem, liveSlideIdx) - 1) { handleNextLiveSlide({ auto: true }); return; }

    // Loop within the item: at the last slide, bounce back to its first slide and
    // keep rotating (a self-contained announcement loop). A single-slide item just
    // re-fires to restart any media/countdown timers.
    if (atItemEnd && liveItem.advance_loop === 'item') {
      const payload = buildPayload(liveItem, 0);
      if (payload) {
        window.cue.output.go(payload);
        setLiveSlideIdx(0);
        if (liveItemId === previewItemId) setPreviewSlideIdx(0);
      }
      return;
    }

    // Continue through the rundown (default).
    const items = serviceData?.items || [];
    if (!(atItemEnd && spaceBoundary(items, liveItemId).action === 'end')) { handleNextLiveSlide({ auto: true }); return; }
    // At the very end of the rundown — wrap to the first item only if opted in;
    // otherwise stop (no state change means no new timer is scheduled). Headers are
    // never the wrap target.
    const firstIdx = nextAirableIndex(items, -1, 1);
    if (!liveItem.advance_wrap || firstIdx < 0) return;
    const first = items[firstIdx];
    const payload = buildPayload(first, 0);
    if (payload) {
      window.cue.output.go(payload);
      setLiveItemId(first.id);
      setLiveSlideIdx(0);
      setLiveScripture(null);
      setPreviewItemId(first.id);
      setPreviewSlideIdx(0);
    }
  }

  // Remote SELECT — jump straight to a rundown item live. With no slideIdx it
  // starts the item from its first slide (same as double-click); with a slideIdx
  // it jumps to that exact slide (e.g. a specific verse) and goes live there.
  function handleRemoteSelect(itemId, slideIdx) {
    const item = (serviceData?.items || []).find((i) => i.id === itemId);
    if (!item || isHeaderItem(item)) return; // headers never air
    if (slideIdx == null || !Number.isFinite(slideIdx)) { handleDoubleClickItem(item); return; }
    const payload = buildPayload(item, slideIdx);
    if (payload) {
      window.cue.output.go(payload);
      setLiveItemId(item.id);
      setLiveSlideIdx(slideIdx);
      setLiveScripture(null);
      setPreviewItemId(item.id);
      setPreviewSlideIdx(slideIdx);
    }
  }

  async function handleReorder(orderedIds) {
    await window.cue.services.reorderItems(activeServiceId, orderedIds);
    refreshService();
  }

  // Delete/Backspace with focus on a rundown row. Only goes through the existing remove
  // paths (both show an Undo toast). The live item is never removed by a keypress.
  // Returns true when the key was consumed.
  function handleDeleteKey(el) {
    if (!el?.closest?.('[aria-label="Rundown items"]')) return false;
    const rowId = Number(el.closest('[data-item-id]')?.getAttribute('data-item-id'));
    const ids = selectedIds.size > 0 ? [...selectedIds] : (previewItemId != null ? [previewItemId] : (Number.isFinite(rowId) ? [rowId] : []));
    if (!ids.length) return false;
    if (ids.includes(liveItemId)) {
      toast.show({ message: "The live item can't be deleted with the keyboard. Use its remove button.", duration: 4000 });
      return true;
    }
    if (ids.length > 1) handleBulkDelete(); else handleRemoveItem(ids[0]);
    return true;
  }

  async function handleRemoveItem(itemId) {
    const items = serviceData?.items || [];
    const item = items.find((i) => i.id === itemId);

    await window.cue.services.removeItem(itemId);
    if (previewItemId === itemId) setPreviewItemId(null);
    if (liveItemId === itemId) setLiveItemId(null);
    refreshService();

    const label = item?.song?.title || item?.asset?.filename || item?.scripture?.reference
      || item?.presentation?.title || item?.youtube?.title
      || item?.liveInput?.name || item?.liveInput?.sourceName || 'Item';
    const serviceIdAtRemoval = activeServiceId;

    toast.show({
      message: `"${label}" removed from rundown`,
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: () => putItemsBack(serviceIdAtRemoval, [item], items),
      },
    });
  }

  async function handleDuplicateItem(itemId) {
    await window.cue.services.duplicateItem(itemId);
    refreshService();
  }

  // ⌘D — duplicate the current selection (or the preview item if nothing is
  // multi-selected). Reuses the existing per-item duplicate IPC.
  async function handleDuplicateSelection() {
    const ids = selectedIds.size ? [...selectedIds] : (previewItemId ? [previewItemId] : []);
    if (!ids.length) return;
    for (const id of ids) await window.cue.services.duplicateItem(id);
    refreshService();
  }

  async function handleAddToRundown(songId) {
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      const list = await window.cue.services.list();
      setServices(list);
      await window.cue.services.addItem(id, { item_type: 'song', ref_id: songId });
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, { item_type: 'song', ref_id: songId });
      refreshService();
    }
  }

  // Batch-append (Paste Song List). One service, one transaction, one refresh —
  // a per-song loop over the stale activeServiceId closure would otherwise spawn a
  // fresh service per song whenever none is active yet.
  async function handleAddManyToRundown(songIds) {
    const items = (songIds || []).map((id) => ({ item_type: 'song', ref_id: id }));
    if (!items.length) return;
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItems(id, items);
      window.cue.services.get(id).then(setServiceData);
    } else {
      const ids = await window.cue.services.addItems(activeServiceId, items);
      refreshService();
      toast.show({
        message: `${ids.length} song${ids.length === 1 ? '' : 's'} added`,
        kind: 'success',
        action: { label: 'Undo', onClick: async () => { for (const id of ids) await window.cue.services.removeItem(id); refreshService(); } },
      });
    }
  }

  async function handleAddScripture(passage) {
    const item = {
      item_type: 'scripture',
      ref_id: passage.versionId ?? null,
      content: JSON.stringify(passage),
    };
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItem(id, item);
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, item);
      refreshService();
    }
  }

  // Double-click a media asset → set it as the background of the currently
  // previewed song/scripture item (a per-slot override, resolved through the
  // background cascade so the row thumbnail + output update together). Locked songs
  // are skipped with a notice; the confirmation toast carries an Undo that restores
  // the prior override.
  // Double-clicking a media asset applies it as the background of the selected
  // rundown item(s): the multi-selection if one exists, otherwise the previewed
  // item. Mirrors the pre-"unified-click" behaviour so operators can bulk-apply.
  // Double-clicking a theme applies it as a per-ITEM override to the selected rundown
  // item(s) — the theme equivalent of double-clicking a media item to set a background.
  // Bulk when items are multi-selected, else the preview item. Undoable.
  const themeChoice = useRef(new Map()); // item id -> the theme chosen for it last
  async function handleApplyThemeToItem(theme) {
    if (!theme) return;
    const bulk = selectedIds.size > 0;
    const targets = (serviceData?.items || []).filter((i) => (bulk ? selectedIds.has(i.id) : i.id === previewItemId));
    let applicable = targets.filter((i) => ['song', 'scripture', 'presentation', 'slide'].includes(i.item_type));
    if (!applicable.length) {
      toast.show({ message: 'Select a song, verse or slide first', duration: 3000 });
      return;
    }
    const mine = {}; for (const i of applicable) themeChoice.current.set(i.id, mine);
    await ensureThemeBg(theme, null); // download the photo/video bg if needed
    applicable = applicable.filter((i) => themeChoice.current.get(i.id) === mine); // another theme was chosen while it downloaded
    if (!applicable.length) return;
    const prev = applicable.map((i) => ({ id: i.id, themeId: i.theme_override_id ?? null, fileId: i.background_override?.id ?? null }));
    for (const it of applicable) await window.cue.services.setItemTheme(it.id, theme.id);
    refreshService();
    const label = applicable.length === 1
      ? `“${applicable[0].song?.title || applicable[0].scripture?.reference || applicable[0].title || 'item'}”`
      : `${applicable.length} items`;
    toast.show({
      message: `“${theme.name}” applied to ${label}`,
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: async () => {
          for (const p of prev) await window.cue.services.setItemTheme(p.id, p.themeId, p.fileId);
          refreshService();
        },
      },
    });
  }

  async function handleApplyMediaBackground(assetId) {
    if (selectedIds.size > 0) { await handleBulkSetBackground(assetId); return; }
    await handleSetPreviewBackground(assetId);
  }

  async function handleSetPreviewBackground(assetId) {
    const item = serviceData?.items?.find((i) => i.id === previewItemId);
    if (!item) { toast.show({ message: 'Select a song to preview first', duration: 3000 }); return; }
    if (item.item_type !== 'song' && item.item_type !== 'scripture') {
      toast.show({ message: 'Backgrounds apply to songs and scripture only', duration: 3000 });
      return;
    }
    const label = item.song?.title || item.scripture?.reference || item.title || 'item';
    if (item.song?.background_locked) {
      toast.show({ message: `“${label}” background is locked`, duration: 4000 });
      return;
    }
    const prevOverrideId = item.background_override?.id ?? null;
    await window.cue.services.setItemBackground(item.id, assetId);
    refreshService();
    toast.show({
      message: `Background set for “${label}”`,
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await window.cue.services.setItemBackground(item.id, prevOverrideId);
          refreshService();
        },
      },
    });
  }

  async function handleSetRundownItemBackground(itemId, assetId) {
    const item = serviceData?.items?.find((i) => i.id === itemId);
    if (!item || (item.item_type !== 'song' && item.item_type !== 'scripture')) return;
    if (item.song?.background_locked) {
      toast.show({ message: `"${item.song.title}" background is locked`, duration: 4000 }); return;
    }
    const label = item.song?.title || item.scripture?.reference || 'item';
    const prevOverrideId = item.background_override?.id ?? null;
    await window.cue.services.setItemBackground(itemId, assetId);
    refreshService();
    toast.show({
      message: `Background set for "${label}"`,
      duration: 6000,
      action: { label: 'Undo', onClick: async () => { await window.cue.services.setItemBackground(itemId, prevOverrideId); refreshService(); } },
    });
  }

  async function handleAddMedia(assetId) {
    const item = { item_type: 'media', ref_id: assetId };
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItem(id, item);
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, item);
      refreshService();
    }
  }

  async function handleAddYouTube(url) {
    // The speculative paste-time prefetch usually already started this; re-asserting
    // it here is idempotent (deduped per video id in main).
    window.cue.youtube.prefetch(url);
    const item = { item_type: 'youtube', content: url };
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItem(id, item);
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, item);
      refreshService();
    }
  }

  // Add a live video input cue (NDI source). The source descriptor persists in the
  // item's content JSON; the feed itself is resolved live at GO time.
  async function handleAddLiveInput(source) {
    const item = {
      item_type: 'live-input',
      content: JSON.stringify({ sourceName: source.name, name: source.label || source.name }),
    };
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItem(id, item);
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, item);
      refreshService();
    }
  }

  async function handleAddPresentation(presentationId) {
    const item = { item_type: 'presentation', ref_id: presentationId };
    if (!activeServiceId) {
      const id = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(id);
      setServices(await window.cue.services.list());
      await window.cue.services.addItem(id, item);
      window.cue.services.get(id).then(setServiceData);
    } else {
      await window.cue.services.addItem(activeServiceId, item);
      refreshService();
    }
  }

  // Section header (W2): a divider row that never airs. `beforeItemId` inserts it
  // directly above that item (addItem appends, then one reorder moves it).
  async function handleAddHeader(label, beforeItemId = null) {
    const text = String(label || '').trim() || 'New section';
    let serviceId = activeServiceId;
    if (!serviceId) {
      serviceId = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(serviceId);
      setServices(await window.cue.services.list());
    }
    const newId = await window.cue.services.addItem(serviceId, { item_type: 'header', content: text });
    if (beforeItemId != null) {
      const ids = (serviceData?.items || []).map((i) => i.id).filter((id) => id !== newId);
      const at = ids.indexOf(beforeItemId);
      if (at >= 0) {
        ids.splice(at, 0, newId);
        await window.cue.services.reorderItems(serviceId, ids);
      }
    }
    window.cue.services.get(serviceId).then(setServiceData);
    return newId;
  }

  // Quick text slide (W4): a `slide` item holding the typed text, styled by the slide
  // theme. `quickText` = null (closed) | { initial, itemId? } — itemId set when editing.
  const [quickText, setQuickText] = useState(null);
  async function handleAddQuickText(text) {
    let serviceId = activeServiceId;
    if (!serviceId) {
      serviceId = await window.cue.services.create({
        title: new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
        date: new Date().toISOString().split('T')[0],
      });
      onServiceChange(serviceId);
      setServices(await window.cue.services.list());
    }
    await window.cue.services.addItem(serviceId, { item_type: 'slide', content: text });
    window.cue.services.get(serviceId).then(setServiceData);
    toast.show({ message: 'Quick text slide added to the rundown', duration: 3000 });
  }

  async function handleRenameItem(itemId, content) {
    await window.cue.services.setItemContent(itemId, content);
    refreshService();
  }

  async function handleAddService(title) {
    const id = await window.cue.services.create({ title, date: new Date().toISOString().split('T')[0] });
    const list = await window.cue.services.list();
    setServices(list);
    onServiceChange(id);
  }

  // Duplicate the active rundown (W1): items, per-item settings and the rundown theme;
  // YouTube cues are single-use and left out. Switches to the copy.
  async function handleDuplicateService() {
    if (!activeServiceId) return;
    try {
      const r = await window.cue.services.duplicate(activeServiceId);
      if (!r) return;
      setServices(await window.cue.services.list());
      onServiceChange(r.id);
      toast.show({ message: `Made “${r.title}”${r.skipped ? `. ${r.skipped} YouTube clip${r.skipped > 1 ? 's were' : ' was'} left out (they're single-use)` : ''}.`, duration: 5000 });
    } catch (e) {
      toast.show({ message: `Couldn't duplicate the rundown: ${e?.message || e}`, duration: 7000 });
    }
  }

  async function handleRenameService(newTitle) {
    if (!activeServiceId) return;
    const svc = services.find((s) => s.id === activeServiceId);
    if (!svc) return;
    await window.cue.services.update(activeServiceId, { title: newTitle, date: svc.date });
    const list = await window.cue.services.list();
    setServices(list);
  }

  async function handleDeleteService() {
    if (!activeServiceId) return;
    const deletedId = activeServiceId;
    // Snapshot the service and its items before deletion so undo can restore.
    // Mirrors the DangerZone approach: same fields, same re-create pattern.
    const svc = services.find((s) => s.id === deletedId);
    const name = svc?.title || 'Rundown';
    const full = await window.cue.services.get(deletedId);
    const snapshot = full?.items || [];
    await window.cue.services.delete(deletedId);
    if (previewItemId) setPreviewItemId(null);
    if (liveItemId) setLiveItemId(null);
    const list = await window.cue.services.list();
    setServices(list);
    onServiceChange(list.length > 0 ? list[0].id : null);
    toast.show({
      message: `"${name}" deleted`,
      duration: 8000,
      action: {
        label: 'Undo',
        onClick: async () => {
          const newId = await window.cue.services.create({ title: name, date: svc?.date || new Date().toISOString().split('T')[0], notes: svc?.notes, theme_id: svc?.theme_id });
          if (snapshot.length) await window.cue.services.addItems(newId, snapshot);
          const restored = await window.cue.services.list();
          setServices(restored);
          onServiceChange(newId);
        },
      },
    });
  }

  function handleRestartMedia() {
    if (!liveItem) return;
    const payload = buildPayload(liveItem, liveSlideIdx);
    if (payload) window.cue.output.go(payload);
  }

  // Toggle loop for the live media clip. Updates the live transport immediately (no
  // restart) and persists to media_loop so it sticks for the rundown badge + next GO.
  async function handleToggleLoop() {
    if (!liveItem) return;
    const next = !liveItem.media_loop;
    window.cue.output.media?.setLoop?.(next);
    await window.cue.services.setItemLoop(liveItem.id, next);
    refreshService();
  }

  const previewBgPath = previewItem ? resolveBackground(previewItem) : null;
  const liveBgPath    = liveItem    ? resolveBackground(liveItem)    : null;

  // The effective theme style for the monitors — a song/scripture slide with no
  // baked style inherits it, so the operator preview matches audience output exactly
  // (mirrors buildPayload's styleJson resolution). Only content types are themed.
  const themeStyleFor = (it) =>
    (it && (it.item_type === 'song' || it.item_type === 'scripture' || it.item_type === 'presentation'))
      ? (effectiveTheme(it)?.style || null) : null;
  const previewThemeStyle = themeStyleFor(previewItem);
  const liveThemeStyle    = themeStyleFor(liveItem);

  // Use the first active program channel's template to drive the monitor frame
  // rendering. Stage channels are confidence monitors, not audience output, so
  // they never drive the operator preview. Falls back to 'fullscreen'.
  const channelTemplate =
    (channels.find((c) => c.active && c.template !== 'stage')
      ?? channels.find((c) => c.active)
      ?? channels[0])?.template ?? 'fullscreen';

  const liveSlideCount = liveItem ? getSlides(liveItem).length : 0;

  // What the next Space will do, shown under the live slide list while the live rundown
  // item is on its last slide (and last lower-third page) — audit S3.
  const liveSpaceHint = (() => {
    if (!liveItem || liveScripture || !liveItemId) return null;
    const n = getSlides(liveItem).length;
    if (liveSlideIdx < n - 1) return null;
    if (liveItem.item_type === 'presentation' && liveLtPage < ltPageCountFor(liveItem, liveSlideIdx) - 1) return null;
    const b = spaceBoundary(serviceData?.items, liveItemId);
    return spaceHint(b, itemDisplayName(b.next));
  })();

  const containerRef = useRef(null);
  // The view stays mounted behind other tabs. Background loops would keep decoding there, so hold
  // them until it's back. (Foreground clips follow the transport clock and have no autoplay.)
  useEffect(() => {
    containerRef.current?.querySelectorAll('video[autoplay]').forEach((v) => { if (viewActive) v.play().catch(() => {}); else v.pause(); });
  }, [viewActive]);
  const [hPct, startHDrag] = useResizeH(containerRef, 'layout_h_pct', 25);
  const [vPct, startVDrag] = useResizeV(containerRef, 'layout_v_pct', 72, (v) => foldLibrary(v));
  const [libFolded, setLibFolded] = useState(() => localStorage.getItem('cue.library.folded') === '1');
  const foldLibrary = (v) => { setLibFolded(v); localStorage.setItem('cue.library.folded', v ? '1' : '0'); };
  // Folded to its tab bar, the library opens again on any click or focus inside it (tabs, search).
  const unfoldLibrary = (e) => { if (libFolded && !e.target.closest('[data-fold]')) foldLibrary(false); };

  return (
    <EditorTheme.Provider value={{ song: effectiveTheme({ id: 'editor', item_type: 'song' }), scripture: appTheme('scripture'),
      rundown: serviceData?.theme_id ? effectiveTheme({ id: 'editor-verse', item_type: 'scripture' }) : null, of: effectiveTheme }}>
    <div ref={containerRef} className="flex flex-col h-full bg-background">
      {/* Notice when a DISARMED bare key is pressed — the bare G/Esc do nothing while
          disarmed (Hotkeys chip, or Settings → Shortcuts); use the GO / Clear buttons. */}
      {armNotice && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-sm px-lg py-sm rounded-full border border-outline-variant/50 bg-surface-container-high pointer-events-none text-label-sm font-bold text-on-surface-variant">
          <span className="material-symbols-outlined text-[16px]">lock</span>
          Bare {armNotice === 'go' ? 'GO' : 'Clear'} is off. Use {armNotice === 'go' ? combo('mod', 'G') : combo('mod', '.')} or turn Hotkeys on.
        </div>
      )}
      {/* Top work area */}
      <div style={libFolded ? undefined : { height: `${vPct}%` }} className={`flex min-h-0 p-gutter gap-gutter ${libFolded ? 'flex-1' : 'shrink-0'}`}>
        <div style={{ width: `${hPct}%` }} className="shrink-0 min-w-0 overflow-hidden">
          <ErrorBoundary compact label="Rundown"><RundownPanel
            onOpenAdd={() => setPaletteOpen(true)}
            onAddHeader={handleAddHeader}
            onRenameItem={handleRenameItem}
            onEditQuickText={(item) => setQuickText({ initial: item.content || '', itemId: item.id })}
            services={services}
            activeServiceId={activeServiceId}
            serviceData={serviceData}
            previewItemId={previewItemId}
            liveItemId={liveItemId}
            selectedIds={selectedIds}
            onSelectService={onServiceChange}
            onClickItem={handleClickItem}
            onToggleSelect={handleToggleSelect}
            onRangeSelect={handleRangeSelect}
            onSetSelection={handleSetSelection}
            onClearSelection={handleClearSelection}
            onBulkDelete={handleBulkDelete}
            onBulkSetBackground={handleBulkSetBackground}
            onDoubleClickItem={handleDoubleClickItem}
            onReorder={handleReorder}
            onRemoveItem={handleRemoveItem}
            onDuplicate={handleDuplicateItem}
            onAddService={handleAddService}
            onDuplicateService={handleDuplicateService}
            onRenameService={handleRenameService}
            onDeleteService={handleDeleteService}
            onRefresh={refreshService}
            onSongEdited={() => setSongEditTick((t) => t + 1)}
            onSetItemBackground={handleSetRundownItemBackground}
            resolveItemBg={resolveBackground}
            itemLook={itemLook}
            liveSlideIdx={liveSlideIdx}
            liveSlideCount={getSlides(liveItem).length}
            autoAdvanceStartAt={autoAdvanceStartAt}
          /></ErrorBoundary>
        </div>

        {/* Horizontal resize handle */}
        <div
          className="resize-h shrink-0 rounded-full transition-colors duration-100"
          style={{ width: 3, background: 'transparent', cursor: 'col-resize' }}
          onMouseDown={startHDrag}
          onMouseEnter={(e) => { e.currentTarget.style.background = '#2869d8'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
        />

        <div className="flex-1 min-w-0 overflow-hidden">
          <ErrorBoundary compact label="Preview and Live"><PreviewLivePanel
            previewItem={previewItem}
            liveItem={liveItem}
            previewSlideIdx={previewSlideIdx}
            liveSlideIdx={liveSlideIdx}
            previewFollowsLive={previewFollowsLive(previewItemId, liveItemId)}
            spaceHint={liveSpaceHint}
            previewSettings={previewItem && !previewScripture ? <ItemSettingsRow item={previewItem} onRefresh={refreshService} /> : null}
            liveLtPage={liveLtPage}
            ltPageDefaults={ltPageDefaults}
            displayMode={displayMode}
            liveMediaStartAt={liveMediaStartAt}
            onRestartMedia={handleRestartMedia}
            getSlides={getSlides}
            buildPayload={buildPayload}
            previewBgPath={previewBgPath}
            liveBgPath={liveBgPath}
            previewThemeStyle={previewThemeStyle}
            liveThemeStyle={liveThemeStyle}
            onSelectPreviewSlide={handleSelectPreviewSlide}
            onGoAtPreviewSlide={handleGoAtPreviewSlide}
            onSelectLiveSlide={handleSelectLiveSlide}
            channelTemplate={channelTemplate}
            ltFontScale={ltFontScale}
            textFit={textFit}
            allChannels={channels}
            liveChannelIdx={liveChannelIdx}
            onSetLiveChannelIdx={setLiveChannelIdx}
            onToggleLoop={handleToggleLoop}
            bareArmed={bareArmed}
            onToggleBareArmed={toggleBareArmed}
            onShowShortcuts={() => setHelpOpen(true)}
            jumpKeys={jumpArmed ? JUMP_KEYS : null}
            jumpArmed={jumpArmed}
            onToggleJumpArmed={async () => {
              const next = !jumpArmed;
              setJumpArmed(next);
              shortcutsRef.current.armJump = next;
              await window.cue.settings.set('shortcut_arm_jump', next);
            }}
          /></ErrorBoundary>
        </div>
      </div>

      {/* Scripture detection strip (shown once enabled in Settings or armed via the Scriptures-tab mic) */}
      {(detectCfg?.enabled || detectArmed) && (
        <ErrorBoundary compact label="Scripture detection">
        <ScriptureDetectionPanel
          armed={detectArmed}
          onToggleArm={onToggleDetect}
          transcript={detectTail}
          suggestions={detectSuggestions}
          captureActive={captureActive}
          captureError={captureError || detectCfg?.error}
          onGoLive={(s) => { goLiveFromPassage(s.passage); if (previewCandidateRef.current === s.candidateId) previewCandidateRef.current = null; setDetectSuggestions((prev) => prev.filter((x) => x.id !== s.id)); }}
          onDismiss={(s) => { if (previewCandidateRef.current === s.candidateId) previewCandidateRef.current = null; setDetectSuggestions((prev) => prev.filter((x) => x.id !== s.id)); }}
        />
        </ErrorBoundary>
      )}

      {/* Vertical resize handle */}
      <div className="resize-v" title="Drag to resize" onMouseDown={startVDrag} />

      {/* Docked shot box: Scenes + pinned graphics, one click from any Library tab (G1) */}
      <ErrorBoundary compact label="Shot box"><ShotBox activeServiceId={activeServiceId} /></ErrorBoundary>

      {/* Library */}
      <div className={`overflow-hidden ${libFolded ? 'h-12 shrink-0' : 'flex-1 min-h-0'}`} onClickCapture={unfoldLibrary} onFocusCapture={unfoldLibrary}>
        <ErrorBoundary compact label="Library"><LibraryPanel
          folded={libFolded}
          onFold={foldLibrary}
          activeServiceId={activeServiceId}
          onThemesChanged={() => setThemeTick((t) => t + 1)}
          onApplyThemeToItem={handleApplyThemeToItem}
          onAddToRundown={handleAddToRundown}
          onAddManyToRundown={handleAddManyToRundown}
          onAddScripture={handleAddScripture}
          onScriptureLive={handleScriptureLive}
          onScripturePreview={stageScripturePreview}
          onScriptureStyleSaved={loadScriptureDefaults}
          onBackgroundDefaultChanged={loadScriptureDefaults}
          detectArmed={detectArmed}
          detectActive={captureActive}
          detectDownloadPct={detectDownloadPct}
          onToggleDetect={onToggleDetect}
          onAddMedia={handleAddMedia}
          onApplyMediaBackground={handleApplyMediaBackground}
          onSetPreviewBackground={handleSetPreviewBackground}
          previewSongLabel={
            previewItem?.item_type === 'song'
              ? (previewItem.song?.title || previewItem.title || null)
              : previewItem?.item_type === 'scripture'
              ? (previewItem.scripture?.reference || previewItem.title || 'Scripture')
              : null
          }
          onAddYouTube={handleAddYouTube}
          onAddLiveInput={handleAddLiveInput}
          onAddPresentation={handleAddPresentation}
          onSongSave={refreshService}
          refreshTick={bgRefreshTick + songEditTick}
          focusSearchRef={focusSearchRef}
          cycleTabRef={cycleLibraryTabRef}
        /></ErrorBoundary>
      </div>

      {/* Transport over full-screen editors (E1). Renders nothing unless one is open. */}
      <EditorTransportStrip
        visible={viewActive}
        liveLabel={liveItem ? itemDisplayName(liveItem) : ''}
        slideText={liveItem && liveSlideCount > 1 ? `${liveSlideIdx + 1} / ${liveSlideCount}` : ''}
        displayMode={displayMode}
        onPrev={() => handlePrevLiveSlide()}
        onNext={() => handleNextLiveSlide()}
        onClear={() => handleClear(true)}
        onLogo={handleLogo}
      />
      {/* First install: choose the output screen (W5). Renders nothing after that. */}
      <FirstRunDisplayPicker onDone={() => window.cue.output.channels.list().then(setChannels)} />
      {helpOpen && <ShortcutsOverlay onClose={() => setHelpOpen(false)} />}
      {quickText && (
        <QuickTextModal
          initialText={quickText.initial}
          editing={quickText.itemId != null}
          onSave={(t) => (quickText.itemId != null ? handleRenameItem(quickText.itemId, t) : handleAddQuickText(t))}
          onClose={() => setQuickText(null)}
        />
      )}
      {paletteOpen && (
        <CommandPalette
          onClose={() => setPaletteOpen(false)}
          onAddSong={handleAddToRundown}
          onAddScripture={handleAddScripture}
          onAddMedia={handleAddMedia}
          onAddPresentation={handleAddPresentation}
          onApplyScene={(scene) => window.cue.scenes.apply(scene)}
          onAddHeader={handleAddHeader}
          onQuickText={(t) => setQuickText({ initial: t || '' })}
          transportKeys={shortcutsRef.current}
        />
      )}
    </div>
    </EditorTheme.Provider>
  );
}
