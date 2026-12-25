import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SlidePreview, DEFAULT_STYLE } from './SongEditor';
import { SAMPLE_TEXT } from './ThemeControls';
import { ThemePreview } from './LibraryPreview';
import ThemeEditor from './ThemeEditor';
import BackgroundPicker from './BackgroundPicker';
import LazyVisible from './LazyVisible';
import { useToast } from './Toast';
import { Icon, useClickOrDouble, useMore } from '../ui/kit';
import { safeParse } from '../utils/safeParse';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { sortThemes, browsableThemes, groupFamilies, backgroundOf, BACKGROUNDS } from '../utils/themeSort';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import { getThemeFavs, toggleThemeFav } from '../utils/themeFavorites';
import { themeSearchText } from '../utils/themeSearch';
import { onThemes, themeDraft, themesChanged } from '../utils/themeActions';

// The one list of themes: the Themes tab, the rundown's theme window, the song and scripture editors, and Settings.
// In the library a click looks at a theme and a double-click uses it, like songs and media. In a window opened to choose
// one (onPick), a click picks it. In the rundown's theme window (tries) that only tries it on, and a double-click uses it:
// onPick(theme, true). usedId: the theme shown there.
// Only that window changes a whole rundown. Everywhere else a theme goes on the selected item.
const DEFAULTS = { all: 'default_theme_id', song: 'default_theme_id_song', scripture: 'default_theme_id_scripture', slide: 'default_theme_id_slide' };
const DEFAULT_NAMES = { all: 'Default', song: 'Default for songs', scripture: 'Default for scripture', slide: 'Default for slides' };
const styleOf = (theme) => ({ ...DEFAULT_STYLE, ...(normalizeLookStyle(safeParse(theme.style_json, null)) || {}) });
const madeFrom = (t) => Number(safeParse(t.style_json, {})?.copiedFrom) || null;

