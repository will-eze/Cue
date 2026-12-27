import { BrowserWindow, screen, app, systemPreferences, powerMonitor } from 'electron';
import path from 'path';
import fs from 'fs';
import { getDb } from '../db/schema.js';
import { get as getSetting, set as setSetting } from '../db/settings.js';
import * as ndi from './ndi.js';
import * as ndiInput from './ndi-input.js';
import * as rtmp from '../stream/rtmp.js';
import { ensureBinaries } from '../youtube/bin.js';
import { resolveAnchors, pruneExpired, nextPruneDelay } from '../../shared/stage-schedule.js';
import { normBox, normalizeStageLayout } from '../../shared/stage-layout.js';
import { nextClearMode } from '../../shared/program-mode.js';
import { displayFor } from '../../shared/screen-match.js';
import { troubles } from '../../shared/troubles.js';
import { diskState } from '../disk.js';
import { missedBackup } from '../db/backup.js';

// windows keyed by monitor.id (integer) for screen monitors,
// or 'ndi-{channelId}' (string) for NDI channels.
const windows = new Map();
// Per-NDI-channel paint listeners: channelId → { win, onPaint, timer }
const ndiCaptureLoops = new Map();
// RTMP streaming: a dedicated offscreen window renders the program for the encoder,
// kept OUTSIDE the `windows` map so its lifecycle is independent of output toggling.
let streamWin = null;          // offscreen BrowserWindow compositing the stream program
let streamCapture = null;      // { win, onPaint, timer }
let streaming = false;         // ffmpeg encode is live (Go Live), independent of preview
// Epoch ms the stream first reached 'live' since Go Live (kept across reconnects, cleared
// on stop) — the operator transport bar's "Streaming 1:12:04" chip counts from it.
let streamLiveSince = null;
let streamOffSince = null; // it was live and isn't now: when it went
let streamEncodeConfig = null; // url + bitrates, set at Go Live, consumed on first paint
let streamPreviewRefCount = 0; // Stream tab(s) open → keep the compositor window alive
// NDI channels currently emitting program audio (id set), refreshed on topology
// changes. The program-audio tap runs only while a consumer (NDI audio or stream)
// needs it.
let audioEnabledNdi = new Set();
// Latest downscaled JPEG per NDI channel for multiview thumbnails (1fps cache)
const ndiLastFrames = new Map(); // channelId → Buffer
let mainWindowRef = null;
// Network-control remote: notified on every state change so it can push STATE to
// connected Stream Deck / Companion / phone clients. Set by index.js; decoupled
// so this module never imports the remote server.
let remoteStateCb = null;
// Remote OUTPUT mirror: pushes the canonical program (screen-kind) buses — slide,
// transport, overlay — to the network remote so a phone/laptop can re-render the
// live program in a browser. Decoupled like remoteStateCb (set by index.js).
let remoteProgramCb = null;
// Last screen-kind values, cached so a late-joining viewer gets the current frame.
let mirrorSlide = { type: 'clear', text: null, backgroundPath: null, logoPath: null, copyright: null, sectionLabel: null };
let mirrorTransport = null;
let mirrorOverlay = null;
let lastTransition = { type: 'none' };
let multiviewInterval = null;
let multiviewRefCount = 0;
let multiviewCapturing = false; // in-flight guard so slow capturePage calls don't pile up
let outputsEnabled = true;

// Lower-third font scale — a GLOBAL percentage of the authored (fullscreen) font
// size, applied ONLY to the lower-third output so the L3 band can run a smaller
// relative font than the screen. Lazy-loaded from settings and cached; it rides
// every content payload as `ltFontScale` (a fraction). fullscreen.js ignores the
// field; lowerthird.js multiplies its effective font size by it. Default 100 (=
// same size as the screen, which is the neutral baseline).
let lowerthirdFontScale = null; // percent | null until first read
function getLtFontScalePct() {
  if (lowerthirdFontScale == null) {
    try {
      const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('lowerthird_font_scale');
      lowerthirdFontScale = row ? Number(JSON.parse(row.value)) : 100;
    } catch { lowerthirdFontScale = 100; }
    if (!isFinite(lowerthirdFontScale) || lowerthirdFontScale <= 0) lowerthirdFontScale = 100;
  }
  return lowerthirdFontScale;
}
// Text sizing carried on every content payload. textFit is how full-screen words are sized:
// 'auto' (default: a comfortable size, one for a whole song), 'max' (every slide as big as it goes) or 'shrink' (a line of
// a song never breaks). The channel's Content Size moves auto and shrink, and goes separately on 'content:scale'.
const TEXT_FITS = ['auto', 'max', 'shrink'];
// Content Size used to count in 'fixed' only, a fourth way that is gone. One left over from then would now show.
export function tidyTextFit() {
  if (getSetting('text_fit_ways') === '3') return;
  if (getSetting('text_fit') !== 'fixed') getDb().prepare('UPDATE output_channels SET content_font_scale = 100').run();
  setSetting('text_fit_ways', '3');
}
function textSizing() {
  return { ltFontScale: getLtFontScalePct() / 100, textFit: TEXT_FITS.find((f) => f === getSetting('text_fit')) || 'auto' };
}

// Per-channel content font scale (fill-target multiplier) as a fraction. 100 →
// 1 (neutral fill). Rides the window's ?cfs= query param and the runtime
// 'content:scale' send; fullscreen.js applies it to the auto-fit target.
function contentFontScaleFrac(channel) {
  const n = Number(channel?.content_font_scale);
  return isFinite(n) && n > 0 ? n / 100 : 1;
}

// Stage display state — persisted so newly opened stage windows can be synced.
// `scheduled` holds timed messages as ABSOLUTE epoch-ms anchors ({ showAt, clearAt });
// main resolves the anchors once and the stage template ticks them against Date.now()
// (never per-second updates over the bus — same model as the countdown graphics).
let stageState = {
  timer: { totalSeconds: 0, remainingSeconds: 0, running: false, startedAt: null },
  message: '',
  scheduled: [],
};
let stageScheduleSeq = 1;
let stagePruneTimer = null;

// Broadcast-graphics overlay — an independent bus from the program slide bus.
// nameTitle = { name, title } | null (built-in lower-third bug); ticker = { text, speed }
// | null (bottom crawl); custom = { html } | null (user HTML/CSS rendered in a shadow
// root); countdown = { mode, endsAt|startAt, … } | null (a self-ticking timer/clock —
// the output template runs the per-second tick, this bus only carries the target time).
// Dispatched as graphic:update to lower-third windows only, so a graphic never
// disturbs the fullscreen program. Persisted for newly opened windows.
//
// Each slot holds ONE occupant PER DESTINATION KIND ({ screen, ndi, stream }) so
// different graphics can run In-Room vs Online vs Stream at the same time. A fire
// targeted 'all' fills every kind; a single kind ('screen'/'ndi'/'stream') or an
// ARRAY of kinds (e.g. ['ndi','stream']) fills just those, leaving the others'
// occupants running. The output windows are already tagged by kind, so each receives
// only its kind's occupant — the inner slot-value shape is unchanged, so the output
// templates need no changes.
const OVERLAY_KINDS = ['screen', 'ndi', 'stream'];
const emptySlot = () => ({ screen: null, ndi: null, stream: null });
let overlay = { nameTitle: emptySlot(), ticker: emptySlot(), custom: emptySlot(), countdown: emptySlot() };
// One-shot timer for countdown end-actions (clear / next / loop). Replaced on each
// countdownShow; cleared on countdownHide. Only set when onEnd is not 'hold'/'overflow'
// (those are template-only and need no main-process action).
let cdEndTimer = null;

// The destination kinds a `target` touches: 'all' → every kind; a string → that one;
// an array → exactly those.
const kindsForTarget = (target) => {
  if (!target || target === 'all') return OVERLAY_KINDS;
  return Array.isArray(target) ? target.filter((k) => OVERLAY_KINDS.includes(k)) : [target];
};

// Assign a slot value to the destination(s) named by `target`. value=null clears the
// targeted kind(s). Leaves untargeted kinds untouched.
function setSlot(name, value, target) {
  const slot = overlay[name];
  for (const k of kindsForTarget(target)) slot[k] = value;
}

// ── Auto-dismiss ──────────────────────────────────────────────────────────────
// A name/title, ticker or custom graphic can carry `autoDismissSec` — fire it and it
// hides itself after that many seconds. Main owns the overlay bus, so it owns the hide:
// ONE one-shot setTimeout per (slot, kind), NOT a per-second stream over the bus (cf.
// the countdown guard rail — only the resolved anchor crosses the bus, never ticks).
// The timer verifies the slot still holds the SAME occupant before hiding, so a graphic
// that has since replaced this one (its own fire re-armed/cleared the timer) is never
// dropped out from under the new occupant.
const dismissTimers = new Map(); // `${name}:${kind}` -> timeout handle

function clearDismiss(name, kind) {
  const key = `${name}:${kind}`;
  const h = dismissTimers.get(key);
  if (h) { clearTimeout(h); dismissTimers.delete(key); }
}

// Arm (or re-arm) the dismiss for one slot+kind. sec<=0 just disarms. `expected` is the
// slot value the timer is allowed to hide — identity-checked at fire time.
function armDismiss(name, kind, sec, expected) {
  clearDismiss(name, kind);
  const s = Number(sec);
  if (!Number.isFinite(s) || s <= 0 || !expected) return;
  const key = `${name}:${kind}`;
  dismissTimers.set(key, setTimeout(() => {
    dismissTimers.delete(key);
    if (overlay[name] && overlay[name][kind] === expected) {
      overlay[name][kind] = null;
      broadcastGraphic();
    }
  }, s * 1000));
}

// Stamp a value with a fresh auto-dismiss anchor and arm timers for every kind `target`
// fills (used by graphicShow/tickerShow/customShow). A null/0 sec disarms those kinds.
function applyDismiss(name, value, sec, target) {
  for (const kind of kindsForTarget(target)) armDismiss(name, kind, value ? sec : 0, value);
}

// displayMode drives what every output window shows:
//   'idle'    — nothing was ever GO'd; outputs show black
//   'content' — slide text + background showing
//   'cleared' — text hidden, background stays (clear is a toggle)
//   'logo'    — logo asset showing; preLogoMode remembers what to restore
let state = {
  livePayload: null,       // last GO'd payload; preserved through clear/logo toggles
  displayMode: 'idle',
  preLogoMode: null,       // mode to restore when logo is toggled off
};

// Foreground-media transport. Machine-clock based so every output window and the
// operator renderer derive the SAME playhead (no skew, no clock-master election).
//   position(now) = ((pausedAt ?? now) - startAt) / 1000 * rate   (mod duration if loop)
let transport = {
  active: false,   // a foreground media item is loaded
  startAt: 0,      // Date.now() baseline for position 0
  pausedAt: null,  // Date.now() when paused, else null
  loop: false,
  muted: false,    // program (audience) audio mute — layered on top of per-window base mute
  rate: 1,         // operator playback speed; baseline rate the convergence nudges around
};

function getOutputPreloadPath() {
  return path.join(__dirname, 'output-preload.js');
}

function getTemplatePath(template) {
  return path.join(app.getAppPath(), 'src', 'output', `${template}.html`);
}

// macOS Sequoia drops fullscreen:true (and a one-shot setFullScreen) when a window is
// created while ANOTHER output window on the same display is still animating out of its
// fullscreen Space — the new window then opens as a floating frameless panel with the
// dock/menubar showing. Because it never entered fullscreen, `leave-full-screen` never
// fires, so a single assertion can't self-heal. Retry until isFullScreen() sticks (the
// outgoing Space animation can take up to ~1s), then stop. This is the reliable form of
// the "assert setFullScreen after the window is shown" rule — keep it on every create.
function enforceFullScreen(win, tries = 8) {
  // A window being closed must NOT be dragged back to fullscreen (macOS exits
  // fullscreen as part of close()).
  if (!win || win.isDestroyed() || win._cueClosing || win.isFullScreen()) return;
  win.setFullScreen(true);
  if (tries > 0) setTimeout(() => enforceFullScreen(win, tries - 1), 200);
}

// The ONE way an output window is closed. Marks it closing first so the
// `leave-full-screen` re-assert / enforceFullScreen timer / crash recovery all stand
// down. A window whose renderer crashed is destroyed outright (close() waits on a
// dead renderer).
function closeOutputWindow(win) {
  if (!win || win.isDestroyed()) return;
  win._cueClosing = true;
  try {
    if (win._cueCrashed) win.destroy();
    else win.close();
  } catch {}
}

// Per-window send that can never throw into a broadcast loop: one destroyed window,
// crashed renderer, or non-cloneable payload must not abort delivery to the others.
// Failures are logged at most once per channel per 10 s.
const sendErrLogAt = new Map();
function safeSend(win, channel, ...args) {
  try {
    if (!win || win.isDestroyed() || win._cueCrashed) return false;
    const wc = win.webContents;
    if (!wc || wc.isDestroyed()) return false;
    wc.send(channel, ...args);
    return true;
  } catch (err) {
    const now = Date.now();
    if (now - (sendErrLogAt.get(channel) || 0) > 10000) {
      sendErrLogAt.set(channel, now);
      console.warn(`[Output] send '${channel}' failed:`, err && err.message ? err.message : err);
    }
    return false;
  }
}

// ── Crash / hang recovery ─────────────────────────────────────────────────────
// Output windows have no UI of their own: if one's renderer dies mid-service the
// screen stays black. attachRecovery rebuilds that ONE window in place (the new
// window's did-finish-load re-dispatches the current state). Backoff: at most
// MAX_REBUILDS per window key per RECOVERY_WINDOW_MS, then we stop and tell the
// operator instead of looping.
const MAX_REBUILDS = 3;
const RECOVERY_WINDOW_MS = 60000;
const UNRESPONSIVE_GRACE_MS = 5000;
const rebuildHistory = new Map(); // key → [timestamps]

function emitWindowRecovered(info) {
  notifyMainWindow('output:window-recovered', info);
}

// Output template → operator: a media file failed to load. `up`: the screen still shows it, from what it had already read.
const PROBLEM_KINDS = new Set(['background', 'logo', 'slide-media', 'graphic-media']);
const lostFiles = new Map(); // path → { on: names of the outputs no longer showing it, was: the file as it was then }
const fileNow = async (p) => { try { const s = await fs.promises.stat(p); return `${s.size} ${s.mtimeMs}`; } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'gone' : null; } };
export async function handleOutputProblem(senderWc, msg) {
  try {
    if (!msg || typeof msg !== 'object' || !PROBLEM_KINDS.has(msg.kind)) return;
    if (typeof msg.path !== 'string' || msg.path.length > 500) return;
    let key = null;
    for (const [k, w] of windows) { if (w && !w.isDestroyed() && w.webContents === senderWc) { key = k; break; } }
    if (key == null) return;
    const db = getDb();
    let channel;
    if (typeof key === 'string' && key.startsWith('ndi-')) {
      channel = db.prepare('SELECT name FROM output_channels WHERE id = ?').get(key.slice(4));
    } else {
      channel = db.prepare('SELECT c.name FROM channel_monitors m JOIN output_channels c ON c.id = m.channel_id WHERE m.id = ?').get(key);
    }
    const channelName = (channel && channel.name) || 'Output';
    if (msg.up) { troublesSoon(); return; }
    const file = decodeURIComponent(msg.path.split('?')[0]).split(/[\\/]/).pop();
    const live = [...liveFiles().keys()].find((p) => p.split(/[\\/]/).pop() === file);
    if (!live) return; // it isn't up any more
    const was = await fileNow(live), lost = lostFiles.get(live) || { on: new Set() };
    lost.was = was; lost.on.add(channelName); lostFiles.set(live, lost);
    troublesSoon();
  } catch {}
}

