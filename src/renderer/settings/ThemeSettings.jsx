import { cleanErrorMessage, orFull } from '../utils/errorMessage';
import React, { useState, useEffect, useMemo } from 'react';
import { useToast } from '../components/Toast';
import ThemePickerModal from '../components/ThemePickerModal';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import { onThemes, themesChanged } from '../utils/themeActions';

export default function ThemeSettings({ activeServiceId, onBackgroundDefaultChanged }) {
  const toast = useToast();
  const [themes, setThemes] = useState([]);
  const [open, setOpen] = useState(false);
  const [globalMaxLines, setGlobalMaxLines] = useState(0); // most lines on a slide for every song, 0 = no limit
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  useEffect(() => {
    const load = () => window.cue.themes.list().then(setThemes);
    load(); window.cue.settings.get('song_max_lines').then((v) => setGlobalMaxLines(Math.max(0, Number(v) || 0)));
    return onThemes(load);
  }, []);

  async function handleImportTheme() {
    try {
      const r = await window.cue.themes.import();
      if (r?.canceled) return;
      if (r?.ok) { themesChanged(); toast.success(`Imported ${r.added.length} theme${r.added.length === 1 ? '' : 's'}`); }
      else toast.error(r?.error || 'Couldn’t import theme');
    } catch (e) { toast.error(orFull(e, 'Couldn’t import theme')); }
  }

  async function handleResetAllSongs() {
    setResettingAll(true);
    try {
      // Songs will fall back to the app-default theme's background. If that default is a
      // photo/video theme whose media was never downloaded (e.g. set on an older build),
      // resolve it now so the inherited background isn't black.
      const defIds = [...new Set((await Promise.all(['default_theme_id', 'default_theme_id_song', 'default_theme_id_scripture'].map((k) => window.cue.settings.get(k)))).map(Number).filter(Boolean))];
      for (const id of defIds) {
        const t = themes.find((x) => x.id === id);
        if (t) await ensureThemeBg(t, toast);
      }
      const count = await window.cue.themes.resetAllSongsToTheme();
      toast.success(`${count} song${count !== 1 ? 's' : ''} now follow their theme`);
      onBackgroundDefaultChanged?.();
    } catch (e) {
      toast.error(orFull(e, `Reset failed: ${cleanErrorMessage(e)}`));
    } finally {
      setResettingAll(false);
      setConfirmResetAll(false);
    }
  }

  function saveGlobalMaxLines(n) {
    const v = Math.max(0, Math.min(20, Math.round(Number(n) || 0)));
    setGlobalMaxLines(v);
    window.cue.settings.set('song_max_lines', String(v));
  }

  // One-time cleanup: remove duplicate custom copies (same name), keeping the newest.
  const [confirmDedupe, setConfirmDedupe] = useState(false);
  const dupeCount = useMemo(() => {
    const byName = new Map();
    for (const t of themes) if (!t.builtin) byName.set(t.name.toLowerCase(), (byName.get(t.name.toLowerCase()) || 0) + 1);
    return [...byName.values()].reduce((n, c) => n + (c > 1 ? c - 1 : 0), 0);
  }, [themes]);
  async function handleDedupe() {
    const byName = new Map();
    for (const t of themes) if (!t.builtin) { const k = t.name.toLowerCase(); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(t); }
    const toDelete = [];
    for (const group of byName.values()) {
      if (group.length > 1) { group.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))); toDelete.push(...group.slice(1)); }
    }
    for (const t of toDelete) await window.cue.themes.delete(t.id);
    setConfirmDedupe(false);
    themesChanged();
    toast.show({ message: `Removed ${toDelete.length} duplicate cop${toDelete.length === 1 ? 'y' : 'ies'}`, kind: 'success' });
  }


  return (
    <section className="space-y-md">
      <div className="flex items-center gap-sm">
        <h2 className="flex-1 text-headline-md font-semibold text-on-surface">Themes</h2>
        <button onClick={handleImportTheme} title="Open a .cuetheme file" className="btn btn-secondary">Import a theme</button>
        <button onClick={() => setOpen(true)} data-open-themes className="btn btn-primary">Open themes</button>
      </div>
      {open && <ThemePickerModal activeServiceId={activeServiceId} onChanged={onBackgroundDefaultChanged} onClose={() => setOpen(false)} />}
      {/* Global song legibility — max lines per slide across every song in the
          rundown. A per-song value (Song Editor) or a theme's own Max Lines
          overrides this; 0 = unlimited (no auto-pagination). */}
      <div className="bg-surface-container-high p-lg rounded-xl border border-outline-variant/30">
        <div className="flex items-center justify-between gap-md">
          <div className="min-w-0">
            <h3 className="text-label-sm font-label-sm text-on-surface-variant">Max Lines / Slide</h3>
            <p className="text-body-sm text-on-surface-variant/70 mt-xs">0 = no limit</p>
          </div>
          <div className="flex items-center gap-xs shrink-0">
            <button
              onClick={() => saveGlobalMaxLines(globalMaxLines - 1)}
              className="btn-icon btn-icon-outline"
            >−</button>
            <input
              type="number"
              min={0}
              max={20}
              step={1}
              value={globalMaxLines || ''}
              placeholder="0"
              onChange={(e) => saveGlobalMaxLines(e.target.value)}
              className="w-14 bg-surface-container border border-outline-variant/30 rounded-lg px-sm h-7 text-[14px] tabular-nums text-on-surface text-center outline-none focus:border-primary"
            />
            <button
              onClick={() => saveGlobalMaxLines(globalMaxLines + 1)}
              className="btn-icon btn-icon-outline"
            >+</button>
          </div>
        </div>
      </div>
      <div className="bg-surface-container-high p-lg rounded-xl border border-outline-variant/30">
            {dupeCount > 0 && (
              confirmDedupe ? (
                <div className="mt-xs flex items-center justify-center gap-sm text-[13px] font-mono">
                  <span className="text-danger">Remove {dupeCount} duplicate cop{dupeCount === 1 ? 'y' : 'ies'}?</span>
                  <button onClick={handleDedupe} className="btn btn-xs btn-danger-solid">Yes, remove</button>
                  <button onClick={() => setConfirmDedupe(false)} className="text-on-surface-variant hover:text-on-surface cursor-pointer">Cancel</button>
                </div>
              ) : (
                <button onClick={() => setConfirmDedupe(true)}
                  className="mt-xs w-full text-[13px] font-label-sm text-danger flex items-center justify-center gap-[3px] cursor-pointer">
                  <span className="material-symbols-outlined text-[14px]">cleaning_services</span>
                  Remove {dupeCount} duplicate cop{dupeCount === 1 ? 'y' : 'ies'}
                </button>
              )
            )}
        {/* Escape hatch out of the old baked-theme model — a song that was ever
            "applied" a theme stores that style and ignores the live theme. This
            clears every song's stored style + background so the theme takes over. */}
        <div className="flex items-center justify-between gap-md">
          <p className="text-body-sm text-on-surface-variant/70 min-w-0">Songs that have their own saved look stop following the theme. This clears those looks.</p>
          {confirmResetAll ? (
            <div className="flex items-center gap-sm shrink-0">
              <span className="text-[13px] font-mono text-danger">Reset every song?</span>
              <button onClick={handleResetAllSongs} disabled={resettingAll}
                className="btn btn-xs btn-danger">
                {resettingAll ? 'Resetting…' : 'Yes, reset all'}
              </button>
              <button onClick={() => setConfirmResetAll(false)} disabled={resettingAll}
                className="btn btn-xs btn-ghost">Cancel</button>
            </div>
          ) : (
            <button onClick={() => setConfirmResetAll(true)}
              className="btn btn-sm btn-secondary shrink-0">
              <span className="material-symbols-outlined text-[16px]">restart_alt</span>
              Reset all songs to theme
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