// The two colours that tell a family's versions apart.
function dotOf(theme) {
  const s = styleOf(theme), base = s.bgMotion?.colors?.[1] || String(s.bgCss || '').match(/#[0-9a-f]{6}/gi)?.at(-1) || s.ltBar?.css?.match(/rgba\((\d+,\d+,\d+)/)?.[1];
  return `linear-gradient(135deg, ${/^#/.test(base || '') ? base : `rgb(${base || '60,60,60'})`} 50%, ${s.accent?.color || '#fff'} 50%)`;
}

function Card({ theme, versions, onVersion, thumb, uses, isOpen, isFav, onOpen, onUse, onFav, oneClick, onDouble }) {
  const style = useMemo(() => ({ ...styleOf(theme), ...(thumb ? { bgThumb: thumb } : {}) }), [theme, thumb]), both = useClickOrDouble(onOpen, onUse), click = oneClick ? onUse : both;
  return (
    <div data-theme-id={theme.id} className="group cursor-pointer" onClick={click} onDoubleClick={onDouble}>
      <div className={`thumb pointer-events-none ${isOpen ? 'thumb-on' : ''}`}>
        <LazyVisible placeholder={<div className="w-full aspect-video bg-surface-container-high" />}><SlidePreview still text={SAMPLE_TEXT} runs={[]} style={style} backgroundPath={theme.background_path ?? null} /></LazyVisible>
      </div>
      <div className="flex items-start gap-xs pt-xs min-w-0">
        <div className="min-w-0 flex-1">
          <button className="block max-w-full text-left text-[13px] font-medium text-on-surface truncate cursor-pointer" aria-pressed={oneClick ? isOpen : undefined} onClick={(e) => { e.stopPropagation(); (oneClick ? onUse : onOpen)(); }}><p className="truncate">{theme.name}</p></button>
          {versions.length > 1 && <div className="flex gap-[5px] pt-[5px]">{versions.map((v) => (
            <button key={v.id} title={v.name} aria-label={v.name} aria-pressed={v.id === theme.id} onClick={(e) => { e.stopPropagation(); onVersion(v); }}
              className={`w-[18px] h-[18px] rounded-full cursor-pointer border ${v.id === theme.id ? 'border-white ring-1 ring-white' : 'border-outline-variant/60 hover:border-on-surface-variant'}`} style={{ background: dotOf(v) }} />))}</div>}
          {uses && <p className="text-[12px] text-primary truncate">{uses}</p>}
        </div>
        <button onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onFav(); }} aria-pressed={isFav} title={isFav ? 'Remove from favourites' : 'Add to favourites'} aria-label={isFav ? 'Remove from favourites' : 'Add to favourites'}
          className={`btn-icon btn-icon-sm shrink-0 ${isFav ? '!text-on-surface' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}><Icon name="star" size={16} fill={isFav} /></button>
      </div>
    </div>
  );
}

export default function ThemeBrowser({ activeServiceId, onChanged, onApplyToItem, onPick, tries = false, usedId = null, startGroup = 'all', className = 'h-full' }) {
  const toast = useToast(), oneClick = !!onPick;
  const [themes, setThemes] = useState(null), [thumbs, setThumbs] = useState({}), [defaults, setDefaults] = useState({}), [rundown, setRundown] = useState(null);
  const [query, setQuery] = useState(''), [group, setGroup] = useState(startGroup), [background, setBackground] = useState('all');
  const [favs, setFavs] = useState(getThemeFavs), [versions, setVersions] = useState({}), [openId, setOpenId] = useState(null);
  const [editing, setEditing] = useState(null), [choosing, setChoosing] = useState(false);

  const load = useCallback(async () => {
    const [list, service, ...ids] = await Promise.all([window.cue.themes.list(), activeServiceId ? window.cue.services.get(activeServiceId).catch(() => null) : null, ...Object.values(DEFAULTS).map((k) => window.cue.settings.get(k))]);
    setThemes(list.filter((t) => t.category !== 'graphic')); setRundown(service);
    setDefaults(Object.fromEntries(Object.keys(DEFAULTS).map((k, i) => [k, Number(ids[i]) || null])));
  }, [activeServiceId]);
  useEffect(() => { load().catch(() => setThemes((t) => t || [])); return onThemes(load); }, [load]);
  useEffect(() => { window.cue.backgrounds?.list?.().then((l) => setThumbs(Object.fromEntries(l.filter((x) => x.thumb).map((x) => [x.id, x.thumb])))).catch(() => {}); }, []);
  const changed = () => { themesChanged(); onChanged?.(); };

  const usesOf = (t) => [t.id === rundown?.theme_id && 'This rundown', ...Object.keys(DEFAULTS).map((k) => defaults[k] === t.id && DEFAULT_NAMES[k])].filter(Boolean).join(', ');
  const cards = useMemo(() => {
    const inUse = new Set([usedId, rundown?.theme_id, ...Object.values(defaults)].filter(Boolean)), q = query.trim().toLowerCase();
    let list = browsableThemes((themes || []).filter((t) => !q || themeSearchText(t).includes(q)), [...inUse]);
    if (group === 'mine') list = list.filter((t) => !t.builtin); else if (group === 'used') list = list.filter((t) => inUse.has(t.id)); else if (group === 'favourites') list = list.filter((t) => favs.has(t.id));
    if (background !== 'all') list = list.filter((t) => backgroundOf(t) === background);
    const sorted = sortThemes(list), first = {};
    for (const e of groupFamilies(sorted)) { const v = e.family && e.versions.find((t) => inUse.has(t.id)); if (v) first[e.family] = v.id; }
    return groupFamilies(sorted, { ...first, ...versions });
  }, [themes, query, group, background, favs, versions, defaults, rundown, usedId]);

  async function setDefault(theme, kind) {
    const was = defaults[kind], next = was === theme.id ? null : theme.id;
    if (next) await ensureThemeBg(theme, toast);
    const set = async (id) => { await window.cue.settings.set(DEFAULTS[kind], id ? String(id) : ''); changed(); };
    await set(next);
    toast.show({ message: next ? `${DEFAULT_NAMES[kind]}: “${theme.name}”` : `${DEFAULT_NAMES[kind]} cleared`, kind: 'success', duration: 6000, action: { label: 'Undo', onClick: () => set(was) } });
  }
  // A built-in theme can't be changed itself: this opens your version of it, or starts one.
  async function edit(theme) {
    setOpenId(null);
    const yours = theme.builtin && themes.find((t) => !t.builtin && madeFrom(t) === theme.id);
    if (yours || !theme.builtin) { setEditing(yours || theme); return; }
    const t = await ensureThemeBg(theme, toast);
    setEditing({ ...t, id: null, builtin: 0, name: `${theme.name} (mine)`, style_json: JSON.stringify({ ...safeParse(t.style_json, {}), copiedFrom: theme.id, collection: undefined, family: undefined, version: undefined }) });
  }
  // Your version takes over wherever the built-in one was in use.
  async function follow(made) {
    const from = madeFrom(made); if (!from) return;
    for (const k of Object.keys(DEFAULTS)) if (defaults[k] === from) await window.cue.settings.set(DEFAULTS[k], String(made.id));
    if (rundown?.theme_id === from) await window.cue.services.setServiceTheme(activeServiceId, made.id);
    changed();
  }
  const actions = (theme) => [
    { label: 'Duplicate', onClick: async () => { const { copiedFrom, collection, family, version, ...style } = safeParse(theme.style_json, {}); const id = await window.cue.themes.create({ name: `${theme.name} copy`, style_json: JSON.stringify(style), background_id: theme.background_id ?? null, category: 'song' }); changed(); setOpenId(null); setEditing(await window.cue.themes.get(Number(id))); } },
    { label: 'Export', onClick: async () => { const r = await window.cue.themes.export(theme.id).catch(() => null); if (r?.ok) toast.success('Exported'); else if (!r?.canceled) toast.error('Couldn’t export the theme'); } },
    ...(!theme.builtin ? [{ label: 'Delete', danger: true, confirm: 'Yes, delete it', onClick: async () => { setOpenId(null); await window.cue.themes.delete(theme.id); changed(); } }] : []),
  ];
  const use = onApplyToItem ? { label: 'Use for the selected item', run: onApplyToItem } : null;

  const at = cards.findIndex(({ t }) => t.id === openId), open = cards[at]?.t;
  const [shown, more] = useMore(cards, `${query} ${group} ${background}`);
  const groups = [['all', 'All'], ['used', 'In use'], ...(favs.size ? [['favourites', 'Favourites']] : []), ['mine', 'Yours']];
  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="px-md py-sm border-b border-outline-variant/20 flex items-center gap-sm flex-wrap shrink-0">
        <div className="flex-1 min-w-[160px] max-w-[360px] relative">
          <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant/80 text-[16px]">search</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search themes" placeholder="Search by name or feel: serif, video, dark" className="w-full pl-[30px] pr-sm h-8 text-[13px] bg-surface-container-lowest rounded-md border border-outline-variant/40 text-on-surface placeholder:text-on-surface-variant/80 outline-none focus:border-primary" />
        </div>
        <div className="flex items-center gap-[2px] bg-surface-container rounded-lg p-[2px] shrink-0">{groups.map(([id, label]) => <button key={id} data-theme-group={id} aria-pressed={group === id} onClick={() => setGroup(id)} className={`btn btn-xs btn-toggle ${group === id ? 'is-on' : ''}`}>{label}</button>)}</div>
        <select aria-label="Background" data-theme-kind value={background} onChange={(e) => setBackground(e.target.value)} className="h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary cursor-pointer"><option value="all">Any background</option>{BACKGROUNDS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select>
        <span className="flex-1" />
        <button className="btn btn-sm btn-secondary shrink-0" data-theme-new onClick={() => setChoosing(true)}><Icon name="add" size={16} />New theme</button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto p-md custom-scrollbar">
        {themes && !cards.length ? (
          <div className="h-full min-h-[180px] flex flex-col items-center justify-center gap-md text-[13px] text-on-surface-variant text-center">
            <p>{query || background !== 'all' ? 'No themes match' : group === 'mine' ? 'You haven’t made a theme yet' : 'None of the themes here are in use'}</p>
            {group === 'mine' && !query && <button className="btn btn-secondary" onClick={() => setChoosing(true)}>Make one</button>}
          </div>
        ) : (
          <div className="flex flex-col gap-lg">
          <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {shown.map(({ t, family, versions: list }) => <Card key={family || t.id} theme={t} versions={list} onVersion={(v) => { setVersions({ ...versions, [family]: v.id }); if (tries) onPick(v); }} onDouble={tries ? () => onPick(t, true) : undefined} thumb={thumbs[safeParse(t.style_json, {})?.bgRef]} uses={oneClick ? '' : usesOf(t)} oneClick={oneClick} isOpen={t.id === (oneClick ? usedId : openId)}
              isFav={favs.has(t.id)} onFav={() => setFavs(new Set(toggleThemeFav(t.id)))} onOpen={() => setOpenId(t.id)} onUse={() => (onPick || use?.run || (() => setOpenId(t.id)))(t)} />)}
          </div>
          {more}
          </div>
        )}
      </div>
      {open && <ThemePreview key={open.id} theme={open} use={use} defaults={defaults} onDefault={setDefault}
        onLayout={async (id) => { await window.cue.themes.setLayout(open.id, id); changed(); }} onEdit={() => edit(open)} actions={actions(open)} onClose={() => setOpenId(null)}
        onPrev={at > 0 ? () => setOpenId(cards[at - 1].t.id) : null} onNext={at < cards.length - 1 ? () => setOpenId(cards[at + 1].t.id) : null} />}
      {choosing && <BackgroundPicker title="New theme: choose a background" onClose={() => setChoosing(false)} onPick={(from) => { setChoosing(false); setEditing(themeDraft(from)); }} />}
      {editing && <ThemeEditor key={editing.id || 'new'} theme={editing} onChanged={onChanged} onClose={() => setEditing(null)} onSaved={async (made) => { await follow(made); setGroup('all'); setQuery(''); setBackground('all'); onPick?.(made); }} />}
    </div>
  );
}
