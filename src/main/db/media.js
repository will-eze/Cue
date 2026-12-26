import { getDb } from './schema.js';
import { collectImageMediaIds } from './presentations.js';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { spawn, execFile } from 'child_process';
import { ffmpegPath } from '../youtube/bin.js';
import { wantCopy } from '../video-fit.js';
import { orNothing, writeWhole } from '../disk.js';

export function getMediaDir() {
  return path.join(app.getPath('userData'), 'media');
}

// Cached, downscaled JPEG posters generated on demand by the cue-thumb protocol
// handler. This is a pure derived cache (regenerated if missing), so it is NOT a
// media reference for findUnused() and is not included in backups — it is keyed
// by a hash of the source path and cleared alongside the assets it mirrors.
export function getThumbnailDir() {
  return path.join(app.getPath('userData'), 'thumbnails');
}

export function thumbCachePath(srcPath) {
  const hash = crypto.createHash('sha1').update(path.normalize(srcPath)).digest('hex'); // Windows: a path from a URL has / where the library has \
  return path.join(getThumbnailDir(), hash + '.jpg');
}

// Stills of motion backgrounds, drawn by the operator window (renderer/utils/motionStills.js) and kept with the thumbnails.
// Those drawn by older code go, and the least recently made beyond 500.
const STILL = /^motion-([0-9a-f]{10})-[0-9a-z]{1,16}\.jpg$/;
export async function motionStills(code) {
  const dir = getThumbnailDir(); await fs.promises.mkdir(dir, { recursive: true });
  const all = (await fs.promises.readdir(dir)).filter((f) => STILL.test(f)), now = all.filter((f) => STILL.exec(f)[1] === code);
  const aged = now.length > 500 ? (await Promise.all(now.map(async (f) => [f, (await fs.promises.stat(path.join(dir, f))).mtimeMs]))).sort((a, b) => b[1] - a[1]).map(([f]) => f) : now, files = aged.slice(0, 500);
  const keep = new Set(files); await Promise.all(all.filter((f) => !keep.has(f)).map((f) => fs.promises.rm(path.join(dir, f), { force: true })));
  return { dir, files };
}
export async function saveMotionStill(file, bytes) {
  if (!STILL.test(String(file)) || !(bytes instanceof Uint8Array) || bytes.length > 2e6) throw new Error('Not a still');
  await writeWhole(path.join(getThumbnailDir(), file), bytes);
}

// A screen-sized copy of a big photo (media-fit.js). Same folder as the thumbnails: made again when missing.
export function fittedCachePath(srcPath, size, ext) {
  return thumbCachePath(srcPath).replace(/\.jpg$/, `-${size}.${ext}`);
}

function ensureMediaDir() {
  const dir = getMediaDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function detectType(ext) {
  const e = ext.toLowerCase().replace('.', '');
  if (['jpg','jpeg','png','gif','webp','bmp','tiff','svg'].includes(e)) return 'image';
  if (['mp4','webm','mov','avi','mkv','m4v'].includes(e)) return 'video';
  if (['mp3','wav','aac','flac','ogg','m4a'].includes(e)) return 'audio';
  return 'image';
}

// Read a clip's length and picture size from its header with ffmpeg (fast — no decode).
// Resolves to { ms, width, height }, each null if ffmpeg is unavailable or can't tell.
// MUST stay async (spawn, not spawnSync): a synchronous ffmpeg call blocks the
// main-process event loop for up to the 8s timeout PER FILE — importing a few
// clips would freeze the whole app (spinning beach ball).
function probeClip(filePath) {
  const none = { ms: null, width: null, height: null };
  const ff = ffmpegPath();
  if (!ff) return Promise.resolve(none);
  return new Promise((resolve) => {
    let stderr = '';
    let done = false;
    const finish = (val) => { if (!done) { done = true; resolve(val); } };
    let child;
    try {
      child = spawn(ff, ['-hide_banner', '-i', filePath]); // not -v error: that hides the answer
    } catch { return finish(none); }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} finish(none); }, 8000);
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', () => { clearTimeout(timer); finish(none); });
    child.on('close', () => {
      clearTimeout(timer);
      const m = stderr.match(/Duration:\s+(\d+):(\d+):(\d+(?:\.\d+)?)/);
      const [, width, height] = (stderr.match(/Stream #.*Video: .*?, (\d{2,5})x(\d{2,5})/) || []).map(Number);
      finish({ ms: m ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000) : null, width: width || null, height: height || null });
    });
  });
}

