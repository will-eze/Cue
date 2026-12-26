import fs from 'node:fs';
import path from 'node:path';
import { orNothing } from './disk.js';

// A window that shows a photo holds it unpacked, 4 bytes a pixel, and Chromium keeps the copies for a while after
// it's gone: a 24 MP camera photo was 92 MB each, about seven times over. No screen shows that much, so a photo
// far bigger than the screen is served as a screen-sized copy, made once and kept with the thumbnails.
const SHRINKS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const making = new Map(); // target file -> promise, so windows asking together share one

// The path to serve for `src` shown on a w x h screen: a smaller copy, or `src` itself. cachePath: (src, size, ext) -> file.
export async function fittedPicture(src, stat, w, h, cachePath) {
  const ext = path.extname(src).slice(1).toLowerCase();
  if (!SHRINKS.has(ext) || stat.size < 1e6 || !(w > 0) || !(h > 0)) return src;
  const out = cachePath(src, `${w}x${h}`, ext === 'jpg' || ext === 'jpeg' ? 'jpg' : 'webp');
  try { if ((await fs.promises.stat(out)).mtimeMs >= stat.mtimeMs) return out; } catch {}
  if (!making.has(out)) making.set(out, shrink(src, out, w, h).catch((e) => { console.warn('[media-fit]', path.basename(src), e.message); return src; }).finally(() => making.delete(out)));
  // The picture may be on its way to the screens: past this, show the original and have the copy ready for next time.
  return Promise.race([making.get(out), new Promise((r) => { setTimeout(r, 400, src); })]);
}

async function shrink(src, out, w, h) {
  const { default: sharp } = await import('sharp');
  sharp.cache(false);
  const m = await sharp(src).metadata();
  if (m.pages > 1) return src; // animated
  const turned = m.orientation >= 5, iw = turned ? m.height : m.width, ih = turned ? m.width : m.height;
  const scale = Math.max(w / iw, h / ih); // enough to fill the screen, cropped or not
  if (scale > 0.8) return src;
  // rotate() applies the camera's orientation. Colours are converted to sRGB, which is what the screen gets anyway.
  const img = sharp(src).rotate().resize(Math.ceil(iw * scale), Math.ceil(ih * scale)).toColorspace('srgb');
  const tmp = `${out}.${process.pid}.tmp`;
  await orNothing([tmp], async () => {
    await (out.endsWith('.jpg') ? img.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }) : img.webp({ lossless: true, effort: 0 })).toFile(tmp);
    await fs.promises.rename(tmp, out);
  });
  return out;
}
