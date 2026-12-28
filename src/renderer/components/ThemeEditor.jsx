import { orFull } from '../utils/errorMessage';
import React, { useMemo, useState } from 'react';
import { PopupWindow, Icon, Fold } from '../ui/kit';
import { FormattingToolbar, SlidePreview, DEFAULT_STYLE } from './SongEditor';
import { LowerThirdPreview } from './LowerThirdBand';
import { TextPosition, BackgroundLook, GlassPanel, LowerThirdThemeEditor, SAMPLE_TEXT } from './ThemeControls';
import { isMotion } from './Picture';
import { useToast } from './Toast';
import BackgroundPicker from './BackgroundPicker';
import MotionStudio from './MotionStudio';
import useDiscardGuard from '../utils/useDiscardGuard';
import { safeParse } from '../utils/safeParse';
import { themeContrast } from '../utils/contrast';
import { useFonts } from '../utils/fonts';
import { mediaUrl } from '../utils/mediaUrl';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { hasOwnWords, shownWords, setOwnWords, changeWords } from '../utils/themeStyle';
import { themesChanged, withBackground } from '../utils/themeActions';
import { withLayout } from '../../shared/text-layouts.js';

// Make or change a theme: its words, its background, its lower third. `theme` with no id is a new one (themeActions.themeDraft).
const TABS = [['text', 'Words'], ['background', 'Background'], ['lowerthird', 'Lower third']];
const VIDEO = /\.(mp4|webm|mov|m4v|avi|mkv)$/i;

