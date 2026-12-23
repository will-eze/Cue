// A picture of a page → each line of its words as a small picture for the reader. Runs in a worker
// (cut-worker.web.js): on a slow computer it takes seconds, and the operator window must not stop.
import { findInk, findLines } from './sheetLines.js';
import { flattenPages } from './flattenPage.js';

const WIDTH = [1800, 2400]; // small pictures are enlarged to the first, phone photos brought down to the second

// → [{ x, y, h (0–1 of its page), page, w, height, pixels, sung, … }], see findLines.
export async function cutPage(bytes, mime) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime || 'image/png' }), { imageOrientation: 'from-image' });
  const scale = Math.min(Math.max(1, WIDTH[0] / bitmap.width), WIDTH[1] / bitmap.width);
  const W = Math.round(bitmap.width * scale), H = Math.min(8000, Math.round(bitmap.height * scale));
  const cx = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
  cx.fillStyle = '#fff'; cx.fillRect(0, 0, W, H); // a see-through PNG would come out black
  cx.imageSmoothingQuality = 'high';
  cx.drawImage(bitmap, 0, 0, W, Math.round(bitmap.height * scale)); bitmap.close();
  const px = cx.getImageData(0, 0, W, H).data, lum = new Float32Array(W * H);
  for (let i = 0; i < lum.length; i++) lum[i] = px[i * 4] * 0.3 + px[i * 4 + 1] * 0.6 + px[i * 4 + 2] * 0.1;

  const dark = findInk(lum, W, H), pages = flattenPages(lum, W, H);
  return (pages.length ? pages : [{ lum, dark, W, H, staves: [] }]).flatMap((p, page) => findLines(p.lum, p.dark, p.W, p.H, p.staves)
    .map(({ x, y, h, ...line }) => ({ ...line, height: h, x: x / p.W, y: y / p.H, h: h / p.H, page })));
}
