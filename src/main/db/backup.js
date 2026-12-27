import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import * as tar from 'tar';
import Database from 'better-sqlite3';
import { fullError } from '../disk.js';
import { getDb, closeDb, initDb, SUPPORTED_SCHEMA_VERSION, newerVersionMessage } from './schema.js';

// A `.cuebackup` is a gzipped tar of the two things that hold all user state:
//   cue.db   — the single SQLite database (songs, rundowns, themes, settings…)
//   media/   — every imported image / video / audio asset
// Everything else (bundled bibles, hymnal) re-seeds on launch, so this pair is a
// complete, portable snapshot. tar (node-tar) handles both create and extract and
// is already on disk as a dependency.

// Fast, DB-only snapshot taken automatically on quit. We copy ONLY cue.db (not media)
// because (a) it must run synchronously during will-quit without hanging shutdown on a
// multi-GB media tar, and (b) cue.db is the irreplaceable state — media are re-importable
// originals. Keeps the newest MAX_AUTO snapshots in userData/backups and prunes the rest.
// Wrapped so a failure (e.g. disk full) can never block the app from quitting.
const MAX_AUTO = 5;
const SNAP = /^cue-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)\.db$/;
// Two empty files, made when Cue opens and taken away again on quitting, because on a full disk only deleting still works. One left
// alone says the last quit made no backup, and why. Both left: Cue was cut off, and never got as far as trying.
const markers = () => ['no-backup-full', 'no-backup'].map((f) => path.join(app.getPath('userData'), 'backups', f));

