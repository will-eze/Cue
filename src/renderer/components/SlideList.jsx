import React, { useRef, useEffect } from 'react';
import { sectionLabels } from '../utils/sectionLabels';

export default function SlideList({ slides, activeIdx, onSelect, onDoubleClick, variant = 'preview', jumpKeys = null }) {
  const isPreview = variant === 'preview';
  // Numbered labels (Verse 1 / Verse 2 / Chorus). Song slides arrive pre-expanded
  // with a per-part `_label`; other lists (scripture) derive labels from type.
  const computed = sectionLabels(slides, { abbrev: true });

  const containerRef = useRef(null);

  // Scroll the active slide into view whenever activeIdx changes. 'nearest' is a no-op when it
  // is already visible; a slide taller than the list shows its first lines, not its last.
  useEffect(() => {
    if (activeIdx == null || activeIdx < 0) return;
    const el = containerRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    const room = containerRef.current?.parentElement?.clientHeight ?? 0;
    el?.scrollIntoView({ block: el.offsetHeight > room ? 'start' : 'nearest' });
  }, [activeIdx]);

  return (
    <div ref={containerRef} className="flex flex-col gap-xs">
      {slides.map((slide, idx) => {
        const label = slide._labelAbbr ?? computed[idx];
        const isActive = idx === activeIdx;
        // Positional verse-jump hint (Q W E …) — only when the jump keys are armed
        // and this slide is within the key set. A small monospace chip on the right.
        const jumpKey = jumpKeys && idx < jumpKeys.length ? jumpKeys[idx] : null;
        return (
          <button
            key={slide._key ?? slide.id ?? idx}
            data-idx={idx}
            onClick={() => onSelect(idx)}
            onDoubleClick={onDoubleClick ? () => onDoubleClick(idx) : undefined}
            className={`slide-card ${isActive ? (isPreview ? 'slide-card-preview' : 'slide-card-live') : ''}`}
          >
            <p className={`text-[11px] font-semibold mb-[2px] flex items-center gap-1 ${isActive ? 'text-white' : 'text-on-surface-variant'}`}>
              <span>{label}</span>
              {slide._partCount > 1 && (
                <span className="opacity-70 tabular-nums">
                  {slide._partIndex + 1}/{slide._partCount}
                </span>
              )}
              {jumpKey && (
                <span className="ml-auto inline-flex items-center justify-center min-w-[18px] h-[18px] px-[3px] rounded text-[11px] font-semibold leading-none bg-black/35 text-white">
                  {jumpKey.toUpperCase()}
                </span>
              )}
            </p>
            <p className={`text-[12px] leading-snug whitespace-pre-wrap ${isActive ? 'text-white' : 'text-on-surface'}`}>
              {slide.content}
            </p>
          </button>
        );
      })}
    </div>
  );
}
