import { cleanErrorMessage, orFull } from '../utils/errorMessage';
import React, { useState, useEffect, useContext } from 'react';
import Picture from './Picture';
import { createPortal } from 'react-dom';
import { useEditorGuard } from '../utils/modalGuard';
import useDiscardGuard from '../utils/useDiscardGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import MediaPickerModal from './MediaPickerModal';
import ThemePickerModal from './ThemePickerModal';
import UndoRedoButtons from './UndoRedoButtons';
import useEditHistory, { useUndoRedoKeys } from '../utils/useEditHistory';
import { useToast } from './Toast';
import { mediaUrl } from '../utils/mediaUrl';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { useFonts } from '../utils/fonts';
import { FormattingToolbar, SlidePreview } from './SongEditor';
import { LowerThirdPreview } from './LowerThirdBand';
import LookBar, { DecidedElsewhere } from './LookBar';
import { DEFAULT_STYLE, shownStyle, changeStyle, resetStyle, ownStyle, storedStyle, refChanges, refLook, isSeparate, separate, match } from '../utils/themeStyle';
import { EditorTheme } from '../utils/editorTheme';

// Global scripture appearance editor — the styling counterpart to SongEditor.
// Scripture text comes from the bundled translations, so there are no editable
// sections; instead this edits ONE style applied to every verse, plus the global
// default scripture background. Saves to settings:
//   scripture_style_json     — what verses change from the default theme, for each screen (utils/themeStyle.js)
//   scripture_ref_style_json — the same for the reference line
//   global_bg_scripture_id   — default background
// In a rundown with a theme, verses follow that theme instead, and only the reference line's place and size are used.

const SAMPLE_TEXT =
  'For God so loved the world, that he gave his only begotten Son, that whosoever ' +
  'believeth in him should not perish, but have everlasting life.';
const SAMPLE_REF = 'John 3:16';
const REF_BASE = { ...DEFAULT_STYLE, align: 'right' }; // the reference line has no theme behind it

