import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { SlidePreview, DEFAULT_STYLE } from '../components/SongEditor';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { sortThemes, filterBrowseThemes, isCuratedTheme, groupFamilies, backgroundOf } from '../utils/themeSort';
import BackgroundFilter from '../components/BackgroundFilter';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import { getThemeFavs, toggleThemeFav } from '../utils/themeFavorites';
import { themeSearchText } from '../utils/themeSearch';
import ThemeCascadeBar from '../components/ThemeCascadeBar';
import LazyVisible from '../components/LazyVisible';
import { useToast } from '../components/Toast';
import { ThemePreview } from '../components/LibraryPreview';
import { useClickOrDouble } from '../ui/kit';

// Compact, in-operator theme browser — quick-assign a look to the rundown or set it as
// an app default without leaving for Settings. Reuses SlidePreview (so cards show the
// real treated look) and the shared curated/legacy filter. Heavier management (bake,
// reset-all, the full editor) stays in Settings → Theme Library.
const SAMPLE = 'Amazing Grace\nHow Sweet the Sound';

function themeStyleOf(theme) {
  const raw = theme.style_json ? JSON.parse(theme.style_json) : null;
  return { ...DEFAULT_STYLE, ...(normalizeLookStyle(raw) || {}) };
}

// The two colours that tell a family's versions apart.
function dotOf(theme) {
  const s = themeStyleOf(theme), base = s.bgMotion?.colors?.[1] || String(s.bgCss || '').match(/#[0-9a-f]{6}/gi)?.at(-1) || s.ltBar?.css?.match(/rgba\((\d+,\d+,\d+)/)?.[1];
  return `linear-gradient(135deg, ${/^#/.test(base || '') ? base : `rgb(${base || '60,60,60'})`} 50%, ${s.accent?.color || '#fff'} 50%)`;
}

function ThemeQuickCard({ theme, versions = [theme], onVersion, bgThumb, uses, isOpen, isFav, onOpen, onApplyToItem, onToggleFav }) {
  const style = useMemo(() => themeStyleOf(theme), [theme]);
  const click = useClickOrDouble(onOpen, () => onApplyToItem?.(theme));
  return (
    <div data-theme-id={theme.id} className="group cursor-pointer" onClick={click}
      title="Double-click to use on the selected item">
      <div className={`thumb pointer-events-none ${isOpen ? 'thumb-on' : ''}`}>
        <LazyVisible placeholder={<div className="w-full aspect-video bg-surface-container-high" />}>
          <SlidePreview text={SAMPLE} runs={[]} style={bgThumb ? { ...style, bgThumb } : style} backgroundPath={theme.background_path ?? null} />
        </LazyVisible>
      </div>
      <div className="flex items-start gap-xs pt-xs min-w-0">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-on-surface truncate">{theme.name}</p>
          {versions.length > 1 && (
            <div className="flex gap-[5px] pt-[5px]">
              {versions.map((v) => (
                <button key={v.id} title={v.name} aria-label={v.name} aria-pressed={v.id === theme.id} onClick={(e) => { e.stopPropagation(); onVersion(v); }}
                  className={`w-[18px] h-[18px] rounded-full cursor-pointer border ${v.id === theme.id ? 'border-white ring-1 ring-white' : 'border-outline-variant/60 hover:border-on-surface-variant'}`} style={{ background: dotOf(v) }} />
              ))}
            </div>
          )}
          {uses && <p className="text-[12px] text-primary truncate">{uses}</p>}
        </div>
        <button onClick={(e) => { e.stopPropagation(); onToggleFav?.(theme); }} aria-pressed={isFav}
          title={isFav ? 'Remove from favourites' : 'Add to favourites'} aria-label={isFav ? 'Remove from favourites' : 'Add to favourites'}
          className={`btn-icon btn-icon-sm shrink-0 ${isFav ? '!text-on-surface' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}>
          <span className="material-symbols-outlined text-[16px]" style={isFav ? { fontVariationSettings: "'FILL' 1" } : undefined}>star</span>
        </button>
      </div>
    </div>
  );
}

export default function LibraryThemesTab({ activeServiceId, onThemesChanged, onApplyToItem }) {
  const toast = useToast();
  const [themes, setThemes] = useState([]);
  const [bgThumbs, setBgThumbs] = useState({});
  const [query, setQuery] = useState('');
  const [showLegacy, setShowLegacy] = useState(false);
  const [group, setGroup] = useState('all'); // all | collections | mine | favorites | selected
  const [background, setBackground] = useState('all');
  const [favs, setFavs] = useState(() => getThemeFavs());
  const [defId, setDefId] = useState(null);
  const [songDef, setSongDef] = useState(null);
  const [scrDef, setScrDef] = useState(null);
  const [slideDef, setSlideDef] = useState(null);
  const [svcThemeId, setSvcThemeId] = useState(null);
  const [svcTitle, setSvcTitle] = useState(null);
  const [openId, setOpenId] = useState(null);

  const reloadDefaults = useCallback(() => {
    window.cue.settings.get('default_theme_id').then((v) => setDefId(Number(v) || null));
    window.cue.settings.get('default_theme_id_song').then((v) => setSongDef(Number(v) || null));
    window.cue.settings.get('default_theme_id_scripture').then((v) => setScrDef(Number(v) || null));
    window.cue.settings.get('default_theme_id_slide').then((v) => setSlideDef(Number(v) || null));
  }, []);
  const reloadSvc = useCallback(() => {
    if (!activeServiceId) { setSvcThemeId(null); setSvcTitle(null); return; }
    window.cue.services.get(activeServiceId).then((s) => { setSvcThemeId(s?.theme_id || null); setSvcTitle(s?.title || null); }).catch(() => {});
  }, [activeServiceId]);

  useEffect(() => {
    window.cue.themes.list().then((l) => setThemes((l || []).filter((t) => (t.category || 'song') !== 'graphic'))).catch(() => {});
    window.cue.backgrounds?.list?.().then((items) => {
      const m = {}; for (const it of items) if (it.thumb) m[it.id] = it.thumb; setBgThumbs(m);
    }).catch(() => {});
    reloadDefaults();
  }, [reloadDefaults]);
  useEffect(() => { reloadSvc(); }, [reloadSvc]);

  // Themes enabled in the cascade (a default of any kind, or the rundown theme).
  const activeIds = useMemo(
    () => new Set([defId, songDef, scrDef, slideDef, svcThemeId].filter(Boolean).map(Number)),
    [defId, songDef, scrDef, slideDef, svcThemeId],
  );
  const hasLegacy = useMemo(() => themes.some((t) => t.builtin && !isCuratedTheme(t)), [themes]);
  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = q ? themes.filter((t) => themeSearchText(t).includes(q)) : themes;
    list = filterBrowseThemes(list, { showLegacy, keepIds: [defId, songDef, scrDef, slideDef, svcThemeId] });
    if (group === 'mine') list = list.filter((t) => !t.builtin);
    else if (group === 'collections') list = list.filter((t) => t.builtin);
    else if (group === 'selected') list = list.filter((t) => activeIds.has(Number(t.id)));
    else if (group === 'favorites') list = list.filter((t) => favs.has(Number(t.id)));
    return sortThemes(list);
  }, [themes, query, showLegacy, group, defId, songDef, scrDef, slideDef, svcThemeId, activeIds, favs]);
  // Families show the version last chosen here, else one that is in use.
  const [picked, setPicked] = useState({});
  const allCards = useMemo(() => {
    const inUse = {};
    for (const e of groupFamilies(sorted)) { const v = e.family && e.versions.find((t) => activeIds.has(Number(t.id))); if (v) inUse[e.family] = v.id; }
    return groupFamilies(sorted, { ...inUse, ...picked });
  }, [sorted, picked, activeIds]);
  const cards = useMemo(() => (background === 'all' ? allCards : allCards.filter(({ t }) => backgroundOf(t) === background)), [allCards, background]);
  const mineCount = useMemo(() => themes.filter((t) => !t.builtin).length, [themes]);

  const bgThumbFor = (t) => {
    try { const r = t.style_json ? JSON.parse(t.style_json).bgRef : null; return r ? bgThumbs[r] : null; } catch { return null; }
  };

  async function setDefault(theme, scope) {
    const key = scope === 'song' ? 'default_theme_id_song' : scope === 'scripture' ? 'default_theme_id_scripture' : scope === 'slide' ? 'default_theme_id_slide' : 'default_theme_id';
    const cur = scope === 'song' ? songDef : scope === 'scripture' ? scrDef : scope === 'slide' ? slideDef : defId;
    const next = theme.id === cur ? null : theme.id;
    if (next) await ensureThemeBg(theme, toast); // download the photo/video bg first
    const commit = async (id) => { await window.cue.settings.set(key, id ? String(id) : ''); reloadDefaults(); onThemesChanged?.(); };
    await commit(next);
    const scopeLabel = scope === 'all' ? 'Default' : `${scope[0].toUpperCase() + scope.slice(1)} default`;
    toast.show({ message: next ? `${scopeLabel} → “${theme.name}”` : `${scopeLabel} cleared`, kind: 'success', duration: 6000,
      action: { label: 'Undo', onClick: () => commit(cur) } });
  }
  async function useForRundown(theme) {
    if (!activeServiceId) { toast.error('Open a rundown first.'); return; }
    await ensureThemeBg(theme, toast); // download the photo/video bg first
    const prev = svcThemeId;
    await window.cue.services.setServiceTheme(activeServiceId, theme.id);
    reloadSvc();
    onThemesChanged?.();
    toast.show({ message: `“${theme.name}” is now this rundown’s theme`, kind: 'success', duration: 6000,
      action: { label: 'Undo', onClick: async () => { await window.cue.services.setServiceTheme(activeServiceId, prev); reloadSvc(); onThemesChanged?.(); } } });
  }

  const usesOf = (t) => {
    const parts = [t.id === svcThemeId && 'This rundown', t.id === defId && 'Default', t.id === songDef && 'Default for songs', t.id === scrDef && 'Default for scripture', t.id === slideDef && 'Default for slides'];
    return parts.filter(Boolean).join(', ');
  };
  const at = openId == null ? -1 : cards.findIndex(({ t }) => t.id === openId);
  const open = at >= 0 ? cards[at].t : null;

  return (
    <div className="h-full flex flex-col min-h-0">
      {open && (
        <ThemePreview theme={open} isRundown={open.id === svcThemeId}
          defaults={{ all: open.id === defId, song: open.id === songDef, scripture: open.id === scrDef, slide: open.id === slideDef }}
          onRundown={useForRundown} onDefault={setDefault} onApplyToItem={onApplyToItem} onClose={() => setOpenId(null)}
          onPrev={at > 0 ? () => setOpenId(cards[at - 1].t.id) : null}
          onNext={at < cards.length - 1 ? () => setOpenId(cards[at + 1].t.id) : null} />
      )}
      <div className="px-md py-sm border-b border-outline-variant/20 flex items-center gap-md flex-wrap shrink-0">
        <div className="flex-1 min-w-[160px] relative">
          <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant/80 text-[16px]">search</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or mood (serif, video, dark…)"
            className="w-full pl-[30px] pr-sm h-7 text-body-sm bg-surface-container-lowest rounded-lg border border-outline-variant/30 text-on-surface placeholder:text-on-surface-variant/80 focus:outline-none focus:border-primary/50" />
        </div>
        <div className="flex items-center gap-[2px] bg-surface-container rounded-lg p-[2px] shrink-0">
          {[['all', 'All'], ['collections', 'Collections'], ['mine', 'Your themes'],
            ...(favs.size ? [['favorites', 'Favourites']] : []),
            ...(activeIds.size ? [['selected', 'In use']] : [])].map(([id, label]) => (
            <button key={id} onClick={() => setGroup(id)}
              className={`btn btn-xs btn-toggle ${group === id ? 'is-on' : ''}`}>
              {label}
            </button>
          ))}
        </div>
        {(svcThemeId || defId || songDef || scrDef || slideDef) && (
          <ThemeCascadeBar
            themes={themes}
            rundownThemeId={svcThemeId}
            rundownTitle={svcTitle}
            defaultThemeId={defId}
            songDefaultId={songDef}
            scriptureDefaultId={scrDef}
            slideDefaultId={slideDef}
            onClearRundown={activeServiceId ? async () => {
              await window.cue.services.setServiceTheme(activeServiceId, null);
              reloadSvc();
              onThemesChanged?.();
              toast.success('Rundown theme cleared. Defaults now apply.');
            } : null}
          />
        )}
        {hasLegacy && (
          <button onClick={() => setShowLegacy((v) => !v)}
            className="btn btn-xs btn-ghost shrink-0">
            <span className="material-symbols-outlined text-[14px]">{showLegacy ? 'visibility_off' : 'history'}</span>
            {showLegacy ? 'Hide legacy' : 'Show legacy'}
          </button>
        )}
        <BackgroundFilter themes={allCards.map(({ t }) => t)} value={background} onChange={setBackground} className="w-full" />
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-md custom-scrollbar">
        {cards.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-sm text-on-surface-variant/80 px-lg text-center">
            <span className="material-symbols-outlined text-5xl">palette</span>
            <span className="text-label-sm font-label-sm">
              {allCards.length ? 'No themes with this background here' : group === 'mine' ? 'No themes of your own yet' : group === 'selected' ? 'No themes in use yet' : group === 'favorites' ? 'No favourites yet. Choose the star on a theme.' : 'No themes'}
            </span>
            {group === 'mine' && !allCards.length && (
              <p className="text-body-sm text-on-surface-variant/80 max-w-xs mt-xs">Make one in Settings › Themes</p>
            )}
          </div>
        ) : (
          <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {cards.map(({ t, family, versions }) => (
              <ThemeQuickCard key={family || t.id} theme={t} versions={versions} onVersion={(v) => setPicked((p) => ({ ...p, [family]: v.id }))} bgThumb={bgThumbFor(t)} uses={usesOf(t)} isOpen={t.id === openId}
                isFav={favs.has(Number(t.id))} onOpen={() => setOpenId(t.id)}
                onApplyToItem={onApplyToItem} onToggleFav={() => setFavs(new Set(toggleThemeFav(t.id)))} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
