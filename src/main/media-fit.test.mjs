// Photos far bigger than the screen are served as a screen-sized copy; everything else is left alone.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { fittedPicture } from './media-fit.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-fit-'));
const cache = (src, size, ext) => `${src}-${size}.${ext}`;
const noise = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#357', noise: { type: 'gaussian', mean: 128, sigma: 40 } } });
const make = async (name, img) => { const f = path.join(dir, name); await img.toFile(f); return f; };
// Past 400 ms it answers with the original and finishes the copy behind it: ask until it settles.
const fit = async (f) => { let got; for (let i = 0; i < 30; i++) { got = await fittedPicture(f, fs.statSync(f), 1920, 1080, cache); if (got !== f) break; await new Promise((r) => setTimeout(r, 100)); } return got; };
try {
  const big = await make('big.jpg', noise(5000, 3400).jpeg());
  const small = await fit(big), m = await sharp(small).metadata();
  assert.equal(`${m.width}x${m.height}`, '1920x1306'); // fills the screen, never stretched up
  assert.equal(await fit(big), small);
  const turned = await sharp(await fit(await make('turned.jpg', noise(5000, 3400).withMetadata({ orientation: 6 }).jpeg()))).metadata();
  assert.ok(turned.height > turned.width && !(turned.orientation > 1), 'a sideways photo is turned the right way up');
  const clear = await sharp(await fit(await make('clear.png', sharp({ create: { width: 4000, height: 3000, channels: 4, background: { r: 200, g: 10, b: 10, alpha: 0.5 } } }).composite([{ input: await noise(4000, 1500).png().toBuffer(), top: 0, left: 0 }]).png()))).metadata();
  assert.ok(clear.hasAlpha, 'see-through stays see-through');
  const near = await make('near.jpg', noise(2200, 1240).jpeg({ quality: 100 }));
  assert.equal(await fittedPicture(near, fs.statSync(near), 1920, 1080, cache), near);
  const fake = path.join(dir, 'broken.jpg'); fs.writeFileSync(fake, Buffer.alloc(2e6));
  assert.equal(await fittedPicture(fake, fs.statSync(fake), 1920, 1080, cache), fake);
  console.log('media-fit: big photos are shrunk, others left alone');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
