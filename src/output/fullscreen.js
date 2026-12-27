// Log-only failure visibility (shared guard with the other output scripts).
if (!window.__cueErrLog) {
  window.__cueErrLog = true;
  window.addEventListener('error', (e) => { try { console.error('[cue-output] uncaught error:', e.message, e.filename + ':' + e.lineno); } catch {} });
  window.addEventListener('unhandledrejection', (e) => { try { console.error('[cue-output] unhandled rejection:', e.reason); } catch {} });
}

const bg       = document.getElementById('background');
const scrim    = document.getElementById('scrim');
const textWrap = document.getElementById('text-wrap');
const textEl   = document.getElementById('text');
const logoWrap = document.getElementById('logo-wrap');
const copyright = document.getElementById('copyright');

const IS_NDI    = new URLSearchParams(location.search).get('alpha') === '1';
let MUTE_AUDIO = new URLSearchParams(location.search).get('mute')  === '1';
if (IS_NDI) {
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
}

function pathToUrl(p) {
  if (!p) return null;
  const normalized = String(p).replace(/\\/g, '/');
  const pathPart = normalized.startsWith('/') ? normalized : '/' + normalized;
  // Default cue-media:// for real output windows; the remote-output browser sets
  // CUE_MEDIA_BASE (an http /output/media endpoint) + CUE_MEDIA_SUFFIX (?vt=token).
  const base = (typeof window !== 'undefined' && window.CUE_MEDIA_BASE) || 'cue-media://localhost';
  const suffix = (typeof window !== 'undefined' && window.CUE_MEDIA_SUFFIX) || '';
  return base + pathPart.split('/').map(encodeURIComponent).join('/') + suffix;
}

// A picture for this screen: a photo far bigger than it comes as a copy its size (main/media-fit.js).
// The preloader and the page must ask for the same URL, or the picture is unpacked twice.
function pictureUrl(p) {
  if (CueMotion.isMotion(p)) return pathToUrl(p);
  const need = Math.max((innerWidth * devicePixelRatio) / 1920, (innerHeight * devicePixelRatio) / 1080) * 1.15; // room for the slow zoom
  const k = [1.15, 1.55, 2.3].find((v) => v >= need - 0.01);
  return pathToUrl(p) + (k && !window.CUE_MEDIA_BASE ? `?fit=${Math.round(1920 * k)}x${Math.round(1080 * k)}` : '');
}

// A video for this screen: up to full HD, a 4K clip comes as a full HD copy when there is one (main/video-fit.js).
function videoUrl(p) {
  const hd = innerWidth * devicePixelRatio <= 1921 && innerHeight * devicePixelRatio <= 1081;
  return pathToUrl(p) + (hd && !window.CUE_MEDIA_BASE ? '?fit=1920x1080' : '');
}

