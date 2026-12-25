import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { getDb } from './schema.js';
import { get as getSetting, set as setSetting } from './settings.js';
import { download as downloadBackground } from './background-library.js';
import { saveMotion, usageFor, del as deleteMedia } from './media.js';
import { layoutOf, withLayout } from '../../shared/text-layouts.js';
import { mixStyle, mixName } from '../../shared/theme-mix.js';

// Media themes (Phase 1b Layer 2) carry a `bgRef` (background-library item id) in
// style_json instead of a bundled background_id — Option A means the media isn't
// local until used. Resolve it lazily: download the item into the media library
// (once) and cache it onto the theme's background_id, after which the theme is an
// ordinary media-backed theme that applyTo* handles unchanged. Call before apply.
export async function resolveThemeBackground(themeId) {
  const db = getDb();
  const theme = db.prepare('SELECT id, name, style_json, background_id FROM themes WHERE id=?').get(themeId);
  if (!theme || theme.background_id) return;
  let style;
  try { style = theme.style_json ? JSON.parse(theme.style_json) : {}; } catch { style = {}; }
  if (!style.bgRef && !style.bgMotion) return;
  // bgMotion: the settings of a motion background (output/motion-bg.js), saved to the media library on first use.
  const asset = style.bgMotion ? (sameMotion(db, style.bgMotion) || saveMotion({ name: style.mix?.background?.name || theme.name, settings: style.bgMotion })) : await downloadBackground(style.bgRef);
  db.prepare("UPDATE themes SET background_id=?, updated_at=datetime('now') WHERE id=?").run(asset.id, themeId);
}

// Another theme already has this motion background saved: use that file, so trying a few doesn't fill Media with copies.
function sameMotion(db, settings) {
  const want = JSON.stringify(settings);
  const t = db.prepare("SELECT background_id AS id, style_json FROM themes WHERE background_id IS NOT NULL AND style_json LIKE '%\"bgMotion\"%'").all().find((x) => JSON.stringify(read(x.style_json).bgMotion) === want);
  return t ? { id: t.id } : null;
}

// ─── Mixes ───────────────────────────────────────────────────────────────────
// A theme with its text or background changed from the rundown and not saved (shared/theme-mix.js) is a row with
// category 'mix'. The rundown or item points at it like any theme, so nothing that shows themes needs to know. A
// change always makes a new row: Undo is pointing back at the old one, and a copied rundown is never changed by its
// original. list() leaves them out. The ones nothing points at go at the next start.
export function clearUnusedMixes() {
  const db = getDb();
  const gone = db.prepare(`SELECT id, background_id, style_json FROM themes WHERE category='mix'
    AND id NOT IN (SELECT theme_id FROM services WHERE theme_id IS NOT NULL) AND id NOT IN (SELECT theme_override_id FROM service_items WHERE theme_override_id IS NOT NULL)`).all();
  for (const t of gone) {
    db.prepare('DELETE FROM themes WHERE id=?').run(t.id);
    // The file made for its moving background goes too, unless something else shows it.
    if (t.background_id && read(t.style_json).bgMotion && !usageFor([t.background_id]).inUse) deleteMedia(t.background_id);
  }
}

// A theme was changed: rundowns showing it with another text or background change with it.
function rebuildMixes(id) {
  const db = getDb(), base = get(id), style = read(base?.style_json);
  if (!base || style.kind === 'pres-theme') return;
  for (const m of db.prepare("SELECT id, background_id, style_json FROM themes WHERE category='mix'").all()) {
    const mix = read(m.style_json).mix; if (mix?.base !== id) continue;
    db.prepare("UPDATE themes SET name=?, style_json=?, background_id=?, updated_at=datetime('now') WHERE id=?")
      .run(mixName(base.name, mix), JSON.stringify({ ...mixStyle(style, mix), mix: { ...mix, baseName: base.name } }), mix.background ? m.background_id : base.background_id, m.id);
  }
}

