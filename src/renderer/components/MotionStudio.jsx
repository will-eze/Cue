import { orFull } from '../utils/errorMessage';
import React, { useEffect, useRef, useState } from 'react';
import { PopupWindow, Icon, Fold } from '../ui/kit';
import { Motion, MotionPicture, useMotionFile } from './Picture';
import AnchoredMenu from './AnchoredMenu';
import ContextMenu from './ContextMenu';
import NumberSlider from './NumberSlider';
import { useToast } from './Toast';
import { safeParse } from '../utils/safeParse';
import { moreLike, surprise } from '../utils/motionMix';
import { readMotion, coloursOf } from '../utils/motionFile';
import useDiscardGuard from '../utils/useDiscardGuard';
import useEditHistory from '../utils/useEditHistory';

// Choose a motion background, then change any part of it: layers, filters, colour, finish. `asset` = change a saved one, `from` = start from
// { settings, name } and save a new one. onTheme: offer to go straight on to a theme.
const { LAYERS, FILTERS, SYMBOLS, BLENDS, FONTS, LOOKS, COLOURS, WHOLE, TONE, MAX_LAYERS, MAX_FILTERS, READABLE, normalize, brightest, darkenFor, filter: newFilter } = window.CueMotion;
const SETS = COLOURS.map((c) => c.colors), MIX = { sets: SETS, layers: LAYERS, filters: FILTERS, most: MAX_LAYERS };
const layerOf = (type) => LAYERS.find((l) => l.id === type), filterOf = (type) => FILTERS.find((f) => f.id === type);
const groupsOf = (list) => [...new Set(list.map((x) => x.group))];
// What the background is about, so its settings show first: the cross before the haze behind it.
const mainLayer = (s) => Math.max(0, s.layers.findIndex((l) => ['Faith', 'Church', 'Words'].includes(layerOf(l.type).group)));
// Dark enough for white words. Holding back the brightest parts keeps the colour, so that comes before darkening it all.
const HELD = 48;
const EASY = ['opacity', 'level', 'speed']; // the settings every layer has that people reach for; the rest are under More
async function readable(s, alive) {
  let v = s, p = await brightest(v, alive);
  if (p > READABLE && v.bright > HELD) { v = { ...v, bright: HELD }; p = await brightest(v, alive); }
  return p > READABLE ? { ...v, darkness: darkenFor(v, p) } : v;
}
const swap = (list, i, to) => { const next = [...list]; [next[i], next[to]] = [next[to], next[i]]; return next; };
const FIELD = 'h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary';

