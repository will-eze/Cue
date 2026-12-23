// Reads printed words from pictures of single lines (see renderer/ocr/sheetLines.js, which cuts
// them out). The model is 8 MB, ships with Cue (resources/line-reader) and spells what it sees,
// letter by letter, so it doesn't make words up. It leaves memory a minute after the last page.
import fs from 'fs';
import path from 'path';

const HIGH = 48; // the model reads lines this tall
const IDLE_MS = 60000, MAX_LINES = 1000, MAX_PIXELS = 4e6;

let loaded = null, idle = null, queue = Promise.resolve();

async function load(dir) {
  const mod = await import('onnxruntime-node'), ort = mod.default || mod;
  const session = await ort.InferenceSession.create(path.join(dir, 'model.onnx'), {
    enableCpuMemArena: false, enableMemPattern: false, // the arena crashes Electron, see whisper-bin.js
    intraOpNumThreads: 2, interOpNumThreads: 1, logSeverityLevel: 3,
  });
  return { ort, session, chars: JSON.parse(fs.readFileSync(path.join(dir, 'chars.json'), 'utf8')) };
}

// A grey picture → the model's input: 48 high, three equal channels, -1 (black) to 1 (white).
export function toInput({ w, h, pixels }) {
  const wide = Math.max(16, Math.min(4000, Math.round((w * HIGH) / h))), W = Math.max(320, wide), out = new Float32Array(3 * HIGH * W);
  const spread = (n, to) => { // for each new pixel, the old ones it covers and how much of each
    const step = n / to, reach = Math.max(1, step);
    return Array.from({ length: to }, (_, i) => {
      const c = (i + 0.5) * step - 0.5, list = [];
      let sum = 0;
      for (let k = Math.ceil(c - reach); k <= Math.floor(c + reach); k++) { const f = 1 - Math.abs(k - c) / reach; if (f > 0) { list.push([Math.max(0, Math.min(n - 1, k)), f]); sum += f; } }
      return list.map(([k, f]) => [k, f / sum]);
    });
  };
  const across = spread(w, wide), down = spread(h, HIGH), half = new Float32Array(h * wide);
  for (let y = 0; y < h; y++) for (let x = 0; x < wide; x++) { let v = 0; for (const [k, f] of across[x]) v += pixels[y * w + k] * f; half[y * wide + x] = v; }
  for (let y = 0; y < HIGH; y++) for (let x = 0; x < wide; x++) { let v = 0; for (const [k, f] of down[y]) v += half[k * wide + x] * f; out[y * W + x] = v / 127.5 - 1; }
  out.copyWithin(HIGH * W, 0, HIGH * W); out.copyWithin(2 * HIGH * W, 0, HIGH * W);
  return { data: out, W };
}

// The model gives a letter, or nothing, for each step along the line: drop the repeats and blanks.
// `sure`: how certain it was of the letters, 0–1. Bits of music score low.
export function toText(scores, steps, chars) {
  const n = chars.length;
  let text = '', last = 0, sum = 0, count = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    for (let c = 1; c < n; c++) if (scores[t * n + c] > scores[t * n + best]) best = c;
    if (best && best !== last) { text += chars[best]; sum += scores[t * n + best]; count++; }
    last = best;
  }
  return { text, sure: count ? sum / count : 0 };
}

async function run(lines, dir) {
  loaded ||= await load(dir);
  const { ort, session, chars } = loaded, out = [];
  for (const line of lines) {
    const { data, W } = toInput(line);
    const result = (await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, HIGH, W]) }))[session.outputNames[0]];
    out.push(toText(result.data, result.dims[1], chars));
  }
  return out;
}

const good = (l) => Number.isInteger(l?.w) && Number.isInteger(l?.h) && l.w > 0 && l.h > 0 && l.w * l.h <= MAX_PIXELS
  && l.pixels instanceof Uint8Array && l.pixels.length === l.w * l.h;

// lines: [{ w, h, pixels: Uint8Array (0–255) }] → [{ text, sure }], in the same order.
export function readLines(lines, dir) {
  if (!Array.isArray(lines) || lines.length > MAX_LINES || !lines.every(good)) return Promise.reject(new Error('Could not read the picture'));
  clearTimeout(idle);
  const job = queue.then(() => run(lines, dir)); // one at a time: a session can't be shared
  queue = job.catch(() => {}).then(() => {
    clearTimeout(idle);
    idle = setTimeout(() => { queue = queue.then(async () => { const old = loaded; loaded = null; await old?.session.release(); }).catch(() => {}); }, IDLE_MS);
    idle.unref?.();
  });
  return job;
}