// Backgrounds of your own, newest first: the ones added from the rundown's theme window (settings `own_backgrounds`,
// [{ id } or { css, name }]), then the files behind your own themes and behind single items. Cue's moving ones aren't here.
const ownList = () => { const l = getSetting('own_backgrounds'); return Array.isArray(l) ? l : []; };
export function ownBackgrounds() {
  const db = getDb(), added = ownList(), ids = added.map((x) => x.id);
  for (const t of db.prepare("SELECT background_id, style_json FROM themes WHERE builtin=0 AND background_id IS NOT NULL AND category NOT IN ('graphic','mix') ORDER BY id DESC").all()) if (!read(t.style_json).bgMotion) ids.push(t.background_id);
  for (const r of db.prepare('SELECT DISTINCT background_override_id AS id FROM service_items WHERE background_override_id IS NOT NULL').all()) ids.push(r.id);
  const asset = db.prepare("SELECT * FROM media_assets WHERE id=? AND type!='audio'"), seen = new Set(), files = new Map();
  for (const id of ids) if (id && !files.has(id)) files.set(id, asset.get(id));
  const out = [];
  for (const x of [...added, ...[...files.keys()].map((id) => ({ id }))]) {
    const key = x.id || x.css; if (!key || seen.has(key)) continue;
    seen.add(key);
    if (x.css) out.push({ css: x.css, name: x.name || 'Plain colour' }); else if (files.get(x.id)) out.push({ asset: files.get(x.id), name: files.get(x.id).filename.replace(/\.[a-z0-9]{2,5}$/i, '') });
  }
  return out;
}
export function addOwnBackground({ id, css, name } = {}) {
  const x = Number(id) ? { id: Number(id) } : css ? { css: String(css).slice(0, 500), name: String(name || '').slice(0, 80) } : null;
  if (x) setSetting('own_backgrounds', [x, ...ownList().filter((o) => (x.id ? o.id !== x.id : o.css !== x.css))].slice(0, 200));
}

// Where the words go is set per theme. A built-in one is rewritten from its file at every start, so its choice is kept
// apart, in settings `theme_layouts` { theme id: layout }, and put on as the theme is read.
const layouts = () => { try { return JSON.parse(getSetting('theme_layouts')) || {}; } catch { return {}; } };
const read = (s) => { try { return JSON.parse(s || '{}') || {}; } catch { return {}; } };
function placed(t, chosen = layouts()) {
  return t?.builtin && chosen[t.id] ? { ...t, style_json: JSON.stringify(withLayout(read(t.style_json), chosen[t.id])) } : t;
}
export function setLayout(id, layout) {
  const db = getDb(), t = db.prepare('SELECT id, builtin, style_json FROM themes WHERE id=?').get(id);
  if (!t) return null;
  if (!t.builtin) db.prepare("UPDATE themes SET style_json=?, updated_at=datetime('now') WHERE id=?").run(JSON.stringify(withLayout(read(t.style_json), layout)), id);
  else { const all = layouts(); if (layout === layoutOf(read(t.style_json))) delete all[id]; else all[id] = layout; setSetting('theme_layouts', JSON.stringify(all)); }
  rebuildMixes(id);
  return get(id);
}

export function list() {
  // Built-ins first within each category, ordered by sort_order; user themes
  // (sort_order 0) fall back to name. The pickers filter by `category`.
  const chosen = layouts();
  return getDb().prepare(`
    SELECT t.*, ma.path AS background_path, ma.filename AS background_filename, ma.type AS background_type
    FROM themes t
    LEFT JOIN media_assets ma ON ma.id = t.background_id
    WHERE t.category != 'mix'
    ORDER BY t.builtin DESC, t.sort_order ASC, t.name COLLATE NOCASE
  `).all().map((t) => placed(t, chosen));
}

export function get(id) {
  return placed(getDb().prepare(`
    SELECT t.*, ma.path AS background_path, ma.filename AS background_filename, ma.type AS background_type
    FROM themes t
    LEFT JOIN media_assets ma ON ma.id = t.background_id
    WHERE t.id = ?
  `).get(id));
}

export function create(data) {
  const { name, style_json, background_id, category } = data;
  const { lastInsertRowid } = getDb().prepare(
    `INSERT INTO themes (name, style_json, background_id, category) VALUES (?, ?, ?, ?)`
  ).run(name, style_json ?? null, background_id ?? null, category || 'song');
  return Number(lastInsertRowid);
}