function esc(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Run sizes are written in em of the slide's base size (`base`, authored px), so mixed-size
// text keeps its proportions when the screen, the Content Size or shrink-to-fit changes it.
function renderWithRuns(text, runs, base = 72) {
  if (!text) return '';
  if (typeof text !== 'string') text = String(text);
  // Tolerate a malformed runs value (non-array / null entries) rather than throwing.
  runs = Array.isArray(runs) ? runs.filter((r) => r && typeof r === 'object') : null;
  if (!runs || runs.length === 0) return esc(text).replace(/\n/g, '<br>');
  const sorted = [...runs].sort((a, b) => a.start - b.start);
  let html = '', pos = 0;
  for (const run of sorted) {
    const s = Math.min(Math.max(0, run.start), text.length);
    const e = Math.min(Math.max(s, run.end),   text.length);
    if (pos < s) html += esc(text.slice(pos, s)).replace(/\n/g, '<br>');
    const st = [];
    if (run.bold)       st.push('font-weight:700');
    if (run.italic)     st.push('font-style:italic');
    const deco = [run.underline && 'underline', run.strikethrough && 'line-through'].filter(Boolean).join(' ');
    if (deco)           st.push('text-decoration:' + deco);
    if (run.color)      st.push('color:' + run.color);
    if (run.fontFamily) st.push("font-family:" + String(run.fontFamily).replace(/"/g, "'"));
    if (run.fontSize)   st.push('font-size:' + Number(run.fontSize) / base + 'em');
    const inner = esc(text.slice(s, e)).replace(/\n/g, '<br>');
    html += st.length ? '<span style="' + st.join(';') + '">' + inner + '</span>' : inner;
    pos = e;
  }
  if (pos < text.length) html += esc(text.slice(pos)).replace(/\n/g, '<br>');
  return html;
}

// List-style / paragraph-spacing wrapper around renderWithRuns. Mirrors the React
// version in SongEditor.jsx — keep the two in sync when changing the logic.
function renderTextContent(text, runs, style, base) {
  if (text != null && typeof text !== 'string') text = String(text);
  runs = Array.isArray(runs) ? runs.filter((r) => r && typeof r === 'object') : null;
  if (style && typeof style !== 'object') style = null;
  const listStyle = style?.listStyle;
  const bulletSpacing = style?.bulletSpacing;
  const paragraphSpacing = style?.paragraphSpacing;

  if (listStyle && listStyle !== 'none') {
    const tag = listStyle === 'decimal' ? 'ol' : 'ul';
    const lines = (text || '').split('\n');
    let curPos = 0;
    const items = [];
    for (const line of lines) {
      const lineStart = curPos;
      const lineEnd = curPos + line.length;
      curPos += line.length + 1;
      if (!line.trim()) continue;
      const lineRuns = (runs || [])
        .filter((r) => r.end > lineStart && r.start < lineEnd)
        .map((r) => ({ ...r, start: Math.max(0, r.start - lineStart), end: Math.min(line.length, r.end - lineStart) }));
      const bsStyle = bulletSpacing ? `margin-bottom:${bulletSpacing}em` : '';
      items.push(`<li style="${bsStyle}">${renderWithRuns(line, lineRuns, base)}</li>`);
    }
    return `<${tag} style="padding-left:1.5em;margin:0;list-style-type:${listStyle}">${items.join('')}</${tag}>`;
  }

  if (paragraphSpacing) {
    const parts = (text || '').split('\n\n');
    let curPos = 0;
    return parts.map((para, i) => {
      const paraStart = curPos;
      curPos += para.length + 2;
      const paraRuns = (runs || [])
        .filter((r) => r.end > paraStart && r.start < paraStart + para.length)
        .map((r) => ({ ...r, start: Math.max(0, r.start - paraStart), end: Math.min(para.length, r.end - paraStart) }));
      const mbStyle = i < parts.length - 1 ? `margin-bottom:${paragraphSpacing}em` : '';
      return `<div style="${mbStyle}">${renderWithRuns(para, paraRuns, base)}</div>`;
    }).join('');
  }

  return renderWithRuns(text, runs, base);
}

// noDefault suppresses the song readability fallback for presentation elements,
// where shadow Off should mean truly no shadow (not a dark auto-shadow).
function buildShadow(shadow, noDefault = false) {
  if (!shadow) return noDefault ? 'none' : '0 2px 16px rgba(0,0,0,0.8), 0 0 40px rgba(0,0,0,0.6)';
  if (!shadow.enabled) return 'none';
  return `${shadow.x ?? 0}px ${shadow.y ?? 2}px ${shadow.blur ?? 16}px ${shadow.color ?? '#000'}`;
}

// underline + strikethrough combine into one text-decoration value.
function buildDecoration(s) {
  const deco = [s && s.underline && 'underline', s && s.strikethrough && 'line-through'].filter(Boolean).join(' ');
  return deco || 'none';
}

// style.boxFill → rgba() background for the fill panel behind the text box.
function boxFillBg(bf) {
  const c = String((bf && bf.color) || '#000000');
  const r = parseInt(c.slice(1, 3), 16) || 0;
  const g = parseInt(c.slice(3, 5), 16) || 0;
  const b = parseInt(c.slice(5, 7), 16) || 0;
  return `rgba(${r},${g},${b},${bf.opacity != null ? bf.opacity : 0.5})`;
}

// ── Theme treatment layer ─────────────────────────────────────────────────────
// MIRRORED VERBATIM from src/renderer/components/TreatmentOverlays.jsx — the output
// template can't import from the renderer (same rule as programFit()). Keep in exact
// sync or preview stops matching output. See §5 of plan/theme-redesign.md.
const _clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const GRAIN_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")";

function scrimBackground(shape, strength) {
  const s = _clamp01(strength);
  if (s <= 0 || shape === 'none') return null;
  const a = (x) => `rgba(0,0,0,${+(s * x).toFixed(3)})`;
  switch (shape) {
    case 'bottom': return `linear-gradient(to top, ${a(1)} 0%, ${a(0.55)} 26%, rgba(0,0,0,0) 60%)`;
    case 'top':    return `linear-gradient(to bottom, ${a(1)} 0%, ${a(0.55)} 26%, rgba(0,0,0,0) 60%)`;
    case 'left':   return `linear-gradient(to right, ${a(1)} 0%, ${a(0.8)} 38%, rgba(0,0,0,0) 78%)`;
    case 'right':  return `linear-gradient(to left, ${a(1)} 0%, ${a(0.8)} 38%, rgba(0,0,0,0) 78%)`;
    case 'radial': return `radial-gradient(125% 95% at 50% 62%, rgba(0,0,0,0) 34%, ${a(1)} 100%)`;
    case 'flat':
    default:       return a(1);
  }
}

// Ordered overlay descriptors [{ key, css }] as inline-style strings for the #scrim
// container's child divs.
function treatmentLayers(style) {
  const s = style || {};
  const t = s.treatment || {};
  const layers = [];
  if (t.tint && t.tint.color && _clamp01(t.tint.amount) > 0) {
    layers.push(`background:${t.tint.color};opacity:${_clamp01(t.tint.amount)};mix-blend-mode:${t.tint.blend || 'soft-light'}`);
  }
  const shape = t.scrim || (s.bgScrim ? 'flat' : 'none');
  const strength = t.scrimStrength != null ? t.scrimStrength : (s.bgScrim || 0);
  const scr = scrimBackground(shape, strength);
  if (scr) layers.push(`background:${scr}`);
  if (_clamp01(t.vignette) > 0) {
    layers.push(`background:radial-gradient(130% 130% at 50% 50%, rgba(0,0,0,0) 52%, rgba(0,0,0,${_clamp01(t.vignette)}) 100%)`);
  }
  if (_clamp01(t.grain) > 0) {
    layers.push(`background-image:${GRAIN_URI};background-size:160px 160px;opacity:${_clamp01(t.grain) * 0.5};mix-blend-mode:overlay`);
  }
  return layers;
}

// Fill the #scrim container with the resolved treatment overlay stack (or clear it).
function applyTreatment(style) {
  if (!scrim) return;
  const layers = style ? treatmentLayers(style) : [];
  scrim.innerHTML = layers.map((css) => `<div class="tx-layer" style="${css}"></div>`).join('');
}

// Ken Burns class for a still background <img> from treatment.kenBurns.
const KB_CLASS = { zoom: 'kb kb-zoom', 'pan-lr': 'kb kb-panlr', 'pan-tb': 'kb kb-pantb', drift: 'kb kb-drift' };
let _kenBurns = 'none';
function setKenBurns(mode) { _kenBurns = mode || 'none'; }

// Scale authored 1920×1080 px values to the size of the stage.
// Uses min(x,y) so the design fits without stretching on any aspect ratio.
// The stage, not the window: the stream and the Remote Output page zoom a 1920×1080 stage to fit, and going by the
// window there sized the words twice.
function viewportScale() {
  const { width, height } = getComputedStyle(document.getElementById('stage'));
  return Math.min(parseFloat(width) / 1920, parseFloat(height) / 1080) || 1; // 0-size window → 1, never 0px fonts
}

// Last-rendered lyric/scripture style — stored so the resize handler can re-apply
// scaled px values without re-triggering slide transitions.
let _liveStyle = null;
let _liveCopyrightStyle = null;
let _liveCopyrightDefaultAlign = 'center';

function applyStyle(s) {
  _liveStyle = s;
  // Treatment layer (directional scrim, vignette, grain, grade) — clears when null.
  applyTreatment(s);
  if (!s) {
    textWrap.style.cssText = '';
    textEl.style.cssText   = '';
    return;
  }

  const vs = viewportScale();

  // Position/size the text box
  const tb = s.textBox;
  textWrap.style.position      = 'absolute';
  textWrap.style.left          = (tb ? tb.x : 5) + '%';
  textWrap.style.top           = (tb ? tb.y : 5) + '%';
  textWrap.style.width         = (tb ? tb.w : 90) + '%';
  textWrap.style.height        = (tb ? tb.h : 90) + '%';
  textWrap.style.display       = 'flex';
  textWrap.style.flexDirection = 'column';
  textWrap.style.justifyContent = s.verticalAlign === 'top'    ? 'flex-start'
                                : s.verticalAlign === 'bottom' ? 'flex-end'
                                : 'center';
  textWrap.style.overflow  = 'hidden';
  textWrap.style.boxSizing = 'border-box';

  // Frosted glass panel (treatment.glass) supersedes the plain boxFill — a backdrop-
  // blurred, tinted, rounded card for legibility on busy photos. px values scale with
  // the output resolution like font sizes.
  const glass = s.treatment && s.treatment.glass;
  textWrap.style.backdropFilter = '';
  textWrap.style.webkitBackdropFilter = '';
  textWrap.style.border = '';
  if (glass && glass.enabled) {
    const blur = Math.max(0, (glass.blur != null ? glass.blur : 18)) * vs;
    textWrap.style.background     = boxFillBg({ color: glass.tint || '#0a0e1a', opacity: glass.opacity != null ? glass.opacity : 0.28 });
    textWrap.style.backdropFilter = `blur(${blur}px) saturate(1.1)`;
    textWrap.style.webkitBackdropFilter = `blur(${blur}px) saturate(1.1)`;
    textWrap.style.borderRadius   = Math.round((glass.radius != null ? glass.radius : 22) * vs) + 'px';
    textWrap.style.padding        = Math.round((glass.pad != null ? glass.pad : 40) * vs) + 'px';
    textWrap.style.border         = '1px solid rgba(255,255,255,0.08)';
  } else if (s.boxFill && s.boxFill.enabled) {
    textWrap.style.background   = boxFillBg(s.boxFill);
    textWrap.style.borderRadius = Math.round((s.boxFill.radius != null ? s.boxFill.radius : 0) * vs) + 'px';
    textWrap.style.padding      = Math.round((s.boxFill.pad != null ? s.boxFill.pad : 24) * vs) + 'px';
  } else {
    textWrap.style.background   = '';
    textWrap.style.borderRadius = '';
    textWrap.style.padding      = '0';
  }

  // Text styles — px values scaled to the current output resolution
  textEl.style.fontFamily      = s.fontFamily   || '';
  textEl.style.textAlign       = s.align        || 'center';
  textEl.style.fontWeight      = s.bold         ? '700' : '400';
  textEl.style.fontStyle       = s.italic       ? 'italic' : 'normal';
  textEl.style.textDecoration  = buildDecoration(s);
  _baseFontPx = Number(s.fontSize) || 72; // sizeText() turns this into the real size
  textEl.style.color           = s.color        || '';
  textEl.style.lineHeight      = s.lineSpacing  ? String(s.lineSpacing) : '';
  textEl.style.letterSpacing   = s.letterSpacing ? s.letterSpacing + 'em' : '';
  textEl.style.textTransform   = s.uppercase    ? 'uppercase' : 'none';
  textEl.style.textShadow      = buildShadow(s.textShadow);
  textEl.style.webkitTextStroke = (s.textStroke && s.textStroke.enabled)
    ? `${Math.round((s.textStroke.width ?? 2) * vs)}px ${s.textStroke.color ?? '#000'}`
    : '';
  textEl.style.whiteSpace = 'pre-wrap';
  textEl.style.wordBreak  = 'break-word';
  textEl.style.width      = '100%';
}

// Per-output-channel content font scale. Read once from the ?cfs= query param main
// sets at window creation, live-updated via the 'content:scale' IPC. 1 = author's
// size (neutral); >1 grows every slide's text for a large screen (an 80" TV), <1
// shrinks it. Mirrors the lower-third ltFontScale model, but per screen — it's a
// straight multiplier on the authored font size, NOT an auto-fill-the-box target.
let CONTENT_FONT_SCALE = (() => {
  const v = Number(new URLSearchParams(location.search).get('cfs'));
  return isFinite(v) && v > 0 ? v : 1;
})();

// Setting `text_fit` ('auto' | 'max' | 'shrink'), carried on every content payload.
let TEXT_FIT = 'auto';
// Content Size moves the usual size. Max fit has no usual size: it is always as big as it goes.
const contentScale = () => (TEXT_FIT === 'max' ? 1 : CONTENT_FONT_SCALE);
let _baseFontPx = 72;
let _songText = null; // the words of every slide of the song, which share one size

const { AUTO_MAX, MAX, fitFont, textRoom, fitWords, keepIn, reset: resetFit } = window.CueTextFit; // text-fit.js, shared with the operator

// Size the slide's words the way TEXT_FIT says.
function sizeText() {
  resetFit(textEl);
  if (split) { fitSplitText(); return; }
  const vs = viewportScale();
  textEl.style.fontSize = Math.round(_baseFontPx * vs) + 'px';
  if (!textWrap.clientHeight || !textEl.textContent) return;
  const room = textRoom(textWrap, _liveCopyrightStyle?.pos ? null : copyright, _liveStyle?.verticalAlign), full = textRoom(textWrap, null);
  fitWords(textEl, { mode: TEXT_FIT, unit: vs, size: contentScale(), room, full, scale: (Number(_liveStyle?.autoScale) || 100) / 100, song: _songText });
  keepIn(textEl);
}
// A slide's text boxes keep their authored size at 100%; Content Size makes them smaller, or
// bigger as far as their own box allows.
function sizeElements() {
  slideEls.querySelectorAll('.cue-el-text').forEach((box) => {
    const base = Number(box.dataset.base) || 48;
    const max = Math.round(base * contentScale());
    const room = textRoom(box, null);
    if (contentScale() <= 1) box.style.fontSize = max + 'px';
    else fitFont(box, base, max, () => box.firstElementChild.offsetHeight <= room + 1);
    keepIn(box.firstElementChild, box.parentElement);
  });
}

// Split-verse auto-fit: binary-search the font size so the stacked translations fill
// — but never overflow — the text box, up to the same limit as other words.
let split = false;
function fitSplitText() {
  const vs = viewportScale();
  textEl.style.textWrap = '';
  const maxH = textWrap.clientHeight;
  const cap = Math.max(Math.round(22 * vs), Math.round((TEXT_FIT === 'max' ? MAX : AUTO_MAX * contentScale()) * vs));
  if (!maxH) { textEl.style.fontSize = cap + 'px'; return; }
  fitFont(textEl, Math.round(22 * vs), cap, () => textEl.scrollHeight <= maxH);
  keepIn(textEl);
}

function showLogo(p, scaleMode) {
  if (!p) { logoWrap.innerHTML = ''; logoWrap.className = ''; return; }
  p = String(p);
  const url = pathToUrl(p);
  const ext = p.split('.').pop().toLowerCase();
  const fit = scaleMode === 'cover' ? 'cover' : 'contain';
  if (CueMotion.isMotion(p)) { logoWrap.innerHTML = ''; logoWrap.className = 'logo-active'; showMotion(logoWrap, p); return; }
  logoWrap.innerHTML = ['mp4','webm','mov','avi','m4v'].includes(ext)
    ? `<video class="logo-img" style="object-fit:${fit}" autoplay loop muted playsinline src="${url}"></video>`
    : `<img class="logo-img" style="object-fit:${fit}" src="${url}" alt="Logo" />`;
  logoWrap.className = 'logo-active';
}

function hideLogo() {
  logoWrap.innerHTML = '';
  logoWrap.className = '';
}

// ── Background video loop-blend ───────────────────────────────────────────────
// For muted background videos only: crossfade the near-end frame into a fresh
// copy playing from the start so the loop feels continuous rather than a jump cut.
// Two <video> elements (active + standby) swap roles on each cycle. This is safe
// for background (always muted) and does not affect the transport-synced foreground
// player (which keeps native `loop` for gapless audio).
let LOOP_BLEND_SECS = 2.0; // updated per slide:update payload (bg_loop_blend_secs setting)
let LOOP_MODE = 'blend';   // 'blend' | 'jump', updated per slide:update payload
let _bgController = null;

function destroyBgController() {
  if (_bgController) { _bgController.destroy(); _bgController = null; }
}

// Background playback speed (theme `bgSpeed`, default 1× = normal). Backgrounds are
// muted + looping, so a slower rate calms a distracting clip. Applies to the local
// <video> element(s) only — NOT the main-process transport clock (foreground media).
// A motion background in `host`. Its settings are normally here already: payloadImageUrls() has them fetched before
// the slide is drawn. Returns something with destroy(), like createLoopBlendBackground.
function showMotion(host, p) {
  const url = pathToUrl(p), have = CueMotion.loaded(url);
  let m = have ? CueMotion.mount(host, have) : null, gone = false;
  if (!have) CueMotion.load(url).then((v) => { if (!gone) m = CueMotion.mount(host, v); });
  return { destroy() { gone = true; if (m) m.destroy(); } };
}
let _bgSpeed = 1;
function setBgSpeed(rate) {
  const r = Math.max(0.1, Math.min(2, Number(rate) || 1));
  _bgSpeed = r;
  bg.querySelectorAll('video').forEach((v) => { try { v.playbackRate = r; } catch {} });
}

function createLoopBlendBackground(url) {
  function makeVid() {
    const v = document.createElement('video');
    v.setAttribute('playsinline', '');
    v.muted = true;
    v.preload = 'auto';
    Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' });
    v.src = url;
    v.playbackRate = _bgSpeed;
    bg.appendChild(v);
    return v;
  }

  let active = makeVid();
  let standby = null; // the next pass; loaded just before the blend, so one copy is decoding, not two
  let blending = false;
  let alone = false; // the file has gone, so no next pass: the one still playing goes round by itself

  function prepare() {
    standby = makeVid();
    standby.style.opacity = '0';
  }

  function startBlend() {
    blending = true;
    standby.play().catch(() => {});
    const t = LOOP_BLEND_SECS + 's';
    standby.getBoundingClientRect(); // commit opacity 0, or a just-added element skips its fade
    active.style.transition  = `opacity ${t} linear`;
    active.style.opacity     = '0';
    standby.style.transition = `opacity ${t} linear`;
    standby.style.opacity    = '1';
  }

  function drop(v) {
    if (!v) return;
    v.removeEventListener('timeupdate', onTimeUpdate);
    v.removeEventListener('ended',      onEnded);
    v.pause();
    v.removeAttribute('src'); v.load(); // release the decoder now, not at the next GC
    v.remove();
  }

  function onEnded() {
    if (!blending) { active.currentTime = 0; active.play().catch(() => {}); return; } // shorter than the blend
    const old = active;
    active  = standby;
    standby = null;
    blending = false;
    active.style.transition = '';
    active.style.opacity    = '1';
    drop(old);
    listen();
  }

  function onTimeUpdate() {
    const dur = active.duration;
    if (blending || !Number.isFinite(dur) || dur <= LOOP_BLEND_SECS) return;
    const left = (dur - active.currentTime) / _bgSpeed;
    if (!standby && !alone && left < LOOP_BLEND_SECS + 4) prepare();
    if (standby?.readyState > 2 && dur - active.currentTime < LOOP_BLEND_SECS) startBlend();
  }

  function listen() {
    active.addEventListener('timeupdate', onTimeUpdate);
    active.addEventListener('ended',      onEnded);
  }
  listen();
  active.play().catch(() => {});

  return {
    destroy() { drop(active); drop(standby); },
    lost(v) { // true: `v` failed, and the copy on the screen carries on without it
      if (v !== standby) return false;
      const dead = standby;
      standby = null; blending = false; alone = true;
      active.style.transition = ''; active.style.opacity = '1';
      drop(dead);
      return true;
    },
  };
}

// Media path wins; otherwise fall back to a theme's CSS gradient/solid (bgCss,
// from style_json) so a license-free authored background renders with no asset.
let _lastBgPath = null;

// ── Media load failures ──────────────────────────────────────────────────────
// A missing/undecodable file would otherwise leave a broken-image icon or a dead
// element (black, with the media player still poking it). Degrade to the existing
// fallback (theme CSS background, else plain black) and log the path. There is no
// output→main status channel in output-preload.js, so this is console-only for now.
let _bgFallbackCss = '';
function onMediaFail(e) {
  const el = e && e.target;
  if (!el || !el.tagName || !/^(IMG|VIDEO|AUDIO)$/.test(el.tagName)) return;
  const src = el.getAttribute('src');
  if (!src) return; // `el.src = ''` teardown fires an error — not a real failure
  if (el.id === 'cue-media-el') return; // foreground clip: CueMediaPlayer logs + cleans up
  if (el.error && el.error.code === 1) return; // MEDIA_ERR_ABORTED (load superseded)
  try { console.error('[cue-output] media failed to load:', src, (el.error && el.error.message) || ''); } catch {}
  try { window.cueOutput?.reportProblem?.({ kind: 'slide-media', path: String(src).slice(0, 500) }); } catch {}
  const host = el.closest ? el.closest('#background, #logo-wrap, #slide-elements') : null;
  if (!host) return;
  if (host.id === 'slide-elements') { el.style.visibility = 'hidden'; return; }
  if (_bgController?.lost?.(el)) return;
  el.remove();
  if (host.id === 'background') {
    _lastBgPath = null; // let the next GO of this path retry
    if (!host.childElementCount && _bgFallbackCss) host.style.background = _bgFallbackCss;
  } else if (!host.childElementCount) {
    host.className = '';
  }
}
bg.addEventListener('error', onMediaFail, true);
logoWrap.addEventListener('error', onMediaFail, true);

function setBackground(path, bgCss) {
  if (path && path === _lastBgPath) return; // same video already playing — don't restart
  _lastBgPath = path || null;
  _bgFallbackCss = bgCss || '';
  path = path ? String(path) : path;
  destroyBgController();
  bg.style.background = '';
  if (path) {
    const url = videoUrl(path);
    const ext = path.split('.').pop().toLowerCase();
    bg.innerHTML = '';
    if (['mp4','webm','mov','avi','m4v','mkv'].includes(ext)) {
      if (LOOP_MODE === 'jump') {
        const v = document.createElement('video');
        v.setAttribute('playsinline', '');
        v.muted = true;
        v.autoplay = true;
        v.loop = true;
        Object.assign(v.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover' });
        v.src = url;
        v.playbackRate = _bgSpeed;
        bg.appendChild(v);
      } else {
        _bgController = createLoopBlendBackground(url);
      }
    } else if (CueMotion.isMotion(path)) {
      _bgController = showMotion(bg, path);
    } else {
      const kb = KB_CLASS[_kenBurns] || '';
      bg.innerHTML = `<img class="${kb}" src="${pictureUrl(path)}" alt="" />`;
    }
    return;
  }
  bg.innerHTML = '';
  if (bgCss) bg.style.background = bgCss;
}

// ── Foreground media (bumpers/clips) ─────────────────────────────────────────
// A single <video>/<audio> element driven by the shared CueMediaPlayer, which
// locks it to the main-process transport (wall-clock derived position, smooth
// playbackRate convergence, native looping for clean gapless audio). Pause /
// play / restart / scrub / mute all arrive as transport updates — no per-window
// clock-master reporting, no dual-element loop swap.
let mediaPlayer = null;

function clearForegroundMedia() {
  if (mediaPlayer) { mediaPlayer.destroy(); mediaPlayer = null; }
  // Detach from the stream-audio mixer (stream window only; no-op elsewhere).
  if (window.CueStreamFeed) window.CueStreamFeed.onMediaElement(null);
}

function setForegroundMedia(media, transport) {
  destroyBgController();
  _lastBgPath = null;
  clearForegroundMedia();
  bg.style.background = '';
  _bgFallbackCss = '';
  bg.innerHTML = '';
  if (!media || !media.path) return;
  const url = media.type === 'video' ? videoUrl(media.path) : pathToUrl(media.path);

  if (CueMotion.isMotion(media.path)) { _bgController = showMotion(bg, media.path); return; }
  if (media.type === 'image') {
    bg.innerHTML = `<img src="${pictureUrl(media.path)}" alt="" />`;
    return;
  }

  const el = document.createElement(media.type === 'audio' ? 'audio' : 'video');
  el.id = 'cue-media-el';
  // CORS-clean so the program-audio tap (captureStream → Web Audio) isn't tainted.
  // Must be set before src; the cue-media:// handler returns Access-Control-Allow-Origin.
  el.crossOrigin = 'anonymous';
  el.src = url;
  if (media.type === 'video') {
    el.setAttribute('playsinline', '');
    Object.assign(el.style, {
      position: 'absolute', inset: '0',
      width: '100%', height: '100%', objectFit: 'cover',
    });
  }
  el.preload = 'auto';
  bg.appendChild(el);

  // baseMuted = MUTE_AUDIO (window role); the player layers the live program
  // mute (transport.muted) on top so only the audience feed is silenced.
  mediaPlayer = window.CueMediaPlayer.attach(el, {
    loop: !!media.loop,
    baseMuted: MUTE_AUDIO,
    transport,
    onError: (badEl) => { // no stuck poster/spinner; bg stays black
      try { badEl.remove(); } catch {}
      try { window.cueOutput?.reportProblem?.({ kind: 'slide-media', path: url.slice(0, 500) }); } catch {}
    },
  });
  // Offer this element to the stream-audio mixer (stream window only; no-op elsewhere).
  if (window.CueStreamFeed) window.CueStreamFeed.onMediaElement(el);
}

// ── Live video input (NDI receive) ───────────────────────────────────────────
// A full-frame canvas painted from main's framesync pull loop (live:frame bus).
// Frames are RGBA at the source's native size; the canvas is cover-fitted like a
// background video. Only the frames for the CURRENT payload's source are painted.
let liveInputSource = null;
let liveCanvas = null;
let liveCtx = null;

function clearLiveInput() {
  liveInputSource = null;
  if (liveCanvas) { liveCanvas.remove(); liveCanvas = null; liveCtx = null; }
  destroyLiveAudio();
}

function setLiveInput(liveInput) {
  const src = liveInput && liveInput.sourceName;
  if (!src) { clearLiveInput(); return; }
  if (src === liveInputSource && liveCanvas) return; // already showing this source
  clearLiveInput();
  liveInputSource = src;
  liveCanvas = document.createElement('canvas');
  Object.assign(liveCanvas.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover',
  });
  bg.appendChild(liveCanvas);
  liveCtx = liveCanvas.getContext('2d');
}

if (window.cueOutput.onLiveFrame) {
  window.cueOutput.onLiveFrame((f) => {
    if (!liveCtx || !f || f.sourceName !== liveInputSource) return;
    const { w, h, stride, data } = f;
    if (!w || !h || !data) return;
    if (liveCanvas.width !== w || liveCanvas.height !== h) {
      liveCanvas.width = w;
      liveCanvas.height = h;
    }
    // data arrives as a Uint8Array; ImageData wants exactly w*h*4 clamped bytes.
    // NDI rows can be padded (stride > w*4) — repack only in that case.
    let pixels;
    if (!stride || stride === w * 4) {
      pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, w * h * 4);
    } else {
      pixels = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) {
        pixels.set(new Uint8ClampedArray(data.buffer, data.byteOffset + y * stride, w * 4), y * w * 4);
      }
    }
    liveCtx.putImageData(new ImageData(pixels, w, h), 0, 0);
  });
}

// ── Live input audio ──────────────────────────────────────────────────────────
// Planar Float32 PCM from main's framesync audio pump (live:audio), scheduled
// back-to-back into a Web Audio graph behind a small jitter buffer. The graph
// exits through a MediaStreamDestination → hidden <audio> element so the in-room
// output-device picker (element setSinkId, matched by CueMediaPlayer) applies to
// live audio exactly like program media. Main only sends this bus to the audible
// window and the stream compositor; MUTE_AUDIO guards the rest.
let liveAudio = null; // { ctx, gain, el, detachSink, nextAt }

function ensureLiveAudio(sampleRate) {
  if (liveAudio && liveAudio.ctx.sampleRate === sampleRate) return liveAudio;
  destroyLiveAudio();
  const ctx = new AudioContext({ sampleRate });
  const gain = ctx.createGain();
  const dest = ctx.createMediaStreamDestination();
  gain.connect(dest);
  const el = document.createElement('audio');
  el.srcObject = dest.stream;
  el.play().catch(() => {});
  const detachSink = window.CueMediaPlayer && window.CueMediaPlayer.attachAuxAudio
    ? window.CueMediaPlayer.attachAuxAudio(el) : null;
  liveAudio = { ctx, gain, el, detachSink, nextAt: 0 };
  window.__cueLiveAudioDebug = { ctx, gain }; // introspection/testing handle
  return liveAudio;
}

function destroyLiveAudio() {
  if (!liveAudio) return;
  try { if (liveAudio.detachSink) liveAudio.detachSink(); } catch {}
  try { liveAudio.el.pause(); liveAudio.el.srcObject = null; } catch {}
  try { liveAudio.ctx.close(); } catch {}
  liveAudio = null;
  delete window.__cueLiveAudioDebug;
}

window.cueOutput.onAudible?.((on) => { MUTE_AUDIO = !on; if (MUTE_AUDIO) destroyLiveAudio(); }); // another screen plays the sound now
if (window.cueOutput.onLiveAudio) {
  window.cueOutput.onLiveAudio((f) => {
    if (!f || f.sourceName !== liveInputSource || !f.samples) return;
    // Stream window: hand the PCM to the stream mixer ('mixed' mode gates there);
    // the compositor window is locally muted, so never play it here too.
    if (window.CueStreamFeed) {
      if (window.CueStreamFeed.pushLivePcm) window.CueStreamFeed.pushLivePcm(f);
      return;
    }
    if (MUTE_AUDIO) return;
    const { sampleRate, channels, samples } = f;
    const la = ensureLiveAudio(sampleRate);
    const ctx = la.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    // Copy to an aligned buffer (IPC hands us a Uint8Array view whose offset may
    // not be float-aligned), then split the planar layout per channel.
    const bytes = f.data;
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + samples * channels * 4);
    const all = new Float32Array(ab);
    const buf = ctx.createBuffer(channels, samples, sampleRate);
    for (let ch = 0; ch < channels; ch++) buf.copyToChannel(all.subarray(ch * samples, (ch + 1) * samples), ch);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(la.gain);
    // Gapless scheduling: chunks queue back-to-back; (re)prime an ~80ms jitter
    // buffer when the queue drained (start/underrun) so pulls never race the clock.
    const now = ctx.currentTime;
    if (la.nextAt < now + 0.02) la.nextAt = now + 0.08;
    src.start(la.nextAt);
    la.nextAt += buf.duration;
  });
}

