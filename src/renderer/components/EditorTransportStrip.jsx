import React from 'react';
import { createPortal } from 'react-dom';
import { useEditorsOpen } from '../utils/modalGuard';
import { combo } from '../utils/shortcuts';

// Transport strip over the full-screen editors (audit E1). Song / scripture /
// presentation / graphics editors cover the whole window, so fixing a typo on the live
// song used to cost the operator Prev / Next / Clear until the editor closed. While an
// editor is open this slim pill floats at the bottom centre, above it: what's on air,
// Prev / Next on the live item, Clear and Logo. ⌘G / ⌘. / ⌘⇧. also keep working
// (OperatorView). Bare Space / Esc stay with the editor (Esc closes it; Space types).
export default function EditorTransportStrip({ visible, liveLabel, slideText, displayMode, onPrev, onNext, onClear, onLogo }) {
  const editors = useEditorsOpen();
  if (!visible || editors === 0) return null;
  const onAir = displayMode === 'content';
  const state = displayMode === 'logo' ? 'Logo' : displayMode === 'cleared' ? 'Cleared' : onAir ? 'Live' : 'Nothing live';
  // Buttons never take focus (mousedown preventDefault), so the editor keeps the caret.
  const keep = (e) => e.preventDefault();
  const btn = 'btn btn-xs btn-ghost';
  return createPortal(
    <div
      role="toolbar"
      aria-label="Live transport"
      data-testid="editor-transport"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-xs h-9 pl-sm pr-xs rounded-full bg-surface-container-highest/95 border border-outline-variant/50 shadow-2xl ring-1 ring-black/40 max-w-[min(640px,92vw)]"
    >
      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${onAir ? 'bg-secondary' : 'bg-on-surface-variant/50'}`} />
      <span className={`text-[11px] font-semibold uppercase tracking-wide shrink-0 ${onAir ? 'text-secondary' : 'text-on-surface-variant'}`}>{state}</span>
      <span className="text-[12px] text-on-surface truncate min-w-0" title={liveLabel || ''}>{liveLabel || '—'}</span>
      {slideText && <span className="text-[11px] text-on-surface-variant tabular-nums shrink-0">{slideText}</span>}
      <span className="w-px h-5 bg-outline-variant/40 mx-xs shrink-0" />
      <button className={btn} onMouseDown={keep} onClick={onPrev} title="Previous slide on the live item" aria-label="Previous live slide">
        <span className="material-symbols-outlined text-[16px]">skip_previous</span>
      </button>
      <button className={btn} onMouseDown={keep} onClick={onNext} title="Next slide on the live item" aria-label="Next live slide">
        <span className="material-symbols-outlined text-[16px]">skip_next</span>
      </button>
      <button className={btn} onMouseDown={keep} onClick={onLogo} title="Show the logo">
        <span className="material-symbols-outlined text-[16px]">branding_watermark</span>Logo
      </button>
      <button className="btn btn-xs btn-danger" onMouseDown={keep} onClick={onClear} title={`Clear the screen (${combo('mod', '.')})`}>
        Clear
      </button>
    </div>,
    document.body,
  );
}