// ── What is wrong right now ───────────────────────────────────────────────────
// The operator sees one notice for each, until it is put right (shared/troubles.js has the words, App.jsx shows them).
// Looked at every few seconds and after every change. It only tells: nothing here changes what is on a screen.
let troublesNow = [], troublesTimer = null, troublesTurn = 0, lowSaid = 'no', placedByPosition = [];
export const getTroubles = () => troublesNow;
function troublesSoon() { if (!troublesTimer) troublesTimer = setTimeout(() => { troublesTimer = null; checkTroubles(); }, 150); }

// Every file on a screen now, and what it is there for.
function liveFiles() {
  const out = new Map(), add = (p, kind) => { if (p && !out.has(p)) out.set(p, kind); }, p = state.livePayload;
  if (state.displayMode === 'logo') add(resolveLogo({}).path, 'logo');
  else if (p && state.displayMode !== 'idle') {
    if (state.displayMode === 'content') { add(p.media?.path, 'clip'); for (const e of p.elements || []) if (e.type === 'image') add(e.path, 'slide'); }
    add(p.backgroundPath, 'background');
  }
  for (const slot of Object.values(overlay)) for (const kind of OVERLAY_KINDS) { add(slot[kind]?.bgPath, 'graphic'); if (kind === 'screen' && slot[kind]?.mode) add(slot[kind].audioPath, 'music'); }
  return out;
}

async function checkTroubles() {
  const turn = ++troublesTurn;
  try {
    const live = liveFiles(), files = [];
    for (const p of lostFiles.keys()) if (!live.has(p)) lostFiles.delete(p);
    for (const [p, kind] of live) {
      const now = await fileNow(p), lost = lostFiles.get(p);
      if (lost && now && lost.was !== now) lostFiles.delete(p); // put back: the next GO shows it
      const lostOn = [...lostFiles.get(p)?.on || []].sort();
      if (now === 'gone' || lostOn.length) files.push({ path: p, kind, missing: now === 'gone', lostOn, name: getDb().prepare('SELECT filename FROM media_assets WHERE path = ?').get(p)?.filename || path.basename(p) });
    }
    if (turn !== troublesTurn) return; // a newer look is on its way

    const screens = [];
    let sound = null;
    if (outputsEnabled) {
      const all = getDb().prepare(`SELECT m.*, c.name, c.template FROM channel_monitors m JOIN output_channels c ON c.id = m.channel_id
        WHERE c.active = 1 AND m.active = 1 AND c.type != 'ndi' AND m.display_bounds IS NOT NULL ORDER BY c.id, m.id`).all();
      const name = (m) => (m.label && all.filter((x) => x.channel_id === m.channel_id).length > 1 ? `${m.name} (${m.label})` : m.name || 'Output');
      for (const m of all) { const w = windows.get(m.id), there = w && !w.isDestroyed(); if (there ? w._cueGaveUp : !findDisplayForMonitor(m)) screens.push({ id: m.id, name: name(m), stopped: !!there }); }
      const first = all.find((m) => m.template === 'fullscreen'), plays = audibleMonitor();
      if (first && plays?.id !== first.id) { const m = all.find((x) => x.id === plays?.id); sound = { from: first.id, to: m ? name(m) : null }; }
    }
    if (!screens.length) placedByPosition = [];

    let disk = diskState(app.getPath('userData'));
    if (disk === 'low') { if (lowSaid === 'no' && state.displayMode !== 'content') lowSaid = 'up'; if (lowSaid !== 'up') disk = null; } // once per opening, and not started during a live item
    else if (disk || lowSaid === 'up') lowSaid = 'done'; // told already, or told worse

    const next = troubles({ screens, sound, check: placedByPosition, files, disk, backup: missedBackup() });
    if (JSON.stringify(next) === JSON.stringify(troublesNow)) return;
    troublesNow = next;
    for (const t of next) console.warn('[Cue] told the operator:', t.message);
    notifyMainWindow('output:troubles', next);
  } catch (err) { console.error('[Output] looking for troubles failed:', err); }
}

function attachRecovery(win, { key, kind, channelId = null, channelName = '', rebuild, onGiveUp }) {
  const info = (reason, gaveUp) => ({ channelId, channelName, kind, reason, gaveUp });
  let hangTimer = null;
  const clearHang = () => { if (hangTimer) { clearTimeout(hangTimer); hangTimer = null; } };

  const recover = (reason) => {
    if (win._cueClosing) return;
    if (win._cueRecovering) return;       // gone + did-fail-load + hang can overlap
    win._cueRecovering = true;
    win._cueCrashed = true;               // unhealthy from here on (getState, safeSend)
    clearHang();

    const now = Date.now();
    const hist = (rebuildHistory.get(key) || []).filter((t) => now - t < RECOVERY_WINDOW_MS);
    if (hist.length >= MAX_REBUILDS) {
      rebuildHistory.set(key, hist);
      console.error(`[Output] ${kind} window '${key}' failed (${reason}) — ${MAX_REBUILDS} rebuilds in ${RECOVERY_WINDOW_MS / 1000}s, giving up`);
      win._cueGaveUp = true; // a screen that stays dark is told by checkTroubles
      if (kind !== 'screen') emitWindowRecovered(info(reason, true));
      outputsChanged();
      if (onGiveUp) { try { onGiveUp(); } catch (err) { console.error('[Output] onGiveUp threw:', err); } }
      return;
    }
    hist.push(now);
    rebuildHistory.set(key, hist);
    console.error(`[Output] ${kind} window '${key}' failed (${reason}) — rebuilding (${hist.length}/${MAX_REBUILDS})`);
    emitWindowRecovered(info(reason, false));
    // Defer: we are inside a webContents event handler for the dying window.
    setImmediate(() => {
      try { rebuild(); } catch (err) {
        console.error(`[Output] rebuild of '${key}' threw:`, err);
      }
    });
  };

  win.webContents.on('render-process-gone', (_e, details) => {
    const reason = (details && details.reason) || 'gone';
    if (reason === 'clean-exit') return;
    recover(`render-process-gone:${reason}`);
  });
  win.webContents.on('did-fail-load', (_e, errorCode, errorDescription, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // sub-frames, and ABORTED (superseded nav)
    recover(`did-fail-load:${errorCode} ${errorDescription || ''}`.trim());
  });
  win.on('unresponsive', () => {
    if (win._cueClosing || hangTimer) return;
    console.warn(`[Output] ${kind} window '${key}' unresponsive`);
    hangTimer = setTimeout(() => {
      hangTimer = null;
      if (win.isDestroyed() || win._cueClosing) return;
      console.error(`[Output] ${kind} window '${key}' still hung after ${UNRESPONSIVE_GRACE_MS / 1000}s`);
      // Killing the renderer fires render-process-gone → recover(). If that API
      // is unavailable or throws, rebuild directly.
      try { win.webContents.forcefullyCrashRenderer(); } catch { recover('unresponsive'); }
      // Belt and braces: if the gone event never arrives, still recover.
      setTimeout(() => { if (!win.isDestroyed()) recover('unresponsive'); }, 2000);
    }, UNRESPONSIVE_GRACE_MS);
  });
  win.on('responsive', clearHang);
  win.on('closed', clearHang);
}

// Rebuild ONE screen window in place (same monitor record, same display).
function rebuildScreenWindow(monitorId) {
  const old = windows.get(monitorId);
  if (old) { windows.delete(monitorId); closeOutputWindow(old); }
  if (!outputsEnabled) { outputsChanged(); return; }
  const db = getDb();
  const monitor = db.prepare('SELECT * FROM channel_monitors WHERE id = ?').get(monitorId);
  const channel = monitor && db.prepare('SELECT * FROM output_channels WHERE id = ?').get(monitor.channel_id);
  if (!monitor || !channel || !channel.active || !monitor.active) { outputsChanged(); return; }
  const win = createMonitorWindow(channel, monitor);
  if (win) windows.set(monitorId, win);
  outputsChanged();
}

// The connected Display this monitor record belongs on: by display_bounds (never display_index), and following a
// display the computer has moved (shared/screen-match.js). Null when it isn't connected.
// The display each output was last on, by monitor.id. Kept between openings: opened with a projector missing, Cue would otherwise
// put its output on whichever screen slid into the gap.
let lastDisplay = new Map();
function onDisplay(monitorId, displayId) {
  if (lastDisplay.get(monitorId) === displayId) return;
  lastDisplay.set(monitorId, displayId);
  try { setSetting('output_last_displays', [...lastDisplay]); } catch (e) { console.warn('[Output] which screen is whose was not saved:', e.message); } // a full disk
}
function findDisplayForMonitor(monitor) {
  const outputs = getDb().prepare('SELECT id, display_bounds FROM channel_monitors WHERE active = 1').all().map((m) => {
    let bounds = null;
    try { bounds = JSON.parse(m.display_bounds); } catch {}
    return { id: m.id, bounds, displayId: lastDisplay.get(m.id) };
  });
  const own = outputs.find((o) => o.id === monitor?.id);
  return own ? displayFor(own, outputs, screen.getAllDisplays()) : null;
}

