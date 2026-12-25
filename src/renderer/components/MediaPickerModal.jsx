import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import MediaThumb, { VideoMark } from './MediaThumb';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';

// A click picks and closes, like every other picker. The None tile clears it.
export default function MediaPickerModal({ onSelect, onClose, initialId = null }) {
  useModalGuard();
  const trapRef = React.useRef(null);
  useFocusTrap(trapRef);
  const [assets, setAssets] = useState([]);
  const fileInputRef = useRef(null);

  useEffect(() => {
    window.cue.media.list(undefined).then((all) =>
      setAssets(all.filter((a) => a.type === 'image' || a.type === 'video'))
    );
  }, []);

  // Escape closes the picker — consistent with SongPreviewModal's pattern.
  useEffect(() => {
    function handleKey(e) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  async function handleImport(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    const paths = files.map((f) => f.path).filter(Boolean);
    if (!paths.length) return;
    const imported = await window.cue.media.import(paths);
    const added = imported.filter((a) => a.type === 'image' || a.type === 'video');
    if (added.length === 1) { onSelect(added[0]); return; }
    setAssets((prev) => [...added, ...prev]);
    e.target.value = '';
  }


  return createPortal(
    <div className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
      <div ref={trapRef} role="dialog" aria-modal="true" className="bg-surface-container-low border border-outline-variant/30 rounded-xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl ring-1 ring-white/5">

        {/* Header */}
        <div className="flex items-center px-lg py-md border-b border-outline-variant/30 bg-surface-container-high rounded-t-xl shrink-0">
          <div>
            <h2 className="text-headline-md font-bold text-on-surface">Select Background</h2>
            <p className="text-label-sm font-mono text-on-surface-variant">Media Library</p>
          </div>
          <button title="Close" aria-label="Close"
            onClick={onClose}
            className="btn-icon ml-auto"
          >✕</button>
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-md custom-scrollbar">
          <div className="grid gap-sm" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>

            {/* None tile */}
            <button
              className={`cursor-pointer rounded-lg border-2 aspect-video flex flex-col items-center justify-center gap-xs bg-surface-container transition-colors ${
                initialId === null ? 'border-primary' : 'border-outline-variant/30 hover:border-outline-variant'
              }`}
              onClick={() => onSelect(null)}
            >
              <span className="material-symbols-outlined text-on-surface-variant/70 text-2xl">block</span>
              <span className="text-[11px] font-mono text-on-surface-variant/70">None</span>
            </button>

            {assets.map((asset) => (
              <button
                key={asset.id} data-media-id={asset.id}
                className={`text-left cursor-pointer rounded-lg border-2 overflow-hidden transition-colors ${
                  initialId === asset.id ? 'border-primary' : 'border-transparent hover:border-outline-variant'
                }`}
                onClick={() => onSelect(asset)}
              >
                <div className="aspect-video bg-black relative">
                  <MediaThumb path={asset.path} alt={asset.filename} className="w-full h-full object-cover" />
                  {asset.type === 'video' && <VideoMark />}
                  {initialId === asset.id && (
                    <div className="absolute inset-0 bg-primary/20 flex items-center justify-center">
                      <span
                        className="material-symbols-outlined text-primary text-2xl"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >check_circle</span>
                    </div>
                  )}
                </div>
                <p className="text-[11px] font-mono text-on-surface truncate px-xs py-[3px] bg-surface-container">
                  {asset.filename}
                </p>
              </button>
            ))}

            {assets.length === 0 && (
              <div className="col-span-full flex flex-col items-center justify-center py-xl gap-sm text-on-surface-variant/70">
                <span className="material-symbols-outlined text-4xl">image</span>
                <span className="text-label-sm font-mono">No media imported yet</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-lg py-md border-t border-outline-variant/30 bg-surface-container-high rounded-b-xl shrink-0">
          <div className="flex items-center gap-sm">
            <button
              onClick={() => fileInputRef.current?.click()}
              className="btn btn-secondary"
            >
              <span className="material-symbols-outlined text-[14px] leading-none">upload</span>
              Import
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={handleImport}
            />
          </div>
          <div className="flex items-center gap-sm">
            <button
              onClick={onClose}
              className="btn btn-secondary"
            >
              Cancel
            </button>
          </div>
        </div>

      </div>
    </div>,
    document.body
  );
}
