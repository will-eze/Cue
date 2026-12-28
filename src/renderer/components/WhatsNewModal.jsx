import React, { useEffect, useRef } from 'react';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';

// Opens once after an update, and from Help or Settings at any time. The words are in shared/whats-new.js.
export default function WhatsNewModal({ releases, onClose }) {
  useModalGuard();
  const panelRef = useRef(null);
  useFocusTrap(panelRef);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="What's New"
        data-testid="whats-new"
        className="w-[600px] max-w-[92vw] max-h-[86vh] bg-surface-container-high border border-outline-variant/40 rounded-xl ring-1 ring-white/5 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="px-xl pt-xl pb-md text-headline-md text-on-surface">What’s New in Cue</h2>
        <div className="px-xl overflow-y-auto flex flex-col gap-lg">
          {releases.map((r) => (
            <section key={r.version} className="flex flex-col gap-lg">
              {releases.length > 1 && <h3 className="text-label-sm text-on-surface-variant">Version {r.version}</h3>}
              {r.items.map((it) => (
                <div key={it.title} className="flex gap-md">
                  <span aria-hidden="true" className="material-symbols-outlined text-[24px] text-primary shrink-0">{it.icon}</span>
                  <div className="flex flex-col gap-xs">
                    <h4 className="text-body-lg font-medium text-on-surface">{it.title}</h4>
                    <p className="text-body-md text-on-surface-variant">{it.text}</p>
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
        <div className="px-xl py-lg flex justify-end">
          <button autoFocus onClick={onClose} className="btn btn-primary">Continue</button>
        </div>
      </div>
    </div>
  );
}
