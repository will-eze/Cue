import React, { useEffect, useMemo, useState } from 'react';
import { PopupWindow, Icon } from '../ui/kit';
import { MotionPicture } from './Picture';
import MediaThumb from './MediaThumb';
import MotionStudio from './MotionStudio';
import { useToast } from './Toast';

// Choose what goes behind the words of a theme. onPick gets { asset }, { motion, name } or { css, name } (see themeActions.js).
const { LOOKS, COLOURS } = window.CueMotion;
const TABS = [['motion', 'Moving'], ['media', 'Your media'], ['online', 'Photos and videos'], ['colour', 'Plain colour']];
const SOLID = ['#000000', '#101418', '#0d1b2a', '#12261e', '#2a0f14', '#2b1d0e', '#1f2937', '#f4f1ea'];
const PAGE = 48;
const GRID = { gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' };
const FIELD = 'h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary';

function Choice({ name, onClick, busy, children, ...rest }) {
  return (
    <button {...rest} onClick={onClick} disabled={busy} className="group text-left cursor-pointer min-w-0">
      <span className="thumb block w-full">{children}{busy && <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white"><Icon name="progress_activity" size={26} /></span>}</span>
      {name && <span className="block pt-xs text-[13px] text-on-surface truncate">{name}</span>}
    </button>
  );
}

function Moving({ onPick }) {
  const groups = ['All', ...new Set(LOOKS.map((l) => l.group))], [group, setGroup] = useState('All');
  return <>
    <div className="flex flex-wrap gap-xs">{groups.map((g) => <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)} className={`btn btn-xs btn-toggle btn-toggle-outline ${g === group ? 'is-on' : ''}`}>{g}</button>)}</div>
    <div className="grid gap-md" style={GRID}>
      {LOOKS.filter((l) => group === 'All' || l.group === group || l.also === group).map((l) => <Choice key={l.id} data-pick-motion={l.id} name={l.name} onClick={() => onPick({ motion: l.settings, name: l.name })}><MotionPicture moves settings={l.settings} width={480} className="absolute inset-0" /></Choice>)}
    </div>
  </>;
}

function Media({ onPick }) {
  const [files, setFiles] = useState(null), [q, setQ] = useState('');
  useEffect(() => { window.cue.media.listAll().then((l) => setFiles(l.filter((m) => m.type !== 'audio').sort((a, b) => b.id - a.id))); }, []);
  const shown = (files || []).filter((m) => m.filename.toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your media" aria-label="Search your media" className={`${FIELD} w-[280px]`} />
    {files && !shown.length && <p className="py-xl text-center text-[13px] text-on-surface-variant">{files.length ? 'Nothing matches' : 'No pictures or videos in Media yet'}</p>}
    <div className="grid gap-md" style={GRID}>{shown.map((m) => <Choice key={m.id} data-pick-media={m.id} name={m.filename} onClick={() => onPick({ asset: m })}><MediaThumb path={m.path} alt="" className="absolute inset-0 w-full h-full object-cover" /></Choice>)}</div>
  </>;
}

// The list of free photos and videos that comes with Cue. One is downloaded when it is chosen.
function Online({ onPick }) {
  const toast = useToast();
  const [all, setAll] = useState([]), [tags, setTags] = useState([]), [q, setQ] = useState(''), [kind, setKind] = useState('all'), [most, setMost] = useState(PAGE), [busy, setBusy] = useState(null);
  useEffect(() => { window.cue.backgrounds.list().then((l) => setAll(l.filter((x) => x.thumb))).catch(() => {}); window.cue.backgrounds.tagCounts().then((c) => setTags(Object.keys(c).slice(0, 14))).catch(() => {}); }, []);
  const word = q.trim().toLowerCase(), found = useMemo(() => all.filter((x) => (kind === 'all' || x.kind === kind) && (!word || x.tags.some((t) => t.includes(word)))), [all, kind, word]);
  useEffect(() => setMost(PAGE), [word, kind]);
  async function choose(x) {
    setBusy(x.id);
    const tag = x.tags.find((t) => t.length > 2 && !/^\d/.test(t));
    try { onPick({ asset: await window.cue.backgrounds.download(x.id), name: tag ? tag.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '' }); }
    catch { toast.error('Couldn’t download it. Check the internet connection and try again.'); setBusy(null); }
  }
  return <>
    <div className="flex flex-wrap items-center gap-sm">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: ocean, candle, snow" aria-label="Search photos and videos" className={`${FIELD} w-[280px]`} />
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}><option value="all">Photos and videos</option><option value="photo">Photos</option><option value="video">Videos</option></select>
      <div className="flex flex-wrap gap-xs">{tags.map((t) => <button key={t} aria-pressed={word === t} onClick={() => setQ(word === t ? '' : t)} className={`btn btn-xs btn-toggle btn-toggle-outline ${word === t ? 'is-on' : ''}`}>{t}</button>)}</div>
    </div>
    <div className="grid gap-md" style={GRID}>
      {found.slice(0, most).map((x) => <Choice key={x.id} busy={busy === x.id} onClick={() => choose(x)}><img src={x.thumb} loading="lazy" decoding="async" alt={x.tags.slice(0, 3).join(', ')} className="absolute inset-0 w-full h-full object-cover" />{x.kind === 'video' && <span className="absolute bottom-1 right-1 px-[5px] rounded bg-black/75 text-[11px] leading-[17px] text-white">Video</span>}</Choice>)}
    </div>
    {found.length > most && <button className="btn btn-secondary self-center" onClick={() => setMost(most + PAGE)}>Show more</button>}
  </>;
}

