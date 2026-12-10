import React, { useState, useEffect, useRef } from 'react';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { normaliseQuickText } from '../utils/quickText';
import { combo } from '../utils/shortcuts';

// Quick text slide (audit W4): type a notice, add it to the rundown as a `slide` item
// styled by the slide theme. Also edits an existing quick text slide (`editing`).
// ⌘/Ctrl+Enter saves (Enter makes a new line); Esc closes.
export default function QuickTextModal({ initialText = '', editing = false, onSave, onClose }) {
  useModalGuard();
  const [text, setText] = useState(initialText);
  const panelRef = useRef(null);
  const areaRef = useRef(null);
  useFocusTrap(panelRef);
  useEffect(() => {
    const a = areaRef.current;
    if (a) { a.focus(); a.setSelectionRange(a.value.length, a.value.length); }
  }, []);
  const clean = normaliseQuickText(text);
  const save = () => { if (clean) { onSave(clean); onClose(); } };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={editing ? 'Edit quick text slide' : 'Add quick text slide'}
        className="w-[520px] max-w-[92vw] bg-surface-container-high border border-outline-variant/40 rounded-xl ring-1 ring-white/5 shadow-2xl p-lg flex flex-col gap-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-sm">
          <span className="material-symbols-outlined text-[20px] text-primary">text_fields</span>
          <h2 className="text-body-lg text-on-surface font-medium">{editing ? 'Edit quick text' : 'Quick text slide'}</h2>
        </div>
        <p className="text-label-sm text-on-surface-variant -mt-xs">
          A one-off notice for the screen, like Wi-Fi details or "please silence your phones". It uses the slide theme.
        </p>
        <textarea
          ref={areaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
          rows={5}
          aria-label="Slide text"
          placeholder={'Wi-Fi: Guest\nPassword: welcome'}
          className="bg-surface-container-lowest border border-outline-variant/40 rounded px-md py-sm text-body-md text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 w-full resize-y"
        />
        <div className="flex items-center justify-end gap-sm">
          <span className="text-[11px] text-on-surface-variant/70 mr-auto">{combo('mod', 'Enter')} to {editing ? 'save' : 'add'}</span>
          <button onClick={onClose} className="btn btn-ghost">Cancel</button>
          <button onClick={save} disabled={!clean} className="btn btn-go">{editing ? 'Save' : 'Add to rundown'}</button>
        </div>
      </div>
    </div>
  );
}
