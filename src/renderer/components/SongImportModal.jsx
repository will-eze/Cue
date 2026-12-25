import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { previewSections } from '../utils/songPreview';

const CHOICES = [['mine', 'Keep mine'], ['new', 'Use the new one'], ['both', 'Keep both']];
const ORDER = { different: 0, new: 1, same: 3 }; // what needs a decision first, what you already have last

// Both versions side by side. A line only one of them has is marked.
function Compare({ row }) {
  const [mine, setMine] = useState(null);
  useEffect(() => { let on = true; window.cue.songs.get(row.have.id).then((s) => { if (on) setMine(s?.sections || []); }); return () => { on = false; }; }, [row.have.id]);
  if (!mine) return null;
  const plain = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const lines = (sections) => new Set(sections.flatMap((s) => s.content.split('\n')).map(plain));
  const sides = [['Yours', mine, lines(row.sections)], ['New', row.sections, lines(mine)]];
  return (
    <div className="grid grid-cols-2 gap-md mt-sm max-h-72 overflow-y-auto custom-scrollbar select-text">
      {sides.map(([name, sections, other]) => (
        <div key={name} className="min-w-0">
          <p className="text-label-sm font-semibold text-on-surface mb-xs">{name}</p>
          {previewSections(sections).map((s) => (
            <div key={s.key} className="mb-sm">
              <p className="text-label-sm text-on-surface-variant">{s.label}</p>
              {s.text.split('\n').map((l, i) => <p key={i} className={`text-body-md break-words min-h-[1em] ${l.trim() && !other.has(plain(l)) ? 'text-on-surface bg-primary/20' : 'text-on-surface-variant'}`}>{l}</p>)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// Preview / confirm step for song import. `preview` is one row per song (parseSongFiles, then
// markExisting): new songs come ticked, ones the library has don't, and one of the same name with
// other words asks which to keep. Failed files are shown but cannot be selected.
export default function SongImportModal({ preview, onCancel, onImported }) {
  useModalGuard();
  const rows = React.useMemo(
    () => (preview || []).map((p, i) => ({ ...p, _id: i, title: p.title || 'Untitled' }))
      .sort((a, b) => (a.ok ? ORDER[a.state] ?? 1 : 2) - (b.ok ? ORDER[b.state] ?? 1 : 2)),
    [preview]
  );
  // Selection in state (per-click); titles uncontrolled in a ref so editing a name
  // in a large import (EasyWorship can be 1000s of songs) doesn't re-render every row.
  const [selected, setSelected] = useState(() => new Set(rows.filter((r) => r.ok && r.state === 'new').map((r) => r._id)));
  const [choice, setChoice] = useState({}); // id -> 'new' | 'both'; nothing said keeps yours
  const [open, setOpen] = useState(null);   // the row being compared
  const titlesRef = useRef(Object.fromEntries(rows.map((r) => [r._id, r.title])));
  const panelRef = useRef(null);
  useFocusTrap(panelRef);
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape' && !committing) onCancel(); }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onCancel, committing]);

  const count = (state) => rows.filter((r) => r.ok && r.state === state).length;
  const counts = [[count('new'), 'new'], [count('different'), 'with different words'], [count('same'), 'you already have'], [rows.filter((r) => !r.ok).length, 'failed']]
    .filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(' · ');
  const fresh = rows.filter((r) => r.ok && r.state === 'new');
  const chosen = rows.filter((r) => r.ok && (r.state === 'different' ? choice[r._id] && choice[r._id] !== 'mine' : selected.has(r._id)));
  const picked = new Set(chosen);
  const allSelected = fresh.length > 0 && fresh.every((r) => selected.has(r._id));

  function toggle(id) {
    setSelected((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  }
  function toggleAll() {
    setSelected((prev) => { const next = new Set(prev); fresh.forEach((r) => (allSelected ? next.delete(r._id) : next.add(r._id))); return next; });
  }

  async function handleImport() {
    if (!chosen.length) return;
    setCommitting(true);
    try {
      onImported(await window.cue.songs.importCommit(chosen.map((r) => ({
        title: (titlesRef.current[r._id] ?? r.title).trim() || 'Untitled',
        author: r.author,
        copyright: r.copyright,
        sections: r.sections,
        arrangement: r.arrangement,
        tags: r.tags,
        ...(choice[r._id] === 'new' ? { replaceId: r.have.id } : {}),
      }))));
    } finally {
      setCommitting(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={committing ? undefined : onCancel}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Import songs"
        className="bg-surface-container-low border border-outline-variant/30 rounded-xl w-full max-w-3xl max-h-[82vh] flex flex-col shadow-2xl ring-1 ring-white/5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-lg py-md border-b border-outline-variant/20 bg-surface-container-high rounded-t-xl flex-shrink-0 flex items-center justify-between gap-md">
          <div className="flex items-center gap-sm min-w-0">
            <span className="material-symbols-outlined text-primary">library_add</span>
            <div className="min-w-0">
              <h2 className="text-headline-md font-bold text-on-surface tracking-tight">Import Songs</h2>
              <p className="text-label-sm font-label-sm text-on-surface-variant">{counts}</p>
            </div>
          </div>
          <button onClick={onCancel} disabled={committing} title="Close" aria-label="Close" className="btn-icon">
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Select-all bar */}
        {fresh.length > 0 && (
          <div className="px-lg py-xs border-b border-outline-variant/20 flex items-center gap-sm flex-shrink-0">
            <label className="flex items-center gap-sm cursor-pointer select-none">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-primary w-4 h-4 cursor-pointer" />
              <span className="text-label-sm font-label-sm text-on-surface-variant">All new songs</span>
            </label>
          </div>
        )}

        {/* Rows */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-lg py-sm space-y-xs min-h-0">
          {rows.length === 0 && (
            <div className="py-xl text-center text-label-sm font-label-sm text-on-surface-variant/70">
              No files selected
            </div>
          )}

          {rows.map((r) => {
            const differs = r.ok && r.state === 'different', on = picked.has(r);
            return (
              <div
                key={r._id}
                data-import={r.ok ? r.state : 'failed'}
                className={`px-md py-sm rounded-lg border transition-colors ${
                  r.ok
                    ? on
                      ? 'border-primary/40 bg-primary/5'
                      : 'border-outline-variant/30 bg-surface-container'
                    : 'border-error/40 bg-error-container/10'
                }`}
              >
                <div className="flex items-center gap-md">
                  {!r.ok ? (
                    <span className="material-symbols-outlined text-error text-[18px] flex-shrink-0">error</span>
                  ) : !differs && (
                    <input type="checkbox" aria-label={`Import ${r.title}`} checked={selected.has(r._id)} onChange={() => toggle(r._id)} className="accent-primary w-4 h-4 cursor-pointer flex-shrink-0" />
                  )}

                  <div className="flex-1 min-w-0">
                    {r.ok && choice[r._id] !== 'new' ? (
                      <input
                        defaultValue={titlesRef.current[r._id]}
                        onChange={(e) => { titlesRef.current[r._id] = e.target.value; }}
                        className="w-full bg-transparent text-body-md text-on-surface font-medium focus:outline-none focus:bg-surface-container-lowest rounded px-xs -mx-xs"
                      />
                    ) : (
                      <span className="text-body-md text-on-surface font-medium truncate block">{r.ok ? r.have.title : r.title}</span>
                    )}
                    <div className="flex items-center gap-sm mt-[2px] text-label-sm font-label-sm text-on-surface-variant">
                      {r.ok ? (
                        <span className="truncate">
                          {r.state === 'same' ? <span className="text-tertiary">{!r.have.id ? 'Twice in this import' : r.have.title.trim().toLowerCase() === r.title.trim().toLowerCase() ? 'Already have' : `Already have, as “${r.have.title}”`}</span>
                            : differs ? <span className="text-yellow-400">Different words</span> : <span className="text-primary">New</span>}
                          {[r.author, r.format, r.file !== r.format && r.file].filter(Boolean).map((t) => ` · ${t}`).join('')}
                        </span>
                      ) : (
                        <span className="text-error normal-case tracking-normal">{r.file}: {r.error}</span>
                      )}
                    </div>
                  </div>

                  {differs && (
                    <div className="flex items-center gap-xs shrink-0">
                      <button className="btn btn-xs btn-ghost" aria-expanded={open === r._id} onClick={() => setOpen(open === r._id ? null : r._id)}>Compare</button>
                      {CHOICES.map(([id, label]) => (
                        <button key={id} aria-pressed={(choice[r._id] || 'mine') === id} onClick={() => setChoice((c) => ({ ...c, [r._id]: id }))}
                          className={`btn btn-xs btn-toggle ${(choice[r._id] || 'mine') === id ? 'is-on' : ''}`}>{label}</button>
                      ))}
                    </div>
                  )}
                </div>
                {open === r._id && differs && <Compare row={r} />}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-lg py-md border-t border-outline-variant/20 bg-surface-container-high rounded-b-xl flex-shrink-0 flex items-center justify-end gap-sm">
          <button
            onClick={onCancel}
            disabled={committing}
            className="btn btn-ghost"
          >
            Cancel
          </button>
          <button
            onClick={handleImport}
            disabled={committing || !chosen.length}
            className="btn btn-go"
          >
            {committing ? 'Importing…' : `Import ${chosen.length || ''} Song${chosen.length === 1 ? '' : 's'}`.trim()}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
