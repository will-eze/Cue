import React, { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui/kit';

// A setting with its number: slide it, drag across the number, use the arrow keys, or click and type.
// field: [id, label, lowest, highest, usual, unit]. Unit '%' if none is given, '' for a plain count.
export default function NumberSlider({ field: [id, label, lo, hi, usual, unit = '%'], value, onChange }) {
  const [draft, setDraft] = useState(null), box = useRef(null), drag = useRef(null);
  const fit = (v) => Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)), changed = value !== usual;
  useEffect(() => { if (draft != null) box.current?.select(); }, [draft != null]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (keep) => { const v = parseFloat(String(draft).replace(',', '.')); if (keep && Number.isFinite(v)) onChange(fit(v)); setDraft(null); };
  const text = `${Math.round(value * 10) / 10}${unit}`;
  return (
    <div className="group flex items-center gap-sm h-7 text-[13px]">
      <span className="w-[112px] shrink-0 truncate text-on-surface" title={label}>{label}</span>
      <input type="range" min={lo} max={hi} step={1} value={value} aria-label={label} data-motion-slider={id} onChange={(e) => onChange(Number(e.target.value))} className="flex-1 min-w-0 accent-primary" />
      {draft != null ? (
        <input ref={box} autoFocus value={draft} inputMode="decimal" aria-label={`${label}, number`} data-own-esc="1" data-motion-number={id} onChange={(e) => setDraft(e.target.value)} onBlur={() => done(true)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); e.stopPropagation(); done(false); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = fit((parseFloat(draft) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)); setDraft(String(v)); onChange(v); } }}
          className="w-[58px] h-6 shrink-0 px-xs rounded-sm bg-surface-container-lowest border border-primary text-right tabular-nums text-on-surface outline-none" />
      ) : (
        <button data-motion-number={id} title="Drag to change, click to type" aria-label={`${label}, ${text}`}
          onPointerDown={(e) => { drag.current = { x: e.clientX, from: value, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }}
          onPointerMove={(e) => { const d = drag.current; if (!d) return; const by = e.clientX - d.x; if (Math.abs(by) > 3) d.moved = true; if (d.moved) onChange(fit(d.from + Math.round(by * ((hi - lo) / 300) * (e.shiftKey ? 0.2 : 1)))); }}
          onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) setDraft(String(Math.round(value * 10) / 10)); }} onPointerCancel={() => { drag.current = null; }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setDraft(String(value)); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onChange(fit(value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1))); } }}
          className="w-[58px] h-6 shrink-0 px-xs rounded-sm bg-surface-container-lowest border border-outline-variant/40 hover:border-outline-variant text-right tabular-nums text-on-surface cursor-ew-resize touch-none">{text}</button>
      )}
      <button className={`btn-icon btn-icon-sm shrink-0 ${changed ? '' : 'invisible'}`} title={`Back to ${usual}${unit}`} aria-label={`Reset ${label}`} onClick={() => onChange(usual)}><Icon name="restart_alt" size={15} /></button>
    </div>
  );
}