function createMonitorWindow(channel, monitor) {
  if (!monitor.display_bounds) return null;
  const display = findDisplayForMonitor(monitor);
  if (!display) return null;

  const preload = getOutputPreloadPath();
  const win = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    fullscreen: true,
    frame: false,
    alwaysOnTop: true,
    backgroundColor: '#000000',
    webPreferences: {
      preload, contextIsolation: true, nodeIntegration: false, sandbox: false,
      // Allow foreground media (bumpers/clips) to autoplay with audio.
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  // Program audio comes from a single primary source. Only the primary screen
  // output is unmuted; stage/confidence monitors never carry audio. Layered with
  // the live program mute inside the template (el.muted = baseMuted || transport.muted).
  // It moves to another screen if this one is unplugged (updateAudioTapState).
  const baseMuted = audibleMonitor()?.id !== monitor.id;
  // In-room program audio can be routed to a chosen output device (setSinkId in
  // the template). The descriptor {deviceId,label,groupId} rides in as a query
  // param; runtime changes arrive via the 'audio:output-device' broadcast.
  const audioDevice = getSetting('program_audio_device');
  win.loadFile(getTemplatePath(channel.template || 'fullscreen'), {
    // program=0 hides the song lyric band; graphics=0 hides the broadcast-graphics
    // overlay — together they give a lower-third channel its 3 content modes.
    query: {
      mute: baseMuted ? '1' : '0',
      audioDevice: audioDevice ? JSON.stringify(audioDevice) : '',
      program: channel.show_program === 0 ? '0' : '1',
      graphics: channel.show_graphics === 0 ? '0' : '1',
      cfs: String(contentFontScaleFrac(channel)),
    },
  });
  // Re-dispatch current display state once the template JS is ready.
  // Without this, IPC sent before onSlideUpdate is registered is silently dropped.
  win.webContents.once('did-finish-load', () => {
    // macOS Sequoia no longer honours fullscreen:true in the BrowserWindow constructor
    // when alwaysOnTop is also set — assert it explicitly after the window is shown.
    // Retry-based (enforceFullScreen) so a rapid close→open on the same display (e.g. an
    // output-preset recall) can't leave the new window as a floating panel.
    enforceFullScreen(win);
    win._cueLoaded = true;
    sendStateToWindow(win, channel);
    updateAudioTapState();
    if (channel.template === 'stage') sendStageState(win, channel);
    else sendGraphicToWindow(win, 'screen'); // fullscreen + lower-third carry the overlay
  });
  // Re-enter fullscreen if the user accidentally exits (e.g. Escape key, green button).
  // Skipped for a window that is closing (macOS exits fullscreen as part of close()).
  win.on('leave-full-screen', () => {
    if (win.isDestroyed() || win._cueClosing) return;
    if (win._cueRefit) {
      // Display metrics changed: land on the display's CURRENT bounds, then re-enter.
      win._cueRefit = false;
      const d = win._cueDisplayId != null && screen.getAllDisplays().find((x) => x.id === win._cueDisplayId);
      if (d) { try { win.setBounds(d.bounds); } catch {} }
    }
    win.setFullScreen(true);
  });
  win._cueDisplayId = display.id;
  onDisplay(monitor.id, display.id);
  attachRecovery(win, {
    key: monitor.id, kind: 'screen', channelId: channel.id, channelName: channel.name || '',
    // Identity check: a superseded window's late crash must not replace its successor.
    rebuild: () => { if (windows.get(monitor.id) === win) rebuildScreenWindow(monitor.id); },
  });
  // Template tag: live-input frames are only fanned out to program-video windows
  // (fullscreen template); stage/lower-third windows never render full-frame video.
  win._cueTemplate = channel.template || 'fullscreen';
  // A window closed by any route other than closeMonitor (display unplugged, closed
  // from the OS) must leave the map too, or the operator keeps counting a dead
  // screen. The identity check stops a superseded window (syncChannel recreate)
  // from removing its replacement.
  win.on('closed', () => {
    if (windows.get(monitor.id) === win) { windows.delete(monitor.id); outputsChanged(); }
  });
  return win;
}

// The set of output windows changed → tell the operator (outputs button, GO
// warnings, monitors) and recompute the program-audio tap.
function outputsChanged() {
  notifyMainWindow('output:state-changed', getState());
  updateAudioTapState();
}

// The one screen that plays the program's sound, so nothing is heard twice: the first full-screen output that is
// really there (only that template plays sound). A loaded window comes before one still opening, so a screen that
// is plugged back in takes the sound back once it can play it.
function audibleMonitor() {
  const monitors = getDb().prepare(`SELECT m.* FROM channel_monitors m JOIN output_channels c ON c.id = m.channel_id
    WHERE c.active = 1 AND m.active = 1 AND c.type != 'ndi' AND c.template = 'fullscreen' ORDER BY c.id, m.id`).all();
  return monitors.find((m) => { const w = windows.get(m.id); return w && !w.isDestroyed() && !w._cueCrashed && w._cueLoaded; })
    || monitors.find(findDisplayForMonitor) || null;
}

// Windows trims a new window to the desktop less the taskbar, hidden ones too: NDI went out at 1920x1008 on a
// 1080p laptop, and a 4K stream would be cut to the laptop's own screen. Setting the size again isn't trimmed.
const fullSize = (win, width, height) => { if (process.platform === 'win32') win.setBounds({ width, height }); };

function createNdiWindow(channel) {
  // Create the NDI sender immediately — the source appears on the NDI network as
  // soon as grandi.send() resolves, independently of the window render lifecycle.
  // (Gating this on did-finish-load caused the sender to never be created on
  // macOS because transparent+hidden windows may not initialize a render surface.)
  ndi.createSender(channel.id, channel.name).then((err) => {
    if (err) notifyMainWindow('output:ndi-sender-error', { channelId: channel.id, name: channel.name, error: err });
    else notifyMainWindow('output:ndi-sender-ok', { channelId: channel.id });
  });

  const preload = getOutputPreloadPath();
  const win = new BrowserWindow({
    width: channel.ndi_width || 1920,
    height: channel.ndi_height || 1080,
    show: false,
    frame: false,
    // Offscreen rendering renders to an in-memory BGRA buffer via the 'paint'
    // event. This is more reliable than transparent+show:false (which has known
    // macOS issues where the render surface never initializes) and gives direct
    // per-frame access without polling capturePage().
    backgroundColor: '#00000000',
    webPreferences: {
      offscreen: true,
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  fullSize(win, channel.ndi_width || 1920, channel.ndi_height || 1080);
  win.loadFile(getTemplatePath(channel.template || 'fullscreen'), {
    query: {
      alpha: '1',
      // The offscreen NDI window is ALWAYS muted locally: its audio is sent over
      // NDI via the program-audio tap (ndi.sendAudio), gated per channel by
      // `ndi_audio_muted` in updateAudioTapState/ingestAudioPcm. An unmuted
      // offscreen window would both leak audio to the default device and double the
      // tap (it would capture too), so keep it '1'.
      mute: '1',
      program: channel.show_program === 0 ? '0' : '1',
      graphics: channel.show_graphics === 0 ? '0' : '1',
      cfs: String(contentFontScaleFrac(channel)),
    },
  });
  win.webContents.once('did-finish-load', () => {
    sendStateToWindow(win, channel);
    if (channel.template === 'stage') sendStageState(win, channel);
    else sendGraphicToWindow(win, 'ndi'); // fullscreen + lower-third carry the overlay
    startNdiCapture(channel.id, win, channel);
  });
  win._cueTemplate = channel.template || 'fullscreen';
  // Crash/hang → tear down + recreate through syncChannel (stopNdiCapture →
  // ndi.destroySender, then a fresh window + createSender), so the capture loop and
  // sender are never orphaned.
  attachRecovery(win, {
    key: `ndi-${channel.id}`, kind: 'ndi', channelId: channel.id, channelName: channel.name || '',
    rebuild: () => {
      if (windows.get(`ndi-${channel.id}`) !== win) return;
      if (outputsEnabled) syncChannel(channel.id); else outputsChanged();
    },
  });
  return win;
}

function startNdiCapture(channelId, win, channel) {
  const fps = channel.ndi_fps || 30;
  const frameMs = Math.round(1000 / fps);

  win.webContents.setFrameRate(fps);
  win.webContents.startPainting();

  // The 'paint' event delivers the BGRA buffer directly from Chromium's
  // compositor — no async GPU→CPU readback, no copy overhead.
  // capturePage() was causing 4s+ delays because: (a) it's async and slow at
  // 1920×1080, and (b) Chromium throttles offscreen repaints for hidden windows,
  // so stale frames could linger until the compositor decided to re-render.
  //
  // Anything that moves (fades, video, tickers) paints by itself at the frame rate. A still
  // picture doesn't, so invalidate() repeats it — slowly, because the NDI SDK compresses every
  // frame on the CPU even when nothing changed or nobody is watching (~45% of a core per output
  // at 30 fps). Unwatched channels drop to 1 fps: enough for a receiver to connect to.
  let lastSentAt = 0;
  let lastCachedAt = 0;
  let missed = false;  // a paint arrived too soon after the last one: repaint on the next tick
  let watched = true;
  // Nobody watching: draw once a second too. A video drawn at 30 fps for nobody cost half a core here.
  const setWatched = (on) => {
    if (on === watched) return;
    watched = on;
    win.webContents.setFrameRate(on ? fps : 1);
  };
  const onPaint = (_event, _dirty, image) => {
    const now = Date.now();
    // Enforce the target frame interval in case invalidate() fires paint events
    // faster than expected (e.g. when content changes coincide with our timer tick).
    if (now - lastSentAt < frameMs - 2) { missed = true; return; }
    if (!watched && now - lastSentAt < 990) {
      // Video playing to nobody: don't send it, but still read it. An unread frame's 8 MB is
      // invisible to the garbage collector, and they piled up to 700 MB.
      image.toBitmap();
      return;
    }
    missed = false;
    const { width, height } = image.getSize();
    if (width > 0 && height > 0) {
      lastSentAt = now;
      if (ndi.isAvailable()) ndi.sendFrame(channelId, image.toBitmap(), width, height, fps);
      // Cache a downscaled JPEG at ~1fps for the multiview thumbnail
      if (multiviewRefCount > 0 && now - lastCachedAt >= 950) {
        lastCachedAt = now;
        try {
          const small = image.resize({ width: 640 });
          ndiLastFrames.set(channelId, small.toJPEG(72));
        } catch {}
      }
    }
  };
  win.webContents.on('paint', onPaint);

  const timer = setInterval(() => {
    if (win.isDestroyed()) return;
    const nowWatched = ndi.viewers(channelId) > 0;
    const joined = nowWatched && !watched;
    setWatched(nowWatched);
    if (joined || (watched && missed) || Date.now() - lastSentAt >= (watched ? 200 : 1000)) win.webContents.invalidate();
  }, frameMs);

  ndiCaptureLoops.set(channelId, { win, onPaint, timer });
}

function stopNdiCapture(channelId) {
  const entry = ndiCaptureLoops.get(channelId);
  if (entry) {
    clearInterval(entry.timer);
    if (!entry.win.isDestroyed()) {
      try {
        entry.win.webContents.off('paint', entry.onPaint);
        entry.win.webContents.stopPainting();
      } catch {}
    }
  }
  ndiCaptureLoops.delete(channelId);
  ndiLastFrames.delete(channelId);
  ndi.destroySender(channelId);
}

// ── Display hot-plug / sleep-wake reconcile ──────────────────────────────────
// Registered ONCE from init() (after app.whenReady — `screen` and `powerMonitor` are
// unusable before). One debounced handler reconciles SCREEN windows against the
// connected displays, matching by display_bounds. NDI + stream windows are never
// touched (recreating an NDI window drops its sender), and windows that are already
// correct are left alone (no flicker on an unrelated display change).
let displayHandlersRegistered = false;
let reconcileTimer = null;

function scheduleDisplayReconcile(delayMs = 1000) {
  if (reconcileTimer) clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    try { reconcileDisplays(); } catch (err) { console.error('[Output] display reconcile failed:', err); }
  }, delayMs);
}

function registerDisplayHandlers() {
  if (displayHandlersRegistered) return;
  displayHandlersRegistered = true;
  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(ev, () => scheduleDisplayReconcile(1000));
  }
  // The projector often re-enumerates a couple of seconds after wake.
  powerMonitor.on('resume', () => scheduleDisplayReconcile(2000));
}

function reconcileDisplays() {
  if (!outputsEnabled) return; // outputs off: reopen nothing
  const db = getDb();
  const channels = db.prepare("SELECT * FROM output_channels WHERE active = 1 AND type != 'ndi'").all();
  let changed = false;

  for (const channel of channels) {
    const monitors = db.prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1').all(channel.id);
    for (const monitor of monitors) {
      if (!monitor.display_bounds) continue;
      const win = windows.get(monitor.id);
      const live = win && !win.isDestroyed() && !win._cueClosing ? win : null;
      const display = findDisplayForMonitor(monitor);

      if (!display) {
        if (live) {
          // Its display is gone: close it so it cannot squat on another display.
          windows.delete(monitor.id);
          closeOutputWindow(live);
          changed = true;
        }
        continue;
      }

      if (!live) {
        // Display (re)appeared with no window → open it; did-finish-load sends state.
        if (win && win.isDestroyed()) windows.delete(monitor.id);
        const nw = createMonitorWindow(channel, monitor);
        if (nw) { windows.set(monitor.id, nw); changed = true; }
        continue;
      }
      onDisplay(monitor.id, display.id);
      refitWindow(live, display); // only acts when the window no longer covers it
    }
  }

  if (changed) outputsChanged();
}

// Make sure `win` still covers `display`. No-op when it already does.
function refitWindow(win, display) {
  const b = win.getBounds();
  const d = display.bounds;
  const near = (a, c) => Math.abs(a - c) <= 2; // tolerate DPI rounding
  // A fullscreen window already on the assigned display is correct as-is: on a notched
  // MacBook panel macOS fullscreen sits below the notch, so its bounds never equal
  // display.bounds and the bounds check would leave/re-enter fullscreen (visible on air).
  let there = false;
  try { there = win.isFullScreen() && screen.getDisplayMatching(b).id === display.id; } catch {}
  if (there) { win._cueDisplayId = display.id; return; }
  const covers = win.isFullScreen() && near(b.x, d.x) && near(b.y, d.y) && near(b.width, d.width) && near(b.height, d.height);
  if (covers) { win._cueDisplayId = display.id; return; }
  win._cueDisplayId = display.id;
  if (win.isFullScreen()) {
    // Leave and re-enter fullscreen on the new bounds: the leave-full-screen handler
    // applies the bounds and re-asserts fullscreen (Sequoia rule).
    win._cueRefit = true;
    win.setFullScreen(false);
  } else {
    try { win.setBounds(d); } catch {}
    enforceFullScreen(win);
  }
}

export async function init() {
  registerDisplayHandlers();
  const db = getDb();
  const channels = db.prepare('SELECT * FROM output_channels WHERE active = 1').all();
  lastDisplay = new Map(getSetting('output_last_displays') || []);
  const knew = new Set(lastDisplay.keys()), placed = [];
  let missing = false;

  for (const channel of channels) {
    if (channel.type === 'ndi') {
      const win = createNdiWindow(channel);
      if (win) windows.set(`ndi-${channel.id}`, win);
      continue;
    }

    const monitors = db
      .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1')
      .all(channel.id);

    for (const monitor of monitors) {
      const win = createMonitorWindow(channel, monitor);
      if (!win) missing = true;
      else {
        windows.set(monitor.id, win);
        if (!knew.has(monitor.id)) placed.push(channel.name || 'Output');
      }
    }
  }

  updateAudioTapState();
  if (missing) placedByPosition = [...new Set(placed)];
  setInterval(checkTroubles, 3000);
  checkTroubles();
}

// Open a single monitor window (after creating a new monitor record).
export async function openMonitor(channelId, monitor) {
  const db = getDb();
  const channel = db.prepare('SELECT * FROM output_channels WHERE id = ?').get(channelId);
  if (!channel || !channel.active) return;

  const win = createMonitorWindow(channel, monitor);
  if (!win) return;
  windows.set(monitor.id, win);
  outputsChanged();

  // Re-dispatch current state once the template is ready.
  win.webContents.once('did-finish-load', () => {
    sendStateToWindow(win, channel);
  });
}

export function closeMonitor(monitorId, { silent = false } = {}) {
  const win = windows.get(monitorId);
  const had = windows.delete(monitorId); // before close(), so its 'closed' handler is a no-op
  closeOutputWindow(win);
  // Batch callers (syncChannel / closeChannel) report once at the end instead.
  if (had && !silent) outputsChanged();
}

// Re-sync all windows for a channel (e.g. after template/active change).
export async function syncChannel(channelId) {
  const db = getDb();

  // Close all existing monitor windows for this channel.
  const allMonitors = db
    .prepare('SELECT * FROM channel_monitors WHERE channel_id = ?')
    .all(channelId);
  for (const m of allMonitors) closeMonitor(m.id, { silent: true });

  // Close NDI window if present.
  stopNdiCapture(channelId);
  const ndiKey = `ndi-${channelId}`;
  const ndiWin = windows.get(ndiKey);
  closeOutputWindow(ndiWin);
  windows.delete(ndiKey);

  const channel = db.prepare('SELECT * FROM output_channels WHERE id = ?').get(channelId);
  if (!channel || !channel.active) return;

  if (channel.type === 'ndi') {
    const win = createNdiWindow(channel);
    if (win) windows.set(ndiKey, win);
  } else {
    const activeMonitors = db
      .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1')
      .all(channelId);
    for (const monitor of activeMonitors) {
      const win = createMonitorWindow(channel, monitor);
      if (win) windows.set(monitor.id, win);
    }
  }

  // Notify the renderer so the operator UI re-reads channel topology/flags
  // (e.g. the live monitor's content-mode awareness after a mode switch).
  notifyMainWindow('output:state-changed', getState());
  // Topology changed → recompute which NDI channels want audio and (de)activate
  // the program-audio tap accordingly.
  updateAudioTapState();
}

// Toggle a channel's content mode (lyric band / graphics overlay) at RUNTIME by
// messaging its existing windows — no window recreate, so the NDI sender is never
// dropped. Used for the live mode switcher; structural changes still use syncChannel.
export function setChannelContentMode(channelId) {
  const db = getDb();
  const channel = db.prepare('SELECT * FROM output_channels WHERE id = ?').get(channelId);
  if (!channel) return;
  const msg = { program: channel.show_program === 0 ? 0 : 1, graphics: channel.show_graphics === 0 ? 0 : 1 };

  const wins = [];
  if (channel.type === 'ndi') {
    const w = windows.get(`ndi-${channelId}`);
    if (w) wins.push(w);
  } else {
    const monitors = db.prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1').all(channelId);
    for (const m of monitors) { const w = windows.get(m.id); if (w) wins.push(w); }
  }
  for (const w of wins) {
    try { if (!w.isDestroyed()) safeSend(w, 'content:mode', msg); } catch {}
  }
  notifyMainWindow('output:state-changed', getState());
}

// Push a channel's content font scale to its live windows at RUNTIME (same reason
// as setChannelContentMode — no window recreate, so the NDI sender is never
// dropped). fullscreen.js applies it to the fill-screen auto-fit target.
export function setChannelContentScale(channelId) {
  const db = getDb();
  const channel = db.prepare('SELECT * FROM output_channels WHERE id = ?').get(channelId);
  if (!channel) return;
  const frac = contentFontScaleFrac(channel);

  const wins = [];
  if (channel.type === 'ndi') {
    const w = windows.get(`ndi-${channelId}`);
    if (w) wins.push(w);
  } else {
    const monitors = db.prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1').all(channelId);
    for (const m of monitors) { const w = windows.get(m.id); if (w) wins.push(w); }
  }
  for (const w of wins) {
    try { if (!w.isDestroyed()) safeSend(w, 'content:scale', frac); } catch {}
  }
  notifyMainWindow('output:state-changed', getState()); // the operator's monitors follow it
}

export function closeChannel(channelId) {
  const db = getDb();
  const monitors = db
    .prepare('SELECT * FROM channel_monitors WHERE channel_id = ?')
    .all(channelId);
  for (const m of monitors) closeMonitor(m.id, { silent: true });

  stopNdiCapture(channelId);
  const ndiKey = `ndi-${channelId}`;
  const ndiWin = windows.get(ndiKey);
  closeOutputWindow(ndiWin);
  windows.delete(ndiKey);
  outputsChanged();
}

export function closeAll() {
  for (const [key, win] of windows) {
    if (typeof key === 'string' && key.startsWith('ndi-')) {
      stopNdiCapture(parseInt(key.slice(4)));
    }
    closeOutputWindow(win);
  }
  windows.clear();
  ndiInput.stopAll();
  stopStream();
}

// Returns all live output BrowserWindows in channel → monitor order.
function getAllOutputWindows() {
  const db = getDb();
  const channels = db.prepare('SELECT * FROM output_channels WHERE active = 1').all();
  const wins = [];
  for (const channel of channels) {
    if (channel.type === 'ndi') {
      const win = windows.get(`ndi-${channel.id}`);
      if (win && !win.isDestroyed() && !win._cueCrashed) wins.push(win);
    } else {
      const monitors = db
        .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1')
        .all(channel.id);
      for (const monitor of monitors) {
        const win = windows.get(monitor.id);
        if (win && !win.isDestroyed() && !win._cueCrashed) wins.push(win);
      }
    }
  }
  // The stream window mirrors the program exactly like a fullscreen screen channel.
  if (streamWin && !streamWin.isDestroyed()) wins.push(streamWin);
  return wins;
}

// ── Live video input (NDI receive) ────────────────────────────────────────────
// Windows that render full-frame program video — live-input frames are fanned out
// to exactly these. Stage/lower-third windows never paint program video, so they
// are excluded (each frame is an ~8MB IPC copy; don't send it where it's ignored).
function getLiveInputTargets() {
  const wins = [];
  for (const [, win] of windows) {
    if (win && !win.isDestroyed() && !win._cueCrashed && (win._cueTemplate || 'fullscreen') === 'fullscreen') wins.push(win);
  }
  if (streamWin && !streamWin.isDestroyed()) wins.push(streamWin);
  return wins;
}

// Master enable for the live-input (NDI receive) feature — the mid-service kill
// switch. Persisted; default ON. When OFF: no receivers run, previews are
// refused, GO of a live-input cue is soft-blocked in the renderer, and a feed
// that is currently ON AIR is dropped to 'cleared' (black) rather than freezing
// its last frame. No restart needed in either direction.
export function getLiveInputsEnabled() {
  return getSetting('live_inputs_enabled') !== false;
}

export function setLiveInputsEnabled(v) {
  const enabled = !!v;
  setSetting('live_inputs_enabled', enabled);
  if (!enabled) {
    if (state.displayMode === 'content' && state.livePayload?.liveInput) clear();
    syncLiveInput();
    ndiInput.stopAll(); // also tears down any operator previews immediately
  } else {
    syncLiveInput();
  }
  notifyMainWindow('liveinput:enabled', enabled);
  return enabled;
}

// Keep the NDI receiver in lockstep with the display state machine: pull frames
// only while a live-input payload is actually on program (content mode). Clear,
// logo and idle all release the source (and its camera tally).
function syncLiveInput() {
  const src = (getLiveInputsEnabled() && outputsEnabled && state.displayMode === 'content')
    ? state.livePayload?.liveInput?.sourceName || null
    : null;
  ndiInput.setProgramSource(src);
}

// Where live-input AUDIO goes: the single audible (primary) screen window plays
// it in-room via Web Audio (same one-audible-window rule as program media), and
// the stream compositor mixes it when its audio mode is 'mixed' (it gates that
// itself in stream-feed.js — the window is locally muted either way).
function getLiveAudioTargets() {
  const wins = [];
  const win = windows.get(audibleMonitor()?.id);
  if (win && !win.isDestroyed()) wins.push(win);
  if (streamWin && !streamWin.isDestroyed()) wins.push(streamWin);
  return wins;
}

// Route one planar Float32 PCM pull from the live input. NDI-out senders are fed
// DIRECTLY from main — during a live input there is no media element for the
// in-room tap to capture, so this is the NDI-audio source for that case.
function routeLiveInputAudio(sourceName, planar, sampleRate, channels, samples) {
  const msg = { sourceName, sampleRate, channels, samples, data: planar };
  for (const win of getLiveAudioTargets()) {
    try { if (!win.isDestroyed()) safeSend(win, 'live:audio', msg); } catch {}
  }
  for (const id of audioEnabledNdi) ndi.sendAudio(id, planar, sampleRate, channels, samples);
}

ndiInput.configure({
  getTargets: getLiveInputTargets,
  notify: (channel, payload) => notifyMainWindow(channel, payload),
  onAudioFrame: routeLiveInputAudio,
});

// ── Output transitions ────────────────────────────────────────────────────────
// The operator picks a transition per trigger (slide / logo / clear) in Settings;
// the resolved spec rides ONE slide:update dispatch in `payload.transition`, and the
// output template animates the swap (the template enforces the no-video rule). Main
// only resolves the configured spec — `pendingTransition` is set by go/clear/logo
// right before sendCurrentState(), consumed once, then cleared, so late-attach syncs
// (sendStateToWindow), scene recalls and output refreshes never animate.
const DEFAULT_TRANSITIONS = {
  slide: { type: 'fade', durationMs: 350, easing: 'ease' },
  logo:  { type: 'fade', durationMs: 350, easing: 'ease' },
  clear: { type: 'fade', durationMs: 250, easing: 'ease' },
};
let pendingTransition = null;

function transitionFor(kind) {
  const def = DEFAULT_TRANSITIONS[kind];
  let cfg = null;
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('output_transitions');
    cfg = row ? JSON.parse(row.value) : null;
  } catch { cfg = null; }
  const t = (cfg && cfg[kind]) || def;
  return {
    type: t.type || 'none',
    durationMs: Math.max(0, Math.min(2000, Number(t.durationMs ?? def.durationMs))),
    easing: t.easing || def.easing,
  };
}

