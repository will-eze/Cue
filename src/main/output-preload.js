import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cueOutput', {
  onSlideUpdate:   (cb) => ipcRenderer.on('slide:update',   (_e, p) => cb(p)),
  onStageTimer:    (cb) => ipcRenderer.on('stage:timer',    (_e, p) => cb(p)),
  onStageMessage:  (cb) => ipcRenderer.on('stage:message',  (_e, p) => cb(p)),
  onStageSchedule: (cb) => ipcRenderer.on('stage:schedule', (_e, p) => cb(p)),
  // Per-channel WYSIWYG stage layout — the window rebuilds its DOM from this.
  onStageLayout:   (cb) => ipcRenderer.on('stage:layout',   (_e, p) => cb(p)),
  onGraphicUpdate: (cb) => ipcRenderer.on('graphic:update', (_e, p) => cb(p)),
  // Runtime content-mode toggle (lyrics band / graphics overlay) — avoids
  // recreating the window (and dropping the NDI sender) on a mode switch.
  onContentMode: (cb) => ipcRenderer.on('content:mode', (_e, p) => cb(p)),
  // Runtime per-channel content font scale (fill-target multiplier). Live-updated
  // without recreating the window (same reason as content:mode — keep the NDI sender).
  onContentScale: (cb) => ipcRenderer.on('content:scale', (_e, p) => cb(p)),
  // Live video input frames (NDI receive). RGBA pixels from main's framesync
  // pull loop; the template paints them into a canvas while a live-input payload
  // is on program. Data arrives as a Uint8Array over structured clone.
  onLiveFrame: (cb) => {
    const wrapper = (_e, f) => cb(f);
    ipcRenderer.on('live:frame', wrapper);
    return () => ipcRenderer.removeListener('live:frame', wrapper);
  },
  // Live video input AUDIO (planar Float32 PCM). Sent only to the audible
  // window (in-room playback) and the stream compositor ('mixed' mode mixing).
  onLiveAudio: (cb) => {
    const wrapper = (_e, f) => cb(f);
    ipcRenderer.on('live:audio', wrapper);
    return () => ipcRenderer.removeListener('live:audio', wrapper);
  },
  // Main-process foreground-media transport. Every player derives its playhead
  // from this shared, machine-clock-based state.
  onMediaTransport: (cb) => {
    const wrapper = (_e, t) => cb(t);
    ipcRenderer.on('media:transport', wrapper);
    return () => ipcRenderer.removeListener('media:transport', wrapper);
  },
  // Runtime change of the in-room program-audio output device. The descriptor is
  // {deviceId,label,groupId} or null (= system default); the template re-routes
  // the active media element via setSinkId.
  onAudioOutputDevice: (cb) => {
    const wrapper = (_e, d) => cb(d);
    ipcRenderer.on('audio:output-device', wrapper);
    return () => ipcRenderer.removeListener('audio:output-device', wrapper);
  },
  // Is this the one screen that plays the program's sound? Main says so again when a screen is unplugged or comes back.
  onAudible: (cb) => ipcRenderer.on('audio:audible', (_e, on) => cb(on)),
  // Program-audio tap (NDI audio / streaming). Main toggles it on/off; only the
  // audible window actually runs it. sendAudioPcm ships batched planar Float32 PCM.
  onAudioTap: (cb) => {
    const wrapper = (_e, on) => cb(on);
    ipcRenderer.on('audio:tap', wrapper);
    return () => ipcRenderer.removeListener('audio:tap', wrapper);
  },
  // Report an asset load failure to the operator (main validates + rate-limits).
  reportProblem: (p) => ipcRenderer.send('output:problem', p),
  sendAudioPcm: (buffer, meta) => ipcRenderer.send('output:audio-pcm', buffer, meta),
  // Stream-window tap: external feed audio (+ optional Cue media) → RTMP. Separate
  // from the in-room tap above so stream audio diverges from in-room audio.
  sendStreamAudioPcm: (buffer, meta) => ipcRenderer.send('output:stream-audio-pcm', buffer, meta),
  sendStreamLevels: (lv) => ipcRenderer.send('output:stream-levels', lv),
  // Stream compositor bus (stream window only). Input selection, layout/cut, and the
  // PCM-tap enable toggle (mirrors onAudioTap but for the stream's own audio graph).
  onStreamInput: (cb) => {
    const wrapper = (_e, cfg) => cb(cfg);
    ipcRenderer.on('stream:input', wrapper);
    return () => ipcRenderer.removeListener('stream:input', wrapper);
  },
  onStreamLayout: (cb) => {
    const wrapper = (_e, l) => cb(l);
    ipcRenderer.on('stream:layout', wrapper);
    return () => ipcRenderer.removeListener('stream:layout', wrapper);
  },
  onStreamAudioTap: (cb) => {
    const wrapper = (_e, on) => cb(on);
    ipcRenderer.on('stream:audio-tap', wrapper);
    return () => ipcRenderer.removeListener('stream:audio-tap', wrapper);
  },
  // Worklet source text (read in main, asar-aware) for blob-URL loading.
  getWorkletSource: () => ipcRenderer.invoke('audio:worklet-source'),
});

// Inject any user-installed @font-face rules so custom families render on the
// output (NDI/screen) exactly as configured in the operator's editors. Font
// files are served through the cue-media:// protocol.
function injectUserFonts() {
  ipcRenderer.invoke('fonts:css').then((css) => {
    let el = document.getElementById('cue-user-fonts');
    if (!el) {
      el = document.createElement('style');
      el.id = 'cue-user-fonts';
      document.head.appendChild(el);
    }
    el.textContent = css || '';
  }).catch(() => {});
}
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', injectUserFonts);
} else {
  injectUserFonts();
}
// Re-inject when a font is downloaded/removed mid-session (broadcast from main).
ipcRenderer.on('fonts:refresh', injectUserFonts);