// The colours of the theme the app uses by default, darkest first (the first one is the base).
async function themeColours() {
  const id = Number(await window.cue.settings.get('default_theme_id'));
  const style = safeParse((id && (await window.cue.themes.get(id)))?.style_json, null) || {};
  const found = [...new Set([...(String(style.bgCss || '').match(/#[0-9a-f]{6}\b/gi) || []), style.accent?.color, style.color].filter((c) => /^#[0-9a-f]{6}$/i.test(c || '')).map((c) => c.toLowerCase()))];
  const light = (c) => [1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0);
  return found.length < 2 ? null : found.sort((a, b) => light(a) - light(b)).slice(0, 5);
}

// Pick one of many, by kind: the ready-made backgrounds and the layers.
function Tabs({ groups, group, onGroup }) {
  return (
    <div className="flex flex-wrap gap-xs">
      {groups.map((g) => <button key={g} data-motion-group={g} aria-pressed={g === group} className={`btn btn-xs btn-toggle btn-toggle-outline ${g === group ? 'is-on' : ''}`} onClick={() => onGroup(g)}>{g}</button>)}
    </div>
  );
}
function LayerPicker({ colors, onPick }) {
  const groups = groupsOf(LAYERS), [group, setGroup] = useState(groups[0]);
  return (
    <div className="flex flex-col gap-md p-md">
      <Tabs groups={groups} group={group} onGroup={setGroup} />
      <div className="grid grid-cols-4 gap-md content-start h-[300px] overflow-y-auto p-[3px]">
        {LAYERS.filter((l) => l.group === group).map((l) => (
          <button key={l.id} data-motion-add={l.id} className="group text-left cursor-pointer" onClick={() => onPick(l.id)}>
            <MotionPicture moves settings={{ colors, layers: [{ type: l.id }], glow: 20 }} className="thumb w-full aspect-video" />
            <span className="block pt-xs text-[13px] leading-[16px] text-on-surface">{l.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
function FilterPicker({ settings, onPick }) {
  return (
    <div className="grid grid-cols-3 gap-md p-md">
      {FILTERS.map((f) => (
        <button key={f.id} data-motion-add={f.id} className="group text-left cursor-pointer" onClick={() => onPick(f.id)}>
          <MotionPicture moves settings={{ ...settings, filters: [{ type: f.id }] }} className="thumb w-full aspect-video" />
          <span className="block pt-xs text-[13px] leading-[16px] text-on-surface">{f.name}</span>
        </button>
      ))}
    </div>
  );
}

// One place in the strip under the picture.
function Tile({ on, off, name, title, onClick, children, ...rest }) {
  return (
    <button {...rest} aria-pressed={on} title={title || name} onClick={onClick} className="group w-[84px] shrink-0 text-left cursor-pointer">
      <div className={`thumb w-full aspect-video ${on ? 'thumb-on' : ''} ${off ? 'opacity-30' : ''}`}>{children}</div>
      <span className={`block pt-xs text-[12px] leading-[16px] truncate ${on ? 'text-on-surface' : 'text-on-surface-variant'}`}>{name}</span>
    </button>
  );
}
function Add({ label, disabled, menu, className }) {
  const [open, setOpen] = useState(false), at = useRef(null);
  return (
    <>
      <button ref={at} data-motion-open={label} disabled={disabled} title={label} aria-label={label} onClick={() => setOpen(!open)} className="btn-icon btn-icon-outline shrink-0 mt-[9px]"><Icon name="add" size={18} /></button>
      <AnchoredMenu open={open} anchorRef={at} onClose={() => setOpen(false)} className={`rounded-lg bg-surface-container-high border border-outline-variant ${className}`}>{open && menu(() => setOpen(false))}</AnchoredMenu>
    </>
  );
}
function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-xs">
      {title && <h3 className="text-[13px] font-semibold text-on-surface pb-xs">{title}</h3>}
      {children}
    </section>
  );
}

export default function MotionStudio({ asset = null, from = null, saveLabel, onClose, onSaved, onTheme }) {
  const saved = useMotionFile(asset?.path);
  const doc = useEditHistory(null, { max: 80 }), s = doc.state;
  const [at, setAt] = useState({ part: 'layers', i: 0 }); // what the panel on the right is showing
  const [menu, setMenu] = useState(null); // where the right-click menu is
  const [group, setGroup] = useState('All');
  const [name, setName] = useState(asset?.filename || '');
  const [words, setWords] = useState(true);
  const [theme, setTheme] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nine, setNine] = useState(null); // "More like this": nine versions, filled in as each is ready
  const [peak, setPeak] = useState(0); // the brightest it gets behind the words
  const round = useRef(0), opened = useRef(''), leaving = useRef(onClose); // what it looked like when it opened, and where Discard goes
  const [ask, discardPrompt] = useDiscardGuard(!!s && JSON.stringify(s) !== opened.current, () => leaving.current());
  const leave = (to) => { leaving.current = to; ask(); };
  const toast = useToast();
  const sorry = (message) => toast.show({ message, kind: 'error', duration: 5000 });
  const open = (settings, title) => { const next = normalize(settings); opened.current = JSON.stringify(next); doc.reset(next); setAt({ part: 'layers', i: mainLayer(next) }); if (title) setName(title); };
  useEffect(() => { if (saved) open(saved); else if (from) open(from.settings, from.name); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let on = true; themeColours().then((c) => { if (on) setTheme(c); }).catch(() => {}); return () => { on = false; }; }, []);
  useEffect(() => () => { round.current = -1; }, []);
  // Once it has stopped changing: can white words be read at its brightest?
  useEffect(() => {
    if (!s) return undefined;
    let on = true;
    const t = setTimeout(async () => { const p = await brightest(s, () => on); if (on) setPeak(p || 0); }, 350);
    return () => { on = false; clearTimeout(t); };
  }, [s]);
  // Undo and redo, unless a box is being typed in.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
      e.preventDefault(); e.stopPropagation(); if (e.shiftKey) doc.redo(); else doc.undo();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });

  const show = (next, tag) => { round.current++; setNine(null); doc.set(normalize(next), tag); };
  const set = (patch, tag) => show({ ...s, ...patch }, tag);
  const change = (part, i, patch, tag) => set({ [part]: s[part].map((x, k) => (k === i ? { ...x, ...patch } : x)) }, tag && `${part} ${i} ${tag}`);
  const insert = (part, x) => { set({ [part]: [...s[part], x] }); setAt({ part, i: s[part].length }); };
  const drop = (part, i) => { set({ [part]: s[part].filter((_, k) => k !== i) }); setAt(s[part].length > 1 ? { part, i: Math.max(0, i - 1) } : { part: 'colour' }); };
  const shuffle = () => {
    const { look, settings } = surprise(LOOKS, MIX);
    if (s) { show(settings); setAt({ part: 'layers', i: mainLayer(settings) }); if (!asset) setName(look.name); } else open(settings, look.name);
  };
  // Each one is made readable before it shows.
  async function variations() {
    const mine = ++round.current, made = moreLike(s, MIX).map(normalize);
    setNine(Array(9).fill(null));
    for (const [i, v] of made.entries()) {
      const fit = await readable(v, () => round.current === mine);
      if (round.current !== mine) return;
      setNine((old) => old.map((o, k) => (k === i ? fit : o)));
    }
  }
  async function darken() {
    const mine = round.current, fit = await readable(s, () => round.current === mine);
    if (round.current === mine) show(fit);
  }
  async function openFile(file) {
    const found = file && await readMotion(file);
    if (found) open(found.settings, found.name); else if (file) sorry('That isn’t a motion background this Cue can open');
  }
  async function fromPicture(file) {
    if (!file) return;
    const colors = await coloursOf(file, 5).catch(() => null);
    if (colors) set({ colors }); else sorry('Couldn’t read colours from that picture');
  }
  async function save(then = onSaved) {
    setBusy(true);
    try {
      const made = await window.cue.media.saveMotion({ id: asset?.id, name: name.trim() || 'Motion background', settings: s });
      onClose(); then?.(made, !!asset);
    } catch (e) { sorry(orFull(e, 'Couldn’t save the background')); setBusy(false); }
  }

  if (!s) {
    if (asset || from) return <PopupWindow full title={asset?.filename || from.name} onClose={onClose} />;
    const groups = ['All', ...groupsOf(LOOKS)];
    return (
      <PopupWindow full title="Motion backgrounds" onClose={onClose}
        footer={<>
          <FileButton label="Open a file" icon="folder_open" accept=".motion" onFile={openFile} className="btn btn-ghost mr-auto" />
          <button className="btn btn-secondary" data-motion-empty onClick={() => open({ layers: [{ type: 'haze' }], colors: SETS[3] }, 'Motion background')}><Icon name="add" size={16} />Start from nothing</button>
          <button className="btn btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>
        </>}>
        <div className="p-lg flex flex-col gap-lg">
          <Tabs groups={groups} group={group} onGroup={setGroup} />
          {groups.slice(1).filter((g) => group === 'All' || g === group).map((g) => (
            <section key={g}>
              {group === 'All' && <h3 className="text-[14px] font-semibold text-on-surface mb-sm">{g}</h3>}
              <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
                {LOOKS.filter((l) => l.group === g || (group === g && l.also === g)).map((l) => (
                  <button key={l.id} data-motion-look={l.id} className="group text-left cursor-pointer" onClick={() => open(l.settings, l.name)}>
                    <MotionPicture moves settings={l.settings} width={480} className="thumb w-full aspect-video" />
                    <span className="block pt-xs text-[13px] text-on-surface">{l.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </PopupWindow>
    );
  }

  const darker = darkenFor(s, peak), list = s[at.part], item = list?.[at.i], def = item && (at.part === 'layers' ? layerOf(item.type) : filterOf(item.type)), most = at.part === 'layers' ? MAX_LAYERS : MAX_FILTERS;
  const rows = (fields, from, onChange) => fields.map((f) => <NumberSlider key={f[0]} field={f} value={from[f[0]]} onChange={(v) => onChange({ [f[0]]: v }, f[0])} />);
  const mine = (patch, tag) => change(at.part, at.i, patch, tag), whole = (patch, tag) => set(patch, tag);
  const same = (c) => c.join() === s.colors.join();
  const move = (to) => { set({ [at.part]: swap(list, at.i, to) }); setAt({ ...at, i: to }); }, layer = at.part === 'layers';
  // The same five on the right and on a right-click of the picture in the strip.
  const actions = item ? [
    { label: item.on ? 'Hide' : 'Show', icon: item.on ? 'visibility' : 'visibility_off', mark: { 'data-motion-eye': true }, onClick: () => mine({ on: !item.on }) },
    { label: layer ? 'Move back' : 'Move earlier', icon: 'arrow_back', disabled: !at.i, onClick: () => move(at.i - 1) },
    { label: layer ? 'Bring forward' : 'Move later', icon: 'arrow_forward', disabled: at.i === list.length - 1, onClick: () => move(at.i + 1) },
    { label: 'Duplicate', icon: 'content_copy', disabled: list.length >= most, onClick: () => insert(at.part, { ...item }) },
    { label: 'Remove', icon: 'delete', danger: true, mark: { 'data-motion-remove': true }, disabled: layer && list.length === 1, onClick: () => drop(at.part, at.i) },
  ] : [];
  const pick = (part, i) => ({ onClick: () => setAt({ part, i }), onContextMenu: (e) => { e.preventDefault(); setAt({ part, i }); setMenu({ x: e.clientX, y: e.clientY }); } });
  return (
    <PopupWindow full title={asset ? `Change ${asset.filename}` : 'Motion background'} onClose={() => leave(onClose)}
      footer={<>
        {!asset && !from && <button className="btn btn-ghost mr-auto" onClick={() => leave(() => { round.current++; setNine(null); doc.reset(null); })}><Icon name="arrow_back" size={16} />All backgrounds</button>}
        <label className="flex items-center gap-sm text-[13px] text-on-surface-variant min-w-0">Name
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className={`${FIELD} w-[260px] min-w-0`} />
        </label>
        {onTheme && <button className="btn btn-secondary" data-motion-theme disabled={busy} onClick={() => save((made, changed) => { onSaved?.(made, changed, true); onTheme(made); })}>Make a theme</button>}
        <button className="btn btn-primary" disabled={busy} onClick={() => save()}>{saveLabel || (asset ? 'Save changes' : 'Save to Media')}</button>
      </>}>
      <div className="h-full min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col gap-sm p-md">
          <div className="flex-1 min-h-0 flex items-center justify-center" style={{ containerType: 'size' }}>
            {nine ? (
              <div className="grid grid-cols-3 grid-rows-3 gap-sm aspect-video" style={{ width: 'min(100cqw, 177.78cqh)' }}>
                {nine.map((v, i) => (v ? (
                  <button key={i} data-motion-like={i} className="group min-h-0 cursor-pointer" title="Go on from this one" onClick={() => { show(v); setAt({ part: 'layers', i: mainLayer(v) }); }}><Motion settings={v} width={640} fps={15} className="thumb w-full h-full" /></button>
                ) : <div key={i} className="thumb min-h-0 h-full" />))}
              </div>
            ) : (
              <div className="relative aspect-video rounded-sm overflow-hidden" style={{ width: 'min(100cqw, 177.78cqh)' }}>
                <Motion settings={s} className="w-full h-full" />
                {words && <p className="absolute inset-0 flex items-center justify-center text-center text-white font-medium leading-[1.25] pointer-events-none" style={{ fontSize: 'min(5cqw, 8.9cqh)', textShadow: '0 2px 12px rgba(0,0,0,0.7)' }}>Amazing grace<br />how sweet the sound</p>}
              </div>
            )}
          </div>
          <div className="shrink-0 flex flex-wrap items-center gap-sm min-h-8 text-[13px]">
            <button className="btn btn-sm btn-secondary" onClick={variations}><Icon name="grid_view" size={16} />More like this</button>
            <button className="btn btn-sm btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>
            {nine ? <button className="btn btn-sm btn-ghost" onClick={() => { round.current++; setNine(null); }}>Back</button> : <>
              <button className="btn-icon btn-icon-outline" title="Undo" aria-label="Undo" disabled={!doc.canUndo} onClick={doc.undo}><Icon name="undo" size={16} /></button>
              <button className="btn-icon btn-icon-outline" title="Redo" aria-label="Redo" disabled={!doc.canRedo} onClick={doc.redo}><Icon name="redo" size={16} /></button>
            </>}
            <span className="flex-1 min-w-0 flex items-center justify-end gap-sm" role="status">
              {!nine && peak > READABLE && <>
                <span className="text-error truncate">White words get hard to read at its brightest.</span>
                {(darker > s.darkness || s.bright > HELD) && <button className="btn btn-sm btn-secondary shrink-0" data-motion-darken onClick={darken}>Darken it</button>}
              </>}
            </span>
            <label className="flex items-center gap-sm text-on-surface cursor-pointer shrink-0"><input type="checkbox" className="accent-primary w-4 h-4" checked={words} onChange={(e) => setWords(e.target.checked)} />Show words</label>
          </div>
          {/* What it is made of, in the order it is drawn */}
          <div className="shrink-0 flex items-start gap-lg overflow-x-auto pt-md pb-xs px-[3px] border-t border-outline-variant/30">
            <Part name="Layers">
              {s.layers.map((l, i) => (
                <Tile key={i} data-motion-layer={l.type} on={at.part === 'layers' && at.i === i} off={!l.on} name={layerOf(l.type).name} {...pick('layers', i)}>
                  <Motion still width={160} settings={{ colors: s.colors, layers: [{ ...l, on: true, opacity: 100 }] }} className="absolute inset-0" />
                </Tile>
              ))}
              <Add label="Add a layer" disabled={s.layers.length >= MAX_LAYERS} className="w-[620px]" menu={(close) => <LayerPicker colors={s.colors} onPick={(type) => { insert('layers', { type, seed: Math.floor(Math.random() * 101) }); close(); }} />} />
            </Part>
            <Part name="Filters">
              {s.filters.map((f, i) => (
                <Tile key={i} data-motion-filter={f.type} on={at.part === 'filters' && at.i === i} off={!f.on} name={filterOf(f.type).name} {...pick('filters', i)}>
                  <Motion still width={160} settings={{ ...s, filters: [{ ...f, on: true }] }} className="absolute inset-0" />
                </Tile>
              ))}
              <Add label="Add a filter" disabled={s.filters.length >= MAX_FILTERS} className="w-[520px]" menu={(close) => <FilterPicker settings={s} onPick={(type) => { insert('filters', newFilter({ type })); close(); }} />} />
            </Part>
            <Part name="Colour">
              <Tile data-motion-part="colour" on={at.part === 'colour'} name={COLOURS.find((c) => same(c.colors))?.name || 'Your own'} title="Colours" onClick={() => setAt({ part: 'colour' })}>
                <span className="absolute inset-0 flex">{s.colors.map((c, i) => <span key={i} className="flex-1" style={{ background: c }} />)}</span>
              </Tile>
            </Part>
            <Part name="Finish">
              <Tile data-motion-part="finish" on={at.part === 'finish'} name="Light, speed" onClick={() => setAt({ part: 'finish' })}><span className="absolute inset-0 flex items-center justify-center bg-surface-container-high text-on-surface"><Icon name="tune" size={22} /></span></Tile>
            </Part>
          </div>
        </div>

        <aside className="w-[372px] shrink-0 overflow-y-auto border-l border-outline-variant/30 p-md flex flex-col gap-lg">
          {item && <>
            <div className="flex items-center gap-xs">
              <h2 className="flex-1 min-w-0 truncate text-[15px] font-semibold text-on-surface">{def.name}</h2>
              {actions.map((a) => <button key={a.icon} className={`btn-icon ${a.danger ? 'btn-icon-danger' : ''}`} title={a.label} aria-label={a.label} disabled={a.disabled} onClick={a.onClick} {...a.mark}><Icon name={a.icon} size={18} /></button>)}
            </div>
            {def.words && (
              <Section>
                <textarea value={item.words} rows={3} maxLength={400} aria-label="Words" data-motion-words onChange={(e) => mine({ words: e.target.value }, 'words')} className={`${FIELD} !h-auto py-sm w-full resize-none leading-[18px]`} />
                <p className="text-[12px] text-on-surface-variant pb-xs">Put a comma between names or phrases.</p>
                <Choice label="Letters" value={item.font} options={FONTS} onChange={(font) => mine({ font })} />
              </Section>
            )}
            {def.symbols && (
              <div className="grid grid-cols-4 gap-sm">
                {def.symbols.map((x) => (
                  <button key={x} data-motion-symbol={x} aria-pressed={item.symbol === x} className="group text-left cursor-pointer" onClick={() => mine({ symbol: x })}>
                    <Motion still width={160} settings={{ colors: s.colors, layers: [{ type: 'symbol', symbol: x, scale: 105, fill: 90, float: 0 }] }} className={`thumb w-full aspect-video ${item.symbol === x ? 'thumb-on' : ''}`} />
                    <span className="block pt-xs text-[12px] leading-[14px] text-on-surface">{SYMBOLS.find((y) => y.id === x).name}</span>
                  </button>
                ))}
              </div>
            )}
            <Section>{rows(def.own, item, mine)}</Section>
            {at.part === 'layers' && <>
              <Section>
                <div className="flex items-center gap-sm h-8 text-[13px]"><span className="w-[112px] shrink-0 text-on-surface">Colour</span>
                  <button className={`btn btn-xs btn-toggle btn-toggle-outline ${item.tint < 0 ? 'is-on' : ''}`} aria-pressed={item.tint < 0} onClick={() => mine({ tint: -1 })}>All</button>
                  {s.colors.map((c, i) => <button key={i} data-motion-tint={i} title={i ? `Only colour ${i + 1}` : 'Only the base colour'} aria-label={`Only colour ${i + 1}`} aria-pressed={item.tint === i} onClick={() => mine({ tint: i })} className={`w-6 h-6 rounded-sm border-2 cursor-pointer ${item.tint === i ? 'border-primary' : 'border-outline-variant hover:border-on-surface-variant'}`} style={{ background: c }} />)}
                </div>
                {rows(def.every.filter(([id]) => EASY.includes(id)), item, mine)}
              </Section>
              <Fold title="Size and place" id="motion-place">{rows(def.place, item, mine)}</Fold>
              <Fold title="More" id="motion-more">
                <Choice label="Blend" value={item.blend} options={BLENDS} onChange={(blend) => mine({ blend })} />
                {rows(def.every.filter(([id]) => !EASY.includes(id)), item, mine)}
              </Fold>
            </>}
          </>}
          {at.part === 'colour' && <>
            <Section title="Colours">
              <div className="flex flex-wrap items-center gap-sm">
                {s.colors.map((c, i) => (
                  <input key={i} type="color" value={c} title={i ? `Colour ${i + 1}` : 'Base colour, behind everything'} onChange={(e) => set({ colors: s.colors.map((v, k) => (k === i ? e.target.value : v)) }, `colour ${i}`)} className="w-10 h-8 bg-transparent border border-outline-variant/40 rounded cursor-pointer" />
                ))}
                <button className="btn-icon btn-icon-outline" title="One colour fewer" aria-label="One colour fewer" disabled={s.colors.length < 3} onClick={() => set({ colors: s.colors.slice(0, -1) })}><Icon name="remove" size={16} /></button>
                <button className="btn-icon btn-icon-outline" title="One colour more" aria-label="One colour more" disabled={s.colors.length > 5} onClick={() => set({ colors: [...s.colors, s.colors.at(-1)] })}><Icon name="add" size={16} /></button>
              </div>
              <div className="flex flex-wrap gap-sm pt-sm">
                <FileButton label="From a logo or photo" icon="colorize" accept="image/*" onFile={fromPicture} className="btn btn-sm btn-secondary" />
                {theme && <button className="btn btn-sm btn-secondary" onClick={() => set({ colors: theme })}>Theme colours</button>}
              </div>
            </Section>
            <div className="grid grid-cols-3 gap-md">
              {COLOURS.map((c) => (
                <button key={c.name} data-motion-colours={c.name} aria-pressed={same(c.colors)} className="group text-left cursor-pointer" onClick={() => set({ colors: c.colors })}>
                  <span className={`thumb !aspect-auto h-8 flex ${same(c.colors) ? 'thumb-on' : ''}`}>{c.colors.map((v, k) => <span key={k} className="flex-1" style={{ background: v }} />)}</span>
                  <span className="block pt-xs text-[12px] leading-[16px] text-on-surface">{c.name}</span>
                </button>
              ))}
            </div>
            <Section title="Adjust">{rows(TONE, s, whole)}</Section>
          </>}
          {at.part === 'finish' && <Section title="Speed and light">{rows(WHOLE, s, whole)}</Section>}
        </aside>
      </div>
      {menu && item && <ContextMenu key={`${menu.x} ${menu.y}`} {...menu} onClose={() => setMenu(null)}
        items={[...actions.slice(0, 4), { separator: true }, actions[4]].map((a) => (a.separator ? a : { ...a, onClick: () => { setMenu(null); a.onClick(); } }))} />}
      {discardPrompt}
    </PopupWindow>
  );
}

const Part = ({ name, children }) => (
  <div className="flex flex-col gap-sm shrink-0"><h3 className="text-[13px] font-semibold text-on-surface">{name}</h3><div className="flex items-start gap-sm">{children}</div></div>
);
const Choice = ({ label, value, options, onChange }) => (
  <label className="flex items-center gap-sm h-9 text-[13px] text-on-surface"><span className="w-[112px] shrink-0">{label}</span>
    <select value={value} data-motion-choice={label} onChange={(e) => onChange(e.target.value)} className={`${FIELD} flex-1 min-w-0 cursor-pointer`}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
  </label>
);

function FileButton({ label, icon, accept, onFile, className }) {
  const input = useRef(null);
  return (
    <>
      <button className={className} onClick={() => input.current.click()}><Icon name={icon} size={16} />{label}</button>
      <input ref={input} type="file" accept={accept} className="hidden" aria-label={label} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} />
    </>
  );
}