function bgLoopBlendSecs() {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('bg_loop_blend_secs');
    if (row) return Math.max(0.5, Math.min(10, Number(JSON.parse(row.value))));
  } catch {}
  return 2.0;
}

function bgLoopMode() {
  try {
    const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('bg_loop_mode');
    if (row) return JSON.parse(row.value) === 'jump' ? 'jump' : 'blend';
  } catch {}
  return 'blend';
}

// ── Display state machine ─────────────────────────────────────────────────────

// Send the current display state to a single window only.
// Used when a window is first opened so that already-playing windows
// are not disturbed (avoids restarting media on screen output windows).
function sendStateToWindow(win, channel) {
  if (win.isDestroyed()) return;

  if (state.displayMode === 'idle') {
    safeSend(win, 'slide:update', {
      type: 'clear', text: null, backgroundPath: null, logoPath: null,
      copyright: null, sectionLabel: null,
    });
    return;
  }

  if (state.displayMode === 'cleared') {
    safeSend(win, 'slide:update', {
      type: 'clear', text: null, backgroundPath: state.livePayload?.backgroundPath ?? null,
      logoPath: null, copyright: null, sectionLabel: null,
    });
    return;
  }

  if (state.displayMode === 'logo') {
    const db = getDb();
    const scaleSetting = db.prepare('SELECT value FROM settings WHERE key = ?').get('logo_scale_mode');
    const logoScaleMode = scaleSetting ? JSON.parse(scaleSetting.value) : 'cover';
    const { path: logoPath, fromOverride: logoFromOverride } = channel ? resolveLogo(channel) : { path: null, fromOverride: false };
    safeSend(win, 'slide:update', {
      type: 'logo', logoPath, logoFromOverride, logoScaleMode, text: null,
      backgroundPath: null, copyright: null, sectionLabel: null,
    });
    return;
  }

  // content
  safeSend(win, 'slide:update', { ...state.livePayload, type: 'content', transport: { ...transport }, ...textSizing(), bgLoopMode: bgLoopMode(), bgLoopBlendSecs: bgLoopBlendSecs() });
}

function emitSlides() {
  // Consume the pending transition once: it rides exactly this dispatch, then clears
  // so a later re-sync (e.g. a window reopening) doesn't replay the animation.
  const transition = pendingTransition || { type: 'none' };
  pendingTransition = null;
  lastTransition = transition; // remembered for the remote-output mirror payload

  if (state.displayMode === 'idle') {
    for (const win of getAllOutputWindows()) {
      safeSend(win, 'slide:update', {
        type: 'clear', text: null, backgroundPath: null, logoPath: null,
        copyright: null, sectionLabel: null, transition,
      });
    }
    return;
  }

  if (state.displayMode === 'cleared') {
    const bgPath = state.livePayload?.backgroundPath ?? null;
    for (const win of getAllOutputWindows()) {
      safeSend(win, 'slide:update', {
        type: 'clear', text: null, backgroundPath: bgPath, logoPath: null,
        copyright: null, sectionLabel: null, transition,
      });
    }
    return;
  }

  if (state.displayMode === 'logo') {
    // Per-channel dispatch so each channel can use its own logo_override_id.
    const db = getDb();
    const scaleSetting = db.prepare('SELECT value FROM settings WHERE key = ?').get('logo_scale_mode');
    const logoScaleMode = scaleSetting ? JSON.parse(scaleSetting.value) : 'cover';

    const channels = db.prepare('SELECT * FROM output_channels WHERE active = 1').all();
    for (const channel of channels) {
      const { path: logoPath, fromOverride: logoFromOverride } = resolveLogo(channel);
      const logoPayload = { type: 'logo', logoPath, logoFromOverride, logoScaleMode, text: null,
        backgroundPath: null, copyright: null, sectionLabel: null, transition };
      if (channel.type === 'ndi') {
        const win = windows.get(`ndi-${channel.id}`);
        if (win && !win.isDestroyed()) safeSend(win, 'slide:update', logoPayload);
      } else {
        const monitors = db
          .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1')
          .all(channel.id);
        for (const monitor of monitors) {
          const win = windows.get(monitor.id);
          if (win && !win.isDestroyed()) safeSend(win, 'slide:update', logoPayload);
        }
      }
    }
    // Stream window uses the global logo (no per-channel override).
    if (streamWin && !streamWin.isDestroyed()) {
      safeSend(streamWin, 'slide:update', {
        type: 'logo', logoPath: resolveLogo({}).path, logoScaleMode, text: null,
        backgroundPath: null, copyright: null, sectionLabel: null, transition,
      });
    }
    return;
  }

  // displayMode === 'content'
  const loopMode = bgLoopMode();
  const blendSecs = bgLoopBlendSecs();
  for (const win of getAllOutputWindows()) {
    safeSend(win, 'slide:update', { ...state.livePayload, type: 'content', transport: { ...transport }, transition, ...textSizing(), bgLoopMode: loopMode, bgLoopBlendSecs: blendSecs });
  }
}

// Dispatch the program to the local output windows, then mirror the canonical
// screen-kind slide to the network remote (browser viewers). The wrapper keeps
// every existing caller (go/clear/logo/refresh) unchanged.
function sendCurrentState() {
  emitSlides();
  mirrorSlide = buildMirrorSlide();
  emitProgramChange({ slide: mirrorSlide });
}

// ── Remote-output mirror (browser program viewers) ───────────────────────────
// Re-derives the SAME payload a screen/in-room window receives for the current
// displayMode, so the remote browser renders identical program output. NDI
// (alpha) and stream-kind payloads are deliberately NOT mirrored.
function buildMirrorSlide() {
  const transition = lastTransition;
  if (state.displayMode === 'idle') {
    return { type: 'clear', text: null, backgroundPath: null, logoPath: null, copyright: null, sectionLabel: null, transition };
  }
  if (state.displayMode === 'cleared') {
    return { type: 'clear', text: null, backgroundPath: state.livePayload?.backgroundPath ?? null, logoPath: null, copyright: null, sectionLabel: null, transition };
  }
  if (state.displayMode === 'logo') {
    let logoScaleMode = 'cover';
    try {
      const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get('logo_scale_mode');
      if (row) logoScaleMode = JSON.parse(row.value);
    } catch { /* default cover */ }
    // The mirror uses the global logo (no per-channel override).
    return { type: 'logo', logoPath: resolveLogo({}).path, logoScaleMode, text: null, backgroundPath: null, copyright: null, sectionLabel: null, transition };
  }
  // content
  return { ...state.livePayload, type: 'content', transport: { ...transport }, transition, ...textSizing(), bgLoopMode: bgLoopMode(), bgLoopBlendSecs: bgLoopBlendSecs() };
}

function emitProgramChange(delta) {
  if (!remoteProgramCb) return;
  try { remoteProgramCb(delta); } catch {}
}

// Current full program frame for a viewer that just connected.
export function getProgramSnapshot() {
  if (mirrorOverlay == null) mirrorOverlay = overlayForKind('screen');
  if (mirrorTransport == null) mirrorTransport = { ...transport };
  return { slide: mirrorSlide, transport: mirrorTransport, overlay: mirrorOverlay };
}

export function setRemoteProgramListener(cb) {
  remoteProgramCb = cb;
}

export function go(payload) {
  // A presentation LOWER-THIRD PAGE STEP re-sends the slide that is already on air with only the
  // lt* fields changed (`ltPageStep` + an unchanged `slideKey`, set by OperatorView's page
  // stepper). Fullscreen/stage/remote outputs HOLD it (fullscreen.js), so it is not a new slide:
  // keep the transport as-is and skip the transport re-broadcast. Any other go() — including a
  // plain re-GO of the same slide — is a normal slide change.
  const pageStep = !!(payload && payload.ltPageStep && payload.slideKey
    && state.displayMode === 'content' && state.livePayload && state.livePayload.slideKey === payload.slideKey
    && !payload.media);
  // Stamp a fresh transport so every output window — and the operator preview —
  // derive the same playhead from the shared machine clock (no skew, no capture).
  if (pageStep) {
    // transport unchanged
  } else if (payload && payload.media) {
    transport = {
      active: true,
      startAt: Date.now(),
      pausedAt: null,
      loop: !!payload.media.loop,
      muted: false,          // new clip starts audible; operator can mute live
      rate: 1,               // every new clip starts at normal speed
    };
    payload.mediaStartAt = transport.startAt; // kept for backward-compat consumers
  } else {
    transport = { active: false, startAt: 0, pausedAt: null, loop: false, muted: false, rate: 1 };
  }
  state.livePayload = payload;
  state.displayMode = 'content';
  state.preLogoMode = null;
  pendingTransition = transitionFor('slide');
  // A throw while dispatching must not skip the transport broadcast / operator notice.
  try {
    syncLiveInput();
    sendCurrentState();
  } catch (err) {
    console.error('[Output] go() dispatch failed:', err);
  } finally {
    if (!pageStep) broadcastTransport();
    notifyMainWindow('output:state-changed', getState());
  }
}

// Clear the words (background stays, text hidden). Rules in shared/program-mode.js:
// by default a toggle (content ↔ cleared, logo → cleared) for the transport-bar button
// and the network remote; `{ force: true }` (the Esc / Shift+Esc keys, audit S1) always
// lands on cleared, so a mashed Esc can never bring the words back.
export function clear(opts) {
  if (state.displayMode === 'idle') return;

  const force = !!(opts && opts.force);
  const next = nextClearMode(state.displayMode, { force });
  if (state.displayMode === 'logo') state.preLogoMode = null; // exit logo, land on cleared
  state.displayMode = next;

  pendingTransition = transitionFor('clear');
  try {
    syncLiveInput();
    sendCurrentState();
  } catch (err) {
    console.error('[Output] clear() dispatch failed:', err);
  } finally {
    notifyMainWindow('output:state-changed', getState());
  }
}

// Toggle: current mode ↔ logo.
export function logo() {
  if (state.displayMode === 'logo') {
    state.displayMode = state.preLogoMode ?? 'idle';
    state.preLogoMode = null;
  } else {
    state.preLogoMode = state.displayMode;
    state.displayMode = 'logo';
  }

  pendingTransition = transitionFor('logo');
  try {
    syncLiveInput();
    sendCurrentState();
  } catch (err) {
    console.error('[Output] logo() dispatch failed:', err);
  } finally {
    notifyMainWindow('output:state-changed', getState());
  }
}

export function shortcut(direction) {
  notifyMainWindow(direction === 'next' ? 'shortcut:next' : 'shortcut:prev');
}

// Broadcast the current transport to every output window (screen, NDI, stage)
// and to the operator renderer. Using the windows Map directly ensures stage
// windows are never excluded. Every player derives its playhead from this.
function broadcastTransport() {
  const snapshot = { ...transport };
  for (const [, win] of windows) {
    try { if (!win.isDestroyed()) safeSend(win, 'media:transport', snapshot); } catch {}
  }
  if (streamWin && !streamWin.isDestroyed()) {
    try { safeSend(streamWin, 'media:transport', snapshot); } catch {}
  }
  mirrorTransport = snapshot;
  emitProgramChange({ transport: snapshot });
  notifyMainWindow('output:media-transport', snapshot);
}

// ── In-room program audio output device ──────────────────────────────────────
// Which physical output device the audible program audio plays through. One
// global descriptor (the architecture guarantees a single primary audio monitor);
// null = system default. Stored as {deviceId,label,groupId}; the template matches
// it back to a live device (deviceId → label → groupId) because device IDs are
// salted per-origin.
export function getProgramAudioDevice() {
  return getSetting('program_audio_device') || null;
}

export function setProgramAudioDevice(device) {
  const snapshot = device || null;
  setSetting('program_audio_device', snapshot);
  // Push to every open output window so a live change applies without re-GO.
  for (const [, win] of windows) {
    try { if (!win.isDestroyed()) safeSend(win, 'audio:output-device', snapshot); } catch {}
  }
  return snapshot;
}

