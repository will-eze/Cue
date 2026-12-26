import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// Every screen decodes its own video, about 460 MB each at 4K against 190 at 1080p. So a clip far bigger than a full
// HD screen gets a full HD copy, kept with the thumbnails, and screens that size play that. 4K screens keep the original.
// The work happens only while nothing is live. A `.want` file (holding the clip's path) lets it carry on after a restart,
// and `.skip` marks a clip that keeps its original.
const W = 1920, H = 1080, MAX_SECS = 600; // shortcut: longer clips keep the original, raise it if long 4K films get common
let on = null; // { file(src, ext), dir, ffmpeg(), getFfmpeg(), busy() }
let job = null; // the running ffmpeg
let working = false;
const chosen = new Map(); // clip -> file served. Fixed until Cue restarts: a player reads a file in pieces, and must never get pieces of two

const copyOf = (src) => on.file(src, 'mp4');
const exists = (f) => fs.existsSync(f);

// The file to play for `src` on a full HD screen.
export function screenVideo(src) {
  if (!on) return src;
  if (!chosen.has(src)) chosen.set(src, exists(copyOf(src)) ? copyOf(src) : src);
  return chosen.get(src);
}

export function initVideoFit(options) {
  on = options;
  setInterval(work, 20000).unref();
}

// `src` was seen to be this big: make a copy when there is time.
export function wantCopy(src, width, height) {
  if (!on || !(width && height && Math.max(W / width, H / height) <= 0.8)) return;
  if ([on.file(src, 'want'), on.file(src, 'skip'), copyOf(src)].some(exists)) return;
  try { fs.mkdirSync(on.dir, { recursive: true }); fs.writeFileSync(on.file(src, 'want'), src); } catch (e) { console.warn('[video-fit]', e.message); } // a full disk: the clip itself is fine
}

export function stopVideoFit() { job?.kill('SIGKILL'); }

function run(args) {
  return new Promise((done) => {
    let said = '';
    job = spawn(on.ffmpeg(), args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    try { os.setPriority(job.pid, os.constants.priority.PRIORITY_LOW); } catch {}
    const watch = setInterval(() => { if (on.busy()) stopVideoFit(); }, 250); // GO: hand the processor over at once
    job.stderr.on('data', (d) => { said = (said + d).slice(-20000); });
    job.on('error', () => { clearInterval(watch); job = null; done({ code: -1, said }); });
    job.on('close', (code) => { clearInterval(watch); job = null; done({ code, said }); });
  });
}

// What ffmpeg says about a clip. ok: a plain clip that a full HD copy can stand in for.
export function readInfo(said) {
  const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(said) || [];
  const video = /Stream #.*Video: .*/.exec(said)?.[0] || '', audio = /Stream #.*Audio: (\w+)/.exec(said)?.[1] || null;
  const secs = h ? h * 3600 + m * 60 + Number(s) : 0;
  const special = /yuva|rgba|argb|1[02](le|be)|bt2020|smpte2084|arib-std-b67|alpha_mode/i.test(said); // see-through or HDR: the copy would look different
  return { secs, audio, ok: !!video && secs > 0 && secs <= MAX_SECS && !special };
}

async function work() {
  if (on.busy()) { stopVideoFit(); return; } // something went live: leave the processor to it, start again later
  if (working) return;
  working = true;
  let tmp = null;
  try {
    const want = (await fs.promises.readdir(on.dir).catch(() => [])).find((f) => f.endsWith('.want'));
    if (!want) return;
    const note = path.join(on.dir, want), src = await fs.promises.readFile(note, 'utf8');
    if (!exists(src)) { await fs.promises.rm(note, { force: true }); return; }
    if (!on.ffmpeg() && !(await on.getFfmpeg())) return; // offline: next time
    const disk = await fs.promises.statfs(on.dir);
    if (disk.bavail * disk.bsize < 2e9 + (await fs.promises.stat(src)).size) return;
    const info = readInfo((await run(['-hide_banner', '-i', src])).said);
    const settle = async (skip) => { if (skip) await fs.promises.writeFile(on.file(src, 'skip'), ''); await fs.promises.rm(note, { force: true }); };
    if (!info.ok) { if (!on.busy()) await settle(true); return; }
    tmp = on.file(src, 'part');
    const { code, said } = await run(['-y', '-hide_banner', '-threads', '2', '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', `scale=${W}:${H}:force_original_aspect_ratio=increase:force_divisible_by=2:flags=lanczos`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-threads', '2',
      ...(/^(aac|mp3)$/.test(info.audio) ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '256k']), '-movflags', '+faststart', '-f', 'mp4', tmp]);
    if (code !== 0) { if (job === null && !on.busy() && code > 0) { console.warn('[video-fit]', path.basename(src), said.slice(-300)); await settle(true); } return; }
    // Screens keep time by the clip's own length, so a copy of another length would drift from a 4K screen beside it.
    const made = readInfo((await run(['-hide_banner', '-i', tmp])).said);
    if (!exists(src)) return;
    if (Math.abs(made.secs - info.secs) > 0.05) { if (made.secs) await settle(true); return; }
    await fs.promises.rename(tmp, copyOf(src)); tmp = null;
    await settle(false);
  } catch (e) { console.warn('[video-fit]', e.message); } finally {
    if (tmp) await fs.promises.rm(tmp, { force: true }).catch(() => {});
    working = false;
  }
}