export async function importFiles(filePaths) {
  const made = []; // all of them or none: a file the library doesn't list would only take up room
  return orNothing(made, () => bringIn(filePaths, made));
}

async function bringIn(filePaths, made) {
  const db = getDb();
  const mediaDir = ensureMediaDir();

  // Phase 1 — I/O off the event loop: copy each file and probe its duration
  // asynchronously. better-sqlite3 transactions are synchronous and can't await,
  // so all the slow work (large-file copy, ffmpeg probe) happens up front, NOT
  // inside the transaction.
  const prepared = [];
  for (const src of filePaths) {
    const heic = /\.hei[cf]$/i.test(src), ext = heic ? '.jpg' : path.extname(src); // iPhone photos: no window here can draw them, so macOS makes a JPEG
    const destName = crypto.randomUUID() + ext;
    const destPath = path.join(mediaDir, destName);
    made.push(destPath);
    if (heic) await new Promise((ok, bad) => { execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', src, '--out', destPath], (e) => (e ? bad(new Error('Couldn’t open this HEIC photo')) : ok())); });
    else await fs.promises.copyFile(src, destPath);
    const type = detectType(ext);
    const filename = path.basename(src);
    const clip = (type === 'video' || type === 'audio') ? await probeClip(destPath) : null;
    if (type === 'video') wantCopy(destPath, clip.width, clip.height); // 4K: ready long before it's needed
    let sizeBytes = null;
    try { sizeBytes = (await fs.promises.stat(destPath)).size; } catch {}
    prepared.push({ filename, destPath, type, durationMs: clip?.ms ?? null, sizeBytes });
  }

  // Phase 2 — fast synchronous inserts inside one transaction.
  const results = [];
  db.transaction(() => {
    for (const p of prepared) {
      const { lastInsertRowid } = db.prepare('INSERT INTO media_assets (filename, path, type, duration_ms, size_bytes) VALUES (?,?,?,?,?)')
        .run(p.filename, p.destPath, p.type, p.durationMs, p.sizeBytes);
      results.push({ id: Number(lastInsertRowid), filename: p.filename, path: p.destPath, type: p.type, duration_ms: p.durationMs, size_bytes: p.sizeBytes });
    }
  })();
  return results;
}

// Write a small file and list it in the library, or leave neither (disk.js orNothing, for code that can't wait).
function writtenOrGone(file, bytes, list) {
  try { fs.writeFileSync(file, bytes); return list(); } catch (err) { fs.rmSync(file, { force: true }); throw err; }
}

// Save raw bytes (e.g. a rasterised PowerPoint slide PNG from pdfjs) as a media
// asset — same destination + row shape as importFiles, but the source is an
// in-memory buffer rather than a file on disk.
export function importBuffer(bytes, filename, ext) {
  const db = getDb();
  const mediaDir = ensureMediaDir();
  const e = (ext || '.png').startsWith('.') ? (ext || '.png') : '.' + ext;
  const destName = crypto.randomUUID() + e;
  const destPath = path.join(mediaDir, destName);
  const type = detectType(e);
  const { lastInsertRowid } = writtenOrGone(destPath, Buffer.from(bytes), () => db.prepare('INSERT INTO media_assets (filename, path, type) VALUES (?,?,?)')
    .run(filename || ('slide' + e), destPath, type));
  return { id: Number(lastInsertRowid), filename: filename || ('slide' + e), path: destPath, type };
}

// A motion background: a small settings file (output/motion-bg.js) that lives and is used like a picture. Saving
// over one writes a new file, so nothing keeps showing the old look from a cache.
export function saveMotion({ id = null, name, settings } = {}) {
  const text = JSON.stringify(settings);
  if (!settings || typeof settings !== 'object' || text.length > 20000) throw new Error('Not a motion background');
  const file = path.join(ensureMediaDir(), crypto.randomUUID() + '.motion'), title = String(name || '').trim().slice(0, 80) || 'Motion background';
  const db = getDb(), old = id == null ? null : getById(id);
  if (old) {
    writtenOrGone(file, text, () => db.prepare('UPDATE media_assets SET filename=?, path=?, size_bytes=? WHERE id=?').run(title, file, text.length, id));
    try { fs.unlinkSync(old.path); } catch {}
    return getById(id);
  }
  return getById(Number(writtenOrGone(file, text, () => db.prepare("INSERT INTO media_assets (filename, path, type, size_bytes) VALUES (?,?,'image',?)").run(title, file, text.length)).lastInsertRowid));
}

export const has = (p) => !!getDb().prepare('SELECT 1 FROM media_assets WHERE path=?').get(String(p));

export function getById(id) {
  return getDb().prepare('SELECT * FROM media_assets WHERE id=?').get(id) || null;
}

export function list(folderId) {
  const db = getDb();
  if (folderId == null) {
    return db.prepare('SELECT * FROM media_assets WHERE folder_id IS NULL ORDER BY filename COLLATE NOCASE').all();
  }
  return db.prepare('SELECT * FROM media_assets WHERE folder_id=? ORDER BY filename COLLATE NOCASE').all(folderId);
}

// Flat list of every asset regardless of folder — used by the command palette's
// media search (the foldered `list` only returns one folder at a time).
export function listAll() {
  return getDb().prepare('SELECT * FROM media_assets ORDER BY filename COLLATE NOCASE').all();
}

export function del(id) {
  const db = getDb();
  const asset = db.prepare('SELECT * FROM media_assets WHERE id=?').get(id);
  if (!asset) return;
  db.prepare('DELETE FROM media_assets WHERE id=?').run(id);
  try { if (fs.existsSync(asset.path)) fs.unlinkSync(asset.path); } catch {}
  try {
    const poster = path.basename(thumbCachePath(asset.path), '.jpg'); // and its screen-sized copies
    for (const f of fs.readdirSync(getThumbnailDir())) if (f.startsWith(poster)) fs.unlinkSync(path.join(getThumbnailDir(), f));
  } catch {}
}

export function deleteMany(ids) {
  if (!Array.isArray(ids)) return 0;
  let removed = 0;
  for (const id of ids) { del(id); removed++; }
  return removed;
}

// Every place a media asset can be referenced, as flat { id, kind } rows. This is
// the SINGLE list of reference sources: findUnused() (anything not here is unused)
// and usageFor() (where an asset is used, for the delete confirm) both read it, so
// a new reference site only needs adding once. Settings store media ids as
// JSON-encoded integers, and presentation image elements store ids inside
// elements_json, so both are collected separately from the FK columns.
function collectReferences() {
  const db = getDb();
  const refs = [];
  const addAll = (rows, kind) => { for (const r of rows) if (r.id != null) refs.push({ id: r.id, kind }); };
  addAll(db.prepare('SELECT DISTINCT default_background_id  AS id FROM songs           WHERE default_background_id  IS NOT NULL').all(), 'song');
  addAll(db.prepare('SELECT DISTINCT background_override_id AS id FROM service_items   WHERE background_override_id IS NOT NULL').all(), 'item');
  addAll(db.prepare('SELECT DISTINCT logo_override_id       AS id FROM output_channels WHERE logo_override_id       IS NOT NULL').all(), 'channel');
  addAll(db.prepare('SELECT DISTINCT background_id          AS id FROM themes          WHERE background_id          IS NOT NULL').all(), 'theme');
  addAll(db.prepare('SELECT DISTINCT background_id          AS id FROM presentation_slides    WHERE background_id IS NOT NULL').all(), 'slide');
  addAll(db.prepare('SELECT DISTINCT background_id          AS id FROM presentation_templates WHERE background_id IS NOT NULL').all(), 'template');
  addAll(db.prepare('SELECT DISTINCT background_media_id    AS id FROM graphics               WHERE background_media_id IS NOT NULL').all(), 'graphic');
  // onEndMediaId + audioMediaId are stored inside style_json for countdown graphics
  // (no FK column) — the end-action media and the "play while live" audio track.
  for (const { style_json } of db.prepare("SELECT style_json FROM graphics WHERE kind='countdown' AND style_json IS NOT NULL").all()) {
    try {
      const st = JSON.parse(style_json);
      if (st.onEndMediaId) refs.push({ id: Number(st.onEndMediaId), kind: 'graphic' });
      if (st.audioMediaId) refs.push({ id: Number(st.audioMediaId), kind: 'graphic' });
    } catch {}
  }
  // Image elements reference media by id inside elements_json (not an FK column).
  for (const r of db.prepare('SELECT elements_json FROM presentation_slides UNION ALL SELECT elements_json FROM presentation_templates').all()) {
    for (const id of collectImageMediaIds(r.elements_json)) refs.push({ id, kind: 'slide' });
  }
  const globalLabel = { global_logo_id: 'globalLogo', global_bg_song_id: 'globalBg', global_bg_scripture_id: 'globalBg', global_bg_slide_id: 'globalBg' };
  for (const key of Object.keys(globalLabel)) {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    if (!row) continue;
    try { const v = JSON.parse(row.value); if (v != null) refs.push({ id: Number(v), kind: globalLabel[key] }); } catch {}
  }
  // Output presets snapshot global background / logo ids inside data_json
  // (backgroundsStage.settings) — keep those assets out of "unused" too.
  for (const { data_json } of db.prepare('SELECT data_json FROM output_presets').all()) {
    try {
      const st = JSON.parse(data_json)?.backgroundsStage?.settings;
      if (st) for (const v of Object.values(st)) if (v != null) refs.push({ id: Number(v), kind: 'outputPreset' });
    } catch {}
  }
  // Backgrounds the user added to their own (themes.js ownBackgrounds).
  const own = db.prepare("SELECT value FROM settings WHERE key='own_backgrounds'").get();
  if (own) { try { for (const v of JSON.parse(own.value)) if (v?.id) refs.push({ id: Number(v.id), kind: 'ownBackground' }); } catch {} }
  // Background-library downloads (settings JSON map { manifestId: mediaAssetId },
  // see db/background-library.js) are intentional library additions — keep them
  // out of "unused" even before they're applied to a song/global background.
  const bgRow = db.prepare("SELECT value FROM settings WHERE key='bg_library_downloads'").get();
  if (bgRow) { try { for (const v of Object.values(JSON.parse(bgRow.value))) if (v != null) refs.push({ id: Number(v), kind: 'library' }); } catch {} }
  return refs;
}

// Media not referenced by any song background, rundown item, channel logo,
// theme, presentation, or global setting — i.e. safe to delete.
export function findUnused() {
  const db = getDb();
  const referenced = new Set(collectReferences().map((r) => r.id));
  return db.prepare('SELECT * FROM media_assets ORDER BY filename COLLATE NOCASE').all()
    .filter((m) => !referenced.has(m.id))
    .map((m) => {
      let size = 0;
      try { size = fs.statSync(m.path).size; } catch {}
      return { ...m, size_bytes: size };
    });
}

const USAGE_LABELS = {
  song:         (n) => `background of ${n} song${n === 1 ? '' : 's'}`,
  item:         (n) => `background of ${n} rundown item${n === 1 ? '' : 's'}`,
  channel:      (n) => `logo of ${n} output channel${n === 1 ? '' : 's'}`,
  theme:        (n) => `background of ${n} theme${n === 1 ? '' : 's'}`,
  slide:        (n) => `used in ${n} presentation slide${n === 1 ? '' : 's'}`,
  template:     (n) => `used in ${n} presentation template${n === 1 ? '' : 's'}`,
  graphic:      (n) => `used by ${n} graphic${n === 1 ? '' : 's'}`,
  globalLogo:   () => 'the global logo',
  globalBg:     (n) => (n === 1 ? 'a global background' : `${n} global backgrounds`),
  outputPreset: () => 'saved in an output preset',
  ownBackground: () => 'one of your backgrounds',
  library:      () => 'a background-library download',
};

// Where are these assets used? Returns { inUse, summary, byId } — summary is a short
// human-readable line ("background of 3 songs, 1 rundown item, the global logo"),
// combined across all ids for a bulk delete. Uses the same reference list as findUnused().
export function usageFor(ids) {
  const want = new Set((Array.isArray(ids) ? ids : [ids]).map(Number));
  const counts = new Map();
  const byId = {};
  for (const r of collectReferences()) {
    if (!want.has(r.id)) continue;
    counts.set(r.kind, (counts.get(r.kind) || 0) + 1);
    (byId[r.id] ||= []).push(r.kind);
  }
  const parts = [];
  for (const kind of Object.keys(USAGE_LABELS)) {
    const n = counts.get(kind);
    if (n) parts.push(USAGE_LABELS[kind](n));
  }
  return { inUse: parts.length > 0, summary: parts.join(', '), byId };
}

// Wipe the entire media library: every asset file + DB row + folders. FK columns
// referencing media_assets are ON DELETE SET NULL, so song/theme/channel/item
// backgrounds clear automatically; the global media settings keys aren't FKs, so
// reset them explicitly. Returns how many assets were removed.
export function deleteAllMedia() {
  const db = getDb();
  const assets = db.prepare('SELECT id, path FROM media_assets').all();
  db.transaction(() => {
    db.prepare('DELETE FROM media_assets').run();
    db.prepare('DELETE FROM media_folders').run();
    for (const key of ['global_logo_id', 'global_bg_song_id', 'global_bg_scripture_id', 'global_bg_slide_id']) {
      db.prepare("UPDATE settings SET value='null' WHERE key=?").run(key);
    }
  })();
  // Remove the files after the rows are gone. Clear the whole media dir so any
  // orphans left by past crashes go too.
  for (const a of assets) { try { if (fs.existsSync(a.path)) fs.unlinkSync(a.path); } catch {} }
  try {
    const dir = getMediaDir();
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) { try { fs.unlinkSync(path.join(dir, f)); } catch {} }
  } catch {}
  // The thumbnail cache mirrors the assets we just wiped — clear it too.
  try {
    const tdir = getThumbnailDir();
    if (fs.existsSync(tdir)) for (const f of fs.readdirSync(tdir)) { try { fs.unlinkSync(path.join(tdir, f)); } catch {} }
  } catch {}
  return assets.length;
}

export function createFolder(name, parentId) {
  const { lastInsertRowid } = getDb().prepare('INSERT INTO media_folders (name, parent_id) VALUES (?,?)').run(name, parentId || null);
  return Number(lastInsertRowid);
}

export function renameFolder(id, name) {
  getDb().prepare('UPDATE media_folders SET name=? WHERE id=?').run(name, id);
}

export function deleteFolder(id) {
  getDb().prepare('DELETE FROM media_folders WHERE id=?').run(id);
}

export function getFolderTree() {
  const folders = getDb().prepare('SELECT * FROM media_folders ORDER BY name COLLATE NOCASE').all();
  function buildTree(parentId) {
    return folders
      .filter((f) => (f.parent_id ?? null) === (parentId ?? null))
      .map((f) => ({ ...f, children: buildTree(f.id) }));
  }
  return buildTree(null);
}

export function getDiskUsage() {
  const dir = getMediaDir();
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  for (const f of fs.readdirSync(dir)) {
    try { total += fs.statSync(path.join(dir, f)).size; } catch {}
  }
  return total;
}