// ── Program-audio tap → NDI audio + RTMP audio ───────────────────────────────
// One Web Audio tap in the primary audio window feeds both NDI audio and the
// stream. Decide whether it needs to run, and which NDI channels want audio.
function updateAudioTapState() {
  const db = getDb();
  let ndiCh = [];
  try {
    ndiCh = db.prepare("SELECT id, ndi_audio_muted FROM output_channels WHERE active = 1 AND type = 'ndi'").all();
  } catch { ndiCh = []; }
  audioEnabledNdi = new Set(
    ndiCh.filter((c) => c.ndi_audio_muted === 0 && windows.has(`ndi-${c.id}`)).map((c) => c.id),
  );
  // The in-room tap now feeds NDI ONLY. Stream audio diverges from in-room audio:
  // it is the EXTERNAL feed (+ optional Cue media), tapped inside the stream window
  // itself (stream-feed.js → ingestStreamAudioPcm), never this in-room program tap.
  const needed = audioEnabledNdi.size > 0;
  const audible = audibleMonitor()?.id;
  for (const [key, win] of windows) if (typeof key === 'number') safeSend(win, 'audio:audible', key === audible);
  // Broadcast to every output window; only the audible (primary) one taps.
  for (const [, win] of windows) {
    try { if (!win.isDestroyed()) safeSend(win, 'audio:tap', needed); } catch {}
  }
}

// Split a batched planar Float32 PCM frame ([ch0 samples…, ch1 samples…]) into its
// two channel views, normalised to stereo. Returns null when there is nothing to do.
function splitStereo(arrayBuffer, meta) {
  if (!arrayBuffer || !meta) return null;
  const channels = meta.channels || 1;
  const samples = meta.samples || 0;
  if (samples <= 0) return null;
  const sampleRate = meta.sampleRate || 48000;
  const all = new Float32Array(arrayBuffer);
  const ch0 = all.subarray(0, samples);
  const ch1 = channels >= 2 ? all.subarray(samples, samples * 2) : ch0;
  return { ch0, ch1, samples, sampleRate };
}

// Receive a batched PCM frame from the primary IN-ROOM audio window's tap and fan it
// out to the NDI sender(s). Stream audio is handled separately (ingestStreamAudioPcm).
export function ingestAudioPcm(arrayBuffer, meta) {
  if (audioEnabledNdi.size === 0) return;
  const f = splitStereo(arrayBuffer, meta);
  if (!f) return;
  // Planar Float32 (FLTp), stereo.
  const planar = Buffer.allocUnsafe(f.samples * 2 * 4);
  Buffer.from(f.ch0.buffer, f.ch0.byteOffset, f.samples * 4).copy(planar, 0);
  Buffer.from(f.ch1.buffer, f.ch1.byteOffset, f.samples * 4).copy(planar, f.samples * 4);
  for (const id of audioEnabledNdi) ndi.sendAudio(id, planar, f.sampleRate, 2, f.samples);
}

// Receive a batched PCM frame from the STREAM window's own tap (external audio input
// + optional Cue media, mixed in stream-feed.js) and write it to the RTMP encoder.
// This is the stream's audio source — independent of the in-room program audio.
export function ingestStreamAudioPcm(arrayBuffer, meta) {
  if (!rtmp.isActive()) return;
  const f = splitStereo(arrayBuffer, meta);
  if (!f) return;
  // Interleaved f32le, stereo.
  const inter = Buffer.allocUnsafe(f.samples * 2 * 4);
  for (let i = 0; i < f.samples; i++) {
    inter.writeFloatLE(f.ch0[i], i * 8);
    inter.writeFloatLE(f.ch1[i], i * 8 + 4);
  }
  rtmp.writeAudio(inter);
}

// Relay stereo peak levels (0..1) from the stream window's meter to the Stream tab.
export function ingestStreamLevels(lv) {
  notifyMainWindow('output:stream-levels', lv || { l: 0, r: 0 });
}

// ── Stream studio (external feed + composited Cue program → RTMP) ─────────────
// The stream is its OWN program: an offscreen window composites an external video
// feed (capture device) with Cue's program + stream-targeted graphics, and taps an
// external audio interface (+ optional Cue media) for the encoder. The compositor
// window runs for PREVIEW while a Stream tab is open; ffmpeg only spawns at Go Live.
const STREAM_DEFAULTS = {
  server: '', key: '', width: 1920, height: 1080, fps: 30,
  videoBitrate: '4500k', audioBitrate: '160k',
};
// ── Stream layout model ───────────────────────────────────────────────────────
// A layout is a free-form composition of two boxes — the external camera/mixer FEED
// and the Cue PROGRAM (background + lyrics/content) — over a black backdrop. Boxes are
// in PERCENT of the 16:9 frame; `front` decides z-order when they overlap; `fit` is the
// feed's object-fit. This one model expresses every arrangement (fullscreen feed,
// fullscreen program, PiP either way, side-by-side, top/bottom split, custom). Presets
// are named snapshots of this layout (stored separately in `stream_presets`).
const DEFAULT_LAYOUT = {
  feed:    { visible: true,  x: 0, y: 0, w: 100, h: 100, fit: 'cover' },   // fit: cover|contain
  program: { visible: false, x: 0, y: 0, w: 100, h: 100, fit: 'fit' },     // fit: fit|fill
  front: 'program',
  lyricsOverFeed: false,
};
// Accept the new box model OR migrate the legacy {mode,lyricsOverFeed,pip} shape.
function normalizeLayout(L) {
  L = L || {};
  if (L.mode || L.pip) { // legacy → box model
    const pip = L.pip || { which: 'feed', x: 66, y: 4, w: 30, h: 30 };
    const lof = !!L.lyricsOverFeed;
    if (L.mode === 'program') return { ...DEFAULT_LAYOUT, feed: { ...DEFAULT_LAYOUT.feed, visible: false }, program: { ...DEFAULT_LAYOUT.program, visible: true }, front: 'program', lyricsOverFeed: false };
    if (L.mode === 'pip') {
      const inset = normBox(pip, { x: 66, y: 4, w: 30, h: 30 });
      if (pip.which === 'program') // feed full base, program inset
        return { feed: { ...DEFAULT_LAYOUT.feed, visible: true }, program: { ...DEFAULT_LAYOUT.program, visible: true, ...inset }, front: 'program', lyricsOverFeed: false };
      // program full base, feed inset
      return { feed: { ...DEFAULT_LAYOUT.feed, visible: true, ...inset }, program: { ...DEFAULT_LAYOUT.program, visible: true }, front: 'feed', lyricsOverFeed: false };
    }
    // 'feed'
    return { ...DEFAULT_LAYOUT, feed: { ...DEFAULT_LAYOUT.feed, visible: true }, program: { ...DEFAULT_LAYOUT.program, visible: false }, lyricsOverFeed: lof };
  }
  const F = L.feed || {}, P = L.program || {};
  return {
    feed:    { visible: F.visible !== false, ...normBox(F, DEFAULT_LAYOUT.feed), fit: F.fit === 'contain' ? 'contain' : 'cover' },
    program: { visible: !!P.visible, ...normBox(P, DEFAULT_LAYOUT.program), fit: P.fit === 'fill' ? 'fill' : 'fit' },
    front: L.front === 'feed' ? 'feed' : 'program',
    lyricsOverFeed: !!L.lyricsOverFeed,
  };
}

const STREAM_STUDIO_DEFAULTS = {
  // Labels accompany the ids because deviceIds are salted per-origin — the compositor
  // window resolves the chosen device by label (see stream-feed.js).
  videoDeviceId: null, videoLabel: null, audioDeviceId: null, audioLabel: null,
  audioMode: 'external', // 'external' | 'mixed'
  layout: DEFAULT_LAYOUT,
};

export function getStreamConfig() {
  return { ...STREAM_DEFAULTS, ...(getSetting('stream_config') || {}) };
}
export function setStreamConfig(cfg) {
  const prev = getStreamConfig();
  const merged = { ...prev, ...(cfg || {}) };
  setSetting('stream_config', merged);
  // A resolution/fps change must resize the offscreen surface. Recreate the preview
  // window when it's up and idle so the monitor (and a subsequent Go Live) matches.
  const dimsChanged = merged.width !== prev.width || merged.height !== prev.height || merged.fps !== prev.fps;
  if (dimsChanged && !streaming && streamWin && !streamWin.isDestroyed()) {
    stopStreamCapture();
    closeOutputWindow(streamWin);
    streamWin = null;
    if (streamPreviewRefCount > 0) prepareStream();
  }
  return merged;
}

export function getStreamStudio() {
  const s = getSetting('stream_studio') || {};
  return { ...STREAM_STUDIO_DEFAULTS, ...s, layout: normalizeLayout(s.layout) };
}
// Merge & persist a partial studio config (input device / audio mode / layout), then
// push it live to the open compositor window. A `layout` patch REPLACES the whole
// layout (it's the free-form box model — partial layer merges would orphan stale boxes);
// callers send the complete layout object.
export function setStreamStudio(cfg) {
  const cur = getStreamStudio();
  const merged = { ...cur, ...(cfg || {}) };
  if (cfg && cfg.layout) merged.layout = normalizeLayout(cfg.layout);
  setSetting('stream_studio', merged);
  pushStreamConfig();
  return merged;
}

