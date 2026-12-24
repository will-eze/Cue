import React, { useEffect, useRef, useState } from 'react';
import { PopupWindow, Icon } from '../ui/kit';
import { Motion, useMotionFile } from './Picture';
import { useToast } from './Toast';
import { safeParse } from '../utils/safeParse';
import { moreLike, surprise } from '../utils/motionMix';
import { readMotion, coloursOf } from '../utils/motionFile';
import useDiscardGuard from '../utils/useDiscardGuard';

// Choose a motion background or build one from parts, make it yours, save it to the media library. `asset` = change a saved one.
const { DESIGNS, LIMITS, SHAPES, MOVES, MAKER_COLOURS, MAKER_LIMITS, READABLE, normalize, brightest, darkenFor } = window.CueMotion;
const PARTS = { sets: MAKER_COLOURS, shapes: SHAPES, moves: MOVES };
const GROUPS = [...new Set(DESIGNS.map((d) => d.group))];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const SLIDERS = [
  ['speed', 'Speed', 0.1], ['scale', 'Size', 0.05], ['softness', 'Softness', 0.05], ['darkness', 'Darken', 0.05], ['grain', 'Film grain', 0.05],
  ['x', 'Left and right', 0.05], ['y', 'Up and down', 0.05], ['angle', 'Turn', 5],
];
const LIGHT = [['glow', 'Glow', 0.05], ['edges', 'Darker edges', 0.05], ['clear', 'Clear behind words', 0.05]];

function Slider({ id, label, limits: [lo, hi, usual], step, value, onChange }) {
  return (
    <label className="flex items-center gap-sm text-[13px] text-on-surface">
      <span className="w-[128px] shrink-0">{label}</span>
      <input type="range" min={lo} max={hi} step={step} value={value} data-motion-slider={id} onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(usual)} title="Double-click to reset" className="flex-1 min-w-0 accent-primary" />
    </label>
  );
}

// How a layer moves, and which way.
function Movement({ layer, onChange }) {
  const move = MOVES.find((m) => m.id === layer.move), on = (v) => `btn btn-xs btn-toggle btn-toggle-outline ${v ? 'is-on' : ''}`;
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex flex-wrap gap-xs">
        {MOVES.map((m) => <button key={m.id} data-motion-move={m.id} aria-pressed={m === move} className={on(m === move)} onClick={() => onChange({ move: m.id })}>{m.name}</button>)}
      </div>
      {move.back && (
        <div className="flex gap-xs">
          {[true, false].map((back) => <button key={String(back)} aria-pressed={layer.back === back} className={on(layer.back === back)} onClick={() => onChange({ back })}>{back ? move.back : move.forward}</button>)}
        </div>
      )}
    </div>
  );
}

