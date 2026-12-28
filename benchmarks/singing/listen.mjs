// Listens to recordings of singing. Everything it makes stays in $SING (a scratch folder): sound, models, words, results.
//   node listen.mjs hear <song> [--model base.en] [--window 6] [--hop 1]   as it would be live → $SING/<song>.<model>.<window>.json
//   node listen.mjs words <song>       with the large model, a time for each word → $SING/<song>.words.json
//   node listen.mjs sound <song>       letters in every 20 ms, from a second kind of model → $SING/<song>.frames
//   node listen.mjs sheet <song>       both compared → $SING/<song>.sheet.json
// $SING/<song>.wav is 16 kHz mono. $SING/songs.json: { "<song>": { "slides": [{ "type": "verse", "words": "…" }] } }
import fs from 'node:fs'; import path from 'node:path';
import * as tf from '@huggingface/transformers';
import { agree, fromSound, fromWords, placed } from './sheet.mjs';
const SING = process.env.SING, [what, song] = process.argv.slice(2), arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
tf.env.cacheDir = path.join(SING, 'models');
const file = (x) => path.join(SING, `${song}.${x}`), save = (x, v) => fs.writeFileSync(file(x), JSON.stringify(v));
export function sound(f) { const b = fs.readFileSync(f), at = b.indexOf('data') + 8, n = (b.length - at) >> 1, out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = b.readInt16LE(at + i * 2) / 32768; return out; }
const pcm = sound(file('wav')), RATE = 16000, secs = pcm.length / RATE;
const load = (task, repo) => tf.pipeline(task, repo, { dtype: 'q8', session_options: { intraOpNumThreads: 4, interOpNumThreads: 1 } });

if (what === 'hear') {
  const model = arg('model', 'base.en'), W = Number(arg('window', 6)), HOP = Number(arg('hop', 1)), pipe = await load('automatic-speech-recognition', `Xenova/whisper-${model}`);
  await pipe(pcm.subarray(0, RATE * W), { chunk_length_s: W + 2 }); // the first one is slow
  // A clock that runs as it would live: a window is cut when the last answer is ready, never sooner than HOP after the one before.
  const heard = [], took = []; let t = 2; const cpu = process.cpuUsage(), t0 = performance.now(); let top = 0;
  while (t < secs) {
    const part = pcm.subarray(Math.max(0, Math.round((t - W) * RATE)), Math.round(t * RATE)); let e = 0; for (const x of part) e += x * x;
    const a = performance.now(), text = Math.sqrt(e / part.length) < 0.004 ? '' : (await pipe(part, { chunk_length_s: W + 2, max_new_tokens: W * 6 })).text.trim(), d = (performance.now() - a) / 1000;
    took.push(d); heard.push({ t: t + d, cut: t, text }); top = Math.max(top, process.memoryUsage().rss); t += Math.max(HOP, d);
  }
  took.sort((a, b) => a - b); const used = process.cpuUsage(cpu), wall = (performance.now() - t0) / 1000;
  const figures = { model, W, HOP, delay: took[took.length >> 1], delay95: took[Math.floor(took.length * 0.95)], cores: (used.user + used.system) / 1e6 / Math.max(secs, wall), memoryMB: Math.round(top / 1048576) };
  save(`${model}.${W}.json`, { figures, heard }); console.log(song, JSON.stringify(figures));
}
if (what === 'words') {
  const pipe = await load('automatic-speech-recognition', 'onnx-community/whisper-small.en_timestamped'), words = [];
  // 24 seconds at a time, keeping the middle: a word near an edge is cut.
  for (let t = 0; t < secs; t += 16) {
    const r = await pipe(pcm.subarray(Math.round(t * RATE), Math.round((t + 24) * RATE)), { return_timestamps: 'word', chunk_length_s: 28 });
    for (const c of r.chunks || []) { const at = c.timestamp[0]; if (at == null || (t && at < 4) || at >= 20) continue; words.push({ w: c.text.trim(), t: t + at }); }
  }
  save('words.json', words); console.log(song, `${words.length} words`);
}
if (what === 'sound') {
  const id = 'Xenova/wav2vec2-base-960h', processor = await tf.AutoProcessor.from_pretrained(id), model = await tf.AutoModelForCTC.from_pretrained(id, { dtype: 'q8' }), tok = await tf.AutoTokenizer.from_pretrained(id);
  const number = (c) => tok.convert_tokens_to_ids?.(c) ?? tok.model.convert_tokens_to_ids([c])[0], letters = { ' ': number('|') }; for (const c of 'abcdefghijklmnopqrstuvwxyz') letters[c] = number(c.toUpperCase());
  const blank = number('<pad>'), frames = [];
  for (let t = 0; t < secs; t += 16) {
    const { logits } = await model(await processor(pcm.slice(Math.round(t * RATE), Math.round((t + 20) * RATE)))), [, n, v] = logits.dims;
    for (let i = t ? 100 : 0; i < Math.min(n, t + 20 >= secs ? n : 900); i++) { const row = logits.data.slice(i * v, (i + 1) * v), m = Math.max(...row), z = m + Math.log(row.reduce((a, x) => a + Math.exp(x - m), 0)); frames.push(Float32Array.from(row, (x) => Math.max(-8, x - z))); }
  }
  fs.writeFileSync(file('frames'), Buffer.from(Float32Array.from(frames.flatMap((f) => [...f])).buffer)); save('letters.json', { letters, blank, n: frames[0].length }); console.log(song, `${frames.length} moments of sound`);
}
if (what === 'sheet') {
  const { letters, blank, n } = JSON.parse(fs.readFileSync(file('letters.json'))), b0 = fs.readFileSync(file('frames')), all = new Float32Array(b0.buffer, b0.byteOffset, b0.length / 4), frames = Array.from({ length: all.length / n }, (_x, i) => all.subarray(i * n, (i + 1) * n));
  const { slides } = JSON.parse(fs.readFileSync(path.join(SING, 'songs.json')))[song], a = fromWords(slides, JSON.parse(fs.readFileSync(file('words.json')))), b = fromSound(slides, frames, letters, blank), c = placed(slides, a.map((x) => x.slide), frames, letters, blank), all3 = agree(a, b, 1.5, c);
  save('sheet.json', { words: a, sound: b, placed: c, ...all3 }); console.log(song, `words ${a.length}, sound ${b.length}, both ${all3.kept.length} (${all3.kept.filter((k) => k.given).length} with the order given)`);
}