// ── Stream layout presets ─────────────────────────────────────────────────────
// Named snapshots of a layout. Stored as an array in settings; applying one copies its
// layout into the live studio layout via setStreamStudio.
export function getStreamPresets() {
  const arr = getSetting('stream_presets');
  return Array.isArray(arr) ? arr.map((p) => ({ id: p.id, name: p.name, layout: normalizeLayout(p.layout) })) : [];
}
export function saveStreamPreset(preset) {
  preset = preset || {};
  const list = getStreamPresets();
  const id = preset.id || `lp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entry = { id, name: String(preset.name || 'Untitled').slice(0, 60), layout: normalizeLayout(preset.layout) };
  const idx = list.findIndex((p) => p.id === id);
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  setSetting('stream_presets', list);
  return { presets: list, id };
}
export function deleteStreamPreset(id) {
  const list = getStreamPresets().filter((p) => p.id !== id);
  setSetting('stream_presets', list);
  return list;
}

export function getStreamStatus() {
  return { active: streaming, previewing: !!(streamWin && !streamWin.isDestroyed()), startedAt: streamLiveSince, offSince: streamOffSince, ...rtmp.getStatus() };
}

function emitStreamStatus(s) {
  if (streaming && s?.state === 'live' && streamLiveSince == null) streamLiveSince = Date.now();
  if (!streaming || s?.state === 'live') streamOffSince = null;
  else if (streamLiveSince != null && s?.state) streamOffSince ??= Date.now();
  notifyMainWindow('stream:status', { active: streaming, startedAt: streamLiveSince, offSince: streamOffSince, ...(s || {}) });
}

// Push current input selection + layout to the offscreen compositor window.
function pushStreamConfig() {
  if (!streamWin || streamWin.isDestroyed()) return;
  const s = getStreamStudio();
  try {
    safeSend(streamWin, 'stream:input', {
      videoDeviceId: s.videoDeviceId, videoLabel: s.videoLabel,
      audioDeviceId: s.audioDeviceId, audioLabel: s.audioLabel,
      audioMode: s.audioMode,
    });
    safeSend(streamWin, 'stream:layout', s.layout);
  } catch {}
}

// Open the offscreen compositor for preview/encoding (idempotent, NO ffmpeg).
export function prepareStream() {
  if (streamWin && !streamWin.isDestroyed()) return { ok: true };
  const cfg = getStreamConfig();
  streamWin = createStreamWindow({ width: cfg.width, height: cfg.height, fps: cfg.fps || 30 });
  return { ok: true };
}

// macOS gates camera/mic behind TCC. An offscreen window's getUserMedia never surfaces
// the system prompt, so request access from MAIN (with the Info.plist usage strings) —
// once granted, the compositor window's getUserMedia succeeds. No-op off macOS / when
// already determined.
async function ensureMediaAccess() {
  if (process.platform !== 'darwin' || !systemPreferences.askForMediaAccess) return;
  for (const type of ['camera', 'microphone']) {
    try {
      if (systemPreferences.getMediaAccessStatus(type) !== 'granted') {
        await systemPreferences.askForMediaAccess(type);
      }
    } catch {}
  }
}

// Ref-counted by the Stream tab: while open, the compositor window stays alive so the
// operator can configure inputs and watch the live preview before going live.
export async function openStreamStudio() {
  streamPreviewRefCount++;
  // The offscreen window taps the camera/mic, so it waits for the macOS prompt. The Stream
  // screen itself must not: it stayed blank until the prompt was answered.
  ensureMediaAccess().then(() => { if (streamPreviewRefCount > 0) prepareStream(); });
  return getStreamStudio();
}
export function closeStreamStudio() {
  streamPreviewRefCount = Math.max(0, streamPreviewRefCount - 1);
  maybeTeardownStream();
}
// Tear the compositor down only when nothing needs it (not live AND no tab open).
function maybeTeardownStream() {
  if (streaming || streamPreviewRefCount > 0) return;
  stopStreamCapture();
  closeOutputWindow(streamWin);
  streamWin = null;
}

export async function startStream() {
  const cfg = getStreamConfig();
  if (!cfg.server || !cfg.key) return { ok: false, error: 'Stream server and key are required' };
  if (streaming) return { ok: false, error: 'already streaming' };

  // ffmpeg is only fetched on first YouTube use — make sure it exists.
  emitStreamStatus({ state: 'starting', detail: 'preparing encoder' });
  const ready = await ensureBinaries();
  if (!ready.ok) {
    emitStreamStatus({ state: 'error', detail: ready.error || 'ffmpeg unavailable' });
    return { ok: false, error: ready.error || 'ffmpeg unavailable' };
  }

  prepareStream(); // ensure the compositor window + capture loop exist
  const url = `${String(cfg.server).replace(/\/+$/, '')}/${cfg.key}`;
  streamEncodeConfig = {
    url, fps: cfg.fps || 30,
    videoBitrate: cfg.videoBitrate, audioBitrate: cfg.audioBitrate,
    width: cfg.width, height: cfg.height,
  };
  streaming = true; // the capture loop spawns ffmpeg on the next paint
  // Enable the stream window's own audio tap (external feed + optional Cue media).
  try { safeSend(streamWin, 'stream:audio-tap', true); } catch {}
  return { ok: true };
}

export async function stopStream() {
  if (!streaming && !rtmp.isActive()) { maybeTeardownStream(); return { ok: true }; }
  streaming = false;
  streamLiveSince = null;
  streamEncodeConfig = null;
  try { if (streamWin && !streamWin.isDestroyed()) safeSend(streamWin, 'stream:audio-tap', false); } catch {}
  await rtmp.stop();
  emitStreamStatus({ state: 'idle', detail: null });
  maybeTeardownStream(); // keep the window if a Stream tab is still previewing
  return { ok: true };
}

function createStreamWindow(config) {
  const preload = getOutputPreloadPath();
  const win = new BrowserWindow({
    width: config.width || 1920,
    height: config.height || 1080,
    show: false,
    frame: false,
    backgroundColor: '#000000',
    webPreferences: {
      offscreen: true, preload, contextIsolation: true, nodeIntegration: false,
      sandbox: false, autoplayPolicy: 'no-user-gesture-required',
      // The window is never shown, so Chromium treats it as hidden and throttles its
      // timers + media (the camera <video> stutters/freezes, esp. once the operator
      // switches tabs). Disable throttling so the feed keeps rendering at full rate —
      // essential for a live broadcast that must survive leaving the Stream tab.
      backgroundThrottling: false,
    },
  });
  fullSize(win, config.width || 1920, config.height || 1080);
  // stream=1 turns on the compositor (external feed base + Cue program + PiP/cut).
  // mute=1: locally silent; its audio is its OWN tap (external feed + Cue media),
  // never the in-room program tap. program+graphics on = full Cue program available.
  win.loadFile(getTemplatePath('fullscreen'), { query: { mute: '1', program: '1', graphics: '1', stream: '1' } });
  win.webContents.once('did-finish-load', () => {
    sendStateToWindow(win, {});            // sync the current Cue program
    sendGraphicToWindow(win, 'stream');    // stream-targeted broadcast graphics
    pushStreamConfig();                    // input devices + layout
    startStreamCapture(win, config);
    if (streaming) { try { safeSend(win, 'stream:audio-tap', true); } catch {} }
  });
  // Clear the capture timer when the window goes away (it would otherwise survive and
  // early-return every tick) and drop the reference.
  win.on('closed', () => {
    if (streamCapture && streamCapture.win === win) stopStreamCapture();
    if (win === streamWin) streamWin = null;
  });
  attachRecovery(win, {
    key: 'stream', kind: 'stream', channelName: 'Stream',
    rebuild: () => rebuildStreamWindow(win),
    // Looping compositor: stop cleanly rather than leave Cue saying "live" while the
    // encoder is fed a stale frame.
    onGiveUp: async () => {
      if (streamWin === win) { stopStreamCapture(); streamWin = null; }
      closeOutputWindow(win);
      await stopStream();
      // stoppedOnError: the online audience lost the feed without the operator pressing
      // Stop — the transport bar keeps a "Stream stopped" chip up until it's looked at.
      emitStreamStatus({ state: 'error', detail: 'The stream compositor kept crashing, so the stream was stopped', stoppedOnError: true });
    },
  });
  return win;
}

// Compositor crashed/hung: rebuild it. If ffmpeg is already running we KEEP it — the
// new capture loop adopts the active encoder (see tick) and the same-size frames keep
// flowing. If recovery gave up, rebuildStreamWindow is not called (see onGaveUp).
function rebuildStreamWindow(oldWin) {
  if (streamWin !== oldWin) return;       // superseded
  stopStreamCapture();
  streamWin = null;
  closeOutputWindow(oldWin);
  if (streaming || streamPreviewRefCount > 0) prepareStream();
}

function startStreamCapture(win, config) {
  const fps = config.fps || 30;
  const frameMs = Math.round(1000 / fps);
  win.webContents.setFrameRate(fps);
  win.webContents.startPainting();

  // The 'paint' event only fires when the offscreen compositor produces a new frame —
  // a largely-static scene coalesces paints, so feeding ffmpeg straight from 'paint'
  // delivers fewer than `fps` frames with gaps, which starves YouTube ("not receiving
  // enough video" → viewer buffering). Instead we cache the LATEST painted frame and
  // pump it to the encoder at a STEADY fps from a timer, duplicating the last frame
  // when no new paint arrived → true CFR, no starvation.
  let lastBitmap = null;   // Buffer (BGRA) — copied in onPaint so it stays valid
  let lastImage = null;    // NativeImage for preview resize (best-effort)
  let lastW = 0, lastH = 0;
  let rtmpReady = false;
  let rtmpStarting = false;
  let lastPreviewAt = 0;
  let lastHealthAt = 0;
  // Stream-tab PREVIEW thumbnail only — the live stream is the full-resolution buffer
  // at the target fps/bitrate, so preview sharpness does NOT reflect stream quality.
  const PREVIEW_MS = 100;
  const PREVIEW_W = 1280;

  const onPaint = (_e, _dirty, image) => {
    const { width, height } = image.getSize();
    if (width <= 0 || height <= 0) return;
    lastImage = image; lastW = width; lastH = height;
    try { lastBitmap = image.toBitmap(); } catch {}
  };
  win.webContents.on('paint', onPaint);

  let lastDrawAt = 0;
  let drawFps = fps;
  const tick = async () => {
    if (win.isDestroyed()) return;
    // Off air, only the Stream tab's preview looks at this: draw as often as that does.
    const wantFps = streaming ? fps : Math.min(fps, 1000 / PREVIEW_MS);
    if (wantFps !== drawFps) { drawFps = wantFps; win.webContents.setFrameRate(drawFps); }
    if (!streaming && Date.now() - lastDrawAt < PREVIEW_MS - frameMs / 2) return;
    lastDrawAt = Date.now();
    win.webContents.invalidate(); // every tick: left to paint itself, video lags sound by up to 0.5 s
    if (!lastBitmap) return;

    if (streaming && streamEncodeConfig) {
      // Spawn ffmpeg on the FIRST real frame so -video_size matches the actual surface.
      // A rebuilt compositor window inherits a still-running ffmpeg: adopt it rather
      // than calling start() (which would fail with 'already streaming' forever).
      if (!rtmpReady && !rtmpStarting && rtmp.isActive()) rtmpReady = true;
      if (!rtmpReady && !rtmpStarting) {
        rtmpStarting = true;
        const res = await rtmp.start(
          { ...streamEncodeConfig, width: lastW, height: lastH, sampleRate: 48000, channels: 2 },
          (s) => emitStreamStatus(s),
        );
        rtmpStarting = false;
        rtmpReady = !!res.ok;
      }
      if (rtmpReady) rtmp.writeVideo(lastBitmap); // every tick → steady CFR to YouTube
    } else {
      rtmpReady = false; // reset so a subsequent Go Live re-spawns the encoder
    }

    const now = Date.now();
    // Push stream health (dropped/sent frame counts) once a second so the Stream tab
    // can show whether the connection/encoder is keeping up.
    if (streaming && rtmpReady && now - lastHealthAt >= 1000) {
      lastHealthAt = now;
      emitStreamStatus(rtmp.getStatus());
    }
    if (streamPreviewRefCount > 0 && now - lastPreviewAt >= PREVIEW_MS && lastImage) {
      lastPreviewAt = now;
      try {
        const small = lastImage.resize({ width: PREVIEW_W });
        notifyMainWindow('output:stream-preview', `data:image/jpeg;base64,${small.toJPEG(82).toString('base64')}`);
      } catch {}
    }
  };

  const timer = setInterval(tick, frameMs);
  streamCapture = { win, onPaint, timer };
}

function stopStreamCapture() {
  if (!streamCapture) return;
  clearInterval(streamCapture.timer);
  if (streamCapture.win && !streamCapture.win.isDestroyed()) {
    try {
      streamCapture.win.webContents.off('paint', streamCapture.onPaint);
      streamCapture.win.webContents.stopPainting();
    } catch {}
  }
  streamCapture = null;
}

// Transport command from the operator: play / pause / restart.
export function mediaControl(action) {
  if (!transport.active) return;
  const now = Date.now();
  if (action === 'pause') {
    if (transport.pausedAt == null) transport.pausedAt = now;
  } else if (action === 'play') {
    if (transport.pausedAt != null) {
      transport.startAt += now - transport.pausedAt; // keep elapsed continuous
      transport.pausedAt = null;
    }
  } else if (action === 'restart') {
    transport.startAt = now;
    transport.pausedAt = null;
  }
  broadcastTransport();
}

// Scrub to an absolute position (seconds). Preserves the paused state.
export function mediaSeek(pos) {
  if (!transport.active || !Number.isFinite(pos)) return;
  const now = Date.now();
  const rate = transport.rate || 1;
  transport.startAt = now - (pos / rate) * 1000;
  if (transport.pausedAt != null) transport.pausedAt = now;
  broadcastTransport();
}

// Toggle program (audience) audio. Stage + operator preview stay silent always.
export function mediaSetMuted(muted) {
  transport.muted = !!muted;
  broadcastTransport();
}

// Toggle native looping live, without restarting the clip. Output players read
// transport.loop and update the <video> loop attribute in place (see media-player.js).
export function mediaSetLoop(loop) {
  if (!transport.active) return;
  transport.loop = !!loop;
  broadcastTransport();
}

// Operator playback speed. Rebase startAt so the CURRENT position is continuous
// across the rate change (no jump), then every player adopts the new baseline rate.
export function mediaSetRate(rate) {
  if (!transport.active) return;
  const r = Number(rate);
  if (!Number.isFinite(r) || r <= 0) return;
  const now = Date.now();
  const ref = transport.pausedAt != null ? transport.pausedAt : now;
  const oldRate = transport.rate || 1;
  transport.startAt = ref - (ref - transport.startAt) * (oldRate / r);
  transport.rate = r;
  broadcastTransport();
}

// Re-open all active channel windows (used when toggling outputs back on).
async function reopenAllChannels() {
  const db = getDb();
  const channels = db.prepare('SELECT * FROM output_channels WHERE active = 1').all();
  for (const channel of channels) {
    if (channel.type === 'ndi') {
      const key = `ndi-${channel.id}`;
      if (!windows.has(key)) {
        const win = createNdiWindow(channel);
        if (win) windows.set(key, win);
      }
      continue;
    }
    const monitors = db
      .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1')
      .all(channel.id);
    for (const monitor of monitors) {
      if (!windows.has(monitor.id)) {
        const win = createMonitorWindow(channel, monitor);
        if (win) windows.set(monitor.id, win);
      }
    }
  }
  updateAudioTapState();
}

// Toggle all output BrowserWindows on or off.
export async function setOutputsEnabled(enabled) {
  if (outputsEnabled === enabled) return;
  outputsEnabled = enabled;

  // Push the flag change immediately so listeners (operator UI, network remote)
  // reflect it without waiting for the window open/close work below — opening
  // BrowserWindows is slow and would otherwise make the indicator feel laggy.
  notifyMainWindow('output:state-changed', getState());

  if (!enabled) {
    for (const [key, win] of windows) {
      if (typeof key === 'string' && key.startsWith('ndi-')) {
        stopNdiCapture(parseInt(key.slice(4)));
      }
      closeOutputWindow(win);
    }
    windows.clear();
    syncLiveInput(); // outputs off → release the NDI input (and its tally)
  } else {
    await reopenAllChannels();
    // Restore current display mode on newly opened windows.
    if (state.displayMode !== 'idle') sendCurrentState();
    syncLiveInput();
  }

  notifyMainWindow('output:state-changed', getState());
}

export function getState() {
  return {
    isLive: state.displayMode !== 'idle',
    displayMode: state.displayMode,
    livePayload: state.livePayload,
    activeWindows: [...windows.values()].filter((w) => w && !w.isDestroyed() && !w._cueCrashed).length,
    activeChannels: [...windows.keys()],
    outputsEnabled,
    transport: { ...transport },
    overlay: { ...overlay },
  };
}

export function setMainWindow(win) {
  mainWindowRef = win;
}

export function setRemoteStateListener(cb) {
  remoteStateCb = cb;
}

// Returns { path, fromOverride }. fromOverride is true only when THIS channel's own
// logo_override_id resolved — the global fallback reports false. The lower-third template
// shows a logo only on an override (no global fallback), so it needs the distinction.
function resolveLogo(channel) {
  const db = getDb();
  if (channel.logo_override_id) {
    const a = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(channel.logo_override_id);
    if (a) return { path: a.path, fromOverride: true };
  }
  const setting = db.prepare('SELECT value FROM settings WHERE key = ?').get('global_logo_id');
  if (setting) {
    const mediaId = JSON.parse(setting.value);
    const a = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(mediaId);
    if (a) return { path: a.path, fromOverride: false };
  }
  return { path: null, fromOverride: false };
}

// Flat background cascade: lock → slot override → the item's own theme → song default → effective theme
// (item→service→app) → legacy per-surface global → black. (Renderer
// OperatorView.resolveBackground is the live source of truth; this mirror keeps the
// exported helper honest. Best-effort: it resolves a theme's media background_id, not
// an unresolved bgRef download.)
export function resolveBackground(item) {
  const db = getDb();
  const pathOf = (id) => {
    if (!id) return null;
    const a = db.prepare('SELECT * FROM media_assets WHERE id = ?').get(id);
    return a ? a.path : null;
  };
  const settingOf = (k) => {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
    return r ? JSON.parse(r.value) : null;
  };
  const themeBgPath = (themeId) => {
    if (!themeId) return null;
    const t = db.prepare('SELECT background_id FROM themes WHERE id = ?').get(themeId);
    return t ? pathOf(t.background_id) : null;
  };
  // Locked song: its own default is pinned above everything (override + global ignored).
  if (item.item_type === 'song' && item.song?.background_locked) {
    return pathOf(item.song.default_background_id);
  }
  if (item.background_override_id) return pathOf(item.background_override_id);
  // A theme set on this item beats the song's own background.
  const itemBg = themeBgPath(item.theme_override_id);
  if (itemBg) return itemBg;
  if (item.item_type === 'song' && !item.theme_override_id && item.song?.default_background_id) {
    const p = pathOf(item.song.default_background_id);
    if (p) return p;
    // fall through to the theme / live global below
  }
  // Effective theme background (item override → service → per-kind app default → app default).
  const kindDefault = item.item_type === 'song' ? settingOf('default_theme_id_song')
    : item.item_type === 'scripture' ? settingOf('default_theme_id_scripture')
    : (item.item_type === 'slide' || item.item_type === 'presentation') ? settingOf('default_theme_id_slide') : null;
  const effThemeId = item.theme_override_id || item.service_theme_id || kindDefault || settingOf('default_theme_id') || null;
  const tb = themeBgPath(effThemeId);
  if (tb) return tb;
  // Legacy per-surface global default (fallback for installs with no theme set).
  if (item.item_type === 'song') return pathOf(settingOf('global_bg_song_id'));
  if (item.item_type === 'scripture') return pathOf(settingOf('global_bg_scripture_id'));
  if (item.item_type === 'slide' || item.item_type === 'presentation') return pathOf(settingOf('global_bg_slide_id'));
  return null;
}

function getAllStageWindows() {
  // Detect by loaded URL rather than DB template value — avoids misses from
  // type coercion, stale cache, or windows opened before the template column
  // was set correctly.
  const wins = [];
  for (const [, win] of windows) {
    if (!win || win.isDestroyed()) continue;
    try {
      if (win.webContents.getURL().includes('stage.html')) wins.push(win);
    } catch {}
  }
  return wins;
}

function sendStageState(win, channel) {
  safeSend(win, 'stage:timer',    { ...stageState.timer });
  safeSend(win, 'stage:message',  { text: stageState.message });
  safeSend(win, 'stage:schedule', { scheduled: stageState.scheduled });
  // Per-channel layout — the window builds its DOM from this. NULL column → default.
  if (channel) {
    const layout = getStageLayout(channel.id);
    safeSend(win, 'stage:layout', { channelId: channel.id, elements: layout.elements });
  }
}

// Push the scheduled-message list to every stage window AND the operator (so its
// pending list stays live). The anchors are absolute — windows tick them locally.
function broadcastStageSchedule() {
  for (const win of getAllStageWindows()) {
    safeSend(win, 'stage:schedule', { scheduled: stageState.scheduled });
  }
  notifyMainWindow('stage:schedule', { scheduled: stageState.scheduled });
}

// Drop messages whose clearAt has passed (keeps the operator's pending list tidy).
// Driven by a single setTimeout aimed at the next boundary — event-driven, never
// a per-second poll.
function pruneStageSchedule() {
  const before = stageState.scheduled.length;
  stageState.scheduled = pruneExpired(stageState.scheduled, Date.now());
  if (stageState.scheduled.length !== before) broadcastStageSchedule();
  scheduleNextStagePrune();
}

function scheduleNextStagePrune() {
  if (stagePruneTimer) { clearTimeout(stagePruneTimer); stagePruneTimer = null; }
  const delay = nextPruneDelay(stageState.scheduled, Date.now());
  if (delay == null) return;
  stagePruneTimer = setTimeout(pruneStageSchedule, Math.max(250, delay));
}

export function getStageSchedule() {
  return stageState.scheduled;
}

// Schedule a timed message. `afterSeconds` → countdown from now; `atHour`/`atMinute`
// → next occurrence of that wall-clock time; `clearAfter` (seconds) → auto-clear that
// long after it appears. Main resolves the absolute showAt/clearAt once here.
export function scheduleStageMessage({ text, afterSeconds, atHour, atMinute, clearAfter } = {}) {
  const t = (text ?? '').trim();
  if (!t) return stageState.scheduled;
  const { showAt, clearAt } = resolveAnchors({ afterSeconds, atHour, atMinute, clearAfter }, Date.now());
  const entry = { id: stageScheduleSeq++, text: t, showAt, clearAt };
  stageState.scheduled = [...stageState.scheduled, entry].sort((a, b) => a.showAt - b.showAt);
  broadcastStageSchedule();
  scheduleNextStagePrune();
  return stageState.scheduled;
}

export function unscheduleStageMessage(id) {
  stageState.scheduled = stageState.scheduled.filter((m) => m.id !== id);
  broadcastStageSchedule();
  scheduleNextStagePrune();
  return stageState.scheduled;
}

export function setStageMessage(text) {
  stageState.message = text ?? '';
  for (const win of getAllStageWindows()) {
    safeSend(win, 'stage:message', { text: stageState.message });
  }
  notifyMainWindow('stage:message', { text: stageState.message });
}

export function getStageMessage() {
  return { text: stageState.message };
}

// Persist the global lower-third font scale (percent) and push it live so any
// on-air lower-third updates immediately with no reload. fullscreen output is
// unaffected (it ignores `ltFontScale`).
export function setLowerthirdFontScale(pct) {
  const n = Math.max(1, Math.min(150, Math.round(Number(pct) || 100)));
  lowerthirdFontScale = n;
  getDb().prepare(
    'INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value'
  ).run('lowerthird_font_scale', JSON.stringify(n));
  resendTextSizing();
  return n;
}

export function setTextFit(fit) {
  if (!TEXT_FITS.includes(fit)) return;
  setSetting('text_fit', fit);
  resendTextSizing();
}

// Re-broadcast the current slide (no transition) so live windows re-size now. Not for a clip
// or live input: they have no words, and a re-send would restart the player.
function resendTextSizing() {
  const p = state.livePayload;
  if (state.displayMode === 'content' && p && !p.media && !p.liveInput) {
    for (const win of getAllOutputWindows()) {
      if (win.isDestroyed()) continue;
      safeSend(win, 'slide:update', {
        ...state.livePayload, type: 'content',
        transport: { ...transport }, transition: { type: 'none' },
        ...textSizing(),
      });
    }
  }
  notifyMainWindow('output:state-changed', getState());
}

export function stageTimerCmd(action, seconds) {
  const t = stageState.timer;
  if (action === 'set') {
    t.totalSeconds     = seconds;
    t.remainingSeconds = seconds;
    t.running          = false;
    t.startedAt        = null;
  } else if (action === 'start') {
    if (!t.running) {
      t.startedAt = Date.now();
      t.running   = true;
    }
  } else if (action === 'pause') {
    if (t.running && t.startedAt) {
      const elapsed = (Date.now() - t.startedAt) / 1000;
      t.remainingSeconds = Math.max(0, t.remainingSeconds - elapsed);
      t.running   = false;
      t.startedAt = null;
    }
  } else if (action === 'reset') {
    t.remainingSeconds = t.totalSeconds;
    t.running          = false;
    t.startedAt        = null;
  }
  for (const win of getAllStageWindows()) {
    safeSend(win, 'stage:timer', { ...t });
  }
  notifyMainWindow('stage:timer', { ...t });
}

export function getStageTimer() {
  return { ...stageState.timer };
}

// ── Stage display layout (per-channel) + presets ──────────────────────────────
// The stage/confidence monitor is a free-form set of positioned elements (each box in
// PERCENT of a 1920×1080 frame). Each channel of template 'stage' carries its own layout
// in output_channels.stage_layout_json (NULL → the built-in default below, which
// reproduces the previous fixed look so existing stage channels are visually unchanged).
// Reusable named layouts live in the `stage_presets` setting. Clock/timer/elapsed/video/
// message elements tick LOCALLY in the output template (resolved against Date.now()) — no
// per-second IPC. Same WYSIWYG-box discipline as the stream layout above.
// The defaults and the clean-up rules are in shared/stage-layout.js, the drawing in output/stage-core.js.

// Resolve every open stage window belonging to a channel (screen windows are keyed by
// monitor id, NDI by `ndi-<id>` — mirror setChannelContentMode's lookup).
function getChannelStageWindows(channelId) {
  const db = getDb();
  const channel = db.prepare('SELECT * FROM output_channels WHERE id = ?').get(channelId);
  if (!channel) return [];
  const wins = [];
  if (channel.type === 'ndi') {
    const w = windows.get(`ndi-${channelId}`);
    if (w && !w.isDestroyed()) wins.push(w);
  } else {
    const monitors = db.prepare('SELECT * FROM channel_monitors WHERE channel_id = ? AND active = 1').all(channelId);
    for (const m of monitors) { const w = windows.get(m.id); if (w && !w.isDestroyed()) wins.push(w); }
  }
  return wins;
}

export function getStageLayout(channelId) {
  let parsed = null;
  try {
    const row = getDb().prepare('SELECT stage_layout_json FROM output_channels WHERE id = ?').get(channelId);
    if (row && row.stage_layout_json) parsed = JSON.parse(row.stage_layout_json);
  } catch {}
  return normalizeStageLayout(parsed);
}

export function setStageLayout(channelId, layout) {
  const norm = normalizeStageLayout(layout);
  getDb().prepare('UPDATE output_channels SET stage_layout_json = ? WHERE id = ?').run(JSON.stringify(norm), channelId);
  const msg = { channelId: Number(channelId), elements: norm.elements };
  for (const win of getChannelStageWindows(channelId)) {
    try { safeSend(win, 'stage:layout', msg); } catch {}
  }
  notifyMainWindow('stage:layout', msg);
  return norm;
}

export function getStagePresets() {
  const arr = getSetting('stage_presets');
  return Array.isArray(arr) ? arr.map((p) => ({ id: p.id, name: p.name, layout: normalizeStageLayout(p.layout) })) : [];
}
export function saveStagePreset(preset) {
  preset = preset || {};
  const list = getStagePresets();
  const id = preset.id || `sp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const entry = { id, name: String(preset.name || 'Untitled').slice(0, 60), layout: normalizeStageLayout(preset.layout) };
  const idx = list.findIndex((p) => p.id === id);
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  setSetting('stage_presets', list);
  return { presets: list, id };
}
export function deleteStagePreset(id) {
  const list = getStagePresets().filter((p) => p.id !== id);
  setSetting('stage_presets', list);
  return list;
}