export default function ThemeEditor({ theme, onClose, onSaved, onChanged }) {
  const toast = useToast(), fonts = useFonts();
  const [name, setName] = useState(theme.name || '');
  const [style, setStyle] = useState(() => ({ ...DEFAULT_STYLE, ...(normalizeLookStyle(safeParse(theme.style_json, {})) || {}) }));
  const [file, setFile] = useState(theme.background_id ? { id: theme.background_id, path: theme.background_path, filename: theme.background_filename } : null);
  const [tab, setTab] = useState('text');
  const [pop, setPop] = useState(null); // 'pick' or { motion settings to change }
  const [busy, setBusy] = useState(false);
  const now = JSON.stringify([name, style, file?.id ?? null]), [opened] = useState(now);
  const [close, discardPrompt] = useDiscardGuard(now !== opened, onClose);
  const kind = file ? (isMotion(file.path) ? 'motion' : VIDEO.test(file.path) ? 'video' : 'photo') : style.bgMotion ? 'motion' : style.bgRef ? (VIDEO.test(style.bgRef) ? 'video' : 'photo') : null;
  const contrast = useMemo(() => themeContrast(style), [style]);

  function setBackground(from) {
    const next = withBackground({ style_json: JSON.stringify(style) }, from);
    setStyle(JSON.parse(next.style_json)); setFile(from.asset || null); setPop(null); if (!name.trim()) setName(from.name || from.asset?.filename || '');
  }
  async function changeMotion() { setPop({ settings: file ? await window.CueMotion.load(mediaUrl(file.path)) : style.bgMotion, name: file?.filename || name }); }
  async function save() {
    setBusy(true);
    try {
      const data = { name: name.trim(), style_json: JSON.stringify(style), background_id: file?.id ?? null, category: theme.category && theme.category !== 'presentation' ? theme.category : 'song' };
      const id = theme.id || Number(await window.cue.themes.create(data));
      if (theme.id) await window.cue.themes.update(id, data);
      const made = await window.cue.themes.get(id);
      themesChanged();
      onChanged?.(); toast.success(`Saved “${made.name}” in Themes`);
      onSaved?.(made); onClose();
    } catch (e) { toast.error(orFull(e, 'Couldn’t save the theme')); setBusy(false); }
  }

  const bar = (part) => <FormattingToolbar part={part} style={style} onChange={setStyle} fonts={fonts} hasSelection={() => false} execCmd={() => {}} previewTemplate="fullscreen" autoSize ownScale />;
  const slide = { style, backgroundPath: file?.path ?? null };
  return <>
    <PopupWindow full title={theme.id ? `Edit ${theme.name}` : 'New theme'} onClose={close}
      footer={<>
        <label className="flex items-center gap-sm mr-auto text-[13px] text-on-surface-variant min-w-0">Name
          <input value={name} maxLength={80} data-theme-name onChange={(e) => setName(e.target.value)} placeholder="Sunday worship" className="h-8 w-[260px] min-w-0 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary" />
        </label>
        <button className="btn btn-ghost" onClick={close}>Cancel</button>
        <button className="btn btn-primary" data-theme-save disabled={busy || !name.trim()} onClick={save}>Save theme</button>
      </>}>
      {discardPrompt}
      <div className="h-full min-h-0 flex">
        <aside className="w-[440px] shrink-0 flex flex-col border-r border-outline-variant/30">
          <div role="tablist" className="flex gap-[2px] p-sm border-b border-outline-variant/30 shrink-0">{TABS.map(([id, label]) => <button key={id} role="tab" data-theme-part={id} aria-selected={tab === id} onClick={() => setTab(id)} className={`btn btn-sm btn-toggle flex-1 ${tab === id ? 'is-on' : ''}`}>{label}</button>)}</div>
          <div className="flex-1 min-h-0 overflow-y-auto p-md flex flex-col gap-lg">
            {tab === 'text' && <>
              <section><h3 className="text-[13px] font-semibold text-on-surface pb-sm">Text position</h3><TextPosition style={style} onPick={(id) => setStyle(withLayout(style, id))} /></section>
              <section><h3 className="text-[13px] font-semibold text-on-surface">Text</h3><div className="-mx-md">{bar('easy')}</div></section>
              <GlassPanel style={style} onChange={setStyle} />
              <Fold title="More text settings" id="theme-text"><div className="-mx-md">{bar('more')}</div></Fold>
              <Fold title="Lines on a slide" id="theme-lines">
                <label className="flex items-center justify-between gap-sm text-[13px] text-on-surface">Most lines before a new slide, 0 for no limit
                  <input type="number" min={0} max={20} value={style.maxLines ?? 0} onChange={(e) => { const n = Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))); setStyle({ ...style, maxLines: n || undefined }); }} className="w-16 h-8 bg-surface-container-lowest border border-outline-variant/40 rounded-md px-sm text-[13px] tabular-nums text-center outline-none focus:border-primary" />
                </label>
              </Fold>
            </>}
            {tab === 'background' && <>
              <div className="flex flex-col gap-sm">
                <button className="group cursor-pointer" title="Choose another background" onClick={() => setPop('pick')}><span className="thumb block w-full"><SlidePreview still text="" runs={[]} {...slide} style={{ ...style, treatment: undefined, bgScrim: undefined }} /></span></button>
                <div className="flex flex-wrap gap-sm">
                  <button className="btn btn-sm btn-secondary" data-theme-background onClick={() => setPop('pick')}><Icon name="wallpaper" size={16} />Choose another</button>
                  {kind === 'motion' && <button className="btn btn-sm btn-secondary" data-theme-motion onClick={changeMotion}><Icon name="tune" size={16} />Change this one</button>}
                </div>
              </div>
              <BackgroundLook style={style} onChange={setStyle} kind={kind} />
            </>}
            {tab === 'lowerthird' && <LowerThirdThemeEditor style={style} onChange={setStyle} own={hasOwnWords(style)} onOwn={(own) => setStyle(setOwnWords(style, own))}
              words={<FormattingToolbar part="all" style={shownWords(style)} onChange={(next) => setStyle(changeWords(style, next))} fonts={fonts} hasSelection={() => false} execCmd={() => {}} previewTemplate="lowerthird" hide={['verticalAlign', 'ltBar', 'reset']} />} />}
          </div>
        </aside>
        <div className="flex-1 min-w-0 min-h-0 p-lg flex flex-col gap-md overflow-y-auto">
          <div className="w-full" style={{ maxWidth: 'calc((100vh - 490px) * 1.7778)', margin: '0 auto' }}>
            {tab === 'lowerthird' ? <LowerThirdPreview text={SAMPLE_TEXT} runs={[]} style={style} maxLines={style.maxLines} />
              : <SlidePreview text={SAMPLE_TEXT} runs={[]} {...slide} onTextBoxChange={(box) => setStyle((s) => ({ ...s, textBox: box }))} />}
            {contrast && !contrast.approx && !contrast.aa && <p className="pt-sm text-[13px] text-error" role="status">These words may be hard to read. Try a stronger shade or another text colour.</p>}
          </div>
          <div className="grid grid-cols-3 gap-md w-full mx-auto" style={{ maxWidth: 'calc((100vh - 490px) * 1.7778 + 120px)' }}>
            <div><SlidePreview still text={'For God so loved the world,\nthat he gave his only Son.'} runs={[]} {...slide} copyright="John 3:16" copyrightAlign="right" /><p className="pt-xs text-[13px] text-on-surface-variant">Scripture</p></div>
            <div><SlidePreview still text={'I once was lost, but now am found\nWas blind, but now I see\nTwas grace that taught my heart to fear\nAnd grace my fears relieved'} runs={[]} {...slide} /><p className="pt-xs text-[13px] text-on-surface-variant">Four lines</p></div>
            <div>{tab === 'lowerthird' ? <SlidePreview still text={SAMPLE_TEXT} runs={[]} {...slide} /> : <LowerThirdPreview text={SAMPLE_TEXT} runs={[]} style={style} maxLines={style.maxLines} />}<p className="pt-xs text-[13px] text-on-surface-variant">{tab === 'lowerthird' ? 'Full screen' : 'Lower third'}</p></div>
          </div>
        </div>
      </div>
    </PopupWindow>
    {pop === 'pick' && <BackgroundPicker onPick={setBackground} onClose={() => setPop(null)} />}
    {pop?.settings && <MotionStudio from={pop} saveLabel="Use this background" onClose={() => setPop(null)} onSaved={(asset) => setBackground({ asset })} />}
  </>;
}
