import { orFull } from '../utils/errorMessage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PopupWindow, Icon, useMore } from '../ui/kit';
import { MotionPicture } from './Picture';
import MediaThumb, { VideoMark } from './MediaThumb';
import MotionStudio from './MotionStudio';
import { useToast } from './Toast';
import { isMac } from '../utils/shortcuts';

// Choose what goes behind the words. The rundown's theme window shows the same panels.
// current: what is there now, { id, motion, css }. first: a choice to show before the others. onPick gets { asset }, { motion, name } or { css, name } (see themeActions.js),
// then true when it was a double-click: the rundown's theme window tries a choice on one click and uses it on two.
const { LOOKS, COLOURS } = window.CueMotion;
const TABS = [['motion', 'Motion'], ['media', 'Your media'], ['online', 'Photos and videos'], ['colour', 'Plain colour']];
const SOLID = ['#000000', '#101418', '#0d1b2a', '#12261e', '#2a0f14', '#2b1d0e', '#1f2937', '#f4f1ea'];
const GRID = { gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' };
const FIELD = 'h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary';

export function Choice({ name, onPick, busy, on, children, ...rest }) {
  return (
    <button {...rest} onClick={(e) => { if (e.detail < 2) onPick(false); }} onDoubleClick={() => onPick(true)} aria-busy={busy} aria-pressed={on} className="group text-left cursor-pointer min-w-0">
      <span className={`thumb block w-full ${on ? 'thumb-on' : ''}`}>{children}{busy && <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-white"><Icon name="progress_activity" size={26} /></span>}</span>
      {name && <span className="block pt-xs text-[13px] text-on-surface truncate">{name}</span>}
    </button>
  );
}

// Things used as a background before come first.
function useOwn() {
  const [own, setOwn] = useState([]);
  useEffect(() => { window.cue.themes.ownBackgrounds().then(setOwn).catch(() => {}); }, []);
  return own;
}

export function MotionBackgrounds({ onPick, current, first }) {
  const groups = ['All', ...new Set(LOOKS.map((l) => l.group))], [group, setGroup] = useState('All'), [making, setMaking] = useState(false);
  const [shown, more] = useMore(LOOKS.filter((l) => group === 'All' || l.group === group || l.also === group), group), now = JSON.stringify(current?.motion);
  return <>
    <div className="flex flex-wrap items-center gap-xs">
      {groups.map((g) => <button key={g} data-motion-group={g} aria-pressed={g === group} onClick={() => setGroup(g)} className={`btn btn-xs btn-toggle btn-toggle-outline ${g === group ? 'is-on' : ''}`}>{g}</button>)}
      <button className="btn btn-sm btn-secondary ml-auto" onClick={() => setMaking(true)}><Icon name="add" size={16} />Make your own</button>
    </div>
    <div className="grid gap-md" style={GRID}>{first}
      {shown.map((l) => <Choice key={l.id} data-pick-motion={l.id} name={l.name} on={JSON.stringify(l.settings) === now} onPick={(use) => onPick({ motion: l.settings, name: l.name }, use)}><MotionPicture moves settings={l.settings} width={480} className="absolute inset-0" /></Choice>)}
    </div>
    {more}
    {making && <MotionStudio saveLabel="Use this background" onClose={() => setMaking(false)} onSaved={(asset) => onPick({ asset })} />}
  </>;
}

const UPLOAD = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg', 'mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv', ...(isMac ? ['heic', 'heif'] : [])];
export function Media({ onPick, current, first }) {
  const toast = useToast(), own = useOwn();
  const [files, setFiles] = useState(null), [q, setQ] = useState(''), [busy, setBusy] = useState(false);
  // From the computer, straight behind the words. It joins Media too.
  async function upload() {
    const r = await window.cue.dialog.openFile({ filters: [{ name: 'Photos and videos', extensions: UPLOAD }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return;
    setBusy(true);
    try { const [asset] = await window.cue.media.import(r.filePaths); setFiles((l) => [asset, ...l.filter((m) => m.id !== asset.id)]); onPick({ asset }); } catch (e) { toast.error(orFull(e, 'Couldn’t open that file. Try a JPG, PNG or MP4.')); }
    setBusy(false);
  }
  useEffect(() => { window.cue.media.listAll().then((l) => setFiles(l.filter((m) => m.type !== 'audio').sort((a, b) => b.id - a.id))); }, []);
  const place = (m) => { const i = own.findIndex((o) => o.asset?.id === m.id); return i < 0 ? own.length : i; }, word = q.trim().toLowerCase();
  const [shown, more] = useMore((files || []).filter((m) => m.filename.toLowerCase().includes(word)).sort((a, b) => place(a) - place(b)), word);
  return <>
    <div className="flex flex-wrap items-center gap-sm">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your media" aria-label="Search your media" className={`${FIELD} w-[280px]`} />
      <button className="btn btn-primary" data-background-upload disabled={busy} onClick={upload}><Icon name={busy ? 'progress_activity' : 'upload'} size={16} />{busy ? 'Adding it…' : 'Upload from this computer'}</button>
    </div>
    {files && !shown.length && <p className="py-xl text-center text-[13px] text-on-surface-variant">{files.length ? 'Nothing matches' : 'No pictures or videos in Media yet'}</p>}
    <div className="grid gap-md" style={GRID}>{first}{shown.map((m) => <Choice key={m.id} on={m.id === current?.id} data-pick-media={m.id} name={m.filename} onPick={(use) => onPick({ asset: m }, use)}><MediaThumb path={m.path} alt="" className="absolute inset-0 w-full h-full object-cover" />{m.type === 'video' && <VideoMark />}</Choice>)}</div>
    {more}
  </>;
}

// The list of free photos and videos that comes with Cue. One is downloaded when it is chosen.
export function Online({ onPick }) {
  const toast = useToast();
  const [all, setAll] = useState([]), [tags, setTags] = useState([]), [q, setQ] = useState(''), [kind, setKind] = useState('all'), [busy, setBusy] = useState(null), last = useRef({});
  useEffect(() => { window.cue.backgrounds.list().then((l) => setAll(l.filter((x) => x.thumb))).catch(() => {}); window.cue.backgrounds.tagCounts().then((c) => setTags(Object.keys(c).slice(0, 14))).catch(() => {}); }, []);
  const word = q.trim().toLowerCase(), found = useMemo(() => all.filter((x) => (kind === 'all' || x.kind === kind) && (!word || x.tags.some((t) => t.includes(word)))), [all, kind, word]);
  const [shown, more] = useMore(found, `${word} ${kind}`);
  // Only the last one chosen counts, and the second click of a double-click lands while it downloads.
  async function choose(x, use) {
    if (last.current.id === x.id) { last.current.use ||= use; return; }
    const mine = last.current = { id: x.id, use }; setBusy(x.id);
    const tag = x.tags.find((t) => t.length > 2 && !/^\d/.test(t));
    try { const asset = await window.cue.backgrounds.download(x.id); if (last.current === mine) onPick({ asset, name: tag ? tag.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '' }, mine.use); }
    catch (e) { if (last.current === mine) toast.error(orFull(e, 'Couldn’t download it. Check the internet connection and try again.')); }
    if (last.current === mine) { last.current = {}; setBusy(null); }
  }
  return <>
    <div className="flex flex-wrap items-center gap-sm">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: ocean, candle, snow" aria-label="Search photos and videos" className={`${FIELD} w-[280px]`} />
      <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} className={FIELD}><option value="all">Photos and videos</option><option value="photo">Photos</option><option value="video">Videos</option></select>
      <div className="flex flex-wrap gap-xs">{tags.map((t) => <button key={t} aria-pressed={word === t} onClick={() => setQ(word === t ? '' : t)} className={`btn btn-xs btn-toggle btn-toggle-outline ${word === t ? 'is-on' : ''}`}>{t}</button>)}</div>
    </div>
    <div className="grid gap-md" style={GRID}>
      {shown.map((x) => <Choice key={x.id} busy={busy === x.id} onPick={(use) => choose(x, use)}><img src={x.thumb} loading="lazy" decoding="async" alt={x.tags.slice(0, 3).join(', ')} className="absolute inset-0 w-full h-full object-cover" />{x.kind === 'video' && <VideoMark />}</Choice>)}
    </div>
    {more}
  </>;
}

export function Colour({ onPick, current, first }) {
  const [own, setOwn] = useState('#17324d'), used = useOwn().filter((o) => o.css);
  const all = [...used, ...SOLID.map((css) => ({ css })), ...COLOURS.map((c) => ({ css: `linear-gradient(135deg, ${c.colors.slice(0, 2).join(', ')})`, name: c.name }))].filter((c, i, l) => l.findIndex((x) => x.css === c.css) === i);
  const [shown, more] = useMore(all);
  return <>
    <div className="flex items-center gap-sm"><input type="color" aria-label="Your own colour" value={own} onChange={(e) => setOwn(e.target.value)} className="w-10 h-8 bg-transparent border border-outline-variant/40 rounded cursor-pointer" /><button className="btn btn-secondary" onClick={() => onPick({ css: own, name: 'Plain colour' })}>Use this colour</button></div>
    <div className="grid gap-md" style={GRID}>
      {first}{shown.map((c) => <Choice key={c.css} data-pick-colour={c.css} aria-label={c.name || c.css} name={c.name} on={c.css === current?.css} onPick={(use) => onPick({ css: c.css, name: c.name || 'Plain colour' }, use)}><span className="absolute inset-0" style={{ background: c.css }} /></Choice>)}
    </div>
    {more}
  </>;
}

export default function BackgroundPicker({ title = 'Choose a background', onPick, onClose }) {
  const [tab, setTab] = useState('motion'), Panel = { motion: MotionBackgrounds, media: Media, online: Online, colour: Colour }[tab];
  return (
    <PopupWindow full title={title} onClose={onClose}>
      <div className="p-lg flex flex-col gap-lg min-h-full">
        <div className="flex flex-wrap items-center gap-sm">
          <div role="tablist" className="flex gap-[2px] bg-surface-container rounded-lg p-[3px]">{TABS.map(([id, name]) => <button key={id} role="tab" data-pick-tab={id} aria-selected={tab === id} onClick={() => setTab(id)} className={`btn btn-sm btn-toggle ${tab === id ? 'is-on' : ''}`}>{name}</button>)}</div>
        </div>
        <Panel onPick={onPick} />
      </div>
    </PopupWindow>
  );
}