export function update(id, data) {
  const { name, style_json, background_id, category } = data;
  // `category` is optional: when the editor lets the user retarget a theme to a
  // different content surface (song/scripture/presentation) it's passed through;
  // older callers that omit it leave the existing category untouched.
  if (category === undefined) {
    getDb().prepare(
      `UPDATE themes SET name=?, style_json=?, background_id=?, updated_at=datetime('now') WHERE id=?`
    ).run(name, style_json ?? null, background_id ?? null, id);
  } else {
    getDb().prepare(
      `UPDATE themes SET name=?, style_json=?, background_id=?, category=?, updated_at=datetime('now') WHERE id=?`
    ).run(name, style_json ?? null, background_id ?? null, category, id);
  }
  rebuildMixes(id);
}

export function del(id) {
  getDb().prepare('DELETE FROM themes WHERE id = ?').run(id);
}

// ─── Bundled theme packs ─────────────────────────────────────────────────────
// Mirrors seedBundledBibles()/seedGhsHymnal(): import the authored theme JSON
// from resources/themes/ on first run, gated by a `themes_seeded` flag so user
// deletions stick. Each file is one theme:
//   { name, category, sort_order, style: {…§8 style, incl. bgCss…} }
// Built-ins carry an original CSS gradient/solid in style.bgCss (zero licensing),
// so they need no media asset — background_id stays null.

function bundledThemeDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'themes')
    : path.join(app.getAppPath(), 'resources', 'themes');
}

// Seed bundled built-in themes by NAME, tracking which names have been seeded in
// `seeded_theme_keys`. This lets a later release add new built-ins (e.g. the
// Phase 1b media themes) on upgrade WITHOUT re-adding any a user has deleted —
// a deleted theme's name stays in the set, so it never resurrects.
export function seedBundledThemes() {
  const dir = bundledThemeDir();
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.json')).sort();
  } catch {
    return; // no bundled themes present (e.g. dev checkout without resources)
  }
  const db = getDb();
  // Load the seeded-keys set, migrating the legacy all-or-nothing `themes_seeded`
  // flag: an existing install has already seeded its built-ins, so treat every
  // current built-in name as seeded (don't duplicate them).
  let seeded;
  try { seeded = new Set(JSON.parse(getSetting('seeded_theme_keys') || 'null')); } catch { seeded = null; }
  if (!seeded) {
    seeded = new Set();
    if (getSetting('themes_seeded')) {
      for (const r of db.prepare('SELECT name FROM themes WHERE builtin=1').all()) seeded.add(r.name);
    }
  }
  const insert = db.prepare(
    `INSERT INTO themes (name, style_json, background_id, builtin, category, sort_order)
     VALUES (@name, @style_json, NULL, 1, @category, @sort_order)`
  );
  db.transaction(() => {
    for (const file of files) {
      try {
        const t = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
        if (!t?.name || !t?.style) continue;
        const styleJson = JSON.stringify(t.style);
        const category = t.category || 'song';
        const sort = Number.isFinite(t.sort_order) ? t.sort_order : 0;
        const existing = db.prepare('SELECT id, style_json, background_id FROM themes WHERE name=? AND builtin=1').get(t.name);
        if (existing) {
          // Built-ins are read-only, so the bundle is the source of truth — push
          // definition fixes (e.g. a swapped media background) when it changed.
          if (existing.style_json !== styleJson) {
            db.prepare("UPDATE themes SET style_json=?, category=?, sort_order=?, updated_at=datetime('now') WHERE id=?")
              .run(styleJson, category, sort, existing.id);
            // A media theme whose bgRef changed must drop its cached download so the
            // new background re-resolves on next apply (resolveThemeBackground).
            if ((t.style.bgRef || t.style.bgMotion) && existing.background_id != null) {
              db.prepare('UPDATE themes SET background_id=NULL WHERE id=?').run(existing.id);
            }
          }
        } else if (!seeded.has(t.name)) {
          insert.run({ name: t.name, style_json: styleJson, category, sort_order: sort });
        } // else: a built-in the user deleted — don't resurrect it
        seeded.add(t.name);
      } catch (err) {
        console.error('[theme-seed] failed to import', file, err.message);
      }
    }
  })();
  retireThemes(db);
  setSetting('seeded_theme_keys', JSON.stringify([...seeded]));
  setSetting('themes_seeded', true);
}