// Apply an optional reference/attribution style (scripture) to the #copyright
// element. Empty values fall back to the stylesheet defaults; resets cleanly for
// songs (which pass no copyrightStyle).
function applyCopyrightStyle(el, cs, defaultAlign) {
  _liveCopyrightStyle = cs;
  _liveCopyrightDefaultAlign = defaultAlign || 'center';
  const vs = viewportScale();
  el.style.textAlign       = (cs && cs.align) || defaultAlign || 'center';
  el.style.fontFamily      = cs?.fontFamily || '';
  el.style.fontSize        = cs?.fontSize ? Math.round(cs.fontSize * vs) + 'px' : Math.round(20 * vs) + 'px';
  const plain = CueTextFit.smallPrint(_liveStyle?.color);
  el.style.color           = cs?.color || plain.color;
  el.style.fontWeight      = cs?.bold ? '700' : '';
  el.style.fontStyle       = cs?.italic ? 'italic' : '';
  el.style.textDecoration  = (cs?.underline || cs?.strikethrough) ? buildDecoration(cs) : '';
  el.style.textTransform   = cs?.uppercase ? 'uppercase' : '';
  el.style.letterSpacing   = cs?.letterSpacing ? cs.letterSpacing + 'em' : '';
  el.style.textShadow      = cs?.textShadow?.enabled
    ? `${cs.textShadow.x ?? 0}px ${cs.textShadow.y ?? 2}px ${cs.textShadow.blur ?? 16}px ${cs.textShadow.color ?? '#000'}` : cs?.color ? '' : plain.textShadow;
  el.style.webkitTextStroke = cs?.textStroke?.enabled
    ? `${Math.round((cs.textStroke.width ?? 2) * vs)}px ${cs.textStroke.color ?? '#000'}` : '';
  // Position: free (anchored at x%,y%) or default (bottom band, symmetric inset).
  if (cs?.pos) {
    el.style.left = cs.pos.x + '%';
    el.style.top = cs.pos.y + '%';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    el.style.whiteSpace = 'nowrap';
    el.style.paddingLeft = '0';
    el.style.paddingRight = '0';
    el.style.textAlign = cs.align || 'left';
  } else {
    el.style.left = '';
    el.style.top = '';
    el.style.right = '';
    el.style.bottom = Math.round(40 * vs) + 'px';
    el.style.whiteSpace = '';
    el.style.paddingLeft = Math.round(60 * vs) + 'px';
    el.style.paddingRight = Math.round(60 * vs) + 'px';
  }
}

