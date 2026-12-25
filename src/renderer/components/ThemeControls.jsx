import React, { useState } from 'react';
import NumberSlider from './NumberSlider';
import { Fold } from '../ui/kit';
import { TEXT_LAYOUTS, layoutOf } from '../../shared/text-layouts.js';

// The settings inside the theme editor (ThemeEditor.jsx).
export const SAMPLE_TEXT = 'Amazing Grace\nHow Sweet the Sound';
const labelCls = 'block text-[13px] text-on-surface-variant mb-0.5';

// Where the words go: small pictures of a slide. Also in the theme preview, for the built-in themes.
export function TextPosition({ style, onPick }) {
  const now = layoutOf(style);
  return (
    <div role="group" aria-label="Text position" className="grid grid-cols-6 gap-sm">
      {TEXT_LAYOUTS.map((l) => (
        <button key={l.id} data-text-layout={l.id} aria-pressed={now === l.id} onClick={() => onPick(l.id)} className="group flex flex-col justify-start text-left cursor-pointer min-w-0">
          <span className={`thumb w-full !flex flex-col gap-[3px] p-[5px] !bg-surface-container-highest ${now === l.id ? 'thumb-on' : ''}`}
            style={{ justifyContent: { top: 'flex-start', center: 'center', bottom: 'flex-end' }[l.verticalAlign], alignItems: l.align === 'left' ? 'flex-start' : 'center' }}>
            <span className="h-[3px] w-[62%] bg-on-surface" /><span className="h-[3px] w-[44%] bg-on-surface" />
          </span>
          <span className="block pt-xs text-[12px] leading-[15px] text-on-surface">{l.name}</span>
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }) {
  return <div className="flex items-center justify-between gap-sm min-h-8"><span className="text-[13px] text-on-surface shrink-0">{label}</span><div className="flex items-center gap-sm min-w-0">{children}</div></div>;
}
const Percent = ({ label, value, max = 1, usual = 0, onChange }) => <NumberSlider field={[label, label, 0, max * 100, usual * 100]} value={value * 100} onChange={(v) => onChange(v / 100)} />;

function Swatch({ value, onChange }) {
  return <input type="color" value={value || '#000000'} onChange={(e) => onChange(e.target.value)}
    className="w-8 h-8 rounded cursor-pointer bg-transparent border border-outline-variant/30 shrink-0" />;
}

function FontSelect({ label, value, onChange, fonts }) {
  return (
    <label className="flex flex-col gap-0.5 min-w-0">
      <span className={labelCls}>{label}</span>
      <select value={value || ''} onChange={(e) => onChange(e.target.value)}
        className="w-full bg-surface-container-lowest border border-outline-variant/40 rounded px-sm py-1 text-[13px] text-on-surface outline-none focus:border-primary cursor-pointer">
        {fonts.map((f) => <option key={f.family} value={f.family}>{f.label || f.family}</option>)}
      </select>
    </label>
  );
}

// A small on/off switch (green when on) — used for accent, uppercase, shadow.
function ThemeToggle({ on, onChange, label }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={on} onClick={() => onChange(!on)}
      className={`relative w-9 h-5 rounded-full shrink-0 transition-colors cursor-pointer border ${on ? 'bg-tertiary-container border-tertiary-container' : 'bg-surface-container border-outline-variant/50'}`}>
      <span className={`absolute top-[2px] w-3.5 h-3.5 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-[2px]'}`} />
    </button>
  );
}

// One lower-third setting: the same as the full screen, or its own.
function InheritSeg({ overridden, onInherit, onCustom }) {
  return (
    <div className="flex items-center gap-[2px] bg-surface-container rounded p-[2px] shrink-0">
      <button aria-pressed={!overridden} className={`btn btn-xs btn-toggle ${overridden ? '' : 'is-on'}`} onClick={onInherit}>Same</button>
      <button aria-pressed={overridden} className={`btn btn-xs btn-toggle ${overridden ? 'is-on' : ''}`} onClick={onCustom}>Different</button>
    </div>
  );
}

function OverrideRow({ label, sub, overridden, onInherit, onCustom, children }) {
  return (
    <div className="flex flex-col gap-sm">
      <div className="flex items-center justify-between gap-md">
        <div className="min-w-0">
          <div className="text-[13px] text-on-surface">{label}</div>
          {sub && <div className="text-[13px] text-on-surface-variant">{sub}</div>}
        </div>
        <InheritSeg overridden={overridden} onInherit={onInherit} onCustom={onCustom} />
      </div>
      {overridden && <div className="pl-sm">{children}</div>}
    </div>
  );
}

// The shade, edges, colour and grain over the background: style.treatment, drawn by TreatmentOverlays.jsx and output/fullscreen.js.
const SCRIM_SHAPES = [['none', 'None'], ['flat', 'All over'], ['bottom', 'Bottom'], ['top', 'Top'], ['left', 'Left'], ['right', 'Right'], ['radial', 'Edges']];
const KB_MODES = [['none', 'None'], ['zoom', 'Zoom'], ['pan-lr', 'Across'], ['pan-tb', 'Up and down'], ['drift', 'Drift']];
const GRADE_BLENDS = [['soft-light', 'Soft'], ['multiply', 'Darker'], ['overlay', 'Strong'], ['screen', 'Lighter'], ['color', 'Replace colour']];
const BG_SPEEDS = [[1, 'Normal'], [0.7, 'Slow'], [0.5, 'Slower'], [0.35, 'Slowest']];
function Pick({ label, value, options, onChange }) {
  return <Row label={label}><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary cursor-pointer">{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Row>;
}
const useTreatment = (style, onChange) => [style.treatment || {}, (patch) => {
  const next = { ...style.treatment, ...patch };
  Object.keys(next).forEach((k) => { if (next[k] == null) delete next[k]; });
  onChange({ ...style, treatment: Object.keys(next).length ? next : undefined });
}];

// kind: 'photo' | 'video' | 'motion' | null, what the background is, so only settings that do something are offered.
export function BackgroundLook({ style, onChange, kind }) {
  const [t, set] = useTreatment(style, onChange), shape = t.scrim || 'none';
  const tint = (patch) => { const next = { color: '#3a6ea5', amount: 0.12, blend: 'soft-light', ...t.tint, ...patch }; set({ tint: next.amount > 0 ? next : undefined }); };
  return (
    <div className="flex flex-col gap-xs">
      <Pick label="Shade" value={shape} options={SCRIM_SHAPES} onChange={(id) => set({ scrim: id === 'none' ? undefined : id, scrimStrength: id === 'none' ? undefined : (t.scrimStrength ?? 0.4) })} />
      {shape !== 'none' && <Percent label="Shade strength" value={t.scrimStrength ?? 0.4} usual={0.4} onChange={(v) => set({ scrimStrength: v })} />}
      <Percent label="Darker edges" value={t.vignette ?? 0} max={0.6} onChange={(v) => set({ vignette: v || undefined })} />
      {kind === 'video' && <Pick label="Speed" value={style.bgSpeed || 1} options={BG_SPEEDS} onChange={(v) => onChange({ ...style, bgSpeed: Number(v) === 1 ? undefined : Number(v) })} />}
      {kind === 'photo' && <Pick label="Slow movement" value={t.kenBurns || 'none'} options={KB_MODES} onChange={(id) => set({ kenBurns: id === 'none' ? undefined : id })} />}
      <Fold title="Colour and grain" id="theme-grade">
        <Percent label="Film grain" value={t.grain ?? 0} max={0.3} onChange={(v) => set({ grain: v || undefined })} />
        <Percent label="Colour tint" value={t.tint?.amount ?? 0} max={0.5} onChange={(v) => tint({ amount: v })} />
        {t.tint && <Pick label="Tint style" value={t.tint.blend || 'soft-light'} options={GRADE_BLENDS} onChange={(v) => tint({ blend: v })} />}
        {t.tint && <Row label="Tint colour"><Swatch value={t.tint.color} onChange={(v) => tint({ color: v })} /></Row>}
      </Fold>
    </div>
  );
}

// Frosted panel behind the words.
export function GlassPanel({ style, onChange }) {
  const [t, set] = useTreatment(style, onChange), g = t.glass || {};
  const change = (patch) => { const next = { enabled: false, blur: 22, opacity: 0.28, tint: '#0a0e1a', radius: 26, pad: 56, ...t.glass, ...patch }; set({ glass: next.enabled ? next : undefined }); };
  return (
    <div className="flex flex-col gap-xs">
      <Row label="Panel behind the words"><ThemeToggle label="Panel behind the words" on={!!g.enabled} onChange={(v) => change({ enabled: v })} /></Row>
      {g.enabled && <>
        <Row label="Panel colour"><Swatch value={g.tint || '#0a0e1a'} onChange={(v) => change({ tint: v })} /></Row>
        <Percent label="How solid" value={g.opacity ?? 0.28} max={0.9} usual={0.28} onChange={(v) => change({ opacity: v })} />
        <Percent label="Blur" value={(g.blur ?? 22) / 40} usual={0.55} onChange={(v) => change({ blur: Math.round(v * 40) })} />
      </>}
    </div>
  );
}

function Segmented({ options, value, onChange }) {
  return (
    <div className="flex items-center gap-[2px] bg-surface-container rounded p-[2px] flex-wrap">
      {options.map(([id, label]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)} className={`btn btn-xs btn-toggle ${value === id ? 'is-on' : ''}`}>{label}</button>)}
    </div>
  );
}

// Lower-third bar (the band behind the words). None / Solid / Gradient (+ colour),
// or a theme-authored custom CSS background.
function parseBar(bar) {
  if (!bar) return { mode: 'none', color: '#050912', opacity: 0.88, raw: '' };
  if (bar.css) return { mode: 'custom', color: '#050912', opacity: 0.88, raw: bar.css };
  return { mode: bar.solid ? 'solid' : 'gradient', color: bar.color || '#050912', opacity: bar.opacity ?? 0.88, raw: '' };
}
function LtBarEditor({ value, onChange }) {
  const [b, setB] = useState(() => parseBar(value));
  const push = (next) => {
    setB(next);
    if (next.mode === 'none') onChange(null);
    else if (next.mode === 'custom') onChange(next.raw ? { css: next.raw } : null);
    else onChange({ color: next.color, opacity: next.opacity, solid: next.mode === 'solid' });
  };
  const modes = [['none', 'None'], ['solid', 'Solid'], ['gradient', 'Gradient'], ['custom', 'CSS']];
  return (
    <div className="flex flex-col gap-sm">
      <div className="min-w-0">
        <div className="text-[13px] text-on-surface">Lower-third bar</div>
      </div>
      <div className="flex items-center gap-sm flex-wrap">
        <div className="flex items-center gap-[2px] bg-surface-container rounded p-[2px]">
          {modes.map(([id, label]) => (
            <button key={id} onClick={() => push({ ...b, mode: id })}
              className={`btn btn-xs btn-toggle ${b.mode === id ? 'is-on' : ''}`}>{label}</button>
          ))}
        </div>
        {(b.mode === 'solid' || b.mode === 'gradient') && (
          <Swatch value={b.color} onChange={(v) => push({ ...b, color: v })} />
        )}
        {b.mode === 'custom' && (
          <input value={b.raw} onChange={(e) => push({ ...b, raw: e.target.value })}
            placeholder="linear-gradient(to top, #000 0%, transparent 100%)"
            className="flex-1 min-w-[160px] bg-surface-container-lowest border border-outline-variant/40 rounded px-sm py-1 text-[13px] text-on-surface outline-none focus:border-primary" />
        )}
      </div>
    </div>
  );
}

export function LowerThirdThemeEditor({ style, onChange, fonts }) {
  const lt = style.lt || {};
  const has = (k) => k in lt;
  const setLt = (fn) => {
    const next = { ...lt };
    fn(next);
    onChange({ ...style, lt: Object.keys(next).length ? next : null });
  };
  return (
    <>
      <div className="flex flex-col gap-md">
        <LtBarEditor value={style.ltBar} onChange={(v) => onChange({ ...style, ltBar: v })} />
        <Row label="Accent line">
          {style.accent?.enabled && <Swatch value={style.accent.color || '#e7c98a'} onChange={(color) => onChange({ ...style, accent: { enabled: true, color } })} />}
          <ThemeToggle label="Accent line" on={!!style.accent?.enabled} onChange={(enabled) => onChange({ ...style, accent: { enabled, color: style.accent?.color || '#e7c98a' } })} />
        </Row>

        {/* Form — the shape the lower-third bar takes. */}
        <div className="flex items-center justify-between gap-md">
          <div className="min-w-0">
            <div className="text-[13px] text-on-surface">Shape</div>
          </div>
          <Segmented
            options={[['band', 'Band'], ['box', 'Box'], ['pill', 'Pill'], ['none', 'None']]}
            value={lt.form || 'band'}
            onChange={(id) => setLt((n) => { if (id === 'band') delete n.form; else n.form = id; })}
          />
        </div>

        {/* Anchor — where the lower third sits vertically. */}
        <div className="flex items-center justify-between gap-md">
          <div className="min-w-0">
            <div className="text-[13px] text-on-surface">Position</div>
          </div>
          <Segmented
            options={[['bottom', 'Bottom'], ['center', 'Middle'], ['top', 'Top']]}
            value={lt.anchor || 'bottom'}
            onChange={(id) => setLt((n) => { if (id === 'bottom') delete n.anchor; else n.anchor = id; })}
          />
        </div>

        {/* Entrance animation — how the lower third's text appears (output only). */}
        <div className="flex items-center justify-between gap-md">
          <div className="min-w-0">
            <div className="text-[13px] text-on-surface">Entrance</div>
          </div>
          <Segmented
            options={[['none', 'None'], ['fade', 'Fade'], ['slide-up', 'Up'], ['slide-down', 'Down'], ['slide-left', 'Slide']]}
            value={lt.anim || 'none'}
            onChange={(id) => setLt((n) => { if (id === 'none') delete n.anim; else n.anim = id; })}
          />
        </div>

        {/* Max lines — by default the lower third inherits the fullscreen Max Lines/Slide
            cap (Settings → Theme Library) and auto-fits to it. Turn inherit off to set a
            tighter cap just for the lower third. A safety net always keeps it on-screen. */}
        <div className="flex flex-col gap-sm">
          <div className="flex items-center justify-between gap-md">
            <div className="min-w-0">
              <div className="text-[13px] text-on-surface">Max lines</div>
            </div>
            <div className="flex items-center gap-sm shrink-0">
              <span className="text-[13px] text-on-surface-variant">Inherit</span>
              <ThemeToggle on={lt.maxLines == null} onChange={(on) => setLt((n) => { if (on) delete n.maxLines; else n.maxLines = 4; })} />
            </div>
          </div>
          {lt.maxLines != null && (
            <div className="flex items-center gap-sm justify-end">
              <span className="text-[13px] text-on-surface-variant">Lower-third max</span>
              <input type="number" min={1} max={12} value={lt.maxLines}
                onChange={(e) => setLt((n) => { n.maxLines = Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 1))); })}
                className="w-16 bg-surface-container border border-outline-variant/30 rounded px-sm py-[3px] text-[13px] tabular-nums text-on-surface text-center outline-none focus:border-primary shrink-0" />
            </div>
          )}
        </div>

        <Fold title="Words different from the full screen" id="theme-lt">
        <OverrideRow
          label="Text shadow"
          overridden={has('textShadow')}
          onInherit={() => setLt((n) => { delete n.textShadow; })}
          onCustom={() => setLt((n) => { n.textShadow = { enabled: false }; })}
        >
          <div className="flex items-center gap-sm">
            <span className="text-[13px] text-on-surface-variant">Shadow</span>
            <ThemeToggle on={!!lt.textShadow?.enabled}
              onChange={(v) => setLt((n) => { n.textShadow = v ? { enabled: true, x: 0, y: 2, blur: 16, color: '#000000' } : { enabled: false }; })} />
            <span className="text-[13px] text-on-surface-variant">{lt.textShadow?.enabled ? 'On' : 'Off'}</span>
          </div>
        </OverrideRow>

        <OverrideRow
          label="Font"
          overridden={has('fontFamily')}
          onInherit={() => setLt((n) => { delete n.fontFamily; })}
          onCustom={() => setLt((n) => { n.fontFamily = style.fontFamily || (fonts[0]?.family ?? 'Inter'); })}
        >
          <FontSelect label="Lower-third font" value={lt.fontFamily} onChange={(v) => setLt((n) => { n.fontFamily = v; })} fonts={fonts} />
        </OverrideRow>

        <OverrideRow
          label="Text colour"
          overridden={has('color')}
          onInherit={() => setLt((n) => { delete n.color; })}
          onCustom={() => setLt((n) => { n.color = style.color || '#ffffff'; })}
        >
          <Swatch value={lt.color || '#ffffff'} onChange={(v) => setLt((n) => { n.color = v; })} />
        </OverrideRow>

        <OverrideRow
          label="Uppercase"
          overridden={has('uppercase')}
          onInherit={() => setLt((n) => { delete n.uppercase; })}
          onCustom={() => setLt((n) => { n.uppercase = !!style.uppercase; })}
        >
          <div className="flex items-center gap-sm">
            <ThemeToggle on={!!lt.uppercase} onChange={(v) => setLt((n) => { n.uppercase = v; })} />
            <span className="text-[13px] text-on-surface-variant">{lt.uppercase ? 'On' : 'Off'}</span>
          </div>
        </OverrideRow>
        </Fold>
      </div>
    </>
  );
}