// Built-in themes that were dropped (a road marked SLOW, a motorbike crossing the sunset, a duplicate...). Copies of
// Cue that already have them lose them too, unless a rundown, an item or a default is using one: that one stays,
// out of the picker, and goes once nothing uses it. Songs keep a look that was applied to them.
const RETIRED = ['Valley Road', 'Overcast', 'Fallen Leaves', 'Lisbon Dawn', 'Beacon', 'Wild Meadow', 'Autumn Praise', 'Desert Dawn', 'Graphite', 'Still Waters', 'Wonder',
  'Harbour Moss', ...['Advent', 'Christmas', 'Lent', 'Easter', 'Pentecost', 'Harvest'].map((s) => `Church Year ${s}`)];
function retireThemes(db) {
  const defaults = ['default_theme_id', 'default_theme_id_song', 'default_theme_id_scripture', 'default_theme_id_slide'].map((k) => Number(getSetting(k)));
  for (const t of db.prepare(`SELECT id, style_json FROM themes WHERE builtin=1 AND name IN (${RETIRED.map(() => '?').join(',')})`).all(...RETIRED)) {
    const used = defaults.includes(t.id) || db.prepare('SELECT 1 FROM services WHERE theme_id=? UNION SELECT 1 FROM service_items WHERE theme_override_id=?').get(t.id, t.id);
    if (!used) { db.prepare('DELETE FROM themes WHERE id=?').run(t.id); continue; }
    const style = JSON.parse(t.style_json || '{}');
    if (!style.retired) { delete style.collection; style.retired = true; db.prepare('UPDATE themes SET style_json=? WHERE id=?').run(JSON.stringify(style), t.id); }
  }
}

// First-run onboarding: give a fresh install a real app-default theme so output is
// never black out of the box (§4.5). Only sets it when none is chosen — never overrides
// a user's pick. Prefers an offline gradient Collection (works with no internet), then
// any curated Collection, then any built-in.
export function ensureDefaultTheme() {
  if (getSetting('default_theme_id')) return; // respect an existing / user choice
  const db = getDb();
  const pick = db.prepare("SELECT id FROM themes WHERE name=? AND builtin=1").get('Modern Worship')
    || db.prepare("SELECT id FROM themes WHERE builtin=1 AND style_json LIKE '%\"collection\"%' AND style_json LIKE '%bgCss%' ORDER BY sort_order ASC LIMIT 1").get()
    || db.prepare("SELECT id FROM themes WHERE builtin=1 ORDER BY sort_order ASC LIMIT 1").get();
  if (pick) setSetting('default_theme_id', String(pick.id));
}

// Silently pre-download the full-res background for every unresolved built-in
// presentation photo theme so the images are cached before the user opens the picker.
// Fire-and-forget — call once after seedBundledThemes().
export async function preloadPresentationThemeBgs() {
  const db = getDb();
  const unresolved = db.prepare(
    `SELECT id FROM themes WHERE builtin=1 AND category='presentation' AND background_id IS NULL`
  ).all();
  for (const { id } of unresolved) {
    try { await resolveThemeBackground(id); }
    catch (err) { console.warn('[theme-preload]', id, err.message); }
  }
}

// Merge theme style_json into a section's existing style_json, preserving inline
// text runs (per-character bold/italic/colour ranges that belong to that section).
function mergeIntoSection(sectionStyleJson, themeStyleObj) {
  if (!themeStyleObj || !Object.keys(themeStyleObj).length) return sectionStyleJson;
  const existing = sectionStyleJson ? JSON.parse(sectionStyleJson) : {};
  const merged = { ...themeStyleObj };
  if (existing.runs && existing.runs.length) merged.runs = existing.runs;
  return JSON.stringify(merged);
}