// ── Presentation elements (multi-element slide canvas) ───────────────────────
// A fixed 1920×1080 design box scaled to fill the viewport, so element % positions
// and px font sizes stay pixel-accurate on any output resolution. Each element is
// a positioned .cue-el; text reuses renderWithRuns + buildShadow.
const slideEls = document.getElementById('slide-elements');

function scaleSlideCanvas() {
  // A 0-size window (minimised/hidden) would scale the canvas to 0 and hide it; keep
  // the last transform — the next resize event restores the right one.
  if (!window.innerWidth || !window.innerHeight) return;
  slideEls.style.transform = `scale(${window.innerWidth / 1920}, ${window.innerHeight / 1080})`;
}
window.addEventListener('resize', scaleSlideCanvas);
slideEls.addEventListener('error', onMediaFail, true);
// Re-apply viewport-scaled px values on resize; the font size comes last, once the box is set.
window.addEventListener('resize', () => {
  if (_liveStyle) applyStyle(_liveStyle);
  if (_liveCopyrightStyle !== null) applyCopyrightStyle(copyright, _liveCopyrightStyle, _liveCopyrightDefaultAlign);
  sizeText();
});
document.fonts?.addEventListener?.('loadingdone', sizeText); // measured in a stand-in font until now

// Runtime per-channel content scale change — update the multiplier and re-apply the
// live slide's style in place (no window recreation, so the NDI sender survives).
if (window.cueOutput.onContentScale) {
  window.cueOutput.onContentScale((frac) => {
    const v = Number(frac);
    CONTENT_FONT_SCALE = isFinite(v) && v > 0 ? v : 1;
    sizeText();
    sizeElements();
  });
}

