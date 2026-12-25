import React, { useEffect, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';

// Cue's own controls. Behaviour (focus, placement, keyboard, ARIA) comes from Base UI
// (MIT, unstyled); the look is ours and lives in index.css under "Cue kit".

export function Icon({ name, size = 18, fill }) {
  return <span aria-hidden="true" className="material-symbols-outlined shrink-0" style={{ fontSize: size, fontVariationSettings: fill ? "'FILL' 1" : undefined }}>{name}</span>;
}

// Esc closes the popup and must go no further: on the operator screen Esc also clears
// the live words. Capture on window runs before the document-level transport handler.
// Only the newest pop-up answers: one opened from another must not close the one behind it.
const popups = [];
function useEscape(open, close) {
  const ref = useRef(close); ref.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const me = {}; popups.push(me);
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.target.dataset?.ownEsc || popups.at(-1) !== me || document.querySelector('[role="menu"]')) return; // Esc leaves a box being typed in, or shuts an open menu, first
      e.preventDefault(); e.stopImmediatePropagation(); ref.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { popups.splice(popups.indexOf(me), 1); window.removeEventListener('keydown', onKey, true); };
  }, [open]);
}

// Large pop-up over the content. It starts below the transport, so GO, Clear and Logo
// stay visible and clickable while someone is looking something up mid-service.
export function PopupWindow({ title, subtitle, onClose, onPrev, onNext, footer, children, wide = false, xwide = false, full = false }) {
  useEscape(true, onClose);
  const popupRef = useRef(null);
  return (
    <Dialog.Root open modal={false} disablePointerDismissal onOpenChange={(o, why) => { if (!o && why.reason !== 'escape-key') onClose(); }}>
      <Dialog.Portal>
        <div className="kit-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
          <Dialog.Popup ref={popupRef} initialFocus={popupRef} className={`kit-window ${full ? 'kit-window-full' : xwide ? 'kit-window-xwide' : wide ? 'kit-window-wide' : ''}`}>
            <div className="kit-window-head">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-[16px] leading-[22px] font-semibold text-on-surface truncate">{title}</Dialog.Title>
                {subtitle && <p className="text-[13px] leading-[18px] text-on-surface-variant truncate">{subtitle}</p>}
              </div>
              {(onPrev || onNext) && (
                <div className="flex shrink-0 gap-xs">
                  <button className="btn-icon btn-icon-outline" disabled={!onPrev} onClick={onPrev} title="Previous" aria-label="Previous"><Icon name="chevron_left" size={20} /></button>
                  <button className="btn-icon btn-icon-outline" disabled={!onNext} onClick={onNext} title="Next" aria-label="Next"><Icon name="chevron_right" size={20} /></button>
                </div>
              )}
              <Dialog.Close className="btn-icon btn-icon-outline" title="Close" aria-label="Close"><Icon name="close" size={18} /></Dialog.Close>
            </div>
            <div className="kit-window-body">{children}</div>
            {footer && <div className="kit-window-foot">{footer}</div>}
          </Dialog.Popup>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Long grids show 12, and 12 more each time. key: what is being shown, so a new search starts from the top.
export function useMore(items, key = '') {
  const [at, setAt] = useState({ key, n: 12 }), n = at.key === key ? at.n : 12;
  return [items.slice(0, n), items.length > n ? <button className="btn btn-secondary self-center shrink-0" data-load-more onClick={() => setAt({ key, n: n + 12 })}>Load more</button> : null];
}

// Click opens a preview, double-click adds. The preview waits for the double-click
// window so it never opens under the second click.
export function useClickOrDouble(onClick, onDouble) {
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; onDouble?.(); return; }
    timer.current = setTimeout(() => { timer.current = null; onClick?.(); }, 220);
  };
}

// Settings most people don't need, folded away. It remembers whether it was left open.
export function Fold({ title, id, children }) {
  const key = `cue_fold_${id}`;
  return (
    <details open={localStorage.getItem(key) === '1'} onToggle={(e) => localStorage.setItem(key, e.currentTarget.open ? '1' : '0')} data-fold={id} className="kit-fold">
      <summary className="flex items-center gap-xs h-8 -mx-xs px-xs rounded-md text-[13px] font-semibold text-on-surface cursor-pointer hover:bg-surface-container-high"><Icon name="chevron_right" size={18} />{title}</summary>
      <div className="flex flex-col gap-xs pt-xs">{children}</div>
    </details>
  );
}