// Apply theme to all sections of a single song. Optionally updates the song's
// default_background_id if the theme has one and setBg is true. When the
// background is applied, per-slot overrides on rundown items referencing this
// song are cleared so the theme's background actually shows (an override would
// otherwise win over the song default).
export function applyToSong(themeId, songId, setBg = true) {
  const db = getDb();
  const theme = get(themeId);
  if (!theme) return 0;
  const themeStyle = theme.style_json ? JSON.parse(theme.style_json) : {};
  // A theme's background is either a media asset (background_id) or a license-free
  // CSS gradient/solid (style_json.bgCss). When the theme uses bgCss, the song's
  // media background must be cleared (NULL) so the gradient actually shows —
  // resolveBackground puts a media path above bgCss. A text-only theme (neither)
  // leaves backgrounds untouched.
  const bgTarget = themeStyle.bgCss ? null : theme.background_id;
  const touchesBg = setBg && (theme.background_id || themeStyle.bgCss);
  const sections = db.prepare('SELECT id, style_json FROM song_sections WHERE song_id = ?').all(songId);
  db.transaction(() => {
    for (const sec of sections) {
      db.prepare('UPDATE song_sections SET style_json = ? WHERE id = ?')
        .run(mergeIntoSection(sec.style_json, themeStyle), sec.id);
    }
    if (touchesBg) {
      db.prepare(`UPDATE songs SET default_background_id=?, updated_at=datetime('now') WHERE id=?`)
        .run(bgTarget, songId);
      db.prepare(`UPDATE service_items SET background_override_id=NULL WHERE item_type='song' AND ref_id=?`)
        .run(songId);
    }
  })();
  return sections.length;
}

// ─── Reset to theme (adopt the live cascade) ─────────────────────────────────
// Strip a baked theme look from a section's style_json, keeping only content-level
// inline runs / textBox so the section falls back to the LIVE theme cascade. Mirrors
// the renderer's mergeSlideStyle rule (utils/themeStyle.js).
function stripBakedLook(styleJson) {
  if (!styleJson) return null;
  let s;
  try { s = JSON.parse(styleJson); } catch { return null; }
  const keep = {};
  if (Array.isArray(s.runs) && s.runs.length) keep.runs = s.runs;
  if (s.textBox) keep.textBox = s.textBox;
  return Object.keys(keep).length ? JSON.stringify(keep) : null;
}

// "Reset to theme": drop a song's baked per-section styling AND its own default
// background / lock / rundown slot overrides, so the song follows the live theme
// cascade (App→Service→Item) everywhere it's used. Inline runs are preserved. This is
// the escape hatch out of the old paint-bucket bake — the theme can finally override it.
export function resetSongToTheme(songId) {
  const db = getDb();
  db.transaction(() => {
    const sections = db.prepare('SELECT id, style_json FROM song_sections WHERE song_id=?').all(songId);
    for (const sec of sections) {
      db.prepare('UPDATE song_sections SET style_json=? WHERE id=?').run(stripBakedLook(sec.style_json), sec.id);
    }
    db.prepare("UPDATE songs SET default_background_id=NULL, background_locked=0, updated_at=datetime('now') WHERE id=?").run(songId);
    db.prepare("UPDATE service_items SET background_override_id=NULL WHERE item_type='song' AND ref_id=?").run(songId);
  })();
  return true;
}

// "Reset ALL songs to the live theme": the same, library-wide — the one-click hammer
// that clears every baked look so the theme cascade fully takes over. Returns the count.
export function resetAllSongsToTheme() {
  const db = getDb();
  let count = 0;
  db.transaction(() => {
    const sections = db.prepare('SELECT id, style_json FROM song_sections').all();
    for (const sec of sections) {
      const next = stripBakedLook(sec.style_json);
      if (next !== sec.style_json) db.prepare('UPDATE song_sections SET style_json=? WHERE id=?').run(next, sec.id);
    }
    db.prepare("UPDATE songs SET default_background_id=NULL, background_locked=0, updated_at=datetime('now')").run();
    db.prepare("UPDATE service_items SET background_override_id=NULL WHERE item_type='song'").run();
    count = db.prepare('SELECT COUNT(*) AS c FROM songs').get().c;
  })();
  return count;
}
