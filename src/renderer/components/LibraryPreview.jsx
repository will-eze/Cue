import { orFull } from '../utils/errorMessage';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PopupWindow, Icon } from '../ui/kit';
import { previewSections } from '../utils/songPreview';
import { mediaUrl } from '../utils/mediaUrl';
import Picture, { isMotion } from './Picture';
import { SlidePreview, DEFAULT_STYLE } from './SongEditor';
import { StaticSlide } from './SlideElements';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { useLyricsCopy, sectionChipClass } from '../utils/lyricsClipboard';
import { useToast } from './Toast';
import AnchoredMenu from './AnchoredMenu';
import { TextPosition } from './ThemeControls';

// What a click in the library opens: one pop-up for songs, media, themes and
// presentations, always the real thing at full size. Looking never airs anything.

// song: one from the library, or one found online (it has a provider). Nothing found online is saved until a button here is pressed.
export function SongPreview({ song, onClose, onEdit, onAdd, onSave, ...nav }) {
  const online = !!song.provider;
  const [full, setFull] = useState(null);
  const [copied, setCopied] = useState(false);
  const words = useRef(null);
  const toast = useToast();
  // ⌘C copies with section labels, ⌘⇧C the words only, same as the Song Editor.
  useLyricsCopy(words, (msg) => toast.show({ message: msg, duration: 2000 }));
  useEffect(() => { let on = true; setFull(null); (online ? window.cue.songs.scrapeFetch(song) : window.cue.songs.get(song.id)).then((s) => { if (on) setFull(s || {}); }); return () => { on = false; }; }, [song.id]);
  const copy = async () => {
    const body = sections.map((s) => `${s.label}\n${s.text}`).join('\n\n');
    try {
      await navigator.clipboard.writeText([[full.title, full.author].filter(Boolean).join('\n'), body].join('\n\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { toast.show({ message: 'Couldn’t copy the song', kind: 'error', duration: 3000 }); }
  };
  const sections = useMemo(() => (full ? previewSections(full.sections) : []), [full]);
  return (
    <PopupWindow title={song.title} subtitle={online ? [song.artist, `From ${song.site}. Read the words before you use it`].filter(Boolean).join(' · ') : [full?.author, full?.copyright].filter(Boolean).join(', ') || undefined} onClose={onClose} {...nav}
      footer={<>
        {sections.length > 0 && <button className="btn btn-secondary mr-auto" onClick={copy}><Icon name={copied ? 'check' : 'content_copy'} size={16} />{copied ? 'Copied' : 'Copy song'}</button>}
        <button className="btn btn-secondary" disabled={online && !sections.length} onClick={() => { onEdit(full || song); onClose(); }}>Edit song</button>
        {online && <button className="btn btn-secondary" disabled={!sections.length} onClick={() => { onSave(song); onClose(); }}>Save to library</button>}
        {onAdd && <button className="btn btn-primary" disabled={online && !sections.length} onClick={() => { onAdd(online ? song : song.id); onClose(); }}>Add to rundown</button>}
      </>}>
      {!full ? <p className="p-lg text-[13px] text-on-surface-variant">Loading…</p>
        : !sections.length ? <p className="p-lg text-[13px] text-on-surface-variant">This song has no words yet. Choose Edit song to add them.</p>
          : (
            <div ref={words} className="flex flex-col gap-lg p-lg select-text">
              {sections.map((s) => (
                <div key={s.key} data-sec>
                  <p className="mb-sm"><span data-sec-label className={sectionChipClass(s.type)}>{s.label}</span></p>
                  <p data-sec-body className="text-[16px] leading-[25px] text-on-surface whitespace-pre-wrap">{s.text}</p>
                </div>
              ))}
            </div>
          )}
    </PopupWindow>
  );
}

export function MediaPreview({ asset, onClose, onAdd, onUseAsBackground, onMakeTheme, onChangeMotion, detail, ...nav }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [asset.id]);
  const src = mediaUrl(asset.path);
  return (
    <PopupWindow wide title={asset.filename} subtitle={detail} onClose={onClose} {...nav}
      footer={<>
        {onChangeMotion && isMotion(asset.path) && <button className="btn btn-secondary mr-auto" onClick={() => { onChangeMotion(asset); onClose(); }}><Icon name="tune" size={16} />Change</button>}
        {asset.type !== 'audio' && onMakeTheme && <button className="btn btn-secondary" data-make-theme onClick={() => { onClose(); onMakeTheme(asset); }}><Icon name="style" size={16} />Make a theme</button>}
        {asset.type !== 'audio' && onUseAsBackground && <button className="btn btn-secondary" onClick={() => { onUseAsBackground(asset.id); onClose(); }}>Use as background</button>}
        <button className="btn btn-primary" onClick={() => { onAdd(asset.id); onClose(); }}>Add to rundown</button>
      </>}>
      <div className="kit-stage">
        {failed ? (
          <p className="px-lg text-center text-[13px] text-on-surface-variant">Cue can’t open this file. It may have been moved or deleted. Import it again to use it.</p>
        ) : asset.type === 'video' ? <video key={asset.id} src={src} controls muted autoPlay loop onError={() => setFailed(true)} className="w-full h-full object-contain" />
          : asset.type === 'audio' ? <audio key={asset.id} src={src} controls onError={() => setFailed(true)} />
            : <Picture key={asset.id} path={asset.path} onError={() => setFailed(true)} className="w-full h-full object-contain" />}
      </div>
    </PopupWindow>
  );
}

const SAMPLE = 'Amazing grace, how sweet the sound\nThat saved a wretch like me';
// One default for everything. The others only show where one was set before, so it can be taken off.
const DEFAULT_FOR = [['all', 'Everything'], ['song', 'Songs'], ['scripture', 'Scripture'], ['slide', 'Slides']];

// use: { label, run } what the main button does. defaults: { all, song, scripture, slide } theme ids, or null to leave them out.
export function ThemePreview({ theme, use, defaults, onDefault, onLayout, onEdit, actions = [], onClose, ...nav }) {
  const [resolved, setResolved] = useState(theme);
  const [state, setState] = useState('ready'); // ready | loading | failed
  const [full, setFull] = useState(''); // the disk is full, in main's words
  const style = useMemo(() => {
    let raw = null; try { raw = theme.style_json ? JSON.parse(theme.style_json) : null; } catch {}
    return { ...DEFAULT_STYLE, ...(normalizeLookStyle(raw) || {}) };
  }, [theme]);
  // A photo or video theme downloads its background the first time it is looked at, so the
  // pop-up shows the real picture instead of a small thumbnail.
  useEffect(() => {
    let on = true;
    setResolved(theme);
    if (theme.background_path || !(style.bgRef || style.bgMotion)) { setState('ready'); return undefined; }
    setState('loading'); setFull('');
    window.cue.themes.resolveBackground(theme.id)
      .then((t) => { if (!on) return; setResolved(t || theme); setState(t?.background_path ? 'ready' : 'failed'); })
      .catch((e) => { if (on) { setFull(orFull(e, '')); setState('failed'); } });
    return () => { on = false; };
  }, [theme.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PopupWindow wide title={theme.name} onClose={onClose} {...nav}
      subtitle={state === 'loading' ? 'Downloading the background…' : state === 'failed' ? full || 'The background couldn’t be downloaded. Check the internet connection and open this again.' : undefined}
      footer={<>
        <button className="btn btn-secondary" data-theme-edit onClick={onEdit}><Icon name="edit" size={16} />Edit</button>
        <MoreActions items={actions} />
        <span className="flex-1" />
        {use && <button className="btn btn-primary" data-theme-use onClick={() => { use.run(theme); onClose(); }}>{use.label}</button>}
      </>}>
      <div className="kit-stage" style={{ aspectRatio: 'auto' }}><div className="w-full" style={{ maxWidth: 'calc((100vh - 390px) * 1.7778)' }}><SlidePreview text={SAMPLE} runs={[]} style={style} backgroundPath={resolved.background_path ?? null} /></div></div>
      <div className="flex flex-wrap items-start gap-x-xl gap-y-md px-lg py-md">
        <section className="w-[480px] max-w-full"><h3 className="text-[13px] font-semibold text-on-surface pb-sm">Text position</h3><TextPosition style={style} onPick={onLayout} /></section>
        {defaults && <section><h3 className="text-[13px] font-semibold text-on-surface pb-sm">Default for</h3>
          <div className="flex flex-wrap gap-xs">{DEFAULT_FOR.filter(([scope]) => scope === 'all' || defaults[scope]).map(([scope, label]) => { const on = defaults[scope] === theme.id; return (
            <button key={scope} data-theme-default={scope} aria-pressed={on} className={`btn btn-sm btn-toggle btn-toggle-outline ${on ? 'is-on' : ''}`} onClick={() => onDefault(theme, scope)}>{on && <Icon name="check" size={15} />}{label}</button>); })}</div>
        </section>}
      </div>
    </PopupWindow>
  );
}

// confirm: asks once more, in the menu, before it does it.
function MoreActions({ items }) {
  const [open, setOpen] = useState(false), [sure, setSure] = useState(null), at = useRef(null), close = () => { setOpen(false); setSure(null); };
  return <>
    <button ref={at} className="btn-icon btn-icon-outline" title="More" aria-label="More" data-theme-more onClick={() => (open ? close() : setOpen(true))}><Icon name="more_horiz" /></button>
    <AnchoredMenu open={open} anchorRef={at} onClose={close} className="w-60 py-xs bg-surface-container-high border border-outline-variant/40 rounded-lg">
      {items.map((x) => <button key={x.label} role="menuitem" className={`block w-full px-md py-sm text-left text-[13px] cursor-pointer hover:bg-surface-variant/40 ${x.danger ? 'text-danger' : 'text-on-surface'}`}
        onClick={() => { if (x.confirm && sure !== x.label) { setSure(x.label); return; } close(); x.onClick(); }}>{sure === x.label ? x.confirm : x.label}</button>)}
    </AnchoredMenu>
  </>;
}

export function PresentationPreview({ pres, onClose, onEdit, onAdd, ...nav }) {
  const [full, setFull] = useState(null);
  const [idx, setIdx] = useState(0);
  useEffect(() => { let on = true; setFull(null); setIdx(0); window.cue.presentations.get(pres.id).then((p) => { if (on) setFull(p); }); return () => { on = false; }; }, [pres.id]);
  const slides = full?.slides || [];
  const slide = slides[idx];
  return (
    <PopupWindow wide title={pres.title} subtitle={slides.length ? `Slide ${idx + 1} of ${slides.length}` : undefined} onClose={onClose}
      onPrev={idx > 0 ? () => setIdx(idx - 1) : null} onNext={idx < slides.length - 1 ? () => setIdx(idx + 1) : null}
      footer={<>
        <button className="btn btn-secondary" onClick={() => { onEdit(); onClose(); }}>Edit slides</button>
        <button className="btn btn-primary" onClick={() => { onAdd(); onClose(); }}>Add to rundown</button>
      </>}>
      <div className="kit-stage"><div className="w-full">
        {slide && <StaticSlide elements={slide.elements || []} backgroundPath={slide.background_path || null} />}
      </div></div>
    </PopupWindow>
  );
}
