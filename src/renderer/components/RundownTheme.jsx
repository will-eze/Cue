import { orFull } from '../utils/errorMessage';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PopupWindow, Icon, useMore } from '../ui/kit';
import { SlidePreview, DEFAULT_STYLE } from './SongEditor';
import { SAMPLE_TEXT } from './ThemeControls';
import ThemeBrowser from './ThemeBrowser';
import { MotionBackgrounds, Media, Online, Colour, Choice } from './BackgroundPicker';
import LazyVisible from './LazyVisible';
import Picture, { MotionPicture } from './Picture';
import MediaThumb from './MediaThumb';
import { useToast } from './Toast';
import { safeParse } from '../utils/safeParse';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import { onThemes, themesChanged } from '../utils/themeActions';
import { hasOwnLook, itemTitle, stem } from '../utils/itemSettings';
import { textStyles, textName, mixStyle, mixName, partsName, suggestName } from '../../shared/theme-mix.js';

// The rundown's one Theme button and its window: themes, motion and other backgrounds, text. The same window changes one item.
// A click tries a theme, background or text on in the window, where they stack up. Apply, or a double-click, puts the stack on
// the rundown (and so on the screens) and closes. How a changed theme is stored: db/themes.js "Mixes".
const styleOf = (t) => normalizeLookStyle(safeParse(t?.style_json, null)) || {};
const DEFAULT = { id: null, name: 'Default', style_json: '{}', background_id: null, background_path: null }; // no theme anywhere
const TABS = [['themes', 'Themes'], ['motion', 'Motion backgrounds'], ['media', 'Media'], ['text', 'Text']];
const KINDS = [['media', 'Your media', Media], ['online', 'Free photos and videos', Online], ['colour', 'Plain colours', Colour]];
// Only the last of several quick choices counts, though each closes its window: a photo still downloading must not land on
// top of a later choice. One message at a time, so its Undo is always the last change.
let turn = 0, said = null;

// What the rundown, or an item in it, shows now: { theme, base, mix }. mix is what differs from the base theme.
async function readLook(serviceData, item) {
  const set = item?.theme_override_id || serviceData.theme_id, kind = item?.item_type === 'presentation' ? 'slide' : item?.item_type;
  const id = set || Number(kind && await window.cue.settings.get(`default_theme_id_${kind}`)) || Number(await window.cue.settings.get('default_theme_id'));
  const theme = (id && await window.cue.themes.get(id)) || DEFAULT;
  const { mix, ...style } = styleOf(theme), drawn = theme.id && !theme.background_path && style.bgMotion; // a moving background is made the first time it's needed
  if (drawn) Object.assign(theme, await window.cue.themes.resolveBackground(theme.id).catch(() => null));
  // The theme it came from may have been deleted: then what is there now is the start.
  const base = !mix ? theme : !mix.base && mix.baseName === DEFAULT.name ? DEFAULT : (await window.cue.themes.get(mix.base)) || { ...theme, id: null, name: mix.baseName, style_json: JSON.stringify(style) };
  const file = item?.background_override; // a picture dropped on this item
  return { theme, base, mix: { text: mix?.text || null, background: file ? { name: stem(file.filename), ...pictureOf(file) } : mix?.background || null },
    style: file ? mixStyle(style, { background: pictureOf(file) }) : style, backgroundId: file?.id ?? theme.background_id ?? null, path: file?.path ?? theme.background_path ?? null };
}
const pictureOf = (asset) => ({ picture: !/\.motion$/i.test(asset.path) });

// The same, not in use yet: a theme with some parts swapped. file: the background's { id, path }, when it has one.
// own: a photo or colour of the user's, remembered once it is used.
function tryOn(base, mix, file, own = null) {
  const { mix: _, ...from } = styleOf(base);
  return { base, mix, style: mixStyle(from, mix), backgroundId: file?.id ?? null, path: file?.path ?? null, own };
}
const fileOf = (theme) => ({ id: theme.background_id, path: theme.background_path });
const same = (a, b) => { const key = ({ base, mix: { text, background }, backgroundId }) => JSON.stringify([base.id, base.name, text?.name, background, background?.picture && backgroundId]); return key(a) === key(b); };

