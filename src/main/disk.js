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

// ── Saying so ────────────────────────────────────────────────────────────────
export const fullError = (e) => /ENOSPC|SQLITE_FULL|database or disk is full|no space left/i.test(`${e?.code ?? ''} ${e?.message ?? e ?? ''}`);
const WHAT = [ // the first that fits the channel
  [/delete|remove/i, 'the change wasn’t saved'], [/^fonts:download$/, 'the font wasn’t downloaded'], [/^fonts:/, 'the font wasn’t added'], [/^(backgrounds:|themes:resolve)/, 'the background wasn’t downloaded'],
  [/exportBackup/, 'the backup wasn’t made'], [/importBackup/, 'the backup wasn’t restored'], [/Pdf$|:export$/, 'the file wasn’t saved'], [/downloadUpdate/, 'the new version wasn’t downloaded'], [/^songs:import/, 'the songs weren’t added'], [/^songs:/, 'the song wasn’t saved'],
  [/^media:import/, 'nothing was added'], [/^media:saveMotion/, 'the background wasn’t saved'], [/^services:/, 'the rundown wasn’t saved'], [/^themes:import/, 'the theme wasn’t added'], [/^themes:/, 'the theme wasn’t saved'],
  [/^(presentations:c|sermon:)/, 'the slides weren’t added'], [/^presentation/, 'the slides weren’t saved'], [/^graphics:/, 'the graphic wasn’t saved'], [/^scenes:/, 'the scene wasn’t saved'], [/^bible:/, 'the Bible wasn’t added'], [/^(packages:|youtube:|scriptureDetect:)/, 'the download wasn’t finished'],
];
export const fullSays = (channel = '') => `The disk is full, so ${WHAT.find(([is]) => is.test(channel))?.[1] ?? 'the change wasn’t saved'}. Free up some space, then try again.`;
// Every answer to the operator goes through here (index.js), so a full disk is said in words, whether the handler threw or returned the error.
export const inWords = (channel, handler) => async (...a) => {
  let r; try { r = await handler(...a); } catch (e) { if (fullError(e)) { console.warn(`[Cue] ${channel}: the disk is full.`, e.message); throw new Error(fullSays(channel)); } throw e; }
  return r?.ok === false && fullError(r.error) ? { ...r, error: fullSays(channel) } : r;
};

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
let given = false;
export function giveSpare(dir) { // true: there is room now that there wasn't
  if (!isFull(dir) || !fs.existsSync(spare(dir))) return false;
  fs.rmSync(spare(dir), { force: true });
  return (given = true);
}
// What to tell the operator: 'full', 'spare' (Cue only opened by using the room kept back), 'low' (under 2 GB) or null.
export function diskState(dir) {
  const free = room(dir);
  if (free < FULL) return 'full';
  if (given && free < SPARE * 3) return 'spare';
  given = false;
  return free < 2e9 ? 'low' : null;
}