function hideElements() {
  slideEls.classList.remove('active');
  slideEls.innerHTML = '';
}

function textInnerCss(s) {
  s = s || {};
  const css = [
    'justify-content:' + (s.verticalAlign === 'top' ? 'flex-start' : s.verticalAlign === 'bottom' ? 'flex-end' : 'center'),
    'text-align:' + (s.align || 'center'),
    'font-weight:' + (s.bold ? '700' : '400'),
    'text-shadow:' + buildShadow(s.textShadow, true),
  ];
  if (s.fontFamily)    css.push('font-family:' + String(s.fontFamily).replace(/"/g, "'"));
  if (s.italic)        css.push('font-style:italic');
  if (s.underline || s.strikethrough) css.push('text-decoration:' + buildDecoration(s));
  if (s.color)         css.push('color:' + s.color);
  if (s.lineSpacing)   css.push('line-height:' + s.lineSpacing);
  if (s.letterSpacing) css.push('letter-spacing:' + s.letterSpacing + 'em');
  if (s.uppercase)     css.push('text-transform:uppercase');
  if (s.textStroke && s.textStroke.enabled) css.push(`-webkit-text-stroke:${s.textStroke.width ?? 2}px ${s.textStroke.color ?? '#000'}`);
  // Box fill — panel behind the text element (canvas is native 1920×1080 px).
  if (s.boxFill && s.boxFill.enabled) {
    css.push('background:' + boxFillBg(s.boxFill));
    css.push('border-radius:' + (s.boxFill.radius != null ? s.boxFill.radius : 0) + 'px');
    css.push('padding:' + (s.boxFill.pad != null ? s.boxFill.pad : 24) + 'px');
    css.push('box-sizing:border-box');
  }
  return css.join(';');
}

function shapeInnerCss(el) {
  const stroke = el.stroke || {};
  if (el.shape === 'line') return `background:${stroke.color || el.fill || '#fff'};width:100%;height:100%`;
  const css = [`background:${el.fill || 'transparent'}`, 'width:100%', 'height:100%'];
  if (stroke.color && stroke.width) css.push(`border:${stroke.width}px solid ${stroke.color}`);
  if (el.shape === 'ellipse') css.push('border-radius:50%');
  else if (el.radius) css.push(`border-radius:${el.radius}px`);
  return css.join(';');
}

function elementHtml(el) {
  if (!el) return '';
  const box = [
    `left:${el.x ?? 0}%`, `top:${el.y ?? 0}%`,
    `width:${el.w ?? 20}%`, `height:${el.h ?? 20}%`,
  ];
  if (el.rotation)        box.push(`transform:rotate(${el.rotation}deg)`);
  if (el.opacity != null) box.push(`opacity:${el.opacity}`);
  if (el.z != null)       box.push(`z-index:${el.z}`);
  let inner = '';
  if (el.type === 'text') {
    inner = `<div class="cue-el-text" data-base="${Number(el.style && el.style.fontSize) || 48}" style="${textInnerCss(el.style)}"><div style="width:100%">${renderTextContent(el.text || '', el.style && el.style.runs, el.style, Number(el.style && el.style.fontSize) || 48)}</div></div>`;
  } else if (el.type === 'image' && el.path) {
    const url = videoUrl(el.path);
    const fit = el.fit === 'cover' ? 'cover' : 'contain';
    const isVideo = el.mediaType === 'video' || ['mp4','webm','mov','avi','m4v','mkv'].includes((String(el.path).split('.').pop() || '').toLowerCase());
    inner = CueMotion.isMotion(el.path) ? `<div data-motion="${esc(el.path)}" style="position:absolute;inset:0;overflow:hidden"></div>` : isVideo
      ? `<video autoplay loop muted playsinline src="${url}" style="object-fit:${fit}"></video>`
      : `<img src="${pictureUrl(el.path)}" alt="" style="object-fit:${fit}" />`;
  } else if (el.type === 'shape') {
    inner = `<div style="${shapeInnerCss(el)}"></div>`;
  }
  return `<div class="cue-el" style="${box.join(';')}">${inner}</div>`;
}

function renderElements(elements) {
  scaleSlideCanvas();
  const sorted = (Array.isArray(elements) ? elements : []).filter((e) => e && typeof e === 'object')
    .sort((a, b) => (a.z || 0) - (b.z || 0));
  // One malformed element must not blank the whole slide: skip just that element.
  slideEls.innerHTML = sorted.map((e) => { try { return elementHtml(e); } catch (err) { console.error('[cue-output] bad slide element skipped:', err); return ''; } }).join('');
  slideEls.querySelectorAll('[data-motion]').forEach((el) => showMotion(el, el.dataset.motion));
  slideEls.classList.add('active');
  sizeElements();
}

// ── Transition gating (Option 2: never animate when a video is involved) ──────
const VIDEO_EXT = ['mp4', 'webm', 'mov', 'avi', 'm4v', 'mkv'];
function isVideoPath(p) {
  if (!p) return false;
  return VIDEO_EXT.includes(String(p).split('.').pop().toLowerCase());
}
// True if the INCOMING payload paints a video on the program layer.
function payloadHasVideo(p) {
  if (!p) return false;
  if (p.liveInput) return true; // live NDI input behaves like video: always hard-cut
  if (p.media && (p.media.type === 'video' || isVideoPath(p.media.path))) return true;
  if (isVideoPath(p.backgroundPath)) return true;
  if (isVideoPath(p.logoPath)) return true;
  if (Array.isArray(p.elements) && p.elements.some(
    (el) => el && el.type === 'image' && (el.mediaType === 'video' || isVideoPath(el.path)))) return true;
  return false;
}

const stageEl = document.getElementById('stage');

// Never-throwing payload sanitiser, run BEFORE any DOM mutation. Returns a safe copy
// (paths coerced to strings, non-array elements/non-object style dropped) or null when
// the payload is unusable — the caller then keeps the previous good frame. A null
// styleJson is NORMAL (all-default song) and passes through as null (CSS centres text).
function normalizePayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const n = Object.assign({}, p);
  const str = (v) => (v == null || v === '' ? v : String(v));
  n.backgroundPath = str(n.backgroundPath);
  n.logoPath = str(n.logoPath);
  if (n.styleJson != null && typeof n.styleJson !== 'object') n.styleJson = null;
  if (n.elements != null && !Array.isArray(n.elements)) n.elements = [];
  if (n.media != null) {
    if (typeof n.media !== 'object') n.media = null;
    else n.media = Object.assign({}, n.media, { path: str(n.media.path) });
  }
  if (n.liveInput != null && typeof n.liveInput !== 'object') n.liveInput = null;
  if (n.transition != null && typeof n.transition !== 'object') n.transition = null;
  return n;
}

function renderSlide(payload) {
  const { type, text, copyright: copy, backgroundPath, logoPath, logoScaleMode, styleJson } = payload;

  if (type === 'clear') {
    clearForegroundMedia();
    clearLiveInput();
    hideElements();
    setBackground(backgroundPath);
    hideLogo();
    applyStyle(null);
    textEl.innerHTML = '';
    copyright.textContent = '';
    return;
  }

  if (type === 'logo') {
    clearForegroundMedia();
    clearLiveInput();
    hideElements();
    destroyBgController();
    _lastBgPath = null;
    bg.innerHTML = '';
    applyStyle(null);
    textEl.innerHTML = '';
    copyright.textContent = '';
    showLogo(logoPath, logoScaleMode);
    return;
  }

  // Live video input (full-frame NDI feed painted from the live:frame bus).
  if (payload.liveInput) {
    clearForegroundMedia();
    hideElements();
    hideLogo();
    applyStyle(null);
    textEl.innerHTML = '';
    copyright.textContent = '';
    destroyBgController();
    _lastBgPath = null;
    // Keep the canvas when re-GOing the same source; otherwise reset the layer.
    if (liveInputSource !== payload.liveInput.sourceName || !liveCanvas) {
      bg.innerHTML = '';
      bg.style.background = '';
      setLiveInput(payload.liveInput);
    }
    return;
  }

  // Foreground media item (full-frame video/audio/image, no text overlay)
  if (payload.media) {
    hideLogo();
    clearLiveInput();
    hideElements();
    applyStyle(null);
    textEl.innerHTML = '';
    copyright.textContent = '';
    setForegroundMedia(payload.media, payload.transport);
    return;
  }

  // Presentation slide — a multi-element canvas (text/image/shape), no lyric text.
  if (payload.elements) {
    clearForegroundMedia();
    clearLiveInput();
    hideLogo();
    applyStyle(null);
    textEl.innerHTML = '';
    copyright.textContent = '';
    setBackground(backgroundPath);
    renderElements(payload.elements);
    return;
  }

  // Content slide
  clearForegroundMedia();
  clearLiveInput();
  hideElements();
  hideLogo();
  setBgSpeed(styleJson?.bgSpeed);   // before setBackground, so new bg videos inherit it
  setKenBurns(styleJson?.treatment?.kenBurns); // before setBackground, so a new bg <img> gets the class
  setBackground(backgroundPath, styleJson?.bgCss);
  applyStyle(styleJson || {}); // an all-default song still follows the screen and Content Size

  // Split-verse (compare) view: one verse, two translations stacked. Each block keeps
  // the global verse style; its attribution rides inline (the bottom #copyright stays
  // empty so it doesn't collide with the lower block).
  const sv = payload.scriptureVerses;
  if (Array.isArray(sv) && sv.length > 1) {
    textEl.classList.add('split');
    textEl.innerHTML = sv.filter(Boolean).map((b) =>
      `<div class="split-verse"><div class="split-verse-body">${renderWithRuns(b.text || '', styleJson?.runs, _baseFontPx)}</div>`
      + `<div class="split-verse-attr">${esc(b.attribution || '')}</div></div>`).join('');
    copyright.textContent = '';
    split = true;
    fitSplitText();
    return;
  }
  split = false;
  _songText = payload.songText || null;
  textEl.classList.remove('split');
  textEl.innerHTML = renderTextContent(text || '', styleJson?.runs, styleJson, _baseFontPx);
  copyright.textContent = copy || '';
  // Scripture attribution ("John 1:1 (KJV)") sits bottom-right (stylable); song copyright centred.
  applyCopyrightStyle(copyright, payload.copyrightStyle, payload.copyrightAlign === 'right' ? 'right' : 'center');
  sizeText();
}

// ── Decode-gated image swaps ─────────────────────────────────────────────────
// A fresh <img> (a logo, or a new background image) doesn't paint the instant it's
// inserted — the browser decodes it a frame or two later. Because renderSlide()
// blanks the outgoing layer synchronously (e.g. the logo path does bg.innerHTML=''),
// that decode latency shows as a brief cut to black, most visibly when swapping
// between lyrics and the logo. So when an incoming payload paints an image, we
// decode it OFFSCREEN first while the current frame stays up, then run the render.
// The decoded bitmap lands in the browser image cache, so the real <img> in
// showLogo()/setBackground() paints on its first frame — no gap. Videos stream and
// are never gated; a text-only or already-cached image renders synchronously so
// verse advances stay snap-instant.
const _imgReady = new Map(); // url → decoded HTMLImageElement (retained as the cache signal)
const IMG_CACHE_MAX = 12;
// Evict oldest-first down to the cap, but never an image currently in the DOM (on
// screen / being transitioned to) nor the entry just added.
function trimImgCache(keepUrl) {
  if (_imgReady.size <= IMG_CACHE_MAX) return;
  const inUse = new Set();
  try { document.querySelectorAll('img').forEach((i) => { if (i.src) inUse.add(i.src); }); } catch {}
  for (const [u, im] of _imgReady) {
    if (_imgReady.size <= IMG_CACHE_MAX) break;
    if (u === keepUrl || inUse.has(im.src)) continue;
    _imgReady.delete(u);
  }
}
function decodeImg(url) {
  if (!url) return Promise.resolve();
  if (CueMotion.isMotion(url)) return CueMotion.load(url);
  const cached = _imgReady.get(url);
  if (cached && cached.complete && cached.naturalWidth) return Promise.resolve();
  const img = new Image();
  img.src = url;
  const done = img.decode ? img.decode() : new Promise((r) => { img.onload = r; img.onerror = r; });
  return done.then(() => { _imgReady.delete(url); _imgReady.set(url, img); trimImgCache(url); }, () => {});
}
function payloadImageUrls(p) {
  if (!p) return [];
  if (p.type === 'logo') return p.logoPath && !isVideoPath(p.logoPath) ? [pathToUrl(p.logoPath)] : [];
  if (p.media) return p.media.type === 'image' && p.media.path ? [pictureUrl(p.media.path)] : [];
  if (p.liveInput || p.elements) return []; // live NDI / presentation canvas: not gated here
  return p.backgroundPath && !isVideoPath(p.backgroundPath) ? [pictureUrl(p.backgroundPath)] : [];
}
function imagesCached(urls) {
  return urls.every((u) => { if (CueMotion.isMotion(u)) return !!CueMotion.loaded(u); const c = _imgReady.get(u); return c && c.complete && c.naturalWidth; });
}

let _renderSeq = 0;
// slideKey of the presentation slide currently on this screen (null for anything else). A payload
// flagged `ltPageStep` with the SAME key only changes lower-third text (a page step) — this
// template has no lower third, so it HOLDS: no re-render, no transition, no video restart.
// Everything else (a re-GO of the same slide, a different slide, clear/logo) renders as usual.
let _heldSlideKey = null;
window.cueOutput.onSlideUpdate((raw) => {
 try {
  // Malformed payload → nothing touched yet, so keep the previous good frame.
  const payload = normalizePayload(raw);
  if (!payload) { console.error('[cue-output] ignoring malformed slide payload:', raw); return; }
  if (payload.type === 'content' && payload.ltPageStep && payload.slideKey && payload.slideKey === _heldSlideKey) return;
  _heldSlideKey = (payload.type === 'content' && payload.elements && payload.slideKey) ? String(payload.slideKey) : null;

  // Sync loop settings from the payload. A mode change invalidates the cached path
  // so the next setBackground() re-mounts the video in the new mode.
  if (payload.bgLoopMode === 'jump' || payload.bgLoopMode === 'blend') {
    if (payload.bgLoopMode !== LOOP_MODE) { LOOP_MODE = payload.bgLoopMode; _lastBgPath = null; }
  }
  if (payload.textFit) TEXT_FIT = payload.textFit;
  if (typeof payload.bgLoopBlendSecs === 'number' && payload.bgLoopBlendSecs > 0) LOOP_BLEND_SECS = payload.bgLoopBlendSecs;

  // latest-wins: a newer payload arriving mid-decode supersedes this one's commit.
  const seq = ++_renderSeq;
  const commit = () => {
    if (seq !== _renderSeq) return;
    try {
      // Hard-cut (no transition) whenever a video is on either side: the outgoing stage
      // already shows one, or the incoming payload brings one (Option 2 — transitions.js).
      const involvesVideo = !!(stageEl && stageEl.querySelector('video')) || payloadHasVideo(payload);
      const transition = involvesVideo ? { type: 'none' } : payload.transition;
      // fgSel '#content' fades/zooms only the text layer in; #background + #scrim stay
      // solid so a same-background advance never dips to black.
      if (window.CueTransitions) window.CueTransitions.run(stageEl, transition, () => renderSlide(payload), { fgSel: '#content' });
      else renderSlide(payload);
    } catch (err) {
      // The render died part-way (DOM may be half-mutated; transitions.js already
      // dropped any ghost). Log once and fall back to a clean clear state so the
      // output isn't stuck on a corrupt frame and the next slide renders normally.
      console.error('[cue-output] slide render failed, falling back to clear:', err);
      try { renderSlide({ type: 'clear' }); } catch (e2) { console.error('[cue-output] clear fallback failed:', e2); }
    }
  };

  const urls = payloadImageUrls(payload);
  if (urls.length && !imagesCached(urls)) Promise.all(urls.map(decodeImg)).then(commit, commit);
  else commit();
 } catch (err) {
  console.error('[cue-output] slide:update handler failed:', err);
 }
});