function Colour({ onPick }) {
  const [own, setOwn] = useState('#17324d');
  return <>
    <div className="flex items-center gap-sm"><input type="color" aria-label="Your own colour" value={own} onChange={(e) => setOwn(e.target.value)} className="w-10 h-8 bg-transparent border border-outline-variant/40 rounded cursor-pointer" /><button className="btn btn-secondary" onClick={() => onPick({ css: own, name: 'Plain colour' })}>Use this colour</button></div>
    <div className="grid gap-md" style={GRID}>
      {SOLID.map((c) => <Choice key={c} aria-label={c} onClick={() => onPick({ css: c, name: 'Plain colour' })}><span className="absolute inset-0" style={{ background: c }} /></Choice>)}
      {COLOURS.map((c) => { const css = `linear-gradient(135deg, ${c.colors.slice(0, 2).join(', ')})`; return <Choice key={c.name} name={c.name} onClick={() => onPick({ css, name: c.name })}><span className="absolute inset-0" style={{ background: css }} /></Choice>; })}
    </div>
  </>;
}

export default function BackgroundPicker({ title = 'Choose a background', onPick, onClose }) {
  const [tab, setTab] = useState('motion'), [making, setMaking] = useState(false), Panel = { motion: Moving, media: Media, online: Online, colour: Colour }[tab];
  return <>
    <PopupWindow full title={title} onClose={onClose}>
      <div className="p-lg flex flex-col gap-lg min-h-full">
        <div className="flex flex-wrap items-center gap-sm">
          <div role="tablist" className="flex gap-[2px] bg-surface-container rounded-lg p-[3px]">{TABS.map(([id, name]) => <button key={id} role="tab" data-pick-tab={id} aria-selected={tab === id} onClick={() => setTab(id)} className={`btn btn-sm btn-toggle ${tab === id ? 'is-on' : ''}`}>{name}</button>)}</div>
          <button className="btn btn-sm btn-secondary ml-auto" onClick={() => setMaking(true)}><Icon name="add" size={16} />Make a moving one</button>
        </div>
        <Panel onPick={onPick} />
      </div>
    </PopupWindow>
    {making && <MotionStudio saveLabel="Use this background" onClose={() => setMaking(false)} onSaved={(asset) => onPick({ asset })} />}
  </>;
}
