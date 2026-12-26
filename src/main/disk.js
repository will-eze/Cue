// Writing files on a disk that may be full. No electron here, so it can be tested in plain node.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const room = (dir) => { try { const d = fs.statfsSync(dir); return d.bavail * d.bsize; } catch { return Infinity; } }; // bytes free

// Runs `make`, which writes `files`. If any of it fails they all go: half a file only fills the disk further.
export async function orNothing(files, make) {
  try { return await make(); } catch (err) { for (const f of files) try { fs.rmSync(f, { force: true }); } catch {} throw err; }
}

// A file is there whole or not at all. A cached picture cut short by a full disk was served as an empty one for ever after.
export async function writeWhole(to, bytes) {
  const tmp = `${to}.${crypto.randomUUID()}.part`;
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  await orNothing([tmp], async () => { await fs.promises.writeFile(tmp, bytes); await fs.promises.rename(tmp, to); });
}

// The body of a fetch() answer, saved as `dest`. onProgress gets 0 to 1.
export async function saveBody(res, dest, onProgress) {
  const total = Number(res.headers.get('content-length')) || 0, tmp = `${dest}.part`;
  let received = 0;
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  await orNothing([tmp], async () => {
    await pipeline(Readable.fromWeb(res.body), async function* count(chunks) {
      for await (const c of chunks) { received += c.length; onProgress?.(total ? received / total : 0); yield c; }
    }, fs.createWriteStream(tmp)); // a pipeline: written by hand, a full disk left the download waiting for ever
    await fs.promises.rename(tmp, dest);
  });
}

export async function downloadTo(url, dest, onProgress) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`download failed (HTTP ${res.status})`);
  await saveBody(res, dest, onProgress);
  if (process.platform !== 'win32') { try { fs.chmodSync(dest, 0o755); } catch {} } // some of these are programs
}

// ── Room kept back ───────────────────────────────────────────────────────────
// SQLite needs room for its working files just to open the library, so on a full disk Cue could not start at all. This file is
// given up when that happens, and made again at the next start that has plenty of room.
const SPARE = 40 * 1024 * 1024, FULL = 30e6;
const spare = (dir) => path.join(dir, 'spare-room');
export const isFull = (dir) => room(dir) < FULL;
export async function keepSpare(dir) {
  if (fs.existsSync(spare(dir)) || room(dir) < SPARE * 3) return;
  await writeWhole(spare(dir), Buffer.alloc(SPARE));
}
export function giveSpare(dir) { // true: there is room now that there wasn't
  if (!isFull(dir) || !fs.existsSync(spare(dir))) return false;
  fs.rmSync(spare(dir), { force: true });
  return true;
}