function notifyMainWindow(channel, ...args) {
  try {
    if (mainWindowRef && !mainWindowRef.isDestroyed() && !mainWindowRef.webContents.isDestroyed()) {
      mainWindowRef.webContents.send(channel, ...args);
    }
  } catch (err) {
    console.warn(`[Output] notify '${channel}' failed:`, err && err.message ? err.message : err);
  }
  if (channel === 'output:state-changed') troublesSoon();
  // Mirror display-state changes to the network-control remote (reads getState itself).
  if (channel === 'output:state-changed' && remoteStateCb) {
    try { remoteStateCb(); } catch {}
  }
}

// ── Broadcast graphics overlay ────────────────────────────────────────────────
// Independent of the program slide bus. Dispatched only to lower-third windows
// (detected by loaded URL, like getAllStageWindows) so the fullscreen program is
// untouched. The operator renderer follows output:overlay-changed for live state.
//
// Each slot carries a `target` ('all' | 'screen' | 'ndi') so a graphic can be
// routed to the in-room screens, the online NDI feed, or both. Every lower-third
// window therefore receives a per-window FILTERED overlay (only the slots whose
// target matches that window's kind), not the raw overlay object.

// The overlay renders on every program output (fullscreen + lower-third), so an
// In-Room graphic overlays the main auditorium output and an Online graphic overlays
// the NDI feed. Stage/confidence monitors are excluded. Kind comes from the
// windows-map key: numeric keys are monitor windows (screen / in-room); 'ndi-…'
// keys are NDI windows (online).
function getGraphicsWindowInfos() {
  const infos = [];
  for (const [key, win] of windows) {
    if (!win || win.isDestroyed()) continue;
    try {
      const url = win.webContents.getURL();
      if (!url.includes('fullscreen.html') && !url.includes('lowerthird.html')) continue;
    } catch { continue; }
    const kind = (typeof key === 'string' && key.startsWith('ndi-')) ? 'ndi' : 'screen';
    infos.push({ win, kind });
  }
  // The stream window is its own destination kind so its overlay can be targeted
  // independently from the in-room screens and the NDI feed.
  if (streamWin && !streamWin.isDestroyed()) infos.push({ win: streamWin, kind: 'stream' });
  return infos;
}

// Where the countdown's music is, so a screen that takes the sound over carries on from there: { path, at (when it began), pausedAt }.
let music = null;
function musicNow() {
  const c = overlay.countdown.screen, now = Date.now();
  if (!c?.mode || !c.audioPath) music = null;
  else if (music?.path !== c.audioPath) music = { path: c.audioPath, at: now, pausedAt: c.paused ? now : null };
  else if (c.paused) music.pausedAt ??= now;
  else if (music.pausedAt) { music.at += now - music.pausedAt; music.pausedAt = null; }
  return music;
}

function overlayForKind(kind) {
  return {
    ...(kind === 'screen' ? { music: musicNow() } : {}),
    nameTitle: overlay.nameTitle[kind],
    ticker:    overlay.ticker[kind],
    custom:    overlay.custom[kind],
    countdown: overlay.countdown[kind],
  };
}

// Sync one newly opened lower-third window. `kind` is known by the caller
// (createMonitorWindow → 'screen', createNdiWindow → 'ndi').
function sendGraphicToWindow(win, kind = 'screen') {
  if (win.isDestroyed()) return;
  safeSend(win, 'graphic:update', overlayForKind(kind));
}

function broadcastGraphic() {
  for (const { win, kind } of getGraphicsWindowInfos()) {
    try { safeSend(win, 'graphic:update', overlayForKind(kind)); } catch {}
  }
  mirrorOverlay = overlayForKind('screen');
  emitProgramChange({ overlay: mirrorOverlay });
  notifyMainWindow('output:overlay-changed', { ...overlay });
  // Push STATE to the network-control remote so its graphics list reflects what's
  // live (notifyMainWindow only relays 'output:state-changed', not overlay changes).
  if (remoteStateCb) { try { remoteStateCb(); } catch {} }
}

// A positive autoDismissSec auto-hides the graphic that many seconds after it airs;
// `dismissAt` (absolute ms) rides the slot for operator-side display only.
function dismissFields(data) {
  const sec = Number(data && data.autoDismissSec) || 0;
  return sec > 0 ? { autoDismissSec: sec, dismissAt: Date.now() + sec * 1000 } : { autoDismissSec: null, dismissAt: null };
}

export function graphicShow(data) {
  const value = data && (data.name || data.title)
    ? { id: data.id ?? null, name: data.name ?? '', title: data.title ?? '', style: data.style ?? null, target: data.target || 'all', bgPath: data.bgPath || null, bgFit: data.bgFit || null, ...dismissFields(data) }
    : null;
  setSlot('nameTitle', value, data && data.target);
  applyDismiss('nameTitle', value, value && value.autoDismissSec, data && data.target);
  broadcastGraphic();
}

export function graphicHide(target) {
  setSlot('nameTitle', null, target);
  for (const kind of kindsForTarget(target)) clearDismiss('nameTitle', kind);
  broadcastGraphic();
}

export function tickerShow(data) {
  const value = data && data.text
    ? { id: data.id ?? null, text: data.text, speed: Number.isFinite(data.speed) ? data.speed : 100, style: data.style ?? null, target: data.target || 'all', bgPath: data.bgPath || null, bgFit: data.bgFit || null, ...dismissFields(data) }
    : null;
  setSlot('ticker', value, data && data.target);
  applyDismiss('ticker', value, value && value.autoDismissSec, data && data.target);
  broadcastGraphic();
}

export function tickerHide(target) {
  setSlot('ticker', null, target);
  for (const kind of kindsForTarget(target)) clearDismiss('ticker', kind);
  broadcastGraphic();
}

export function customShow(data) {
  const value = data && data.html
    ? { id: data.id ?? null, html: String(data.html), target: data.target || 'all', bgPath: data.bgPath || null, bgFit: data.bgFit || null, ...dismissFields(data) }
    : null;
  setSlot('custom', value, data && data.target);
  applyDismiss('custom', value, value && value.autoDismissSec, data && data.target);
  broadcastGraphic();
}

export function customHide(target) {
  setSlot('custom', null, target);
  for (const kind of kindsForTarget(target)) clearDismiss('custom', kind);
  broadcastGraphic();
}

// ── Take a SAVED graphic live by id (network remote) ──────────────────────────
// The phone/Companion remote can fire a stored graphic without the operator UI:
// read the row (+ background join), parse its style, and dispatch to the matching
// kind's show(). This mirrors GraphicsPanel.take() so remote + operator agree.
// Minimal HTML-escape + placeholder fill (mirrors GraphicsEditor.fillPlaceholders,
// the renderer helper the operator's custom-graphic Take path uses).
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fillPlaceholders(html, vals = {}) {
  return String(html || '')
    .replace(/\{\{\s*name\s*\}\}/gi, escHtml(vals.name))
    .replace(/\{\{\s*title\s*\}\}/gi, escHtml(vals.title))
    .replace(/\{\{\s*text\s*\}\}/gi, escHtml(vals.text));
}

// `target` is optional — undefined falls back to the graphic's own saved destination
// (defaults to 'ndi'). Returns false for an unknown id or unrecognised kind.
export function graphicShowById(id, target) {
  const g = getDb().prepare(`
      SELECT gr.*, m.path AS background_path
      FROM graphics gr LEFT JOIN media_assets m ON m.id = gr.background_media_id
      WHERE gr.id = ?
    `).get(Number(id));
  if (!g) return false;
  let style = {};
  try { style = g.style_json ? JSON.parse(g.style_json) : {}; } catch {}
  const tgt = target || g.target || 'ndi';
  const autoDismissSec = Number(style.autoDismissSec) || 0;
  const bgPath = g.background_path || null;
  const bgFit = style.bgFit || null;
  switch (g.kind) {
    case 'lower_third':
      graphicShow({ id: g.id, name: g.name, title: g.title, style, target: tgt, autoDismissSec, bgPath, bgFit });
      return true;
    case 'ticker':
      tickerShow({ id: g.id, text: g.text, speed: g.speed, style, target: tgt, autoDismissSec, bgPath, bgFit });
      return true;
    case 'countdown':
      countdownShow({
        id: g.id, mode: style.mode, source: style.source, durationSec: style.durationSec,
        targetClock: style.targetClock, format: style.format, showSeconds: style.showSeconds,
        label: g.text || '', endMessage: style.endMessage || '', onEnd: style.onEnd || 'hold',
        onEndMediaId: style.onEndMediaId || null,
        audioMediaId: style.audioMediaId || null, audioLoop: !!style.audioLoop,
        style: { time: style.time, message: style.message }, target: tgt, bgPath, bgFit,
      });
      return true;
    case 'custom':
      customShow({ id: g.id, html: fillPlaceholders(g.html, g), target: tgt, autoDismissSec, bgPath, bgFit });
      return true;
    default:
      return false;
  }
}

