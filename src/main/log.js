import { app } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { format } from 'node:util';

// A packaged app has no console, so every "[Output] window failed…" line used to vanish.
// console.error / console.warn are copied to userData/logs/cue.log (Help › Show Log
// File): one previous file kept, 1 MB each. Writes are queued and async so logging can
// never stall playback, and a full or read-only disk only stops the log.
const MAX_BYTES = 1024 * 1024;
let file = null;
let size = 0;
let queue = Promise.resolve();

// Stream keys, access tokens and web-link secrets must not end up in a file people email.
export function redact(text) {
  return String(text)
    .replace(/(rtmps?:\/\/[^\s/]+\/[^\s/]+\/)[^\s'"]+/gi, '$1***')
    .replace(/\b(token|key|secret|password|authorization)(["']?\s*[=:]\s*["']?)(?:bearer\s+)?[^\s&"',}]+/gi, '$1$2***');
}

function write(level, args) {
  if (!file) return;
  let line;
  try { line = `${new Date().toISOString()} ${level} ${redact(format(...args)).slice(0, 4000)}\n`; } catch { return; }
  queue = queue.then(async () => {
    if (size > MAX_BYTES) { await fs.promises.rename(file, `${file}.old`); size = 0; }
    await fs.promises.appendFile(file, line);
    size += Buffer.byteLength(line);
  }).catch(() => {});
}

export function logPath() { return file; }

export function initLog() {
  try {
    const dir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, 'cue.log');
    try { size = fs.statSync(file).size; } catch { size = 0; }
  } catch { file = null; return; }
  for (const [name, level] of [['error', 'ERROR'], ['warn', 'WARN']]) {
    const original = console[name].bind(console);
    console[name] = (...args) => { original(...args); write(level, args); };
  }
  write('START', [`Cue ${app.getVersion()} · ${process.platform} ${os.release()} ${process.arch} · ${Math.round(os.totalmem() / 1073741824)} GB RAM · ${os.cpus().length} cores`]);
  app.on('child-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit') console.error(`[Cue] ${d.type}${d.name ? ` (${d.name})` : ''} process gone: ${d.reason} (${d.exitCode})`);
  });
}