// The colours of the theme the app uses by default, darkest first (the first one is the base).
async function themeColours() {
  const id = Number(await window.cue.settings.get('default_theme_id'));
  const style = safeParse((id && (await window.cue.themes.get(id)))?.style_json, null) || {};
  const found = [...new Set([...(String(style.bgCss || '').match(/#[0-9a-f]{6}\b/gi) || []), style.accent?.color, style.color].filter((c) => /^#[0-9a-f]{6}$/i.test(c || '')).map((c) => c.toLowerCase()))];
  const light = (c) => [1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0);
  return found.length < 2 ? null : found.sort((a, b) => light(a) - light(b)).slice(0, 5);
}

export default function MotionStudio({ asset = null, onClose, onSaved }) {
  const saved = useMotionFile(asset?.path);
  const [s, setS] = useState(null);
  const [name, setName] = useState(asset?.filename || '');
  const [words, setWords] = useState(true);
  const [theme, setTheme] = useState(null);
  const [busy, setBusy] = useState(false);
  const [nine, setNine] = useState(null); // "More like this": nine versions, filled in as each is ready
  const [past, setPast] = useState([]); // what Undo goes back to
  const [more, setMore] = useState(false);
  const [peak, setPeak] = useState(0); // the brightest it gets behind the words
  const round = useRef(0);
  const opened = useRef(''), leaving = useRef(onClose); // what it looked like when it opened, and where Discard goes
  const [ask, discardPrompt] = useDiscardGuard(!!s && JSON.stringify(s) !== opened.current, () => leaving.current());
  const leave = (to) => { leaving.current = to; ask(); };
  const toast = useToast();
  const sorry = (message) => toast.show({ message, kind: 'error', duration: 5000 });
  useEffect(() => { if (saved) { opened.current = JSON.stringify(saved); setS(saved); setMore(!saved.layers); } }, [saved]);
  useEffect(() => { let on = true; themeColours().then((c) => { if (on) setTheme(c); }).catch(() => {}); return () => { on = false; }; }, []);
  useEffect(() => () => { round.current = -1; }, []);
  // Once it has stopped changing: can white words be read at its brightest?
  useEffect(() => {
    if (!s) return undefined;
    let on = true;
    const t = setTimeout(async () => { const p = await brightest(s, () => on); if (on) setPeak(p || 0); }, 350);
    return () => { on = false; clearTimeout(t); };
  }, [s]);

  const design = s && DESIGNS.find((d) => d.id === s.design), maker = !!s?.layers;
  const show = (next) => { round.current++; setNine(null); setS(normalize(next)); };
  const set = (patch) => show({ ...s, ...patch });
  const jump = (next) => { setPast((p) => [...p.slice(-19), { s, name }]); show(next); }; // a big change, so Undo can take it back
  const undo = () => { const last = past.at(-1); show(last.s); setName(last.name); setPast(past.slice(0, -1)); };
  const open = (settings, title) => { setPast([]); setMore(!settings.layers); opened.current = JSON.stringify(normalize(settings)); show(settings); if (!asset) setName(title); };
  const setLayer = (i, patch) => set({ layers: s.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const shuffle = () => {
    if (maker) { jump(surprise(PARTS)); return; }
    const d = pick(DESIGNS), next = { design: d.id, colors: pick(d.colors), scale: 0.7 + Math.random() * 0.9, softness: Math.random(), angle: pick([0, 0, 0, -20, 15, 30]) };
    if (s) { jump(next); if (!asset) setName(d.name); } else open(next, d.name);
  };
  // Each one is made readable before it shows.
  async function variations() {
    const mine = ++round.current, made = moreLike(s, maker ? PARTS : { sets: design.colors }).map(normalize);
    setNine(Array(9).fill(null));
    for (const [i, v] of made.entries()) {
      const p = await brightest(v, () => round.current === mine);
      if (round.current !== mine) return;
      setNine((old) => old.map((o, k) => (k === i ? { ...v, darkness: p ? darkenFor(v, p) : v.darkness } : o)));
    }
  }
  async function openFile(file) {
    const found = file && await readMotion(file);
    if (found) open(found.settings, found.name); else if (file) sorry('That isn\u2019t a motion background this Cue can open');
  }
  async function fromPicture(file) {
    if (!file) return;
    const colors = await coloursOf(file, maker ? 5 : s.colors.length).catch(() => null);
    if (colors) jump({ ...s, colors }); else sorry('Couldn\u2019t read colours from that picture');
  }
  async function save() {
    setBusy(true);
    try {
      onSaved?.(await window.cue.media.saveMotion({ id: asset?.id, name: name.trim() || design?.name || 'Motion background', settings: s }), !!asset);
      onClose();
    } catch { sorry('Couldn\u2019t save the background'); setBusy(false); }
  }

  if (!s) {
    const tile = (settings, title, data) => (
      <button key={title} {...data} className="group text-left cursor-pointer" onClick={() => open(settings, title)}>
        <Motion settings={settings} width={320} fps={15} className="thumb w-full aspect-video" />
        <span className="block pt-xs text-[13px] text-on-surface-variant group-hover:text-on-surface">{title}</span>
      </button>
    );
    const group = (title, tiles, width = 170) => (
      <section key={title}>
        <h3 className="text-[14px] font-semibold text-on-surface mb-sm">{title}</h3>
        <div className="grid gap-md" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${width}px, 1fr))` }}>{tiles}</div>
      </section>
    );
    return (
      <PopupWindow xwide title={asset ? asset.filename : 'Motion backgrounds'} onClose={onClose}
        footer={!asset && <>
          <FileButton label="Open a file" icon="folder_open" accept=".motion" onFile={openFile} className="btn btn-ghost mr-auto" />
          <button className="btn btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>
        </>}>
        <div className="p-lg flex flex-col gap-lg">
          {!asset && <>
            {group('Make your own', SHAPES.map((x) => tile(x.start, x.name, { 'data-motion-start': x.id })), 220)}
            {GROUPS.map((g) => group(g, DESIGNS.filter((d) => d.group === g).map((d) => tile({ design: d.id }, d.name, { 'data-motion-design': d.id }))))}
          </>}
        </div>
      </PopupWindow>
    );
  }
  const same = (c) => c.join() === s.colors.join(), ready = maker ? MAKER_COLOURS : design.colors;
  const sets = theme ? [...ready, normalize({ ...s, colors: theme }).colors] : ready;
  const second = s.layers?.[1], darker = darkenFor(s, peak), title = maker ? 'Make your own' : design.name;
  return (
    <PopupWindow xwide title={asset ? `Change ${asset.filename}` : title} onClose={() => leave(onClose)}
      footer={<>
        {!asset && <button className="btn btn-ghost mr-auto" onClick={() => leave(() => { round.current++; setNine(null); setS(null); })}><Icon name="arrow_back" size={16} />All designs</button>}
        <label className="flex items-center gap-sm text-[13px] text-on-surface-variant min-w-0">Name
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="w-[260px] min-w-0 h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[14px] text-on-surface outline-none focus:border-primary" />
        </label>
        <button className="btn btn-primary" disabled={busy} onClick={save}>{asset ? 'Save changes' : 'Save to Media'}</button>
      </>}>
      <div className="flex flex-wrap justify-center gap-lg p-lg">
        {/* Never taller than the window, so the warning under it is always in sight */}
        <div className="flex-1 min-w-[320px] flex flex-col gap-sm self-start sticky top-lg" style={{ maxWidth: 'calc((100vh - 370px) * 1.7778)' }}>
          {nine ? (
            <div className="grid grid-cols-3 grid-rows-3 gap-sm aspect-video">
              {nine.map((v, i) => (v ? (
                <button key={i} data-motion-like={i} className="group min-h-0 cursor-pointer" title="Go on from this one" onClick={() => jump(v)}><Motion settings={v} width={480} fps={15} className="thumb w-full h-full" /></button>
              ) : <div key={i} className="thumb min-h-0 h-full" />))}
            </div>
          ) : (
            <div className="relative rounded-lg overflow-hidden">
              <Motion settings={s} className="w-full aspect-video" />
              {words && <p className="absolute inset-0 flex items-center justify-center text-center text-white font-medium text-[clamp(18px,3.2vw,38px)] leading-[1.25] pointer-events-none" style={{ textShadow: '0 2px 12px rgba(0,0,0,0.7)' }}>Amazing grace<br />how sweet the sound</p>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-sm">
            <button className="btn btn-secondary" onClick={variations}><Icon name="grid_view" size={16} />More like this</button>
            <button className="btn btn-secondary" onClick={shuffle}><Icon name="shuffle" size={16} />Shuffle</button>
            {nine ? <button className="btn btn-ghost" onClick={() => show(s)}>Back</button>
              : <button className="btn btn-ghost" disabled={!past.length} onClick={undo}>Undo</button>}
            {!nine && <label className="flex items-center gap-sm text-[13px] text-on-surface cursor-pointer ml-auto"><input type="checkbox" className="accent-primary w-4 h-4" checked={words} onChange={(e) => setWords(e.target.checked)} />Show words</label>}
          </div>
          {/* Keeps its height, so nothing below moves as it comes and goes */}
          <div className="min-h-8 flex items-center gap-sm text-[13px]" role="status">
            {!nine && peak > READABLE && <>
              <span className="text-error">White words get hard to read at its brightest.</span>
              {darker > s.darkness && <button className="btn btn-sm btn-secondary" data-motion-darken onClick={() => jump({ ...s, darkness: darker })}>Darken it</button>}
            </>}
          </div>
        </div>
        <div className="w-[320px] shrink-0 flex flex-col gap-md">
          {maker && <>
            <div>
              <p className="text-[13px] text-on-surface-variant mb-xs">Shape</p>
              <div className="grid grid-cols-4 gap-sm">
                {SHAPES.map((x) => (
                  <button key={x.id} data-motion-shape={x.id} aria-pressed={s.layers[0].shape === x.id} className="group text-left cursor-pointer" onClick={() => { setLayer(0, { shape: x.id }); if (name === SHAPES.find((y) => y.id === s.layers[0].shape).name) setName(x.name); }}>
                    <Motion still width={160} settings={{ design: 'maker', colors: s.colors, layers: [{ shape: x.id }] }} className={`thumb w-full aspect-video ${s.layers[0].shape === x.id ? 'thumb-on' : ''}`} />
                    <span className="block pt-xs text-[12px] leading-[16px] text-on-surface">{x.name}</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[13px] text-on-surface-variant mb-xs">Movement</p>
              <Movement layer={s.layers[0]} onChange={(patch) => setLayer(0, patch)} />
            </div>
          </>}
          <div>
            <p className="text-[13px] text-on-surface-variant mb-xs">Colours</p>
            <div className="flex flex-wrap gap-sm">
              {sets.map((c, i) => (
                <button key={i} onClick={() => set({ colors: c })} aria-pressed={same(c)} title={i === ready.length ? 'Theme colours' : `Colours ${i + 1}`}
                  className={`flex h-7 w-[58px] rounded-md overflow-hidden border-2 cursor-pointer ${same(c) ? 'border-primary' : 'border-outline-variant/40 hover:border-outline-variant'}`}>
                  {c.map((v, k) => <span key={k} className="flex-1" style={{ background: v }} />)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-sm mt-sm">
              {s.colors.map((c, i) => (
                <input key={i} type="color" value={c} title={i ? `Colour ${i + 1}` : 'Base colour'} onChange={(e) => set({ colors: s.colors.map((v, k) => (k === i ? e.target.value : v)) })}
                  className="w-9 h-8 bg-transparent border border-outline-variant/40 rounded cursor-pointer" />
              ))}
              {maker && <span className="flex gap-xs">
                <button className="btn-icon btn-icon-outline" title="One colour fewer" aria-label="One colour fewer" disabled={s.colors.length < 3} onClick={() => set({ colors: s.colors.slice(0, -1) })}><Icon name="remove" size={16} /></button>
                <button className="btn-icon btn-icon-outline" title="One colour more" aria-label="One colour more" disabled={s.colors.length > 4} onClick={() => set({ colors: [...s.colors, s.colors.at(-1)] })}><Icon name="add" size={16} /></button>
              </span>}
            </div>
            <FileButton label="From a logo or photo" icon="colorize" accept="image/*" onFile={fromPicture} className="btn btn-sm btn-secondary mt-sm" />
          </div>
          {maker && (
            <div className="flex flex-col gap-sm">
              <label className="flex items-center gap-sm text-[13px] text-on-surface"><span className="w-[128px] shrink-0">Second shape</span>
                <select data-motion-second value={second?.shape || ''} onChange={(e) => set({ layers: e.target.value ? [s.layers[0], { move: 'drift', back: true, ...second, shape: e.target.value }] : [s.layers[0]] })}
                  className="flex-1 min-w-0 h-8 px-sm rounded-md bg-surface-container-lowest border border-outline-variant/40 text-[13px] text-on-surface outline-none focus:border-primary cursor-pointer">
                  <option value="">None</option>
                  {SHAPES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
              {second && <Slider id="strength" label="How strong" limits={MAKER_LIMITS.strength} step={0.05} value={second.strength} onChange={(strength) => setLayer(1, { strength })} />}
            </div>
          )}
          <button className="btn btn-sm btn-ghost self-start" aria-expanded={more} data-motion-more onClick={() => setMore(!more)}><Icon name={more ? 'expand_less' : 'expand_more'} size={16} />{more ? 'Less' : 'More'}</button>
          {more && <>
            {(maker ? [...SLIDERS, ...LIGHT] : SLIDERS).map(([k, label, step]) => <Slider key={k} id={k} label={label} limits={LIMITS[k] || MAKER_LIMITS[k]} step={step} value={s[k]} onChange={(v) => set({ [k]: v })} />)}
            {second && (
              <div className="flex flex-col gap-md pt-md border-t border-outline-variant/30">
                <p className="text-[13px] text-on-surface-variant">Second shape</p>
                <Movement layer={second} onChange={(patch) => setLayer(1, patch)} />
                <Slider id="second-size" label="Size" limits={MAKER_LIMITS.size} step={0.05} value={second.size} onChange={(size) => setLayer(1, { size })} />
                <Slider id="second-turn" label="Turn" limits={MAKER_LIMITS.turn} step={5} value={second.turn} onChange={(turn) => setLayer(1, { turn })} />
              </div>
            )}
          </>}
        </div>
      </div>
      {discardPrompt}
    </PopupWindow>
  );
}

function FileButton({ label, icon, accept, onFile, className }) {
  const input = useRef(null);
  return (
    <>
      <button className={className} onClick={() => input.current.click()}><Icon name={icon} size={16} />{label}</button>
      <input ref={input} type="file" accept={accept} className="hidden" aria-label={label} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} />
    </>
  );
}
