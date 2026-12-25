// Draws one still of a motion background, away from the window: preparing the graphics chip for a new kind of background
// takes a moment, and that moment used to stop the whole window. See motionStills.js.
import './motionShim.js';
import '../../output/motion-layers.js';
import '../../output/motion-bg.js';
import inter from '../../fonts/Inter-Bold.woff2?url';
import cinzel from '../../fonts/Cinzel-Bold.woff2?url';
import bebas from '../../fonts/BebasNeue-Regular.woff2?url';
import archivo from '../../fonts/Archivo-Bold.woff2?url';

const { paint, normalize } = self.CueMotion;
let faces = null; // only backgrounds made of words need them
const loadFaces = () => (faces ??= Promise.all([['Inter', inter, '700'], ['Cinzel', cinzel, '700'], ['Bebas Neue', bebas, '400'], ['Archivo', archivo, '700']].map(async ([name, url, weight]) => {
  self.fonts.add(await new FontFace(name, `url("${new URL(url, self.location.href)}")`, { weight }).load());
})));

self.onmessage = async ({ data: { id, settings, width } }) => {
  let bytes = null;
  try {
    const s = normalize(settings), c = new OffscreenCanvas(width, Math.round((width * 9) / 16));
    if (s.layers.some((l) => l.words)) await loadFaces();
    if (paint(c.getContext('2d', { alpha: false }), s, c.width, c.height, 60000)) bytes = await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer();
  } catch (e) { console.error('[motion-still]', e.message); }
  self.postMessage({ id, bytes }, bytes ? [bytes] : []);
};