export default function ScriptureEditor({ onClose: closeNow, onSave }) {
  useEditorGuard(); // a modal for bare keys; transport strip + ⌘G/⌘. stay live (E1)
  const trapRef = React.useRef(null);
  useFocusTrap(trapRef);
  const toast = useToast();
  // Undoable working document: verse style, reference style, default background.
  // The target toggle / preview template / modals below are ephemeral UI, not history.
  const doc = useEditHistory({
    style: {}, refStyle: {}, // changes only
    background: null,
  });
  const { style, refStyle, background } = doc.state;
  const [onClose, discardPrompt] = useDiscardGuard(doc.canUndo, closeNow);
  const setBackground = (background) => doc.set((d) => ({ ...d, background }));
  useUndoRedoKeys(doc.undo, doc.redo);

  const [target, setTarget] = useState('verse');                  // 'verse' | 'reference'
  const [screen, setScreen] = useState('fullscreen');             // the screen being edited: 'fullscreen' | 'lowerthird'
  const [elsewhere, setElsewhere] = useState(false);              // in a rundown with a theme: edit the look for the others
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [showThemePicker, setShowThemePicker] = useState(false);
  const [bgLoading, setBgLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const fonts = useFonts();

  // Preview text: a stock verse, or any passage the operator types (first installed
  // translation) so they can check a long verse or a short one against the style.
  const [sampleQuery, setSampleQuery] = useState('');
  const [sample, setSample] = useState({ text: SAMPLE_TEXT, ref: SAMPLE_REF, abbrev: 'KJV' });
  const [sampleMiss, setSampleMiss] = useState(false);
  useEffect(() => {
    const q = sampleQuery.trim();
    if (!q) { setSample({ text: SAMPLE_TEXT, ref: SAMPLE_REF, abbrev: 'KJV' }); setSampleMiss(false); return undefined; }
    const t = setTimeout(async () => {
      try {
        const versions = await window.cue.bible.versions();
        const v = versions?.[0];
        if (!v) { setSampleMiss('none'); return; }
        const res = await window.cue.bible.resolve(v.id, q, 99);
        if (res?.verses?.length) {
          setSample({ text: res.verses.map((x) => x.text).join(' '), ref: res.reference, abbrev: res.versionAbbrev || v.abbrev });
          setSampleMiss(false);
        } else setSampleMiss('ref');
      } catch { setSampleMiss('ref'); }
    }, 250);
    return () => clearTimeout(t);
  }, [sampleQuery]);

  // Load saved scripture verse style, reference style + background. Seeded via
  // reset() so the async hydrate is the baseline, not the first undo step.
  useEffect(() => {
    (async () => {
      const styleJson = await window.cue.settings.get('scripture_style_json');
      const refJson = await window.cue.settings.get('scripture_ref_style_json');
      const bgId = await window.cue.settings.get('global_bg_scripture_id');
      const asset = bgId ? await window.cue.media.get(bgId) : null;
      doc.reset(pair({
        style: ownStyle(styleJson),
        refStyle: refChanges(refJson, REF_BASE),
        background: asset || null,
      }));
      setLoaded(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { scripture: theme, rundown } = useContext(EditorTheme), themeStyle = theme?.style || null;
  const themed = !!rundown?.style && !elsewhere, behind = themed ? rundown : theme; // the theme behind what the previews show
  const isVerse = target === 'verse', lower = screen === 'lowerthird';
  // The verse and its reference share one "Match full screen".
  const pair = (d) => (isSeparate(d.style) || isSeparate(d.refStyle) ? { ...d, style: separate(d.style, themeStyle), refStyle: separate(d.refStyle, null, REF_BASE) } : d);
  const setMatch = (on) => doc.set((d) => (on ? { ...d, style: match(d.style), refStyle: match(d.refStyle) } : pair({ ...d, style: separate(d.style, themeStyle) })));

  // The previews show what goes out. The controls show, and change, the part and the screen that are chosen.
  const shown = shownStyle(themed ? null : style, behind?.style || null);
  const shownRef = themed ? { ...REF_BASE, ...refLook(refStyle, true, rundown.style) } : shownStyle(refStyle, null, 'fullscreen', REF_BASE);
  const lookOf = (id, on = screen) => (id === 'verse' ? shownStyle(themed ? null : style, behind?.style || null, on) : shownStyle(refStyle, null, on, REF_BASE));
  const activeStyle = lookOf(target);
  const change = (id, next, on = screen) => {
    const part = id === 'verse' ? 'style' : 'refStyle', was = lookOf(id, on), key = Object.keys(next).find((k) => JSON.stringify(next[k]) !== JSON.stringify(was[k]));
    if (key) doc.set((d) => pair({ ...d, [part]: id === 'verse' ? changeStyle(d.style, themeStyle, next, on) : changeStyle(d.refStyle, null, next, on, REF_BASE) }), `look:${id}:${on}:${key}`);
  };
  const reset = resetStyle(isVerse ? style : refStyle, screen), decided = themed && isVerse;
  // What does nothing for this part on this screen. In a rundown's theme the reference takes its font and colour.
  const hide = isVerse ? ['listStyle', 'paragraphSpacing', ...(lower ? ['verticalAlign'] : [])]
    : ['lineSpacing', 'paragraphSpacing', 'listStyle', 'justify', 'verticalAlign', 'bgScrim', ...(!lower && activeStyle.pos ? ['align'] : []), ...(themed ? ['fontFamily', 'color', ...Object.keys(rundown.style.refStyle || {})] : [])];

  // The default background is only one of the places a verse's picture can come from.
  const themeBg = !!(behind?.bgPath || behind?.style?.bgCss);
  const bgPath = themed ? (behind.bgPath ?? (behind.style.bgCss ? null : background?.path)) : background?.path ?? theme?.bgPath;
  const bgNote = !themeBg ? null : themed ? `This rundown uses ${behind.name}'s` : background ? `Verses in a rundown use ${behind.name}'s` : `From ${behind.name}`;

  // Apply a scripture theme: verse style (minus the reference sub-style) → the
  // verse, style.refStyle → the reference line, and resolve its bgRef background.
  async function handleLoadTheme(theme) {
    try {
      const raw = theme.style_json ? JSON.parse(theme.style_json) : null;
      if (!raw) return;
      // Normalise any theme shape (incl. a presentation token theme) into the verse
      // text style — one look applies to any content.
      const ts = normalizeLookStyle(raw);
      const { refStyle: refS, ...verse } = ts;
      // ONE undo step: verse, reference and background.
      const load = (asset) => doc.set((d) => pair({
        ...d,
        style: { ...DEFAULT_STYLE, ...verse },
        refStyle: refS ? refChanges(refS, REF_BASE) : d.refStyle,
        ...(asset ? { background: asset } : {}),
      }));
      setElsewhere(true); // it is for rundowns without a theme
      if (theme.background_id && theme.background_path) {
        load({ id: theme.background_id, path: theme.background_path, filename: theme.background_filename });
      } else if (raw.bgMotion) {
        const t = await window.cue.themes.resolveBackground(theme.id);
        load({ id: t.background_id, path: t.background_path, filename: t.background_filename });
      } else if (raw.bgRef) {
        setBgLoading(true);
        try {
          const asset = await window.cue.backgrounds.download(raw.bgRef);
          load({ id: asset.id, path: asset.path, filename: asset.filename });
        } catch (e) {
          load();
          toast.error(orFull(e, `Couldn't download “${theme.name}” background`));
        }
        finally { setBgLoading(false); }
      } else load();
    } catch {}
  }

  // Escape to close (unless the media picker is open).
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving && !showBgPicker) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, saving, showBgPicker]);

  // ⌘S / Ctrl+S saves, like the other editors.
  const saveShortcutRef = React.useRef(null);
  saveShortcutRef.current = () => { if (!saving && loaded) handleSave(); };
  useEffect(() => {
    const onKey = (e) => {
      const mod = window.cue.platform === 'darwin' ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      saveShortcutRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  async function handleSave() {
    setSaving(true); setSaveError('');
    try {
      const kept = (own) => (storedStyle(own) ? own : null);
      await window.cue.settings.set('scripture_style_json', kept(style));
      await window.cue.settings.set('scripture_ref_style_json', kept(refStyle));
      await window.cue.settings.setGlobalBackground('scripture', background?.id ?? null);
      onSave?.();
      closeNow();
    } catch (err) {
      console.error('[ScriptureEditor] save failed:', err);
      setSaveError(orFull(err, `Save failed: ${cleanErrorMessage(err)}`));
    } finally {
      setSaving(false);
    }
  }

  const refLine = `${sample.ref} (${sample.abbrev})`;

  // One-line summary for the cards on the left, for the screen on the tab.
  const summary = (id) => {
    const st = lookOf(id), font = id === 'verse' || !themed ? st.fontFamily : rundown.style.fontFamily;
    return [
      font || 'Default font',
      st.fontSize && (lower || id === 'reference') ? `${st.fontSize}px` : null,
      st.bold ? 'Bold' : null,
      st.italic ? 'Italic' : null,
      st.uppercase ? 'All caps' : null,
      ({ left: 'Left', center: 'Centred', right: 'Right', justify: 'Justified' })[st.align],
    ].filter(Boolean).join(' · ');
  };

  return createPortal(
    <div className="fixed inset-0 bg-background/90 backdrop-blur-sm flex items-center justify-center z-50 p-2">
      <div ref={trapRef} role="dialog" aria-modal="true" className="bg-surface-container-low border border-outline-variant/30 rounded-xl w-full h-full max-w-[98vw] max-h-[96vh] flex flex-col shadow-2xl ring-1 ring-white/5 overflow-hidden">

        {/* Header */}
        <div className="flex items-center gap-md px-lg py-sm border-b border-outline-variant/30 bg-surface-container-high flex-shrink-0">
          <span className="material-symbols-outlined text-primary text-[20px] shrink-0" style={{ fontVariationSettings: "'FILL' 1" }}>menu_book</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-headline-md font-semibold text-on-surface leading-tight truncate">Scripture appearance</h2>
          </div>
          <div className="flex items-center gap-sm shrink-0">
            <UndoRedoButtons undo={doc.undo} redo={doc.redo} canUndo={doc.canUndo} canRedo={doc.canRedo} />
            <button onClick={() => setShowThemePicker(true)} className="btn btn-secondary">
              <span className="material-symbols-outlined text-[16px]">style</span>
              Load theme…
            </button>
            <button onClick={onClose} title="Close" aria-label="Close"
              className="btn-icon">
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
        </div>

        {showBgPicker && (
          <MediaPickerModal
            initialId={background?.id ?? null}
            onSelect={(asset) => { setBackground(asset); setShowBgPicker(false); }}
            onClose={() => setShowBgPicker(false)}
          />
        )}

        {showThemePicker && (
          <ThemePickerModal title="Theme for scripture"
            onPick={(t) => { setShowThemePicker(false); handleLoadTheme(t); }}
            onClose={() => setShowThemePicker(false)}
          />
        )}

        <div className="flex-1 flex min-h-0">
          {/* Left: what you're styling, the background, and the preview text */}
          <div className="w-[360px] shrink-0 border-r border-outline-variant/30 overflow-y-auto custom-scrollbar p-lg flex flex-col gap-lg">
            <section className="flex flex-col gap-sm">
              <h3 className="text-[13px] font-semibold text-on-surface">What you're styling</h3>
              {[
                { id: 'verse', label: 'Verse text', body: sample.text, clamp: true },
                { id: 'reference', label: 'Reference', body: refLine },
              ].map(({ id, label, body, clamp }) => (
                <button key={id}
                  onMouseDown={(e) => { e.preventDefault(); setTarget(id); }}
                  aria-pressed={target === id}
                  className={`text-left rounded-lg border px-md py-sm transition-colors cursor-pointer ${
                    target === id
                      ? 'border-primary/60 bg-primary/10'
                      : 'border-outline-variant/30 bg-surface-container hover:border-outline-variant/60'
                  }`}
                >
                  <span className={`block text-[13px] font-semibold ${target === id ? 'text-primary' : 'text-on-surface'}`}>{label}</span>
                  <span className={`block mt-xs text-[15px] leading-snug text-on-surface ${clamp ? 'line-clamp-3' : 'truncate'}`}>{body}</span>
                  <span className="block mt-xs text-[12px] text-on-surface-variant truncate">{summary(id)}</span>
                </button>
              ))}
            </section>

            <section className="flex flex-col gap-sm">
              <h3 className="text-[13px] font-semibold text-on-surface">Default background</h3>
              <div className="flex items-center gap-md">
                <button onClick={() => setShowBgPicker(true)} title="Choose a background"
                  className="w-32 aspect-video shrink-0 rounded-lg border border-outline-variant/30 bg-surface-container overflow-hidden cursor-pointer group relative">
                  {(background || theme?.bgPath) ? (
                    /\.(mp4|webm|mov)$/i.test(background?.path || theme.bgPath)
                      ? <video src={mediaUrl(background?.path || theme.bgPath)} className="w-full h-full object-cover" muted />
                      : <Picture path={background?.path || theme.bgPath} className="w-full h-full object-cover" />
                  ) : theme?.style?.bgCss ? <span className="block w-full h-full" style={{ background: theme.style.bgCss }} /> : (
                    <span className="w-full h-full flex items-center justify-center">
                      <span className="material-symbols-outlined text-on-surface-variant/70 text-[22px]">wallpaper</span>
                    </span>
                  )}
                  <span className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="material-symbols-outlined text-white text-[18px]">edit</span>
                  </span>
                </button>
                <div className="flex flex-col gap-xs min-w-0">
                  <button onClick={() => setShowBgPicker(true)} className="btn btn-sm btn-secondary">{background ? 'Change…' : 'Choose…'}</button>
                  {background && <button onClick={() => setBackground(null)} className="btn btn-sm btn-ghost !text-danger">Remove</button>}
                </div>
              </div>
              {bgNote && <p className="text-[12px] text-on-surface-variant" data-bg-source>{bgNote}</p>}
            </section>

            <section className="flex flex-col gap-sm">
              <h3 className="text-[13px] font-semibold text-on-surface">Preview with</h3>
              <input
                value={sampleQuery}
                onChange={(e) => setSampleQuery(e.target.value)}
                placeholder="John 3:16, or any reference"
                className="h-9 px-md rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-body-md text-on-surface placeholder:text-on-surface-variant/60 outline-none focus:border-primary"
              />
              <p className={`text-[12px] ${sampleMiss === 'ref' ? 'text-error' : 'text-on-surface-variant'}`}>
                {sampleMiss === 'none' ? 'No Bible installed'
                  : sampleMiss ? 'No passage found'
                  : ''}
              </p>
            </section>
          </div>

          {/* Right: toolbar + live preview, as in the Song Editor */}
          <div className="flex-1 min-w-0 flex flex-col">
            <LookBar screen={screen} onScreen={setScreen}
              status={decided ? null : reset ? 'Own look' : isVerse ? (behind?.name ? `Theme: ${behind.name}` : 'No theme') : 'Usual look'}
              resetLabel={isVerse && theme ? 'Reset to theme' : 'Reset'}
              onReset={!decided && reset && (() => doc.set((d) => pair({ ...d, [isVerse ? 'style' : 'refStyle']: resetStyle(isVerse ? d.style : d.refStyle, screen) })))}
              separate={isSeparate(style) || isSeparate(refStyle)} onMatch={!decided && setMatch} />
            {decided ? (
              <DecidedElsewhere text={`Verses in this rundown follow its theme, ${rundown.name}`} choose="rundown" instead="Edit the look for other rundowns" onInstead={() => setElsewhere(true)} />
            ) : (
              <FormattingToolbar
                style={activeStyle}
                onChange={(next) => change(target, next)}
                fonts={fonts}
                hasSelection={() => false}
                execCmd={() => {}}
                previewTemplate={screen}
                autoSize={isVerse && !lower}
                simple={!isVerse}
                look={{ usual: isVerse ? shownStyle(null, themeStyle, screen) : REF_BASE, usualSize: isVerse ? 72 : lower ? 18 : 20, shadow: isVerse }}
                hide={hide}
              />
            )}

            <div className="flex-1 flex flex-col min-h-0 bg-surface-container-lowest p-md">
              <div className="flex-1 flex items-center justify-center min-h-0 overflow-hidden">
                {/* Height-bound 16:9 box: fits the available section regardless of toolbar height */}
                <div className="h-full max-w-full relative" style={{ aspectRatio: '16 / 9' }}>
                  {lower ? (
                    <LowerThirdPreview text={sample.text} runs={[]} style={shown} copyright={refLine} copyrightAlign="right" copyrightStyle={shownRef} />
                  ) : (
                    <SlidePreview text={sample.text} runs={[]} style={shown} backgroundPath={bgPath ?? null} copyright={refLine} copyrightAlign="right" copyrightStyle={shownRef}
                      onTextBoxChange={themed ? undefined : (box) => change('verse', { ...shown, textBox: box })}
                      onRefPosChange={(pos) => change('reference', { ...lookOf('reference'), pos })} />
                  )}
                  {bgLoading && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-xs bg-background/55 pointer-events-none">
                      <span className="material-symbols-outlined text-primary animate-spin text-[28px]">progress_activity</span>
                      <span className="text-[12px] text-on-surface-variant">Loading background…</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {discardPrompt}
        {/* Footer */}
        <div className="flex items-center justify-end px-lg py-sm border-t border-outline-variant/30 bg-surface-container-high flex-shrink-0">
          <div className="flex items-center gap-sm shrink-0">
            {saveError && <span className="text-body-md text-error">{saveError}</span>}
            <button onClick={onClose} className="btn btn-ghost">Cancel</button>
            <button onClick={handleSave} disabled={saving || !loaded} className="btn btn-go">
              {saving ? 'Saving…' : 'Save appearance'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
