// Log-only failure visibility (shared guard with the other output scripts).
if (!window.__cueErrLog) {
  window.__cueErrLog = true;
  window.addEventListener('error', (e) => { try { console.error('[cue-output] uncaught error:', e.message, e.filename + ':' + e.lineno); } catch {} });
  window.addEventListener('unhandledrejection', (e) => { try { console.error('[cue-output] unhandled rejection:', e.reason); } catch {} });
}

// The lyric band is drawn by lt-core.js. This file decides when: what this output shows, its logo, its transitions.
const ltDiv = document.getElementById('lowerthird');
const band = CueLowerThird.mount(ltDiv, { height: () => window.innerHeight });
const { textEl } = band;

function pathToUrl(p) {
  if (!p || typeof p !== 'string') return null;
  // Normalize Windows backslashes and ensure a leading / before encoding
  const normalized = p.replace(/\\/g, '/');
  const pathPart = normalized.startsWith('/') ? normalized : '/' + normalized;
  return 'cue-media://localhost' + pathPart.split('/').map(encodeURIComponent).join('/');
}

// program=0 → graphics-only channel: ignore the program slide entirely so the song
// lyric band never renders (only the broadcast-graphics overlay shows). Mutable so
// the operator can toggle it live via content:mode without recreating the window.
let showProgram = new URLSearchParams(location.search).get('program') !== '0';
let lastPayload = null; // cached so re-enabling restores the current slide

function clearBand() {
  ltDiv.classList.remove('logo-fullscreen');
  band.clear();
}

// Render this channel's logo FULLSCREEN (cover), filling the L3 output — the operator
// designs a PNG in whatever proportions they want and it shows edge-to-edge. Only fired
// when the channel has its OWN logo override (no global fallback); see renderProgram.
const LOGO_VIDEO_EXT = ['mp4', 'webm', 'mov', 'm4v', 'avi', 'mkv'];
function showLtLogo(path, scaleMode) {
  const url = pathToUrl(path);
  if (!url) { clearBand(); return; }
  const isVideo = LOGO_VIDEO_EXT.includes(String(path).split('.').pop().toLowerCase());
  const fit = scaleMode === 'contain' ? 'contain' : 'cover'; // fullscreen defaults to cover
  band.clear();
  ltDiv.style.top = ltDiv.style.bottom = ''; // where the last theme put the band
  ltDiv.classList.add('logo-fullscreen');
  textEl.style.cssText = '';
  textEl.className = 'logo-mode';
  textEl.innerHTML = isVideo
    ? `<video class="logo-img" style="object-fit:${fit}" autoplay loop muted playsinline src="${url}"></video>`
    : `<img class="logo-img" style="object-fit:${fit}" src="${url}" alt="" />`;
}

function renderProgram(payload) {
  // Logo: an L3 channel shows a logo ONLY when it has its OWN logo override — no global
  // fallback (so by default an L3 output stays blank on a logo cue while the fullscreen
  // output shows the global logo). When set, it renders FULLSCREEN so the operator can
  // design a PNG in any proportions. `logoFromOverride` is main's per-channel flag.
  if (showProgram && payload?.type === 'logo' && payload.logoPath && payload.logoFromOverride) { showLtLogo(payload.logoPath, payload.logoScaleMode); return; }
  if (!showProgram) { clearBand(); return; }
  ltDiv.classList.remove('logo-fullscreen'); // drop fullscreen-logo layout when lyrics resume
  band.show(payload, { animate: true });
}

// The lyric band never contains a video, so transitions are always safe here — the
// band cross-fades/slides between lyric lines and fades out when an item with no band
// (media/presentation/clear/logo) goes live. Only the slide-update path animates;
// the content-mode toggle below snaps (it's a mode change, not a slide change).
const stageEl = ltDiv;

// A malformed payload must never throw out of an IPC handler (it would leave the band
// half-rendered on air): fall back to a clean, blank band.
function safeRender(payload) {
  try { renderProgram(payload); }
  catch (err) { console.error('[lowerthird] render failed', err); try { clearBand(); } catch {} }
}

window.cueOutput.onSlideUpdate((payload) => {
  lastPayload = payload;
  if (window.CueTransitions) window.CueTransitions.run(stageEl, payload && payload.transition, () => safeRender(payload));
  else safeRender(payload);
});

// Live content-mode toggle — switch the lyric band on/off without a window reload.
if (window.cueOutput.onContentMode) {
  window.cueOutput.onContentMode((m) => {
    showProgram = !m || m.program !== 0;
    safeRender(lastPayload);
  });
}

// The broadcast-graphics overlay (name/title bug, ticker, custom HTML) is rendered
// by the shared graphics-overlay.js, included after this script — it injects its own
// DOM/styles and handles graphic:update. The lyric band above is untouched by it.
