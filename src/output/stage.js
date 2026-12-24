// The stage display's own window: connects what main sends to the shared drawing code (stage-core.js).
// Main sends the layout, timer, messages and current slide as soon as the page has loaded.

// Log-only failure visibility (shared guard with the other output scripts).
if (!window.__cueErrLog) {
  window.__cueErrLog = true;
  window.addEventListener('error', (e) => { try { console.error('[cue-output] uncaught error:', e.message, e.filename + ':' + e.lineno); } catch {} });
  window.addEventListener('unhandledrejection', (e) => { try { console.error('[cue-output] unhandled rejection:', e.reason); } catch {} });
}

const stage = window.CueStage.mount(document.getElementById('stage-root'));
const guard = (name, fn) => (p) => { try { fn(p); } catch (e) { console.error('[cue-output] stage ' + name + ' failed:', e); } };

window.cueOutput.onSlideUpdate(stage.slide);
window.cueOutput.onStageLayout?.(guard('layout', (l) => stage.layout(l && l.elements)));
window.cueOutput.onMediaTransport?.(guard('transport', stage.transport));
window.cueOutput.onStageTimer?.(guard('timer', stage.timer));
window.cueOutput.onStageMessage?.(guard('message', stage.message));
window.cueOutput.onStageSchedule?.(guard('schedule', stage.schedule));