export function RundownThemeButton({ serviceData, open, onClick }) {
  const [look, setLook] = useState(null), [tick, setTick] = useState(0);
  useEffect(() => onThemes(() => setTick((n) => n + 1)), []);
  useEffect(() => { let on = true; readLook(serviceData).then((l) => { if (on) setLook(l); }); return () => { on = false; }; }, [serviceData.id, serviceData.theme_id, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button data-rundown-theme aria-haspopup="dialog" aria-expanded={open} onClick={onClick}
      className={`flex items-center gap-sm w-full min-w-0 h-9 px-md border-b border-background shrink-0 text-left text-[13px] text-on-surface-variant cursor-pointer hover:bg-surface-container-high ${open ? 'bg-surface-container-high' : ''}`}>
      <span className="relative w-8 h-[18px] rounded-[3px] overflow-hidden shrink-0 bg-black" style={{ background: look?.style.bgCss }}>{look?.path && <MediaThumb path={look.path} className="absolute inset-0 w-full h-full object-cover" />}</span>
      <span className="truncate">Theme <b className="text-on-surface font-semibold">{look?.theme.name}</b></span>
      <span aria-hidden="true" className="material-symbols-outlined text-[18px] ml-auto shrink-0">chevron_right</span>
    </button>
  );
}

function Texts({ look, onPick }) {
  const [themes, setThemes] = useState([]);
  useEffect(() => { window.cue.themes.list().then((l) => setThemes(l.filter((t) => t.category !== 'graphic'))).catch(() => {}); }, []);
  const all = useMemo(() => textStyles(themes.map(styleOf)), [themes]), [shown, more] = useMore(all);
  return <><div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
    {shown.map((t) => (
      <Choice key={t.name} data-theme-text={t.name} name={t.name} on={t.name === textName(look.style)} onPick={(use) => onPick(t, use)}>
        <LazyVisible className="absolute inset-0"><SlidePreview still text={SAMPLE_TEXT} runs={[]} style={{ ...DEFAULT_STYLE, ...mixStyle(look.style, { text: t }) }} backgroundPath={look.path} /></LazyVisible>
      </Choice>))}
  </div>{more}</>;
}

export default function RundownThemeWindow({ serviceData, item = null, liveItemId, onChanged, onClose }) {
  const toast = useToast();
  const [look, setLook] = useState(null), [draft, setDraft] = useState(null), [thumbs, setThumbs] = useState({}), [naming, setNaming] = useState(null), [kind, setKind] = useState('media');
  const [tab, setTab] = useState(() => { const t = localStorage.getItem('cue_theme_tab'); return TABS.some(([id]) => id === t) ? t : 'themes'; });

  const load = useCallback(() => readLook(serviceData, item).then(setLook), [serviceData.id, serviceData.theme_id, item?.id, item?.theme_override_id, item?.background_override?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load().catch(() => {}); return onThemes(load); }, [load]);
  useEffect(() => { window.cue.backgrounds.list().then((l) => setThumbs(Object.fromEntries(l.map((x) => [x.id, x.thumb])))).catch(() => {}); }, []); // for photos not downloaded yet
  const now = draft || look, waiting = !!draft && !same(draft, look);
  const show = (t) => { setTab(t); setNaming(null); localStorage.setItem('cue_theme_tab', t); };

  // Point the rundown or the item at a theme, with an Undo.
  async function use(theme, words) {
    const was = item ? [item.theme_override_id, item.background_override?.id] : [serviceData.theme_id];
    const set = async (id, file) => { if (item) await window.cue.services.setItemTheme(item.id, id, file ?? null); else await window.cue.services.setServiceTheme(serviceData.id, id ?? null); themesChanged(); onChanged?.(); };
    await set(theme.id);
    const live = !item && serviceData.items?.find((i) => i.id === liveItemId);
    toast.dismiss(said);
    said = toast.show({ message: `${words} on ${item ? itemTitle(item) : 'this rundown'}${live && hasOwnLook(live) ? `. ${itemTitle(live)} keeps its own theme` : ''}`, kind: 'success', duration: 6000, action: { label: 'Undo', onClick: () => set(...was) } });
  }
  async function attempt(run) {
    const mine = ++turn; onClose();
    try { await run(() => mine === turn); } catch (e) { toast.error(orFull(e, 'Couldn’t change the theme')); }
  }
  const themeData = (l, name, category) => ({ name, style_json: JSON.stringify(category === 'mix' ? { ...l.style, mix: { base: l.base.id, baseName: l.base.name, ...l.mix } } : l.style), background_id: l.backgroundId, category });
  async function create(l, name, category) {
    if (l.own) window.cue.themes.addOwnBackground(l.own);
    const made = await window.cue.themes.get(await window.cue.themes.create(themeData(l, name, category)));
    await ensureThemeBg(made, toast); return made;
  }
  const apply = (l) => attempt(async (still) => {
    const plain = !l.mix.text && !l.mix.background && (l.base.id || l.base === DEFAULT), theme = plain ? l.base : await create(l, mixName(l.base.name, l.mix), 'mix');
    if (plain) await ensureThemeBg(theme, toast);
    if (still()) await use(theme, theme.name);
  });
  const choose = (l, use) => { if (use) apply(l); else { setNaming(null); setDraft(l); } };
  const pickTheme = (t, use) => choose(tryOn(t, { text: null, background: null }, fileOf(t)), use);
  const pickText = (t, use) => choose(tryOn(now.base, { ...now.mix, text: !t || t.name === textName(styleOf(now.base)) ? null : t }, { id: now.backgroundId, path: now.path }, now.own), use);
  function pickBackground({ asset, motion, css, name }, use) {
    const called = asset ? stem(asset.filename) : name || 'Plain colour';
    choose(tryOn(now.base, { ...now.mix, background: { name: called, ...(motion ? { motion } : css ? { css } : pictureOf(asset)) } }, asset, asset ? { id: asset.id } : css ? { css, name: called } : null), use);
  }
  const ownBackground = (use) => choose(tryOn(now.base, { ...now.mix, background: null }, fileOf(now.base)), use);
  async function save(e) {
    e.preventDefault(); const name = naming.trim(); if (!name) return;
    try {
      // A mix that is in use only needs its name. Anything else (tried on here, or a picture dropped on an item) isn't a theme yet.
      if (waiting || item?.background_override || look.theme.category !== 'mix') { const { id } = await create(now, name, 'song'); if (item) await window.cue.services.setItemTheme(item.id, id); else await window.cue.services.setServiceTheme(serviceData.id, id); }
      else await window.cue.themes.update(look.theme.id, themeData(look, name, 'song'));
      themesChanged(); onChanged?.(); onClose(); toast.dismiss(said); toast.success(`Saved “${name}” in Themes`);
    } catch (err) { toast.error(orFull(err, 'Couldn’t save the theme')); }
  }

  const changed = now && partsName(now.mix), own = now?.mix.background && `${now.base.name}’s own`, from = own && styleOf(now.base), at = 'absolute inset-0 w-full h-full object-cover';
  const panel = now && { onPick: pickBackground, current: { id: now.backgroundId, motion: now.style.bgMotion, css: now.style.bgCss },
    first: own ? <Choice name={own} data-background-own onPick={ownBackground}>{now.base.background_path ? <Picture still width={480} path={now.base.background_path} className={at} /> : from.bgMotion ? <MotionPicture settings={from.bgMotion} width={480} className={at} /> : <span className={at} style={{ background: from.bgCss }} />}</Choice> : null };
  const Other = KINDS.find(([id]) => id === kind)[2];
  return (
    <PopupWindow full title={item ? `Theme for ${itemTitle(item)}` : 'This rundown’s theme'} onClose={onClose}>
      <div className="h-full flex flex-col min-h-0" data-theme-window>
        <div className="flex flex-wrap items-center gap-lg px-lg py-md min-h-[142px] shrink-0">
          {now && <>
            <div className="w-[196px] shrink-0 rounded-[4px] overflow-hidden"><SlidePreview still text={SAMPLE_TEXT} runs={[]} style={{ ...DEFAULT_STYLE, ...now.style, bgThumb: thumbs[now.style.bgRef] }} backgroundPath={now.path} /></div>
            <div className="flex-1 min-w-[240px] max-w-[460px] flex flex-col gap-[2px]" data-theme-now>
              {[['text', 'Text', textName(now.style), now.mix.text, () => pickText(null)],
                [now.mix.background && !now.mix.background.motion ? 'media' : 'motion', 'Background', now.mix.background?.name || (now.base.id ? `${now.base.name}’s own` : 'None'), now.mix.background, () => ownBackground()],
                ['themes', 'Theme', now.base.name, null]].map(([to, label, value, own, back]) => (
                <div key={label} className="flex items-center h-8 rounded-md bg-surface-container-high text-[13px]" data-stack={label}>
                  <button onClick={() => show(to)} className="flex-1 min-w-0 h-full flex items-center px-sm text-left cursor-pointer rounded-md hover:bg-surface-variant"><span className="w-[92px] shrink-0 text-on-surface-variant">{label}</span><span className={`truncate ${own || !back ? 'text-on-surface font-semibold' : 'text-on-surface-variant'}`}>{value}</span></button>
                  {own && <button className="btn-icon btn-icon-sm mx-xs shrink-0" title={`Back to ${now.base.name}’s own`} aria-label={`Back to ${now.base.name}’s own ${label.toLowerCase()}`} onClick={back}><Icon name="undo" size={16} /></button>}
                </div>))}
            </div>
          </>}
          {naming === null && (waiting || changed) && <div className="flex flex-wrap gap-sm ml-auto">
            {changed && <button className="btn btn-secondary" data-theme-save-as onClick={() => setNaming(suggestName(now.base.name, now.mix))}>Save as new theme</button>}
            {waiting && <button className="btn btn-go" data-theme-apply onClick={() => apply(draft)}>Apply</button>}
          </div>}
          {changed && naming !== null && (
            <form className="flex flex-wrap gap-sm ml-auto" onSubmit={save}>
              <input autoFocus onFocus={(e) => e.target.select()} data-own-esc value={naming} maxLength={80} aria-label="Theme name" onChange={(e) => setNaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null); } }}
                className="h-8 w-[220px] px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary" />
              <button className="btn btn-primary" disabled={!naming.trim()}>Save</button>
              <button type="button" className="btn btn-ghost" onClick={() => setNaming(null)}>Cancel</button>
            </form>
          )}
        </div>
        <div role="tablist" className="flex shrink-0 overflow-x-auto bg-surface-container-high">{TABS.map(([id, label]) => (
          <button key={id} role="tab" data-theme-tab={id} aria-selected={tab === id} onClick={() => show(id)} className={`h-10 px-lg text-[13px] whitespace-nowrap shrink-0 cursor-pointer ${tab === id ? 'bg-surface-container text-on-surface font-semibold' : 'text-on-surface-variant hover:text-on-surface'}`}>{label}</button>))}</div>
        {now && tab === 'themes' && <ThemeBrowser tries activeServiceId={serviceData.id} usedId={changed ? null : now.base.id} onPick={pickTheme} className="flex-1" />}
        {now && tab !== 'themes' && <div key={tab} className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-lg flex flex-col gap-lg">
          {tab === 'motion' && <MotionBackgrounds {...panel} />}
          {tab === 'media' && <>
            <div className="flex flex-wrap gap-[2px] self-start bg-surface-container-high rounded-lg p-[2px]">{KINDS.map(([id, label]) => <button key={id} data-background-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)} className={`btn btn-sm btn-toggle ${kind === id ? 'is-on' : ''}`}>{label}</button>)}</div>
            <Other {...panel} />
          </>}
          {tab === 'text' && <Texts look={now} onPick={pickText} />}
        </div>}
      </div>
    </PopupWindow>
  );
}
