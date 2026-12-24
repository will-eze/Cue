import React, { useEffect, useState } from 'react';
import { PopupWindow, Icon } from '../ui/kit';
import { Motion, useMotionFile } from './Picture';
import { useToast } from './Toast';
import { safeParse } from '../utils/safeParse';

// Choose a motion background, make it yours, save it to the media library. `asset` = change a saved one.
const { DESIGNS, LIMITS, normalize } = window.CueMotion;
const GROUPS = [...new Set(DESIGNS.map((d) => d.group))];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SLIDERS = [
  ['speed', 'Speed', 0.1], ['scale', 'Size', 0.05], ['softness', 'Softness', 0.05], ['darkness', 'Darken', 0.05], ['grain', 'Film grain', 0.05],
  ['x', 'Left and right', 0.05], ['y', 'Up and down', 0.05], ['angle', 'Turn', 5],
];

// The colours of the theme the app uses by default, darkest first (the first one is the base).
async function themeColours() {
  const id = Number(await window.cue.settings.get('default_theme_id'));
  const style = safeParse((id && (await window.cue.themes.get(id)))?.style_json, null) || {};
  const found = [...new Set([...(String(style.bgCss || '').match(/#[0-9a-f]{6}\b/gi) || []), style.accent?.color, style.color].filter((c) => /^#[0-9a-f]{6}$/i.test(c || '')).map((c) => c.toLowerCase()))];
  const light = (c) => [1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0);
  return found.length < 2 ? null : found.sort((a, b) => light(a) - light(b)).slice(0, 4);
}

export default function MotionStudio({ asset = null, onClose, onSaved }) {
  const saved = useMotionFile(asset?.path);
  const [s, setS] = useState(null);
  const [name, setName] = useState(asset?.filename || '');
  const [words, setWords] = useState(true);
  const [theme, setTheme] = useState(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (saved) setS(saved); }, [saved]);
  useEffect(() => { let on = true; themeColours().then((c) => { if (on) setTheme(c); }).catch(() => {}); return () => { on = false; }; }, []);

  const design = s && DESIGNS.find((d) => d.id === s.design);
  const set = (patch) => setS((old) => normalize({ ...old, ...patch }));
  const open = (d) => { setS(normalize({ design: d.id })); if (!asset) setName(d.name); };
  const shuffle = () => {
    const d = pick(DESIGNS);
    setS(normalize({ design: d.id, colors: pick(d.colors), scale: 0.7 + Math.random() * 0.9, softness: Math.random(), angle: pick([0, 0, 0, -20, 15, 30]) }));
    if (!asset) setName(d.name);
  };
  async function save() {
    setBusy(true);
    try {
      onSaved?.(await window.cue.media.saveMotion({ id: asset?.id, name: name.trim() || design.name, settings: s }), !!asset);
      onClose();
    } catch { toast.show({ message: 'Couldn\u2019t save the background', kind: 'error', duration: 4000 }); setBusy(false); }
  }

  if (!s) {
    return (
      <PopupWindow xwide title={asset ? asset.filename : 'Motion backgrounds'} onClose={onClose}
        footer={!asset && <button className="btn btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>}>
        <div className="p-lg flex flex-col gap-lg">
          {!asset && GROUPS.map((g) => (
            <section key={g}>
              <h3 className="text-[14px] font-semibold text-on-surface mb-sm">{g}</h3>
              <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))' }}>
                {DESIGNS.filter((d) => d.group === g).map((d) => (
                  <button key={d.id} data-motion-design={d.id} className="group text-left cursor-pointer" onClick={() => open(d)}>
                    <Motion settings={{ design: d.id }} width={320} fps={15} className="thumb w-full aspect-video" />
                    <span className="block pt-xs text-[13px] text-on-surface-variant group-hover:text-on-surface">{d.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </PopupWindow>
    );
  }
  const same = (c) => c.join() === s.colors.join();
  const sets = theme ? [...design.colors, normalize({ design: s.design, colors: theme }).colors] : design.colors;
  return (
    <PopupWindow xwide title={asset ? `Change ${asset.filename}` : design.name} onClose={onClose}
      footer={<>
        {!asset && <button className="btn btn-ghost mr-auto" onClick={() => setS(null)}><Icon name="arrow_back" size={16} />All designs</button>}
        <button className="btn btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{asset ? 'Save changes' : 'Save to Media'}</button>
      </>}>
      <div className="flex flex-wrap gap-lg p-lg">
        <div className="flex-1 min-w-[320px] flex flex-col gap-sm">
          <div className="relative rounded-lg overflow-hidden">
            <Motion settings={s} className="w-full aspect-video" />
            {words && <p className="absolute inset-0 flex items-center justify-center text-center text-white font-medium text-[clamp(18px,3.2vw,38px)] leading-[1.25] pointer-events-none" style={{ textShadow: '0 2px 12px rgba(0,0,0,0.7)' }}>Amazing grace<br />how sweet the sound</p>}
          </div>
          <label className="flex items-center gap-sm text-[13px] text-on-surface cursor-pointer self-start"><input type="checkbox" className="accent-primary w-4 h-4" checked={words} onChange={(e) => setWords(e.target.checked)} />Show words</label>
          <label className="flex flex-col gap-xs text-[13px] text-on-surface-variant">Name
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[14px] text-on-surface outline-none focus:border-primary" />
          </label>
        </div>
        <div className="w-[280px] shrink-0 flex flex-col gap-md">
          <div>
            <p className="text-[13px] text-on-surface-variant mb-xs">Colours</p>
            <div className="flex flex-wrap gap-sm">
              {sets.map((c, i) => (
                <button key={i} onClick={() => set({ colors: c })} aria-pressed={same(c)} title={i === design.colors.length ? 'Theme colours' : `Colours ${i + 1}`}
                  className={`flex h-7 w-[58px] rounded-md overflow-hidden border-2 cursor-pointer ${same(c) ? 'border-primary' : 'border-outline-variant/40 hover:border-outline-variant'}`}>
                  {c.map((v, k) => <span key={k} className="flex-1" style={{ background: v }} />)}
                </button>
              ))}
            </div>
            <div className="flex gap-sm mt-sm">
              {s.colors.map((c, i) => (
                <input key={i} type="color" value={c} title={i ? `Colour ${i + 1}` : 'Base colour'} onChange={(e) => set({ colors: s.colors.map((v, k) => (k === i ? e.target.value : v)) })}
                  className="w-9 h-8 bg-transparent border border-outline-variant/40 rounded cursor-pointer" />
              ))}
            </div>
          </div>
          {SLIDERS.map(([k, label, step]) => (
            <label key={k} className="flex items-center gap-sm text-[13px] text-on-surface">
              <span className="w-[92px] shrink-0">{label}</span>
              <input type="range" min={LIMITS[k][0]} max={LIMITS[k][1]} step={step} value={s[k]} data-motion-slider={k}
                onChange={(e) => set({ [k]: Number(e.target.value) })} onDoubleClick={() => set({ [k]: LIMITS[k][2] })} title="Double-click to reset" className="flex-1 min-w-0 accent-primary" />
            </label>
          ))}
        </div>
      </div>
    </PopupWindow>
  );
}
