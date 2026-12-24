// ── Stage display ─────────────────────────────────────────────────────────────
// The one place the stage display is drawn. The real window (stage.js), the operator monitor and the
// Stage layout editor (renderer/components/StageFrame.jsx) all call CueStage.mount(), so they can't
// disagree. A plain script: output windows load it with <script>, the operator imports it for its effect.
//
// Everything is laid out on a 1920x1080 frame which is then scaled to fit, so a size means the same on
// every display and lines break in the same places. The scale is a transform, not zoom: zoom lays the
// text out again at the smaller size, where rounding can move a line break. It lives in a shadow root,
// so the operator's own styles can't reach it.
//
// Clocks and timers tick here against Date.now(), never per second over IPC. Media uses cue-media://
// and is always muted.
(function () {
const W = 1920, H = 1080;
const CSS = `
:host { all: initial; display: block; position: relative; overflow: hidden; background: #0c0e12; }
* { margin: 0; padding: 0; box-sizing: border-box; }
#frame {
  position: absolute; left: 50%; top: 50%; width: 1920px; height: 1080px; transform-origin: 0 0;
  background: #0c0e12; overflow: hidden; color: #e2e2e8;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
/* ── Element base ──────────────────────────────────────────────────────────────
   Every layout element is absolutely positioned in % of the 1920×1080 frame. */
.stage-el {
  position: absolute;
  min-width: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

/* A bar-style block (clock / timer / elapsed / video countdown): a small label over a
   big tabular value, centred in its box on the dark chrome panel. */
.stage-el.el-bar {
  background: #1a1c20;
  border: 1px solid rgba(255,255,255,0.07);
  align-items: center;
  justify-content: center;
  padding: 1% 2%;
  gap: 5.4px;
}

.el-label {
  font-size: 11.9px;
  font-weight: 500;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #424754;
  white-space: nowrap;
  flex-shrink: 0;
}

.el-value {
  font-size: 48.6px;
  font-weight: 700;
  line-height: 1;
  color: #e2e2e8;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
  letter-spacing: -0.01em;
  flex-shrink: 0;
  white-space: nowrap;
}

/* Clock — blue */
.el-clock .el-value { color: #adc6ff; }

/* Timer colour states */
.timer-idle    { color: #2a2e38; }
.timer-running { color: #ffb3ad; }
.timer-paused  { color: #c2c6d6; }
/* Counting past zero: steady, hotter red — deliberately NOT blinking, so the
   moving overrun digits stay legible from the stage. */
.timer-overrun { color: #ff5449; }
.timer-expired { color: #ffb3ad; animation: blink 0.8s step-end infinite; }
@keyframes blink { 0%,100%{opacity:1} 50%{opacity:0.15} }

/* Progress bar under the timer */
.progress-track {
  width: 65%;
  height: 4.3px;
  min-height: 2px;
  margin-top: 6.5px;
  background: rgba(255,255,255,0.07);
  border-radius: 99px;
  overflow: hidden;
  flex-shrink: 0;
}
.progress-bar {
  height: 100%;
  width: 100%;
  background: #a40217;
  border-radius: 99px;
  transition: width 0.9s linear, background 0.3s;
}

/* Elapsed timer — green-ish while it counts */
.el-elapsed .el-value { color: #c2c6d6; }

/* Video countdown states */
.counter-idle    { color: #2a2e38; }
.counter-active  { color: #4ae176; }
.counter-warning { color: #ffb3ad; animation: blink 1s step-end infinite; }
.counter-ended   { color: #424754; }

/* ── Current slide ─────────────────────────────────────────────────────────── */
.el-current {
  background: #0c0e12;
  align-items: center;
  justify-content: center;
  padding: 2% 4%;
  text-align: center;
}
.el-current .media-wrap {
  display: none;
  position: absolute;
  inset: 0;
  background: #000;
  overflow: hidden;
}
.el-current .media-wrap.active {
  display: flex;
  align-items: center;
  justify-content: center;
}
.el-current .media-wrap video {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
/* Scripture reference overlay (top, accent blue) */
.el-current .current-ref {
  display: none;
  position: absolute;
  top: 0; left: 0; right: 0;
  padding: 1.5% 6% 0;
  text-align: center;
  font-size: 34px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: #adc6ff;
  z-index: 3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.el-current .current-ref.active { display: block; }
/* font-size set dynamically by the auto-fit binary search */
.el-current .current-text {
  font-weight: 700;
  line-height: 1.15;
  color: #ffffff;
  white-space: pre-wrap;
  word-break: break-word;
  width: 100%;
  overflow: hidden;
}

/* ── Next slide ────────────────────────────────────────────────────────────── */
.el-next {
  background: #0c0e12;
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: 1.5%;
  padding: 1.2% 4%;
}
.el-next .next-caption {
  flex-shrink: 0;
  font-size: 11.9px;
  font-weight: 500;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #4d8eff;
  white-space: nowrap;
}
.el-next .next-text {
  flex: 1;
  min-width: 0;
  font-size: 25.9px;
  font-weight: 400;
  line-height: 1.3;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: hidden;
}

/* ── Static text label ─────────────────────────────────────────────────────── */
.el-static {
  align-items: center;
  justify-content: center;
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.2;
  font-weight: 600;
}

/* ── Message bar ───────────────────────────────────────────────────────────── */
.el-message {
  background: #1a1c20;
  border: 1px solid rgba(255,255,255,0.07);
  justify-content: center;
  padding: 0 2%;
}
.el-message .msg-empty {
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(140,144,159,0.25);
}
.el-message .msg-empty::before { content: 'NO MESSAGES'; }
.el-message .msg-alert {
  display: flex;
  align-items: center;
  gap: 12px; /* px, not %: a % isn't counted when the box shrinks to its words, which then wrap */
  background: rgba(164,2,23,0.3);
  border: 1px solid rgba(255,179,173,0.25);
  border-radius: 5.4px;
  padding: 8px 20px;
  width: 100%;
  overflow: hidden;
}
.el-message .msg-alert-icon {
  flex-shrink: 0;
  font-size: 23.8px;
  color: #ffb3ad;
  line-height: 1;
}
.el-message .msg-alert-text {
  font-size: 28.1px;
  font-weight: 700;
  color: #ffb3ad;
  letter-spacing: 0.04em;
  line-height: 1.25;
  text-transform: uppercase;
  white-space: pre-wrap;
  word-break: break-word;
  overflow: hidden;
}
`;

// Wrap a repeating timer callback so a throw can't repeat noisily forever: logs the
// first failure only, and the interval keeps running (it recovers once state is sane).
function safeTick(name, fn) {
  let logged = false;
  return () => { try { fn(); } catch (e) { if (!logged) { logged = true; console.error('[cue-output] stage ' + name + ' tick failed:', e); } } };
}

function pathToUrl(p) {
  if (!p) return null;
  const normalized = String(p).replace(/\\/g, '/');
  const pathPart = normalized.startsWith('/') ? normalized : '/' + normalized;
  return 'cue-media://localhost' + pathPart.split('/').map(encodeURIComponent).join('/');
}
function esc(str) {
  return String(str ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function fmtTime(sec) {
  sec = Math.round(sec);
  const neg = sec < 0;
  sec = Math.abs(sec);
  return `${neg ? '-' : ''}${String(Math.floor(sec / 60)).padStart(2,'0')}:${String(sec % 60).padStart(2,'0')}`;
}
const alignItems = (a) => (a === 'left' ? 'flex-start' : a === 'right' ? 'flex-end' : 'center');

// Type → CSS class. Explicit map (NOT a kebab-case of the type) so compound types resolve
// to the stylesheet's short names — e.g. nextText → `el-next` (whose `flex-direction:row`
// makes alignment horizontal). A generic kebab transform produced `el-next-text`, which
// matched no rule, so the box fell back to the base column and alignment ran vertically.
const TYPE_CLASS = {
  currentText: 'el-current', nextText: 'el-next', clock: 'el-clock', timer: 'el-timer',
  elapsedTimer: 'el-elapsed', videoCountdown: 'el-video', message: 'el-message', staticText: 'el-static',
};

function fmtClock(spec) {
  const now = new Date();
  const h = now.getHours();
  const m = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  if (spec.hour12 !== false) {
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = String(h % 12 || 12).padStart(2, '0');
    return spec.showSeconds !== false ? `${h12}:${m}:${s} ${ampm}` : `${h12}:${m} ${ampm}`;
  }
  const h24 = String(h).padStart(2, '0');
  return spec.showSeconds !== false ? `${h24}:${m}:${s}` : `${h24}:${m}`;
}

// host: the element to draw in, sized by its owner. synced: false for a preview, whose video just loops
// instead of following the live transport.
function mount(host, { synced = true } = {}) {
  const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  shadow.adoptedStyleSheets = [sheet];
  shadow.innerHTML = '<div id="frame"></div>';
  const frame = shadow.firstChild;
  const scale = () => {
    const k = Math.min(host.clientWidth / W, host.clientHeight / H) || 1;
    frame.style.transform = `scale(${k}) translate(-50%, -50%)`;
  };
  const sizer = new ResizeObserver(() => { scale(); fitAllText(); }); // nothing can be measured while hidden
  sizer.observe(host);
  scale();

  // ── Live state ──────────────────────────────────────────────────────────────
  let lastContent   = { text: '', nextText: '', ref: '' };
  let statusMode    = 'idle'; // 'live' | 'cleared' | 'logo' | 'idle'
  let stageTransport = null;
  const timer = { totalSeconds: 0, remainingSeconds: 0, running: false, startedAt: null, remainingAtStart: 0 };
  let vcd = { active: false, loop: false, duration: 0 };
  let stageVideoEl = null, stagePlayer = null, stageVideoNodeId = null;
  let immediateMessage = '', scheduledMessages = [], shownMessage = null;
  let stageMedia = null; // the live video, put back after a layout change

  // id -> { spec, box, refs }, and type -> [node, ...]. Rebuilt on every layout.
  let nodes = { byId: new Map(), byType: {} };
  function nodesOf(type) { return nodes.byType[type] || []; }

  function buildLayout(elements) {
    // Tear down any live stage video before discarding its node.
    clearStageVideo();
    frame.innerHTML = '';
    nodes = { byId: new Map(), byType: {} };

    (Array.isArray(elements) ? elements : []).forEach((spec, i) => {
      // One malformed element must not abort the layout or leave a half-built node whose
      // missing refs would throw on every clock/timer tick: skip it entirely.
      if (!spec || typeof spec !== 'object') return;
      const box = document.createElement('div');
      try {
        box.className = 'stage-el ' + (TYPE_CLASS[spec.type] || '');
        box.style.left   = spec.x + '%';
        box.style.top    = spec.y + '%';
        box.style.width  = spec.w + '%';
        box.style.height = spec.h + '%';
        box.style.zIndex = String(i + 1);
        const node = { spec, box, refs: {} };
        (BUILDERS[spec.type] || (() => {}))(node);
        frame.appendChild(box);
        nodes.byId.set(spec.id, node);
        (nodes.byType[spec.type] = nodes.byType[spec.type] || []).push(node);
      } catch (e) {
        console.error('[cue-output] stage element skipped:', spec && spec.type, e);
        try { box.remove(); } catch {}
      }
    });

    // Re-apply all live state to the freshly-built nodes.
    applyMutedClass();
    renderContent();
    renderTimers();
    renderCounter();
    shownMessage = null;
    applyMessage();
    tickClock();
    if (stageMedia) showStageVideo(stageMedia.path, stageMedia.loop, stageTransport);
  }

  // ── Per-type DOM builders ─────────────────────────────────────────────────────
  function barBlock(node, valueClass) {
    const { spec, box } = node;
    box.classList.add('el-bar');
    box.style.alignItems = alignItems(spec.align); // honor horizontal alignment
    if (spec.label) {
      const lbl = document.createElement('div');
      lbl.className = 'el-label';
      lbl.textContent = spec.label;
      box.appendChild(lbl);
    }
    const val = document.createElement('div');
    val.className = 'el-value ' + (valueClass || '');
    box.appendChild(val);
    node.refs.value = val;
    return val;
  }

  const BUILDERS = {
    clock(node)          { node.refs.value = barBlock(node, ''); },
    videoCountdown(node) { node.refs.value = barBlock(node, 'counter-idle'); },
    elapsedTimer(node)   { node.refs.value = barBlock(node, ''); },
    timer(node) {
      barBlock(node, 'timer-idle');
      if (node.spec.showBar !== false) {
        const track = document.createElement('div');
        track.className = 'progress-track';
        const bar = document.createElement('div');
        bar.className = 'progress-bar';
        track.appendChild(bar);
        node.box.appendChild(track);
        node.refs.bar = bar;
      }
    },
    currentText(node) {
      const { spec, box } = node;
      const media = document.createElement('div');
      media.className = 'media-wrap';
      const ref = document.createElement('div');
      ref.className = 'current-ref';
      const text = document.createElement('div');
      text.className = 'current-text';
      text.style.color = spec.color || '#ffffff';
      text.style.textAlign = spec.align || 'center';
      box.appendChild(media);
      box.appendChild(ref);
      box.appendChild(text);
      node.refs = { media, ref, text };
    },
    nextText(node) {
      const { spec, box } = node;
      if (spec.label) {
        const cap = document.createElement('span');
        cap.className = 'next-caption';
        cap.textContent = spec.label;
        box.appendChild(cap);
      }
      const text = document.createElement('span');
      text.className = 'next-text';
      text.style.color = spec.color || 'rgba(255,255,255,0.4)';
      text.style.textAlign = spec.align || 'center';
      box.appendChild(text);
      node.refs.text = text;
    },
    staticText(node) {
      const { spec, box } = node;
      box.style.color = spec.color || '#e2e2e8';
      box.style.textAlign = spec.align || 'center';
      box.style.alignItems = alignItems(spec.align);
      const span = document.createElement('span');
      span.textContent = spec.text || '';
      box.appendChild(span);
      node.refs.text = span;
    },
    message(node) {
      node.box.style.alignItems = alignItems(node.spec.align);
      const inner = document.createElement('div');
      inner.className = 'msg-empty';
      node.box.appendChild(inner);
      node.refs.inner = inner;
    },
  };

  // ── Fitting ───────────────────────────────────────────────────────────────────
  // Auto: the largest size at which the words fit their box. Fixed: the px that was asked for. Runs when
  // the words, the layout or the fonts change, never because the display is a different size.
  let fitRaf = null;
  const FITTABLE = ['currentText', 'nextText', 'clock', 'timer', 'elapsedTimer', 'videoCountdown', 'staticText'];
  function fitAllText() {
    cancelAnimationFrame(fitRaf);
    fitRaf = requestAnimationFrame(() => {
      for (const type of FITTABLE) for (const node of nodesOf(type)) { try { fitNode(node); } catch (e) { console.error('[cue-output] stage fit failed:', e); } }
    });
  }
  function fitNode({ spec, box, refs }) {
    const textEl = refs.text || refs.value;
    if (!textEl) return;
    if (spec.fit === 'fixed') { textEl.style.fontSize = spec.fontPx + 'px'; return; }

    const cs = getComputedStyle(box);
    let availH = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (spec.type === 'currentText') {
      availH -= 4;
      if (refs.ref.classList.contains('active')) availH -= refs.ref.offsetHeight + 8;
    }
    const lbl = refs.value && box.querySelector('.el-label');
    if (lbl) availH -= lbl.offsetHeight + 4;
    const track = refs.value && box.querySelector('.progress-track');
    if (track) availH -= track.offsetHeight + 6;
    if (availH <= 10) return;

    // Clocks and timers stay on one line, so their width counts too.
    const availW = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const fits = () => textEl.scrollHeight <= availH && (!refs.value || textEl.scrollWidth <= availW);
    let lo = 8, hi = Math.min(availH * 0.88, box.clientWidth * (spec.type === 'currentText' ? 0.6 : 0.85), 400);
    textEl.style.fontSize = hi + 'px';
    if (fits()) return;
    while (hi - lo > 1) {
      const mid = (lo + hi) / 2;
      textEl.style.fontSize = mid + 'px';
      if (fits()) lo = mid; else hi = mid;
    }
    textEl.style.fontSize = lo + 'px';
  }
  // A clock or timer's digits. A longer value ("-00:15", "100:00") may need a smaller size.
  function setValue(node, text) {
    const el = node.refs.value;
    if (el.textContent === text) return;
    const longer = el.textContent.length !== text.length;
    el.textContent = text;
    if (longer) fitAllText();
  }

  function tickClock() { for (const node of nodesOf('clock')) setValue(node, fmtClock(node.spec)); }

  // ── Presenter timer (countdown) + elapsed (count-up) ──────────────────────────
  // Remaining is allowed to go negative once time is up — the timer keeps counting
  // into overrun (e.g. "-00:15") rather than freezing at 00:00, so a presenter can
  // see exactly how far over they are.
  function currentRemaining() {
    return (timer.running && timer.startedAt)
      ? timer.remainingAtStart - (Date.now() - timer.startedAt) / 1000
      : timer.remainingSeconds;
  }
  function renderTimers() {
    const remaining = currentRemaining();
    // Countdown timers
    for (const node of nodesOf('timer')) {
      setValue(node, fmtTime(remaining));
      // Overrun (still running, past zero) is a STEADY red, not the blinking
      // 'timer-expired'. A blink reads as "stopped / alarm" and makes the moving
      // digits hard to read — the blink is reserved for a timer that has actually
      // come to rest at or past zero.
      const cls = timer.running && remaining > 0      ? 'timer-running'
                : timer.running && remaining <= 0     ? 'timer-overrun'
                : timer.totalSeconds > 0 && remaining <= 0 ? 'timer-expired'
                : timer.totalSeconds === 0              ? 'timer-idle'
                :                                         'timer-paused';
      node.refs.value.className = 'el-value ' + cls;
      if (node.refs.bar) {
        const pct = timer.totalSeconds > 0 ? Math.max(0, (remaining / timer.totalSeconds) * 100) : 0;
        node.refs.bar.style.width = pct + '%';
        node.refs.bar.style.background = (timer.running || (timer.totalSeconds > 0 && remaining <= 0)) ? '#a40217' : '#2a2e38';
      }
    }
    // Elapsed = total − remaining (0 until a timer is set)
    const elapsed = timer.totalSeconds > 0 ? Math.max(0, timer.totalSeconds - remaining) : 0;
    for (const node of nodesOf('elapsedTimer')) {
      setValue(node, fmtTime(elapsed));
      node.refs.value.className = 'el-value' + (timer.running ? ' timer-running' : '');
    }
  }
  let timerTick = null;
  function startLocalCountdown() {
    stopLocalCountdown();
    // Keep ticking past zero into negative (overrun) — never auto-stop here. The
    // timer only stops on an explicit pause/reset command from the operator.
    timerTick = setInterval(safeTick('timer', renderTimers), 200);
  }
  function stopLocalCountdown() { if (timerTick) { clearInterval(timerTick); timerTick = null; } }
  function applyTimerCmd(cmd) {
    if (!cmd || typeof cmd !== 'object') return;
    stopLocalCountdown();
    if ('totalSeconds' in cmd) timer.totalSeconds = cmd.totalSeconds;
    if ('remainingSeconds' in cmd) { timer.remainingSeconds = cmd.remainingSeconds; timer.remainingAtStart = cmd.remainingSeconds; }
    timer.running   = cmd.running ?? false;
    timer.startedAt = cmd.startedAt ?? null;
    if (timer.running && timer.startedAt) startLocalCountdown();
    renderTimers();
  }

  // ── Video countdown ───────────────────────────────────────────────────────────
  function computeRemaining() {
    if (!vcd.active || !stageTransport || !stageTransport.active) return null;
    const dur = vcd.duration;
    if (!isFinite(dur) || dur <= 0) return null;
    const now = Date.now();
    const ref = (stageTransport.pausedAt != null) ? stageTransport.pausedAt : now;
    let pos = (ref - stageTransport.startAt) / 1000 * (stageTransport.rate || 1);
    if (pos < 0) pos = 0;
    const within = vcd.loop ? pos % dur : Math.min(pos, dur);
    return Math.max(0, dur - within);
  }
  function renderCounter() {
    const remaining = computeRemaining();
    for (const node of nodesOf('videoCountdown')) {
      if (remaining == null) { setValue(node, '--:--'); node.refs.value.className = 'el-value counter-idle'; continue; }
      setValue(node, fmtTime(remaining));
      const cls = (!vcd.loop && remaining <= 0) ? 'counter-ended' : (remaining <= 15) ? 'counter-warning' : 'counter-active';
      node.refs.value.className = 'el-value ' + cls;
    }
  }
  let vcdTick = null;
  function startCounter(duration, loop) {
    stopCounter();
    if (!isFinite(duration) || duration <= 0) return;
    vcd = { active: true, loop: !!loop, duration };
    vcdTick = setInterval(safeTick('counter', renderCounter), 250);
    renderCounter();
  }
  function stopCounter() {
    if (vcdTick) { clearInterval(vcdTick); vcdTick = null; }
    vcd = { active: false, loop: false, duration: 0 };
    renderCounter();
  }

  // ── Video (muted, in the first current-slide box) ─────────────────────────────
  function clearStageVideo() {
    if (stagePlayer) { stagePlayer.destroy(); stagePlayer = null; }
    if (stageVideoEl) { try { stageVideoEl.pause(); stageVideoEl.src = ''; } catch {} stageVideoEl = null; }
    if (stageVideoNodeId) {
      const node = nodes.byId.get(stageVideoNodeId);
      if (node && node.refs.media) { node.refs.media.innerHTML = ''; node.refs.media.classList.remove('active'); }
      stageVideoNodeId = null;
    }
  }
  function showStageVideo(mediaPath, loop, transport) {
    clearStageVideo();
    const node = nodesOf('currentText')[0];
    if (!node) return;
    if (!mediaPath) return;
    const url = pathToUrl(mediaPath) + (window.CUE_MEDIA_BASE ? '' : '?fit=1920x1080'); // a small box: the full HD copy will do
    const v = document.createElement('video');
    v.src = url;
    v.setAttribute('playsinline', '');
    v.preload = 'auto';
    node.refs.media.innerHTML = '';
    node.refs.media.appendChild(v);
    node.refs.media.classList.add('active');
    stageVideoEl = v;
    stageVideoNodeId = node.spec.id;
    v.addEventListener('loadedmetadata', () => startCounter(v.duration, loop), { once: true });
    // Missing/undecodable preview file: drop the element (no broken/black box) and log.
    v.addEventListener('error', () => {
      if (!v.getAttribute('src')) return; // clearStageVideo's `src = ''` teardown
      if (v.error && v.error.code === 1) return;
      console.error('[cue-output] stage video failed to load:', v.getAttribute('src'));
      try { window.cueOutput?.reportProblem?.({ kind: 'stage-video', path: String(v.getAttribute('src')).slice(0, 500) }); } catch {}
      if (stageVideoEl === v) { clearStageVideo(); stopCounter(); }
    });
    if (synced) stagePlayer = window.CueMediaPlayer.attach(v, { loop: !!loop, baseMuted: true, transport });
    else { v.muted = true; v.loop = true; v.autoplay = true; }
  }

  // ── Current and next slide ────────────────────────────────────────────────────
  function renderContent() {
    for (const node of nodesOf('currentText')) {
      const { text, ref } = node.refs;
      if (text) text.innerHTML = esc(lastContent.text).replace(/\n/g, '<br>');
      if (ref) {
        if (lastContent.ref && node.spec.showRef !== false) { ref.textContent = lastContent.ref; ref.classList.add('active'); }
        else { ref.textContent = ''; ref.classList.remove('active'); }
      }
    }
    for (const node of nodesOf('nextText')) {
      node.refs.text.innerHTML = lastContent.nextText
        ? esc(lastContent.nextText).replace(/\n/g, '<br>')
        : '<span style="opacity:0.3;font-style:italic">—</span>';
    }
    fitAllText();
  }
  function applyMutedClass() {
    frame.classList.toggle('muted', statusMode === 'cleared' || statusMode === 'logo');
  }

  // ── Message bar ───────────────────────────────────────────────────────────────
  // NOTE: mirrors resolveActive() in src/shared/stage-schedule.js — plain DOM, no imports,
  // so the logic is duplicated. Keep in sync. Immediate wins; else the latest-started
  // active scheduled window wins (ties broken by id = scheduled later).
  function resolveMessage() {
    if (immediateMessage && immediateMessage.trim()) return immediateMessage;
    const now = Date.now();
    let best = null;
    for (const m of scheduledMessages) {
      if (now < m.showAt) continue;
      if (m.clearAt != null && now >= m.clearAt) continue;
      if (!best || m.showAt > best.showAt || (m.showAt === best.showAt && m.id > best.id)) best = m;
    }
    return best ? best.text : '';
  }
  function renderMessage(text) {
    if (text === shownMessage) return;
    shownMessage = text;
    for (const node of nodesOf('message')) {
      const inner = node.refs.inner;
      if (text && text.trim()) {
        inner.className = '';
        const fs = node.spec.fontPx ? ` style="font-size:${node.spec.fontPx}px"` : '';
        inner.innerHTML = `<div class="msg-alert"><span class="msg-alert-icon">&#9888;</span><span class="msg-alert-text"${fs}>${esc(text)}</span></div>`;
      } else {
        inner.className = 'msg-empty';
        inner.innerHTML = '';
      }
    }
  }
  function applyMessage() {
    renderMessage(resolveMessage());
  }
  function handleSlide(payload) {
    if (!payload || typeof payload !== 'object') return;
    const { type, text, nextText } = payload;
    stageMedia = null;
    const media = payload.media && typeof payload.media === 'object' ? payload.media : null;

    if (type === 'content') {
      stageTransport = media ? (payload.transport || null) : null;
      const ref = (!media && payload.copyrightAlign === 'right') ? (payload.copyright || '') : '';
      if (media && media.type === 'video') {
        stageMedia = { path: media.path, loop: !!media.loop };
        showStageVideo(media.path, !!media.loop, payload.transport);
        lastContent = { text: '', nextText: nextText || '', ref: '' };
      } else {
        clearStageVideo();
        stopCounter();
        if (media) {
          const icon = media.type === 'audio' ? '♪' : '⊞';
          lastContent = { text: icon + ' ' + (payload.title || String(media.path || '').split(/[\\/]/).pop()), nextText: nextText || '', ref: '' };
        } else {
          lastContent = { text: text || '', nextText: nextText || '', ref };
        }
      }
      statusMode = 'live';
      renderContent();
      applyMutedClass();
      return;
    }

    if (type === 'logo') {
      stageTransport = null; clearStageVideo(); stopCounter();
      statusMode = 'logo'; renderContent(); applyMutedClass();
      return;
    }

    // clear
    stageTransport = null; clearStageVideo(); stopCounter();
    const isIdle = !lastContent.text && !lastContent.nextText;
    statusMode = isIdle ? 'idle' : 'cleared';
    renderContent(); applyMutedClass();
  }

  const every = [setInterval(safeTick('clock', tickClock), 1000), setInterval(safeTick('message', applyMessage), 1000)];
  // Sizes measured before a font arrives are wrong.
  document.fonts.addEventListener('loadingdone', fitAllText);

  return {
    layout(elements) { buildLayout(elements); },
    slide(payload) {
      try { handleSlide(payload); }
      catch (e) {
        // Failed halfway: fall back to a clean idle state rather than leaving half a slide.
        console.error('[cue-output] stage slide update failed:', e);
        stageTransport = null; clearStageVideo(); stopCounter();
        lastContent = { text: '', nextText: '', ref: '' }; statusMode = 'idle';
        renderContent(); applyMutedClass();
      }
    },
    transport(t) { stageTransport = t; if (stagePlayer) stagePlayer._apply(t); renderCounter(); },
    timer: applyTimerCmd,
    message(m) { immediateMessage = (m && m.text) ? String(m.text) : ''; applyMessage(); },
    schedule(m) { const sc = m && m.scheduled; scheduledMessages = Array.isArray(sc) ? sc.filter((x) => x && typeof x === 'object') : []; applyMessage(); },
    destroy() {
      every.forEach(clearInterval); stopLocalCountdown(); stopCounter(); clearStageVideo();
      cancelAnimationFrame(fitRaf); sizer.disconnect();
      document.fonts.removeEventListener('loadingdone', fitAllText);
      shadow.innerHTML = '';
    },
  };
}

window.CueStage = { mount };
})();
