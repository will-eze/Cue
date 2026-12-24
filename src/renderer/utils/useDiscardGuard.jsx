import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from './useFocusTrap';
import { useModalGuard } from './modalGuard';

// Esc, Cancel, ✕ and a click outside all close an editor. With unsaved edits they ask first.
// const [close, discardPrompt] = useDiscardGuard(doc.canUndo, onClose);
export default function useDiscardGuard(dirty, onClose) {
  const [asking, setAsking] = useState(false);
  // Asked again while the question is up (Esc, in a window that hears it first): that means keep editing.
  const close = useCallback(() => { if (dirty) setAsking((on) => !on); else onClose(); }, [dirty, onClose]);
  return [close, asking ? <DiscardPrompt onKeep={() => setAsking(false)} onDiscard={() => { setAsking(false); onClose(); }} /> : null];
}

function DiscardPrompt({ onKeep, onDiscard }) {
  useModalGuard();
  const ref = useRef(null);
  useFocusTrap(ref);
  // Capture phase: Esc answers this question and never reaches the editor under it.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onKeep(); } };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60" onClick={(e) => { e.stopPropagation(); onKeep(); }}>
      <div ref={ref} role="alertdialog" aria-modal="true" aria-label="Discard changes?" onClick={(e) => e.stopPropagation()}
        className="bg-surface-container-high border border-outline-variant/30 rounded-xl shadow-2xl p-lg flex flex-col gap-lg min-w-72">
        <h3 className="text-body-lg font-semibold text-on-surface">Discard changes?</h3>
        <div className="flex items-center justify-end gap-sm">
          <button onClick={onKeep} className="btn btn-ghost">Keep editing</button>
          <button onClick={onDiscard} className="btn btn-danger-solid">Discard</button>
        </div>
      </div>
    </div>,
    document.body
  );
}
