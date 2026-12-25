import '../../output/motion-layers.js';
import '../../output/motion-bg.js';
import Worker from './motionStills.worker.js?worker';
import { mediaUrl } from './mediaUrl';

// Small still pictures of motion backgrounds, for grids. Drawn by a worker, one at a time, and kept on disk with the photo
// thumbnails. The file's name is made from the settings and from the drawing code (__MOTION_CODE__), so a change to either
// gives a new picture and nothing here needs looking after. Old ones are cleared by main (db/media.js motionStills).
const TILE = 480, REST = 10000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The screens share the graphics chip with the worker: a new kind of background holds it for up to a quarter of a second,
// which the room would see. So grids wait while something is on them, and show the background's colours meanwhile.
async function screensFree() {
  for (;;) {
    const s = await window.cue.output.getState();
    if (s.displayMode !== 'content' || !s.outputsEnabled || !s.activeWindows) return;
    await wait(2000);
  }
}

let dir = null; const saved = new Set();
const listed = window.cue.media.motionStills(__MOTION_CODE__).then((r) => { dir = r.dir; for (const f of r.files) saved.add(f); }).catch(() => {});

function fileOf(text) {
  let h = 5381n; for (const c of text) h = (h * 33n ^ BigInt(c.codePointAt(0))) & 0xffffffffffffffffn;
  return `motion-${__MOTION_CODE__}-${h.toString(36)}.jpg`;
}

// The worker holds graphics memory, so it goes when there has been nothing to draw for a while.
let worker = null, last = 0, rest = null, queue = Promise.resolve(); const asked = new Map();
function draw(settings, width) {
  const run = () => new Promise((done) => {
    clearTimeout(rest);
    if (!worker) {
      worker = new Worker();
      worker.onmessage = ({ data }) => { asked.get(data.id)?.(data.bytes); asked.delete(data.id); };
      worker.onerror = () => { for (const f of asked.values()) f(null); asked.clear(); worker?.terminate(); worker = null; };
    }
    asked.set(++last, done); worker.postMessage({ id: last, settings, width });
  }).finally(() => { clearTimeout(rest); rest = setTimeout(() => { worker?.terminate(); worker = null; }, REST); });
  return (queue = queue.then(run, run));
}

// { url, ready }: url is null until there is a picture, and ready gives it (null when it can't be drawn).
const made = new Map();
export function snap(settings, width = TILE) {
  const s = window.CueMotion.normalize(settings), text = JSON.stringify(s), file = fileOf(text), key = `${width} ${text}`;
  const kept = () => (dir && saved.has(file) ? mediaUrl(`${dir}/${file}`) : null);
  if (kept()) return { url: kept(), ready: Promise.resolve(kept()), file };
  if (made.has(key)) return made.get(key);
  const it = { url: null, file };
  it.ready = (async () => {
    await listed;
    if (!kept()) {
      if (width === TILE) await screensFree(); // not in the motion editor, which is no use without its pictures
      const bytes = await draw(s, width);
      // Only the size grids use is kept on disk: the motion editor tries out many colours, smaller.
      if (bytes && width === TILE) await window.cue.media.saveMotionStill(file, new Uint8Array(bytes)).then(() => saved.add(file)).catch(() => {});
      if (bytes && !kept()) it.url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    }
    if (kept()) { it.url = kept(); made.delete(key); } else if (!it.url) made.delete(key); // no graphics chip just now: asked again next time
    return it.url;
  })();
  for (const [k, old] of made) { if (made.size < 200) break; if (old.url) URL.revokeObjectURL(old.url); made.delete(k); }
  made.set(key, it); return it;
}
// The file went away, for example when all media was deleted.
export const lost = (file) => saved.delete(file);

// After a start: the ones Cue comes with and the ones themes use, so they are there before anybody looks.
export async function warmStills() {
  await listed;
  const themes = await window.cue.themes.list(), styles = themes.map((t) => { try { return JSON.parse(t.style_json || '{}').bgMotion; } catch { return null; } });
  for (const settings of [...styles, ...window.CueMotion.LOOKS.map((l) => l.settings)]) {
    if (!settings || snapped(settings)) continue;
    if (!(await snap(settings).ready)) return; // this computer can't draw them
  }
}
const snapped = (settings) => saved.has(fileOf(JSON.stringify(window.CueMotion.normalize(settings))));