// Clear a saved graphic by id — hides its kind's slot on `target` (default 'all',
// so it clears wherever it's live). Returns false for an unknown id/kind.
export function graphicClearById(id, target = 'all') {
  const g = getDb().prepare('SELECT kind FROM graphics WHERE id = ?').get(Number(id));
  if (!g) return false;
  switch (g.kind) {
    case 'lower_third': graphicHide(target);   return true;
    case 'ticker':      tickerHide(target);     return true;
    case 'countdown':   countdownHide(target);  return true;
    case 'custom':      customHide(target);     return true;
    default: return false;
  }
}

// The destination kinds where countdown `id` is the CURRENT live occupant, collapsed
// to a fire target ('all' | one kind | array). null if it isn't live anywhere — so a
// pause/resume never touches a different countdown running on another destination.
function liveCountdownTarget(id) {
  const n = Number(id);
  const dests = OVERLAY_KINDS.filter((k) => overlay.countdown[k] && overlay.countdown[k].id === n);
  if (!dests.length) return null;
  if (dests.length === OVERLAY_KINDS.length) return 'all';
  return dests.length === 1 ? dests[0] : dests;
}

// Pause / resume a live SAVED countdown by id (network remote). Only countdowns can be
// paused; returns false if the id isn't a live countdown.
export function graphicPauseById(id) {
  const t = liveCountdownTarget(id);
  if (!t) return false;
  countdownPause(t);
  return true;
}
export function graphicResumeById(id) {
  const t = liveCountdownTarget(id);
  if (!t) return false;
  countdownResume(t);
  return true;
}

// Next epoch-ms for a wall-clock "HH:MM" today; if already past, roll to tomorrow.
function nextClockTime(hhmm) {
  const [h, m] = String(hhmm || '').split(':').map((n) => parseInt(n, 10));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return Date.now();
  const t = new Date();
  t.setHours(h, m, 0, 0);
  if (t.getTime() <= Date.now()) t.setDate(t.getDate() + 1);
  return t.getTime();
}

// Countdown / count-up / clock graphic. The output template owns the per-second
// tick (see graphics-overlay.js); the bus only resolves and carries the anchor
// time so a window opened mid-countdown still lands on the right value. mode:
// 'countdown' (endsAt) | 'countup' (startAt) | 'clock' (no anchor).
export function countdownShow(data) {
  if (!data || !data.mode) { setSlot('countdown', null, data && data.target); broadcastGraphic(); return; }
  const slot = {
    id:      data.id ?? null,
    mode:    data.mode,
    label:   data.label ?? '',
    endMessage: data.endMessage ?? '',
    onEnd:   data.onEnd || 'hold',
    format:  data.format || '24h',
    showSeconds: data.showSeconds !== false,
    style:   data.style ?? null,
    target:  data.target || 'all',
    bgPath:  data.bgPath || null,
    bgFit:   data.bgFit || null,
    onEndMediaId:   data.onEndMediaId || null,
    onEndMediaPath: null, // resolved below
    // Retain the authoring spec (alongside the resolved anchor below) so a Scene can
    // re-resolve the timer to a FRESH anchor on recall (a stored absolute endsAt would
    // be stale by the time the scene is applied). Ignored by the output template.
    source:      data.source ?? null,
    targetClock: data.targetClock ?? null,
    durationSec: Number.isFinite(Number(data.durationSec)) ? Number(data.durationSec) : null,
    // Optional in-room audio track that plays while the timer is live (tied to
    // take/stop/pause). audioPath is resolved from the DB so the output template
    // needs no DB access; the id/loop are retained for Scene re-fire.
    audioMediaId: data.audioMediaId || null,
    audioLoop:    !!data.audioLoop,
    audioPath:    null, // resolved below
  };
  if (slot.audioMediaId) {
    const row = getDb().prepare('SELECT path FROM media_assets WHERE id = ?').get(Number(slot.audioMediaId));
    slot.audioPath = row ? row.path : null;
  }
  if (data.mode === 'countdown') {
    slot.endsAt = data.source === 'target'
      ? nextClockTime(data.targetClock)
      : Date.now() + Math.max(0, Number(data.durationSec) || 0) * 1000;
  } else if (data.mode === 'countup') {
    slot.startAt = Date.now();
  }
  // Resolve onEndMediaPath from the DB so the output template doesn't need DB access.
  if (slot.onEnd === 'media' && slot.onEndMediaId) {
    const row = getDb().prepare('SELECT path FROM media_assets WHERE id = ?').get(Number(slot.onEndMediaId));
    slot.onEndMediaPath = row ? row.path : null;
  }
  setSlot('countdown', slot, data.target);
  // Arm an end-action timer for countdown mode. 'hold' and 'overflow' are
  // template-only (no main-process side-effect), so only arm for the others.
  if (cdEndTimer) { clearTimeout(cdEndTimer); cdEndTimer = null; }
  if (slot.mode === 'countdown' && slot.onEnd !== 'hold' && slot.onEnd !== 'overflow') {
    const delay = slot.endsAt - Date.now();
    if (delay >= 0) {
      const capturedSlot = { ...slot };
      cdEndTimer = setTimeout(() => { cdEndTimer = null; handleCountdownEnd(capturedSlot); }, delay);
    }
  }
  broadcastGraphic();
}

function handleCountdownEnd(slot) {
  switch (slot.onEnd) {
    case 'clear':
      countdownHide(slot.target);
      break;
    case 'loop':
      // Re-fire from the same authoring spec — endsAt gets a fresh resolution.
      countdownShow(slot);
      break;
    case 'media':
      if (slot.onEndMediaPath) {
        // Transition to fullscreen media: keep the slot (so the background layer
        // stays active) but null out `mode` so the countdown text elements hide.
        // The output template and operator preview both key on mode to show text.
        setSlot('countdown', { ...slot, mode: null, bgPath: slot.onEndMediaPath, bgFit: 'cover' }, slot.target);
        broadcastGraphic();
      } else {
        countdownHide(slot.target);
      }
      break;
    default:
      break;
  }
}

export function countdownHide(target) {
  if (cdEndTimer) { clearTimeout(cdEndTimer); cdEndTimer = null; }
  setSlot('countdown', null, target);
  broadcastGraphic();
}

// Pause a live countdown/count-up: freeze the displayed time by stamping `frozenAt`
// (a host-epoch timestamp, like endsAt/startAt) — the output template renders against
// frozenAt instead of Date.now() while paused, so no per-second stream is needed (the
// countdown guard rail holds). Clock mode has no elapsed to freeze, so it's skipped.
// setSlot shares one value object across targeted kinds, so clone per kind before
// mutating. Freeze the end-action timer too — it must not fire mid-pause.
export function countdownPause(target) {
  const now = Date.now();
  let changed = false;
  for (const kind of kindsForTarget(target)) {
    const s = overlay.countdown[kind];
    if (!s || !s.mode || s.mode === 'clock' || s.paused) continue;
    overlay.countdown[kind] = { ...s, paused: true, frozenAt: now };
    changed = true;
  }
  if (!changed) return;
  if (cdEndTimer) { clearTimeout(cdEndTimer); cdEndTimer = null; }
  broadcastGraphic();
}

// Resume a paused countdown/count-up: shift the anchor forward by the paused duration
// so the remaining/elapsed time continues from where it froze, then re-arm the single
// end-action timer against the resumed countdown (last one wins, matching countdownShow).
export function countdownResume(target) {
  const now = Date.now();
  let resumed = null;
  for (const kind of kindsForTarget(target)) {
    const s = overlay.countdown[kind];
    if (!s || !s.paused) continue;
    const delta = now - (s.frozenAt || now);
    const next = { ...s, paused: false, frozenAt: null };
    if (typeof next.endsAt === 'number')  next.endsAt  += delta;
    if (typeof next.startAt === 'number') next.startAt += delta;
    overlay.countdown[kind] = next;
    resumed = next;
  }
  if (!resumed) return;
  if (cdEndTimer) { clearTimeout(cdEndTimer); cdEndTimer = null; }
  if (resumed.mode === 'countdown' && resumed.onEnd !== 'hold' && resumed.onEnd !== 'overflow') {
    const delay = resumed.endsAt - Date.now();
    if (delay >= 0) {
      const capturedSlot = { ...resumed };
      cdEndTimer = setTimeout(() => { cdEndTimer = null; handleCountdownEnd(capturedSlot); }, delay);
    }
  }
  broadcastGraphic();
}

export function getOverlay() {
  return { ...overlay };
}

// ── Scenes — one-press multi-output state recall ──────────────────────────────
// Apply a scene (feature-roadmap #11): set every output layer the scene MANAGES to a
// defined state, atomically, in one synchronous pass — one broadcastGraphic(), one
// sendCurrentState(), one broadcastTransport() — so every output window converges
// within a single frame. `scene` is the normalized shape from db/scenes.js
// normalizeScene: { overlay, program, audioMuted }.
//   overlay     — { nameTitle, ticker, custom, countdown }, each a { screen, ndi } slot
//                 of re-fire data, or null = leave the overlay untouched.
//   program     — 'none' (leave program as-is) | 'content' | 'clear' | 'logo'.
//   audioMuted  — true | false | null (null = don't touch).
export function applyScene(scene) {
  if (!scene) return;

  // 1) Overlay slots — restore each MANAGED slot per kind. A slot key absent from the
  // snapshot is left running; present-but-null hides that kind. Countdowns re-resolve
  // to a fresh anchor (see reviveSlotValue). One broadcast for the whole overlay.
  if (scene.overlay) {
    for (const name of ['nameTitle', 'ticker', 'custom', 'countdown']) {
      if (!(name in scene.overlay)) continue;
      const slot = scene.overlay[name] || {};
      overlay[name] = {
        screen: reviveSlotValue(name, slot.screen),
        ndi:    reviveSlotValue(name, slot.ndi),
        stream: reviveSlotValue(name, slot.stream),
      };
      // Re-arm auto-dismiss against the freshly revived occupant (or disarm if none /
      // not dismissable). reviveSlotValue already re-stamped a fresh dismissAt.
      if (name !== 'countdown') {
        for (const kind of OVERLAY_KINDS) {
          const v = overlay[name][kind];
          armDismiss(name, kind, v && v.autoDismissSec, v);
        }
      }
    }
    broadcastGraphic();
  }

  // 2) Program display layer — deterministic setters (NOT the clear/logo toggles), so
  // applying the same scene twice is idempotent.
  applyProgramAction(scene.program);

  // 3) Program (audience) audio — only when a foreground clip is loaded; muting an
  // empty transport is meaningless and a fresh GO resets it anyway.
  if ((scene.audioMuted === true || scene.audioMuted === false) && transport.active) {
    transport.muted = scene.audioMuted;
    broadcastTransport();
  }
}

// Re-fire data for one overlay slot value. Self-contained for name/title/ticker/custom
// (re-fired verbatim). Countdowns carry a resolved anchor that would be stale on recall,
// so re-stamp it from the retained authoring spec (see countdownShow).
function reviveSlotValue(name, v) {
  if (!v) return null;
  if (name !== 'countdown') {
    // Re-stamp a fresh auto-dismiss anchor so the timer runs full-length from recall
    // (a stored absolute dismissAt would be stale), mirroring the countdown anchor.
    return Number(v.autoDismissSec) > 0 ? { ...v, dismissAt: Date.now() + Number(v.autoDismissSec) * 1000 } : v;
  }
  const s = { ...v };
  // A recalled countdown always resumes running from a fresh anchor — never inherit a
  // snapshotted paused/frozen state.
  s.paused = false; s.frozenAt = null;
  // Re-resolve the audio track path from its id (a snapshotted absolute path could be
  // stale on another machine); the id is the source of truth.
  if (s.audioMediaId) {
    const row = getDb().prepare('SELECT path FROM media_assets WHERE id = ?').get(Number(s.audioMediaId));
    s.audioPath = row ? row.path : null;
  }
  if (s.mode === 'countup') {
    s.startAt = Date.now();
  } else if (s.mode === 'countdown') {
    if (s.source === 'target' && s.targetClock) s.endsAt = nextClockTime(s.targetClock);
    else if (Number.isFinite(s.durationSec)) s.endsAt = Date.now() + Math.max(0, s.durationSec) * 1000;
    // else: no spec to re-resolve from — keep the stored endsAt as a best effort.
  }
  return s;
}

// Drive the program displayMode to a scene's target without toggling. 'none' leaves it
// alone. 'content'/'clear' are no-ops from idle (nothing has been GO'd to show/blank).
// 'logo' works from any mode (logo resolves from settings/channel, not livePayload).
function applyProgramAction(action) {
  if (!action || action === 'none') return;
  if (action === 'logo') {
    if (state.displayMode !== 'logo') { state.preLogoMode = state.displayMode; state.displayMode = 'logo'; }
  } else if (action === 'clear') {
    if (state.displayMode === 'idle') return;
    state.displayMode = 'cleared';
    state.preLogoMode = null;
  } else if (action === 'content') {
    if (state.displayMode === 'idle') return;
    state.displayMode = 'content';
    state.preLogoMode = null;
  }
  sendCurrentState();
  notifyMainWindow('output:state-changed', getState());
}

// ── Multiview capture ────────────────────────────────────────────────────────
// Captures all active screen monitor windows at ~2fps and sends
// the result map to the renderer for the Multiview tab.

export function startMultiviewCapture() {
  multiviewRefCount++;
  if (multiviewRefCount === 1) {
    // ~1 fps: capturePage() on a live screen window is a full GPU readback that
    // contends with the program output's rendering (stutters playback). 1s matches
    // the NDI thumbnail cache cadence and is plenty for a monitoring wall.
    multiviewInterval = setInterval(runMultiviewCapture, 1000);
  }
}

export function stopMultiviewCapture() {
  multiviewRefCount = Math.max(0, multiviewRefCount - 1);
  if (multiviewRefCount === 0 && multiviewInterval) {
    clearInterval(multiviewInterval);
    multiviewInterval = null;
  }
}

async function runMultiviewCapture() {
  if (multiviewCapturing) return; // previous tick's capturePage still running — skip
  multiviewCapturing = true;
  try {
    await runMultiviewCaptureInner();
  } finally {
    multiviewCapturing = false;
  }
}

async function runMultiviewCaptureInner() {
  const db = getDb();
  const channels = db.prepare('SELECT * FROM output_channels ORDER BY id').all();

  // NDI channels — use cached frames from the paint event loop (no capturePage needed)
  const ndiCaptures = channels
    .filter((ch) => ch.type === 'ndi')
    .map((ch) => {
      const buf = ndiLastFrames.get(ch.id);
      return {
        isNdi:     true,
        channelId: ch.id,
        monitorId: null,
        dataUrl:   buf ? `data:image/jpeg;base64,${buf.toString('base64')}` : null,
      };
    });

  // Screen monitor channels — capturePage in parallel
  const jobs = [];
  for (const channel of channels) {
    if (channel.type === 'ndi') continue;
    const monitors = db
      .prepare('SELECT * FROM channel_monitors WHERE channel_id = ? ORDER BY id')
      .all(channel.id);
    for (const monitor of monitors) jobs.push({ channel, monitor });
  }

  const screenCaptures = await Promise.all(
    jobs.map(async ({ channel, monitor }) => {
      const win = windows.get(monitor.id);
      let dataUrl = null;
      if (win && !win.isDestroyed()) {
        try {
          const img = await win.webContents.capturePage();
          const small = img.resize({ width: 640 });
          dataUrl = `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`;
        } catch {}
      }
      return { isNdi: false, monitorId: monitor.id, channelId: channel.id, dataUrl };
    }),
  );

  notifyMainWindow('output:multiview-captures', [...ndiCaptures, ...screenCaptures]);
}