// The last quit made no backup: { full, last: the newest good one | null }. Null when it did. Read once per opening.
let missed;
export function missedBackup() {
  if (missed !== undefined) return missed;
  const [full, other] = markers().map((f) => fs.existsSync(f)), dir = path.dirname(markers()[0]);
  try { fs.mkdirSync(dir, { recursive: true }); for (const f of markers()) fs.writeFileSync(f, ''); } catch {} // full already: what is there stays
  if (full === other) return (missed = null);
  const m = fs.readdirSync(dir).filter((f) => SNAP.test(f)).sort().at(-1)?.match(SNAP);
  return (missed = { full, last: m ? new Date(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : null });
}

export function autoSnapshot() {
  try {
    const userData = app.getPath('userData');
    const dbPath = path.join(userData, 'cue.db');
    if (!fs.existsSync(dbPath)) return { ok: false, error: 'no database' };

    // Flush WAL into cue.db so the copy is a complete, self-contained snapshot.
    try { getDb()?.pragma('wal_checkpoint(TRUNCATE)'); } catch {}

    const dir = path.join(userData, 'backups');
    fs.mkdirSync(dir, { recursive: true });

    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    fs.copyFileSync(dbPath, path.join(dir, `cue-${stamp}.db`));

    // Prune to the newest MAX_AUTO by name (timestamped names sort chronologically).
    const snaps = fs.readdirSync(dir).filter((f) => SNAP.test(f)).sort();
    for (const f of snaps.slice(0, Math.max(0, snaps.length - MAX_AUTO))) {
      try { fs.rmSync(path.join(dir, f), { force: true }); } catch {}
    }
    for (const f of markers()) fs.rmSync(f, { force: true });
    missed = null;
    return { ok: true };
  } catch (e) {
    console.warn('[Cue] no backup on quitting:', e.message);
    try { fs.rmSync(markers()[fullError(e) ? 1 : 0], { force: true }); } catch {} // said the next time Cue opens
    return { ok: false, error: e.message || String(e) };
  }
}

export async function exportBackup(destPath) {
  const userData = app.getPath('userData');

  // Flush the WAL back into cue.db so the copied file is a complete snapshot —
  // otherwise recent writes still living in cue.db-wal would be lost.
  try { getDb()?.pragma('wal_checkpoint(TRUNCATE)'); } catch {}

  const entries = ['cue.db'];
  if (fs.existsSync(path.join(userData, 'media'))) entries.push('media');
  if (fs.existsSync(path.join(userData, 'fonts'))) entries.push('fonts');

  await tar.create({ gzip: true, file: destPath, cwd: userData }, entries);
  return { ok: true, path: destPath, size: fs.statSync(destPath).size };
}

// Confirm-and-replace: validates the archive, swaps cue.db + media/ on disk, then
// the caller relaunches the app so every process re-reads the restored state.
export async function importBackup(srcPath) {
  const userData = app.getPath('userData');
  const tmpDir = path.join(userData, `.cue-restore-${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });

  try {
    await tar.extract({ file: srcPath, cwd: tmpDir });

    const stagedDb = path.join(tmpDir, 'cue.db');
    if (!fs.existsSync(stagedDb)) {
      throw new Error('Not a valid Cue backup — cue.db is missing.');
    }

    // Sanity-check that it actually opens as a Cue database before we touch the
    // live files. A corrupt or unrelated archive aborts here, leaving the running
    // installation untouched.
    const probe = new Database(stagedDb, { readonly: true, fileMustExist: true });
    try {
      const t = probe.prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('settings','songs')"
      ).all();
      if (t.length < 2) throw new Error('Archive does not look like a Cue database.');
      let v = 0;
      try { v = probe.prepare('SELECT version FROM db_version').get()?.version || 0; } catch {}
      if (v > SUPPORTED_SCHEMA_VERSION) throw new Error(newerVersionMessage(v).replace('last opened by', 'created by'));
    } finally {
      probe.close();
    }

    // --- swap files on disk, reversibly ---
    // Safety net first: a DB-only snapshot of the live database (checkpoints the WAL,
    // lands in userData/backups). Then the live files are RENAMED aside to
    // `*.pre-restore` (never deleted) and only removed once the restore has fully
    // succeeded. Any failure rolls the originals back.
    autoSnapshot();
    closeDb();

    const dbPath = path.join(userData, 'cue.db');
    const mediaDir = path.join(userData, 'media');
    const fontsDir = path.join(userData, 'fonts');
    const liveTargets = [dbPath, dbPath + '-wal', dbPath + '-shm', mediaDir, fontsDir];
    const moved = []; // targets whose original is now at <target>.pre-restore
    const placed = []; // targets where a staged/restored copy now exists (safe to remove on rollback)

    try {
      for (const t of liveTargets) {
        if (!fs.existsSync(t)) continue;
        fs.rmSync(t + '.pre-restore', { recursive: true, force: true }); // stale leftover
        fs.renameSync(t, t + '.pre-restore');
        moved.push(t);
      }

      placed.push(dbPath); // marked before the copy: a partial copy must be cleaned up too
      fs.copyFileSync(stagedDb, dbPath);

      const stagedMedia = path.join(tmpDir, 'media');
      if (fs.existsSync(stagedMedia)) fs.renameSync(stagedMedia, mediaDir);
      else fs.mkdirSync(mediaDir, { recursive: true });
      placed.push(mediaDir);

      // User-installed fonts (userData/fonts) travel with the backup too.
      const stagedFonts = path.join(tmpDir, 'fonts');
      if (fs.existsSync(stagedFonts)) { fs.renameSync(stagedFonts, fontsDir); placed.push(fontsDir); }

      // media_assets.path is stored absolute, so a backup restored on a different
      // machine/account would point at the old userData dir. Rewrite each path to
      // this install's media dir (keeping the file's basename) so assets resolve.
      const fixDb = new Database(dbPath);
      try {
        const rows = fixDb.prepare('SELECT id, path FROM media_assets').all();
        const upd = fixDb.prepare('UPDATE media_assets SET path=? WHERE id=?');
        fixDb.transaction(() => {
          for (const r of rows) upd.run(path.join(mediaDir, path.basename(r.path)), r.id);
        })();

        // user_fonts is a JSON array in settings with absolute file paths — rewrite
        // each to this install's fonts dir so custom fonts resolve after a restore.
        const frow = fixDb.prepare("SELECT value FROM settings WHERE key='user_fonts'").get();
        if (frow) {
          try {
            const list = JSON.parse(frow.value);
            if (Array.isArray(list)) {
              for (const f of list) if (f && f.path) f.path = path.join(fontsDir, path.basename(f.path));
              fixDb.prepare("UPDATE settings SET value=? WHERE key='user_fonts'").run(JSON.stringify(list));
            }
          } catch {}
        }
      } finally {
        fixDb.close();
      }
    } catch (err) {
      // Roll back: drop ONLY what the restore itself placed, then put back ONLY
      // what was moved aside. A path that was never moved is still the live
      // original and must never be deleted.
      for (const t of placed) {
        try { fs.rmSync(t, { recursive: true, force: true }); } catch {}
      }
      for (const t of moved) {
        try { fs.renameSync(t + '.pre-restore', t); } catch {}
      }
      try { initDb(); } catch {} // reopen the original database for the running app
      throw new Error(
        `Restore failed and your existing data was put back unchanged. (${err.message || err})`
      );
    }

    // Success — the originals are no longer needed.
    for (const t of moved) {
      try { fs.rmSync(t + '.pre-restore', { recursive: true, force: true }); } catch {}
    }

    return { ok: true };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}
