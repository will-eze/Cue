import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useToast } from '../components/Toast';
import { LIBRARY_HINT } from '../utils/libraryClick';
import { SongPreview, MediaPreview, PresentationPreview } from '../components/LibraryPreview';
import MotionStudio from '../components/MotionStudio';
import { isMotion } from '../components/Picture';
import { exportMotion } from '../utils/motionFile';
import { useClickOrDouble } from '../ui/kit';
import { FixedSizeList as List } from 'react-window';
import SongImportModal from '../components/SongImportModal';
import SongListImportModal from '../components/SongListImportModal';
import SingerNotesCleanupModal from '../components/SingerNotesCleanupModal';
import SongScrapeModal from '../components/SongScrapeModal';
import OnlineSongs, { UnderList, ListWithMore, ROW, BAR } from '../components/OnlineSongs';
import { useOnlineSongs, useCopiedLyrics } from '../utils/onlineSongs';
import SongEditor from '../components/SongEditor';
import ContextMenu from '../components/ContextMenu';
import AnchoredMenu from '../components/AnchoredMenu';
import ResponsiveToolbar from '../components/ResponsiveToolbar';
import ScripturePanel from './ScripturePanel';
import GraphicsPanel from './GraphicsPanel';
import ThemeBrowser from '../components/ThemeBrowser';
import ThemeEditor from '../components/ThemeEditor';
import { themeDraft } from '../utils/themeActions';
import ScenesAndOutputsPanel from './ScenesAndOutputsPanel';
import MediaThumb, { VideoMark } from '../components/MediaThumb';
import { StaticSlide } from '../components/SlideElements';
import PresentationEditor from '../components/PresentationEditor';
import PptxImportModal from '../components/PptxImportModal';
import SermonImportModal from '../components/SermonImportModal';
import SheetMusicImportModal from '../components/SheetMusicImportModal';
import AddYouTubeModal from '../components/AddYouTubeModal';
import { mediaUrl } from '../utils/mediaUrl';
import { looksLikeYouTube } from '../utils/youtube';
import { cleanErrorMessage, orFull } from '../utils/errorMessage';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';

function formatDuration(ms) {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function SongRow({ index, style, data }) {
  const { songs, selectedId, highlightIdx, onSelect, onDoubleClick, onContextMenu } = data;
  const song = songs[index];
  const isSelected = selectedId === song.id;
  const isHighlighted = index === highlightIdx;
  const handleClick = useClickOrDouble(() => onSelect(song), () => onDoubleClick(song.id));

  return (
    <div
      style={{
        ...style,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        padding: '0 12px',
        cursor: 'pointer',
        borderBottom: '1px solid #0f1011',
        background: isHighlighted ? '#1b335c' : isSelected ? '#28292c' : undefined,
        boxShadow: isHighlighted ? 'inset 0 0 0 1px #7db4ff' : undefined,
        transition: 'background 80ms',
      }}
      onClick={handleClick}
      title={LIBRARY_HINT.songs}
      onContextMenu={(e) => onContextMenu(e, song)}
      onMouseEnter={(e) => { if (!isSelected && !isHighlighted) e.currentTarget.style.background = '#1f2022'; }}
      onMouseLeave={(e) => { if (!isSelected && !isHighlighted) e.currentTarget.style.background = ''; }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 13,
          fontWeight: 500,
          color: isSelected ? '#ffffff' : '#ededee',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {song.title}
        </div>
        {song.author && (
          <div style={{
            fontSize: 12,
            color: '#b6b8bc',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            marginTop: 1,
          }}>
            {song.author}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
        {(song.tags || []).slice(0, 3).map((tag) => (
          <span key={tag.id} style={{
            display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, color: '#b6b8bc',
          }}>
            <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: '50%', background: tag.colour || '#8f9298' }} />
            {tag.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function MediaGrid({ assets, onChangeMotion, onMakeTheme, onDelete, onAddToRundown, onApplyBackground, onSetPreviewBackground, previewSongLabel }) {
  const [contextMenu, setContextMenu] = useState(null);
  const [openId, setOpenId] = useState(null);
  const at = openId == null ? -1 : assets.findIndex((a) => a.id === openId);
  const open = at >= 0 ? assets[at] : null;

  return (
    <div className="flex-1 overflow-y-auto p-md">
      {assets.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-full gap-sm text-on-surface-variant/80">
          <span className="material-symbols-outlined text-4xl">image</span>
          <span className="text-label-sm font-label-sm">No media yet. Use Import above.</span>
        </div>
      ) : (
        <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(148px, 1fr))' }}>
          {assets.map((asset) => (
            <MediaCard key={asset.id} asset={asset} isOpen={asset.id === openId} onOpen={() => setOpenId(asset.id)} onAdd={() => onAddToRundown?.(asset.id)}
              onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY, asset }); }} />
          ))}
        </div>
      )}
      {open && (
        <MediaPreview asset={open} onClose={() => setOpenId(null)} onAdd={onAddToRundown} onUseAsBackground={onApplyBackground} onMakeTheme={onMakeTheme} onChangeMotion={onChangeMotion}
          detail={[open.type === 'video' ? 'Video' : open.type === 'audio' ? 'Audio' : isMotion(open.path) ? 'Motion background' : 'Picture', open.duration_ms ? formatDuration(open.duration_ms) : null, open.size_bytes ? formatBytes(open.size_bytes) : null].filter(Boolean).join(', ')}
          onPrev={at > 0 ? () => setOpenId(assets[at - 1].id) : null}
          onNext={at < assets.length - 1 ? () => setOpenId(assets[at + 1].id) : null} />
      )}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x} y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          items={[
            { label: 'Preview', onClick: () => { setOpenId(contextMenu.asset.id); setContextMenu(null); } },
            ...(isMotion(contextMenu.asset.path) ? [{ label: 'Change', onClick: () => { onChangeMotion(contextMenu.asset); setContextMenu(null); } }, { label: 'Export', onClick: () => { exportMotion(contextMenu.asset); setContextMenu(null); } }] : []),
            { label: 'Add to Rundown', onClick: () => { onAddToRundown?.(contextMenu.asset.id); setContextMenu(null); } },
            { separator: true },
            previewSongLabel
              ? { label: `Set Background for "${previewSongLabel}"`, onClick: () => { onSetPreviewBackground?.(contextMenu.asset.id); setContextMenu(null); } }
              : { label: 'Set Background for Preview Item', disabled: true, onClick: null },
            ...(contextMenu.asset.type !== 'audio' ? [{ label: 'Make a Theme', onClick: () => { onMakeTheme(contextMenu.asset); setContextMenu(null); } }] : []),
            { separator: true },
            { label: 'Delete', danger: true, onClick: () => { onDelete(contextMenu.asset); setContextMenu(null); } },
          ]}
        />
      )}
    </div>
  );
}

function MediaCard({ asset, isOpen, onOpen, onAdd, onContextMenu }) {
  const click = useClickOrDouble(onOpen, onAdd);
  const time = asset.duration_ms ? formatDuration(asset.duration_ms) : null;
  return (
    <div data-asset-id={asset.id} className="group cursor-pointer" title={LIBRARY_HINT.media} draggable
      onDragStart={(e) => { e.dataTransfer.setData('cue/assetid', String(asset.id)); e.dataTransfer.effectAllowed = 'copy'; }}
      onClick={click} onContextMenu={onContextMenu}>
      <div className={`thumb mb-xs ${isOpen ? 'thumb-on' : ''}`}>
        {asset.type === 'audio'
          ? <span className="absolute inset-0 flex items-center justify-center text-on-surface-variant"><span className="material-symbols-outlined text-[28px]">graphic_eq</span></span>
          : <MediaThumb path={asset.path} alt={asset.filename} className="w-full h-full object-cover" />}
        {asset.type === 'video' ? <VideoMark time={time} /> : time && <span className="absolute bottom-1 right-1 px-[5px] rounded bg-black/75 text-[11px] leading-[17px] text-white tabular-nums">{time}</span>}
      </div>
      <p className="text-[12px] text-on-surface-variant group-hover:text-on-surface truncate">{asset.filename}</p>
    </div>
  );
}

// Confirm before permanently deleting a media file; spells out where it is used.
function MediaDeleteConfirm({ asset, usage, onCancel, onConfirm }) {
  useModalGuard();
  const ref = useRef(null);
  useFocusTrap(ref, { autoFocus: '[data-cancel]' });
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      cancelRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const inUse = !!usage?.inUse;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-background/70 p-lg" onMouseDown={onCancel}>
      <div ref={ref} role="alertdialog" aria-modal="true"
        className={`w-full max-w-[420px] bg-surface-container-high rounded-xl border flex flex-col overflow-hidden ${inUse ? 'border-error/40' : 'border-outline-variant/40'}`}
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-sm px-lg h-12 border-b border-outline-variant/30 shrink-0">
          <span className="material-symbols-outlined text-[18px] text-danger">{inUse ? 'warning' : 'delete'}</span>
          <span className="text-label-md font-label-sm text-on-surface">Delete this file?</span>
        </div>
        <div className="p-lg flex flex-col gap-sm">
          <span className="text-body-md text-on-surface break-words">“{asset.filename}” will be removed from the media library and deleted from disk. This can’t be undone.</span>
          {inUse && (
            <span className="text-body-md text-error">It is in use: {usage.summary}. Those will lose it.</span>
          )}
          {!inUse && usage && (
            <span className="text-body-md text-on-surface-variant">It isn’t used anywhere.</span>
          )}
        </div>
        <div className="flex items-center gap-sm px-lg h-14 border-t border-outline-variant/30 shrink-0">
          <button data-cancel onClick={onCancel} className="btn btn-ghost ml-auto">Cancel</button>
          <button onClick={onConfirm} className="btn btn-danger-solid">Delete</button>
        </div>
      </div>
    </div>
  );
}

// ── Live video inputs (NDI receive) ───────────────────────────────────────────
// Discovers NDI sources on the network, previews the selected one (low-rate JPEG
// thumbnails pushed by main's receiver — never a capture loop) and adds it to the
// service as a `live-input` cue. The feed itself is pulled at GO time.
function LiveInputsTab({ onAddLiveInput }) {
  const [available, setAvailable] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [sources, setSources] = useState([]);
  const [selected, setSelected] = useState(null); // sourceName
  const [label, setLabel] = useState('');
  const [frame, setFrame] = useState(null);
  const [scanning, setScanning] = useState(true);

  // First scan blocks briefly so the list isn't empty; then poll the live finder.
  useEffect(() => {
    let alive = true;
    window.cue.liveInput.sources(1500).then((r) => {
      if (!alive) return;
      setAvailable(r.available);
      setEnabled(r.enabled !== false);
      setSources(r.sources);
      setScanning(false);
    });
    const id = setInterval(() => {
      window.cue.liveInput.sources(0).then((r) => {
        if (!alive) return;
        setAvailable(r.available);
        setEnabled(r.enabled !== false);
        setSources(r.sources);
      });
    }, 3000);
    const offEnabled = window.cue.on('liveinput:enabled', (v) => setEnabled(!!v));
    return () => { alive = false; clearInterval(id); offEnabled(); };
  }, []);

  // Preview the selected source (ref-counted in main).
  useEffect(() => {
    if (!selected || !enabled) return;
    setFrame(null);
    window.cue.liveInput.previewStart(selected);
    const off = window.cue.on('liveinput:preview', (p) => {
      if (p?.sourceName === selected) setFrame(p.dataUrl);
    });
    return () => { off(); window.cue.liveInput.previewStop(selected); };
  }, [selected, enabled]);

  async function toggleEnabled() {
    const v = await window.cue.liveInput.setEnabled(!enabled);
    setEnabled(v);
    if (!v) { setSelected(null); setFrame(null); }
  }

  // The mid-service kill switch — always visible at the top of the tab.
  const enableBar = (
    <div className="flex items-center gap-sm px-md py-sm border-b border-outline-variant/20 shrink-0">
      <button
        onClick={toggleEnabled}
        title={enabled ? 'Turn live video off' : 'Turn live video on'}
        className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer shrink-0 ${enabled ? 'bg-tertiary' : 'bg-surface-variant'}`}
      >
        <span className={`absolute top-[2px] w-4 h-4 rounded-full bg-white transition-all ${enabled ? 'left-[18px]' : 'left-[2px]'}`} />
      </button>
      <span className="text-label-sm font-label-sm text-on-surface">Live video inputs {enabled ? 'enabled' : 'disabled'}</span>
    </div>
  );

  // NDI source names look like "HOST (Source)". Default the cue label to the
  // part in parentheses; fall back to the whole name.
  function defaultLabel(name) {
    const m = /\(([^)]+)\)\s*$/.exec(name || '');
    return (m && m[1]) || name || '';
  }

  if (!available) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 gap-xs text-on-surface-variant/80 px-lg text-center">
        <span className="material-symbols-outlined text-4xl">videocam_off</span>
        <span className="text-label-sm font-label-sm">NDI Unavailable</span>
        <span className="text-[12px] text-on-surface-variant/80 max-w-[280px] leading-snug">
          NDI couldn’t start, so network video is off
        </span>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="flex flex-col flex-1 min-h-0">
        {enableBar}
        <div className="flex flex-col items-center justify-center flex-1 gap-xs text-on-surface-variant/80 px-lg text-center">
          <span className="material-symbols-outlined text-4xl">videocam_off</span>
          <span className="text-label-sm font-label-sm">Live inputs disabled</span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0">
    {enableBar}
    <div className="flex flex-1 min-h-0">
      {/* Source list */}
      <div className="w-72 border-r border-outline-variant/30 overflow-y-auto shrink-0 p-sm">
        <div className="px-sm pb-xs text-[11px] text-on-surface-variant/80 font-label-sm">
          NDI Sources on Network
        </div>
        {sources.length === 0 ? (
          <div className="px-sm py-md text-[12px] text-on-surface-variant/80 leading-snug">
            {scanning ? 'Scanning the network…' : 'No NDI sources found'}
          </div>
        ) : (
          <ul className="flex flex-col gap-xs">
            {sources.map((s) => (
              <li
                key={s.name}
                onClick={() => { setSelected(s.name); setLabel(defaultLabel(s.name)); }}
                onDoubleClick={() => onAddLiveInput?.({ name: s.name, label: defaultLabel(s.name) })}
                className={`flex items-center gap-sm p-sm rounded cursor-pointer transition-colors text-label-sm font-label-sm ${
                  selected === s.name ? 'text-on-surface bg-primary/15 ring-1 ring-inset ring-primary/40' : 'text-on-surface-variant hover:bg-surface-variant'
                }`}
                title={`${s.name}\n${LIBRARY_HINT.liveInputs}`}
              >
                <span className="material-symbols-outlined text-[16px] shrink-0">videocam</span>
                <span className="truncate">{s.name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Preview + add */}
      <div className="flex-1 min-w-0 flex flex-col p-md gap-sm overflow-y-auto">
        {selected ? (
          <>
            <div className="w-full max-w-[560px] aspect-video relative rounded-lg overflow-hidden bg-black border border-outline-variant/30 shrink-0">
              {frame
                ? <img src={frame} className="w-full h-full object-cover" alt="" />
                : (
                  <div className="absolute inset-0 flex items-center justify-center text-on-surface-variant/80 text-label-sm font-label-sm">
                    Connecting…
                  </div>
                )}
              <div className="absolute top-sm left-sm px-sm py-[3px] rounded bg-black/60 text-[11px] font-label-sm text-on-surface flex items-center gap-xs">
                <span className={`w-[7px] h-[7px] rounded-full ${frame ? 'bg-tertiary' : 'bg-on-surface-variant'}`} />
                Preview
              </div>
            </div>
            <div className="flex items-center gap-sm max-w-[560px]">
              <input
                className="flex-1 bg-surface-container-lowest border border-outline-variant/30 rounded px-md py-xs text-label-sm font-label-sm focus:outline-none focus:border-primary text-on-surface"
                placeholder="Cue name…"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
              <button
                onClick={() => onAddLiveInput?.({ name: selected, label: label.trim() || defaultLabel(selected) })}
                className="btn btn-sm btn-primary shrink-0"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                Add to rundown
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center flex-1 gap-xs text-on-surface-variant/80 text-center">
            <span className="material-symbols-outlined text-4xl">videocam</span>
            <span className="text-label-sm font-label-sm">Select a source</span>
          </div>
        )}
      </div>
    </div>
    </div>
  );
}

const TAB_ORDER = ['songs', 'media', 'scripture', 'presentations', 'graphics', 'scenes', 'themes'];

export default function LibraryPanel({ folded = false, onFold, activeServiceId, onThemesChanged, onApplyThemeToItem, onAddToRundown, onAddManyToRundown, onAddScripture, onScriptureLive, onScripturePreview, onScriptureStyleSaved, onBackgroundDefaultChanged, onAddMedia, onApplyMediaBackground, onSetPreviewBackground, previewSongLabel, onAddYouTube, onAddLiveInput, onAddPresentation, onSongSave, refreshTick = 0, focusSearchRef, cycleTabRef, detectArmed, detectActive, detectDownloadPct, onToggleDetect }) {
  const toast = useToast();
  const [tab, setTab] = useState('songs');
  const [searchQuery, setSearchQuery] = useState('');
  const [songs, setSongs] = useState([]);
  const [tags, setTags] = useState([]);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [previewSong, setPreviewSong] = useState(null);
  const [openPres, setOpenPres] = useState(null);
  const [editSong, setEditSong] = useState(null);
  const [songContextMenu, setSongContextMenu] = useState(null);
  const [listHeight, setListHeight] = useState(300);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const ghsSearchRef = useRef(null);
  const searchDebounce = useRef(null);
  const scrollRef = useRef(null); // the song list's scrolling box, library and online rows together
  const jump = useRef(false);     // "Search online" was pressed: go to what it finds
  const importBtnRef = useRef(null);

  // Expose a focus function so OperatorView can trigger search focus via keyboard
  // (S key). Only one of the two inputs is mounted at a time — the GHS number
  // field in the GHS folder, the normal search elsewhere — so focus whichever is.
  useEffect(() => {
    if (focusSearchRef) {
      focusSearchRef.current = () => {
        setTab('songs');
        setTimeout(() => {
          const el = ghsSearchRef.current || searchInputRef.current;
          el?.focus();
          el?.select?.();
        }, 0);
      };
    }
  }, [focusSearchRef]);

  // Imperative tab cycler driven by the operator's Tab / Shift+Tab shortcut.
  useEffect(() => {
    if (cycleTabRef) {
      cycleTabRef.current = (dir = 1) => {
        setTab((cur) => {
          const i = TAB_ORDER.indexOf(cur);
          return TAB_ORDER[(i + dir + TAB_ORDER.length) % TAB_ORDER.length];
        });
      };
    }
  }, [cycleTabRef]);

  const [mediaAssets, setMediaAssets] = useState([]);
  const [mediaSubTab, setMediaSubTab] = useState('files'); // 'files' | 'live'
  const [mediaSearch, setMediaSearch] = useState('');
  const [folderTree, setFolderTree] = useState([]);
  const [activeFolderId, setActiveFolderId] = useState(null);
  const [importing, setImporting] = useState(false);
  const [newTheme, setNewTheme] = useState(null); // a theme being made from something in Media
  const makeTheme = (asset) => setNewTheme(themeDraft({ asset }));
  const [motion, setMotion] = useState(null); // the motion background chooser: {} new, an asset to change
  const [mediaDeleteAsk, setMediaDeleteAsk] = useState(null); // { asset, usage } awaiting confirm
  const [importPreview, setImportPreview] = useState(null); // parsed song files awaiting confirm
  const [parsingSongs, setParsingSongs] = useState(false);
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [sheetImport, setSheetImport] = useState(false);
  const [ghsQuery, setGhsQuery] = useState(''); // GHS number quick-search
  const [presentations, setPresentations] = useState([]);
  const [editPresentation, setEditPresentation] = useState(null); // null=closed, {}=new, {id}=edit
  const [presContext, setPresContext] = useState(null);
  const [pptxImport, setPptxImport] = useState(false);
  const [sermonImport, setSermonImport] = useState(false);
  const [ytModal, setYtModal] = useState(false);
  const [ytInitialUrl, setYtInitialUrl] = useState('');     // pre-fill for the modal (clipboard chip)
  const [clipboardYt, setClipboardYt] = useState(null);     // YouTube link detected in the clipboard
  const clipboardSeenRef = useRef(null);                    // last clipboard link we already offered/dismissed
  const [songListModal, setSongListModal] = useState(false);
  const [cleanupModal, setCleanupModal] = useState(false);
  const [scrapeModal, setScrapeModal] = useState(false);

  useEffect(() => { loadSongs(); window.cue.tags.list().then(setTags); }, [refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (tab === 'media') loadMedia(); }, [tab, activeFolderId]);

  // On entering the Media library, peek at the clipboard (silent, no prompt — Electron's
  // main-process clipboard). If it holds a YouTube link, offer a one-click "add it" chip.
  // Read on tab-entry only (never polled); only acted on for a YouTube match; surfaced
  // once per distinct link (dismiss/add marks it seen) so re-entering doesn't re-nag.
  useEffect(() => {
    if (tab !== 'media' || ytModal) return;
    let cancelled = false;
    window.cue.youtube.readClipboard().then((text) => {
      if (cancelled) return;
      const link = (text || '').trim();
      if (looksLikeYouTube(link) && link !== clipboardSeenRef.current) setClipboardYt(link);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  function openYouTube(url = '') {
    setYtInitialUrl(url);
    setYtModal(true);
    if (clipboardYt) { clipboardSeenRef.current = clipboardYt; setClipboardYt(null); }
  }

  function dismissClipboardYt() {
    clipboardSeenRef.current = clipboardYt;
    setClipboardYt(null);
  }
  useEffect(() => { if (tab === 'presentations') loadPresentations(); }, [tab]);

  function loadPresentations() { window.cue.presentations.list().then(setPresentations); }

  // Re-attach on tab change: the songs subtree (and containerRef's node) unmounts
  // when another tab is active, so an observer bound only on mount would keep
  // watching a detached node and leave listHeight stale (the song list then stops
  // filling the tab). Re-running when `tab` flips to 'songs' binds the live node.
  useEffect(() => {
    if (tab !== 'songs' || !containerRef.current) return;
    const obs = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h) setListHeight(Math.max(h, 60));
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, [tab]);

  const typed = useRef('');
  typed.current = searchQuery;
  function loadSongs() { (typed.current.trim() ? window.cue.songs.search(typed.current) : window.cue.songs.listAll()).then(setSongs); }
  function loadMedia() {
    window.cue.media.list(activeFolderId ?? undefined).then(setMediaAssets);
    window.cue.media.folders.tree().then(setFolderTree);
  }

  const handleSearch = useCallback((q) => {
    clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => {
      if (!q.trim()) window.cue.songs.listAll().then(setSongs);
      else window.cue.songs.search(q).then(setSongs);
    }, 150);
  }, []);

  useEffect(() => { handleSearch(searchQuery); }, [searchQuery, handleSearch]);

  // Reset highlight whenever the query or active tab changes.
  useEffect(() => { setHighlightIdx(-1); jump.current = false; if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [searchQuery, tab]);

  // Online results go on under the library's: by themselves when the library found few, or when asked.
  const [online, searchOnline] = useOnlineSongs(searchQuery, tab === 'songs' && !folded && selectedTagIds.length === 0, songs.length >= 10);

  // Clamp highlight after a debounce refresh shrinks the list.
  useEffect(() => {
    setHighlightIdx((i) => (i <= 0 ? i : Math.min(i, songs.length + online.songs.length - 1)));
  }, [songs, online.songs]);

  const filteredSongs = selectedTagIds.length === 0
    ? songs
    : songs.filter((s) => selectedTagIds.every((tid) => (s.tags || []).some((t) => t.id === tid)));

  // GHS folder is the auto-created "GHS" tag. When it's the sole active filter we
  // show a number-only quick search and order the list by hymn number — typing a
  // number surfaces that hymn deterministically (not at the mercy of FTS ranking).
  const ghsTag = tags.find((t) => t.name === 'GHS');
  const isGhsView = !!ghsTag && selectedTagIds.length === 1 && selectedTagIds[0] === ghsTag.id;
  const ghsNumber = (title) => { const m = /^GHS\s+(\d+)/i.exec(title || ''); return m ? parseInt(m[1], 10) : null; };

  const displaySongs = isGhsView
    ? filteredSongs
        .map((s) => ({ s, n: ghsNumber(s.title) }))
        .sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity) || a.s.title.localeCompare(b.s.title))
        .filter(({ n }) => !ghsQuery || (n != null && String(n).startsWith(ghsQuery)))
        .map(({ s }) => s)
    : filteredSongs;

  const [openOnline, setOpenOnline] = useState(null);
  // Keep the highlighted row clear of the "Online" bar, which sits over the foot of the list, or over its top further down.
  useEffect(() => {
    const box = scrollRef.current, lib = displaySongs.length, below = highlightIdx - lib, bar = online.phase === 'idle' ? 0 : BAR;
    if (!box || highlightIdx < 0) return;
    const top = highlightIdx * ROW + (below >= 0 ? BAR + (lib ? 0 : ROW) : 0);
    box.scrollTop = Math.min(top - (below >= 0 ? BAR : 0), Math.max(box.scrollTop, top + ROW + (below >= 0 ? 0 : bar) - box.clientHeight));
  }, [highlightIdx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (jump.current && online.songs.length) { jump.current = false; scrollRef.current.scrollTop = displaySongs.length * ROW; }
  }, [online.songs]); // eslint-disable-line react-hooks/exhaustive-deps
  const [savedOnline, setSavedOnline] = useState(() => new Map()); // online id -> library id
  const saving = useRef(new Map());
  const [copying, copyFrom, cancelCopy] = useCopiedLyrics((text, { site, title }) => setScrapeModal({ text, title, site }));
  useEffect(() => { cancelCopy(); }, [searchQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  // Save a song found online, once: pressing twice, or saving and then adding, uses the same one.
  function saveOnline(song) {
    if (saving.current.has(song.id)) return saving.current.get(song.id);
    const work = (async () => {
      const had = savedOnline.get(song.id);
      if (had && await window.cue.songs.get(had)) return had;
      const r = await window.cue.songs.scrapeFetch(song);
      if (!r.ok) throw new Error(r.error);
      const id = await window.cue.songs.create({ title: r.title, author: r.author, copyright: r.copyright, sections: r.sections, arrangement: r.arrangement });
      setSavedOnline((m) => new Map(m).set(song.id, id));
      loadSongs();
      return id;
    })().catch((e) => { toast.error(orFull(e, `Couldn’t save “${song.title}”: ${cleanErrorMessage(e)}`)); return null; })
      .finally(() => saving.current.delete(song.id));
    saving.current.set(song.id, work);
    return work;
  }
  async function addOnline(song) {
    const id = await saveOnline(song);
    if (id) onAddToRundown(id);
  }

  // Swapping in/out of GHS view: clear the other view's query so a stale search
  // doesn't constrain the list (clearing searchQuery re-runs listAll via its effect).
  useEffect(() => {
    if (isGhsView) { if (searchQuery) setSearchQuery(''); }
    else if (ghsQuery) { setGhsQuery(''); }
  }, [isGhsView]); // eslint-disable-line react-hooks/exhaustive-deps

  // Click switches to a single tag; Shift-click adds/removes (multi-select).
  // Clicking the only active tag again clears the filter.
  function selectTag(id, additive) {
    setSelectedTagIds((prev) => {
      if (additive) return prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id];
      return prev.length === 1 && prev[0] === id ? [] : [id];
    });
  }

  // Jump straight to a hymn from the GHS number field (Enter) — preview the exact
  // number if present, else the first prefix match.
  function handleGhsEnter() {
    const exact = displaySongs.find((s) => String(ghsNumber(s.title)) === ghsQuery);
    const target = exact || displaySongs[0];
    if (target) setPreviewSong(target);
  }

  async function handleDeleteSong(song) {
    const full = await window.cue.songs.get(song.id);
    const result = await window.cue.songs.delete(song.id);
    if (result.hasReferences) {
      toast.error(`"${song.title}" is in ${result.count} rundown${result.count !== 1 ? 's' : ''}. Remove it from those rundowns before deleting.`);
      return;
    }
    loadSongs();
    toast.show({
      message: `"${song.title}" deleted`,
      kind: 'info',
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: async () => {
          // Lossless restore: sections keep their per-run styling, plus tags,
          // the song's own default background, and the lock flag.
          const newId = await window.cue.songs.create({
            title: full.title,
            author: full.author,
            copyright: full.copyright,
            sections: (full.sections || []).map((s) => ({ type: s.type, content: s.content, style_json: s.style_json })),
            tagIds: (full.tags || []).map((t) => t.id),
          });
          if (full.default_background_id) await window.cue.songs.setBackground(newId, full.default_background_id);
          if (full.background_locked) await window.cue.songs.setLock(newId, true);
          loadSongs();
        },
      },
    });
  }

  async function handleDuplicateSong(song) {
    const full = await window.cue.songs.get(song.id);
    await window.cue.songs.create({ title: full.title + ' (copy)', author: full.author, copyright: full.copyright, sections: full.sections.map((s) => ({ type: s.type, content: s.content })) });
    loadSongs();
    toast.success(`Duplicate of "${song.title}" created`);
  }

  async function handleImportSongs() {
    const result = await window.cue.dialog.openFile({
      filters: [
        { name: 'Song files', extensions: ['db', 'xml', 'usr', 'pro5', 'pro6', 'pptx', 'ppsx', 'docx', 'rtf', 'txt', 'text', 'chordpro', 'cho', 'crd', 'chopro', 'cpm', 'pro', 'onsong'] },
        { name: 'EasyWorship (Songs.db)', extensions: ['db'] },
        { name: 'PowerPoint / Word', extensions: ['pptx', 'ppsx', 'docx', 'rtf'] },
        { name: 'All Files', extensions: ['*'] }, // OpenSong files have no extension
      ],
      properties: ['openFile', 'multiSelections'],
    });
    if (result.canceled || !result.filePaths.length) return;
    setParsingSongs(true);
    try {
      const preview = await window.cue.songs.importParse(result.filePaths);
      setImportPreview(preview);
    } finally {
      setParsingSongs(false);
    }
  }

  async function handleImportGhs() {
    setParsingSongs(true);
    try {
      const preview = await window.cue.songs.importGhs();
      setImportPreview(preview);
    } catch (e) {
      toast.error('Could not load the GHS hymnal: ' + e.message);
    } finally {
      setParsingSongs(false);
    }
  }

  function handleImportedSongs({ count, replaced = [] }) {
    setImportPreview(null);
    loadSongs();
    const n = replaced.length, done = [count && `${count} song${count === 1 ? '' : 's'} added`, n && `${n} replaced`].filter(Boolean).join(', ');
    toast.show({ message: done, kind: 'success', duration: n ? 10000 : 4000, ...(n ? { action: { label: 'Undo the replaced', onClick: async () => {
      for (const { id, ...before } of replaced) await window.cue.songs.update(id, before);
      loadSongs(); onSongSave?.();
    } } } : {}) });
    window.cue.tags.list().then(setTags); // surface the GHS folder if it was just created
    onSongSave?.();
  }

  async function handleImportMedia() {
    const result = await window.cue.dialog.openFile({ filters: [{ name: 'Media', extensions: ['png','jpg','jpeg','gif','webp','bmp','svg','mp4','webm','mov','avi','mkv','mp3','wav','aac','flac','m4a'] }], properties: ['openFile', 'multiSelections'] });
    if (result.canceled || !result.filePaths.length) return;
    setImporting(true);
    try { await window.cue.media.import(result.filePaths); loadMedia(); } finally { setImporting(false); }
  }

  // Deleting a media file is permanent (file + thumbnail go with it), so ask first
  // and say plainly where it's in use. If the usage lookup fails we still ask.
  async function handleDeleteMedia(asset) {
    let usage = null;
    try { usage = await window.cue.media.usage([asset.id]); } catch { /* ask without a summary */ }
    setMediaDeleteAsk({ asset, usage });
  }

  async function confirmDeleteMedia() {
    const ask = mediaDeleteAsk;
    setMediaDeleteAsk(null);
    if (!ask) return;
    try {
      await window.cue.media.delete(ask.asset.id);
    } catch (e) {
      toast.error(`Couldn’t delete "${ask.asset.filename}": ${cleanErrorMessage(e)}`);
      return;
    }
    loadMedia();
    toast.show({ message: `"${ask.asset.filename}" deleted`, kind: 'info', duration: 4000 });
  }

  async function handleDeletePresentation(pres) {
    const full = await window.cue.presentations.get(pres.id);
    await window.cue.presentations.delete(pres.id);
    loadPresentations();
    toast.show({
      message: `"${pres.title}" deleted`,
      kind: 'info',
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: async () => {
          await window.cue.presentations.create({
            title: full.title,
            lt_mode: full.lt_mode,
            slides: (full.slides || []).map((s) => ({ label: s.label, background_id: s.background_id, elements: s.elements, lt_json: s.lt_json })),
          });
          loadPresentations();
        },
      },
    });
  }

  return (
    <div className="flex flex-col h-full bg-surface-container-low">
      {/* Panel header */}
      <div className="flex items-center pr-md h-12 bg-surface-container-high shrink-0">
        {/* Tabs — collapse into a "⋯" menu when the panel is too narrow for all
            six; the active tab is pinned so it's always visible. */}
        <ResponsiveToolbar
          className="h-full flex-1 min-w-0"
          gap={0}
          menuAlign="left"
          moreClassName="h-full px-md flex items-center gap-xs text-label-sm font-label-sm text-on-surface-variant hover:bg-surface-variant hover:text-on-surface cursor-pointer shrink-0"
          items={[
            { kind: 'button', id: 'songs', keepLabel: true, active: tab === 'songs', pinned: tab === 'songs', className: libTabCls(tab === 'songs'), onClick: () => setTab('songs'), label: `Songs${tab === 'songs' && displaySongs.length > 0 ? ` · ${displaySongs.length}` : ''}` },
            { kind: 'button', id: 'media', keepLabel: true, active: tab === 'media', pinned: tab === 'media', className: libTabCls(tab === 'media'), onClick: () => setTab('media'), label: `Media${tab === 'media' && mediaSubTab === 'files' && mediaAssets.length > 0 ? ` · ${mediaAssets.length}` : ''}` },
            { kind: 'button', id: 'scripture', keepLabel: true, active: tab === 'scripture', pinned: tab === 'scripture', className: libTabCls(tab === 'scripture'), onClick: () => setTab('scripture'), label: 'Scripture' },
            { kind: 'button', id: 'presentations', keepLabel: true, active: tab === 'presentations', pinned: tab === 'presentations', className: libTabCls(tab === 'presentations'), onClick: () => setTab('presentations'), label: `Presentations${tab === 'presentations' && presentations.length > 0 ? ` · ${presentations.length}` : ''}` },
            { kind: 'button', id: 'graphics', keepLabel: true, active: tab === 'graphics', pinned: tab === 'graphics', className: libTabCls(tab === 'graphics'), onClick: () => setTab('graphics'), label: 'Graphics' },
            { kind: 'button', id: 'scenes', keepLabel: true, active: tab === 'scenes', pinned: tab === 'scenes', className: libTabCls(tab === 'scenes'), onClick: () => setTab('scenes'), label: 'Scenes' },
            { kind: 'button', id: 'themes', keepLabel: true, active: tab === 'themes', pinned: tab === 'themes', className: libTabCls(tab === 'themes'), onClick: () => setTab('themes'), label: 'Themes' },
          ]}
        />

        <div className="ml-auto flex items-center gap-md shrink-0">
          {/* GHS number quick-search — shown when the GHS folder is the active filter */}
          {tab === 'songs' && isGhsView && (
            <div className="relative">
              <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-primary text-[16px]">tag</span>
              <input
                ref={ghsSearchRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="bg-surface-container-lowest border border-primary/40 rounded pl-xl pr-md py-1 text-label-sm font-label-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 w-40 text-on-surface"
                placeholder="GHS number…"
                value={ghsQuery}
                onChange={(e) => setGhsQuery(e.target.value.replace(/[^0-9]/g, ''))}
                onKeyDown={(e) => { if (e.key === 'Enter') handleGhsEnter(); }}
              />
            </div>
          )}
          {/* Search */}
          {tab === 'songs' && !isGhsView && (
            <div className="relative">
              <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant text-[16px]">
                search
              </span>
              <input
                ref={searchInputRef}
                className="bg-surface-container-lowest border border-outline-variant rounded pl-xl pr-md h-7 text-label-sm font-label-sm focus:outline-none w-56 text-on-surface"
                placeholder="Search songs…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightIdx((i) => Math.min(i + 1, displaySongs.length + online.songs.length - 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightIdx((i) => Math.max(i - 1, -1));
                  } else if (e.key === 'Enter') {
                    const idx = highlightIdx >= 0 ? highlightIdx : (searchQuery.trim() ? 0 : -1);
                    if (idx >= 0 && idx < displaySongs.length) {
                      onAddToRundown(displaySongs[idx].id);
                      searchInputRef.current?.select();
                    } else if (online.songs[idx - displaySongs.length]) setOpenOnline(online.songs[idx - displaySongs.length]); // not read by anyone here yet: open it first
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    if (searchQuery) {
                      setSearchQuery('');
                      setHighlightIdx(-1);
                    } else {
                      searchInputRef.current?.blur();
                    }
                  }
                }}
              />
            </div>
          )}

          {tab === 'songs' && (
            <div className="relative">
              <button
                ref={importBtnRef}
                onClick={() => setImportMenuOpen((o) => !o)}
                disabled={parsingSongs}
                title="Import songs"
                className="btn btn-sm btn-secondary"
              >
                <span className="material-symbols-outlined text-[14px]">file_upload</span>
                {parsingSongs ? 'Reading…' : 'Import'}
                <span className="material-symbols-outlined text-[14px]">expand_more</span>
              </button>
              <AnchoredMenu
                open={importMenuOpen}
                anchorRef={importBtnRef}
                onClose={() => setImportMenuOpen(false)}
                align="right"
                className="w-60 bg-surface-container-high border border-outline-variant/40 rounded-lg shadow-2xl ring-1 ring-white/5 py-xs"
              >
                    <button
                      onClick={() => { setImportMenuOpen(false); handleImportSongs(); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant mt-[1px]">description</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Import from File…</span>
                        <span className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case">EasyWorship, PowerPoint, Word, text</span>
                      </span>
                    </button>
                    <button
                      onClick={() => { setImportMenuOpen(false); handleImportGhs(); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary mt-[1px]">menu_book</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Import GHS Hymnal</span>
                        <span className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case">260 bundled Gospel Hymns &amp; Songs</span>
                      </span>
                    </button>
                    <div className="my-xs border-t border-outline-variant/20" />
                    <button
                      onClick={() => { setImportMenuOpen(false); setScrapeModal(true); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary mt-[1px]">travel_explore</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Find Song Online…</span>
                      </span>
                    </button>
                    <button
                      onClick={() => { setImportMenuOpen(false); setSongListModal(true); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant mt-[1px]">format_list_bulleted_add</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Paste song list…</span>
                      </span>
                    </button>
                    <button
                      onClick={() => { setImportMenuOpen(false); setCleanupModal(true); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-on-surface-variant mt-[1px]">cleaning_services</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Clean Up Singer Notes…</span>
                      </span>
                    </button>
                    <button
                      onClick={() => { setImportMenuOpen(false); setSheetImport(true); }}
                      className="w-full flex items-start gap-sm px-md py-sm text-left hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px] text-primary mt-[1px]">music_note</span>
                      <span className="flex flex-col">
                        <span className="text-body-md text-on-surface">Import Sheet Music…</span>
                      </span>
                    </button>
              </AnchoredMenu>
            </div>
          )}
          {tab === 'songs' && (
            <button
              onClick={() => setEditSong({})}
              className="btn btn-sm btn-primary"
            >
              <span className="material-symbols-outlined text-[14px]">add</span>
              New Song
            </button>
          )}
          {tab === 'media' && clipboardYt && (
            <div className="flex items-center gap-xs bg-primary/10 border border-primary/40 rounded pl-sm pr-xs py-[3px]">
              <button
                onClick={() => openYouTube(clipboardYt)}
                title={clipboardYt}
                className="flex items-center gap-xs text-label-sm font-label-sm text-primary hover:brightness-110 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[14px]">content_paste</span>
                Add YouTube link from clipboard
              </button>
              <button aria-label="Dismiss"
                onClick={dismissClipboardYt}
                title="Dismiss"
                className="flex items-center justify-center w-4 h-4 rounded text-primary/70 hover:text-primary hover:bg-primary/15 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[13px]">close</span>
              </button>
            </div>
          )}
          {tab === 'media' && (
            <button onClick={() => setMotion({})} title="Make a motion background" className="btn btn-sm btn-secondary">
              <span className="material-symbols-outlined text-[14px]">animation</span>
              Motion
            </button>
          )}
          {tab === 'media' && (
            <button
              onClick={() => openYouTube()}
              title="Add a YouTube video"
              className="btn btn-sm btn-secondary"
            >
              <span className="material-symbols-outlined text-[14px]">smart_display</span>
              YouTube
            </button>
          )}
          {tab === 'media' && (
            <button
              onClick={handleImportMedia}
              disabled={importing}
              className="btn btn-sm btn-primary"
            >
              <span className="material-symbols-outlined text-[14px]">upload</span>
              {importing ? 'Importing…' : 'Import'}
            </button>
          )}
          {tab === 'presentations' && (
            <>
              <button
                onClick={() => setSermonImport(true)}
                title="Turn a sermon document into a presentation"
                className="btn btn-sm btn-secondary"
              >
                <span className="material-symbols-outlined text-[14px]">menu_book</span>
                Sermon to Slides
              </button>
              <button
                onClick={() => setPptxImport(true)}
                title="Import a PowerPoint (.pptx) file"
                className="btn btn-sm btn-secondary"
              >
                <span className="material-symbols-outlined text-[14px]">upload_file</span>
                Import PowerPoint
              </button>
              <button
                onClick={() => setEditPresentation({})}
                className="btn btn-sm btn-primary"
              >
                <span className="material-symbols-outlined text-[14px]">add</span>
                New Presentation
              </button>
            </>
          )}
          {onFold && (
            <button data-fold onClick={() => onFold(!folded)} aria-expanded={!folded}
              title={folded ? 'Show the library' : 'Hide the library'} className="btn-icon">
              <span className="material-symbols-outlined text-[20px]">{folded ? 'expand_less' : 'expand_more'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Songs tab */}
      {tab === 'songs' && (
        <div className="flex flex-1 min-h-0">
          {/* Folder/tag tree */}
          <div className="w-56 border-r border-background overflow-y-auto shrink-0 flex-shrink-0">
            <ul className="text-label-sm font-label-sm text-on-surface-variant flex flex-col gap-xs p-sm">
              <li
                className={`flex items-center gap-sm p-sm rounded cursor-pointer transition-colors ${
                  selectedTagIds.length === 0 ? 'text-on-surface bg-surface-variant' : 'hover:bg-surface-variant'
                }`}
                onClick={() => setSelectedTagIds([])}
              >
                <span className="material-symbols-outlined text-[16px]">folder_open</span>
                <span>All Songs</span>
              </li>
              {tags.map((tag) => {
                const active = selectedTagIds.includes(tag.id);
                return (
                  <li
                    key={tag.id}
                    className={`flex items-center gap-sm p-sm rounded cursor-pointer transition-colors ${
                      active ? 'text-on-surface' : 'hover:bg-surface-variant'
                    }`}
                    onClick={(e) => selectTag(tag.id, e.shiftKey)}
                    title="Click to filter · Shift-click to select multiple"
                    style={active ? { background: `${tag.colour || '#333539'}25` } : {}}
                  >
                    <span className="w-[8px] h-[8px] rounded-full shrink-0" style={{ background: tag.colour || '#8c909f' }} />
                    <span className="truncate flex-1">{tag.name}</span>
                    {tag.song_count != null && <span className="text-[11px] text-on-surface-variant/80 shrink-0 ml-auto">{tag.song_count}</span>}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Song list + inline preview strip */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0">
          <div ref={containerRef} className="flex-1 min-h-0 overflow-hidden">
            {displaySongs.length === 0 && online.phase === 'idle' ? (
              <div className="flex flex-col items-center justify-center h-full gap-xs text-on-surface-variant/80 px-lg text-center">
                <span className="material-symbols-outlined text-4xl">{searchQuery || ghsQuery ? 'search_off' : 'library_music'}</span>
                <span className="text-label-sm font-label-sm">
                  {searchQuery || ghsQuery ? 'No songs found' : 'No songs yet'}
                </span>
              </div>
            ) : (
              <UnderList.Provider value={<>
                {displaySongs.length === 0 && <p style={{ height: ROW }} className="flex items-center px-[12px] text-[12px] text-on-surface-variant">Not in your library</p>}
                <OnlineSongs at={online} onSearch={() => { jump.current = true; searchOnline(); }} openId={openOnline?.id} saved={savedOnline} onOpen={setOpenOnline} onAdd={addOnline}
                  waiting={copying} onCopyFrom={(site) => copyFrom(site, searchQuery.trim())} onCancelCopy={cancelCopy} litIdx={highlightIdx - displaySongs.length} />
              </>}>
              <List
                outerRef={scrollRef}
                outerElementType={ListWithMore}
                height={listHeight}
                itemCount={displaySongs.length}
                itemSize={ROW}
                itemData={{
                  songs: displaySongs,
                  selectedId: previewSong?.id,
                  highlightIdx,
                  onSelect: setPreviewSong,
                  onDoubleClick: (songId) => onAddToRundown(songId),
                  onContextMenu: (e, song) => { e.preventDefault(); setSongContextMenu({ x: e.clientX, y: e.clientY, song }); },
                }}
                itemKey={(index, data) => data.songs[index].id}
                width="100%"
              >
                {SongRow}
              </List>
              </UnderList.Provider>
            )}
          </div>
          {openOnline && (() => {
            const at = online.songs.findIndex((x) => x.id === openOnline.id);
            return (
              <SongPreview song={openOnline} onClose={() => setOpenOnline(null)} onAdd={addOnline}
                onSave={async (s) => { if (await saveOnline(s)) toast.success(`“${s.title}” saved to your library`); }}
                onEdit={(s) => setEditSong({ prefillTitle: s.title, prefillAuthor: s.author, prefillCopyright: s.copyright, prefillSections: s.sections, prefillArrangement: s.arrangement, onlineId: openOnline.id })}
                onPrev={at > 0 ? () => setOpenOnline(online.songs[at - 1]) : null}
                onNext={at >= 0 && at < online.songs.length - 1 ? () => setOpenOnline(online.songs[at + 1]) : null} />
            );
          })()}
          {previewSong && (() => {
            const at = displaySongs.findIndex((x) => x.id === previewSong.id);
            return (
              <SongPreview song={previewSong} onClose={() => setPreviewSong(null)} onEdit={setEditSong} onAdd={onAddToRundown}
                onPrev={at > 0 ? () => setPreviewSong(displaySongs[at - 1]) : null}
                onNext={at >= 0 && at < displaySongs.length - 1 ? () => setPreviewSong(displaySongs[at + 1]) : null} />
            );
          })()}
          </div>
        </div>
      )}

      {motion && (
        <MotionStudio asset={motion.id ? motion : null} onClose={() => setMotion(null)} onTheme={makeTheme}
          onSaved={(made, changed, toTheme) => {
            loadMedia(); if (changed) { onSongSave?.(); onBackgroundDefaultChanged?.(); onThemesChanged?.(); }
            if (!toTheme) toast.show({ message: `Saved “${made.filename}” to Media`, kind: 'success', duration: 8000, action: { label: 'Make a theme', onClick: () => makeTheme(made) } });
          }} />
      )}
      {newTheme && <ThemeEditor theme={newTheme} onChanged={onThemesChanged} onClose={() => { setNewTheme(null); loadMedia(); }} />}
      {/* Media tab */}
      {tab === 'media' && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Media sub-tabs: on-disk Files vs Live video (NDI) inputs */}
          <div className="flex items-center gap-xs px-md py-xs border-b border-outline-variant/20 shrink-0">
            <MediaSubTab active={mediaSubTab === 'files'} onClick={() => setMediaSubTab('files')} icon="perm_media">Files</MediaSubTab>
            <MediaSubTab active={mediaSubTab === 'live'} onClick={() => setMediaSubTab('live')} icon="videocam">Live Inputs</MediaSubTab>
          </div>

          {mediaSubTab === 'live' ? (
            <LiveInputsTab onAddLiveInput={onAddLiveInput} />
          ) : (
        <div className="flex flex-1 min-h-0">
          {/* Folder tree */}
          <div className="w-56 border-r border-background overflow-y-auto shrink-0 p-sm">
            <ul className="text-label-sm font-label-sm text-on-surface-variant flex flex-col gap-xs">
              <li
                className={`flex items-center gap-sm p-sm rounded cursor-pointer transition-colors ${
                  activeFolderId == null ? 'text-on-surface bg-surface-variant' : 'hover:bg-surface-variant'
                }`}
                onClick={() => setActiveFolderId(null)}
              >
                <span className="material-symbols-outlined text-[16px]">folder_open</span>
                <span>All Files</span>
              </li>
              {folderTree.map((folder) => (
                <FolderNode key={folder.id} folder={folder} activeFolderId={activeFolderId} onSelect={setActiveFolderId} depth={0} />
              ))}
            </ul>
          </div>
          <div className="flex flex-col flex-1 min-h-0 min-w-0">
            <div className="shrink-0 px-md pt-sm pb-xs border-b border-outline-variant/20">
              <div className="relative">
                <span className="material-symbols-outlined absolute left-sm top-1/2 -translate-y-1/2 text-on-surface-variant text-[15px]">search</span>
                <input
                  className="w-full bg-surface-container-lowest border border-outline-variant rounded pl-xl pr-md py-1 text-label-sm font-label-sm focus:outline-none text-on-surface"
                  placeholder="Search media…"
                  value={mediaSearch}
                  onChange={(e) => setMediaSearch(e.target.value)}
                />
              </div>
            </div>
            <MediaGrid onChangeMotion={setMotion} onMakeTheme={makeTheme}
              assets={mediaSearch.trim() ? mediaAssets.filter((a) => a.filename.toLowerCase().includes(mediaSearch.trim().toLowerCase())) : mediaAssets}
              onDelete={handleDeleteMedia}
              onAddToRundown={onAddMedia}
              onApplyBackground={onApplyMediaBackground}
              onSetPreviewBackground={onSetPreviewBackground}
              previewSongLabel={previewSongLabel}
            />
          </div>
        </div>
          )}
        </div>
      )}

      {/* Scripture tab */}
      {tab === 'scripture' && (
        <ScripturePanel
          onAdd={onAddScripture}
          onGoLive={onScriptureLive}
          onPreview={onScripturePreview}
          onStyleSaved={onScriptureStyleSaved}
          detectArmed={detectArmed}
          detectActive={detectActive}
          detectDownloadPct={detectDownloadPct}
          onToggleDetect={onToggleDetect}
        />
      )}

      {/* Presentations tab */}
      {tab === 'presentations' && (
        <div className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto p-md">
            {presentations.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full gap-sm text-on-surface-variant/80">
                <span className="material-symbols-outlined text-4xl">slideshow</span>
                <span className="text-label-sm font-label-sm">No presentations yet</span>
              </div>
            ) : (
              <div className="grid gap-md" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
                {presentations.map((p) => (
                  <PresentationCard
                    key={p.id}
                    pres={p}
                    selected={openPres?.id === p.id}
                    onSelect={() => setOpenPres(p)}
                    onEdit={() => setEditPresentation({ id: p.id })}
                    onAddToRundown={() => onAddPresentation?.(p.id)}
                    onContextMenu={(e) => { e.preventDefault(); setPresContext({ x: e.clientX, y: e.clientY, pres: p }); }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'graphics' && <GraphicsPanel activeServiceId={activeServiceId} />}

      {tab === 'scenes' && <ScenesAndOutputsPanel onBackgroundDefaultChanged={onBackgroundDefaultChanged} />}

      {tab === 'presentations' && openPres && (
        <PresentationPreview pres={openPres} onClose={() => setOpenPres(null)} onEdit={() => setEditPresentation({ id: openPres.id })} onAdd={() => onAddPresentation?.(openPres.id)} />
      )}

      {tab === 'themes' && <ThemeBrowser activeServiceId={activeServiceId} onChanged={onThemesChanged} onApplyToItem={onApplyThemeToItem} />}

      {editPresentation !== null && (
        <PresentationEditor
          presentationId={editPresentation.id || null}
          onClose={() => setEditPresentation(null)}
          onSave={() => { setEditPresentation(null); loadPresentations(); }}
        />
      )}
      {pptxImport && (
        <PptxImportModal
          onClose={() => setPptxImport(false)}
          onDone={(id) => { setPptxImport(false); loadPresentations(); setEditPresentation({ id }); }}
        />
      )}
      {sermonImport && (
        <SermonImportModal
          onClose={() => setSermonImport(false)}
          onDone={(id) => { setSermonImport(false); loadPresentations(); setEditPresentation({ id }); }}
        />
      )}
      {mediaDeleteAsk && (
        <MediaDeleteConfirm
          asset={mediaDeleteAsk.asset}
          usage={mediaDeleteAsk.usage}
          onCancel={() => setMediaDeleteAsk(null)}
          onConfirm={confirmDeleteMedia}
        />
      )}
      {ytModal && (
        <AddYouTubeModal
          initialUrl={ytInitialUrl}
          onClose={() => { setYtModal(false); setYtInitialUrl(''); }}
          onConfirm={(url) => onAddYouTube?.(url)}
        />
      )}
      {presContext && (
        <ContextMenu
          x={presContext.x} y={presContext.y}
          onClose={() => setPresContext(null)}
          items={[
            { label: 'Add to Rundown', onClick: () => { onAddPresentation?.(presContext.pres.id); setPresContext(null); } },
            { label: 'Edit', onClick: () => { setEditPresentation({ id: presContext.pres.id }); setPresContext(null); } },
            { separator: true },
            { label: 'Delete', danger: true, onClick: () => { handleDeletePresentation(presContext.pres); setPresContext(null); } },
          ]}
        />
      )}

      {sheetImport && (
        <SheetMusicImportModal
          onClose={() => setSheetImport(false)}
          onDone={(r) => {
            setSheetImport(false);
            setEditSong({ prefillTitle: r.title, prefillAuthor: r.author, prefillCopyright: r.copyright, prefillSections: r.sections });
          }} />
      )}

      {editSong !== null && (
        <SongEditor song={editSong.id ? editSong : ((editSong.prefillSections?.length || editSong.prefillTitle) ? editSong : null)}
          onClose={() => setEditSong(null)}
          onSave={(id) => { if (editSong.onlineId) setSavedOnline((m) => new Map(m).set(editSong.onlineId, id)); setEditSong(null); loadSongs(); window.cue.tags.list().then(setTags); onSongSave?.(); }} />
      )}
      {importPreview && (
        <SongImportModal
          preview={importPreview}
          onCancel={() => setImportPreview(null)}
          onImported={handleImportedSongs} />
      )}
      {cleanupModal && (
        <SingerNotesCleanupModal
          onClose={() => setCleanupModal(false)}
          onDone={(n) => { setCleanupModal(false); loadSongs(); onSongSave?.(); toast.success(`Cleaned ${n} song${n === 1 ? '' : 's'}`); }} />
      )}
      {songListModal && (
        <SongListImportModal
          onCancel={() => { setSongListModal(false); loadSongs(); }}
          onAddManyToRundown={onAddManyToRundown} />
      )}
      {scrapeModal && (
        <SongScrapeModal
          copied={scrapeModal === true ? null : scrapeModal}
          onClose={() => setScrapeModal(false)}
          onSaved={() => { setScrapeModal(false); loadSongs(); window.cue.tags.list().then(setTags); onSongSave?.(); }} />
      )}
      {songContextMenu && (
        <ContextMenu
          x={songContextMenu.x} y={songContextMenu.y}
          onClose={() => setSongContextMenu(null)}
          items={[
            { label: 'Add to Rundown', onClick: () => { onAddToRundown(songContextMenu.song.id); setSongContextMenu(null); } },
            { label: 'Preview', onClick: () => { setPreviewSong(songContextMenu.song); setSongContextMenu(null); } },
            { label: 'Edit', onClick: async () => { const full = await window.cue.songs.get(songContextMenu.song.id); setEditSong(full); setSongContextMenu(null); } },
            { label: 'Duplicate', onClick: () => { handleDuplicateSong(songContextMenu.song); setSongContextMenu(null); } },
            { separator: true },
            { label: 'Delete', danger: true, onClick: () => { handleDeleteSong(songContextMenu.song); setSongContextMenu(null); } },
          ]}
        />
      )}
    </div>
  );
}

// Click selects, double-click adds to the rundown, Edit is an explicit button (audit E3
// + L1). A click used to open the full-screen editor mid-service.
function PresentationCard({ pres, selected, onSelect, onEdit, onAddToRundown, onContextMenu }) {
  const click = useClickOrDouble(onSelect, onAddToRundown);
  return (
    <div
      data-pres-id={pres.id}
      onClick={click}
      onContextMenu={onContextMenu}
      title={LIBRARY_HINT.presentations}
      aria-selected={!!selected}
      className={`group relative text-left rounded-lg border bg-surface-container overflow-hidden transition-all cursor-pointer ${
        selected ? 'border-primary ring-1 ring-primary/40' : 'border-outline-variant/30 hover:border-primary/50'
      }`}
    >
      {pres.first_slide_elements?.length ? (
        <StaticSlide elements={pres.first_slide_elements} backgroundPath={pres.first_slide_bg_path} />
      ) : (
        <div className="relative bg-black flex items-center justify-center" style={{ aspectRatio: '16 / 9' }}>
          <span className="material-symbols-outlined text-on-surface-variant/80 text-4xl group-hover:text-primary transition-colors">slideshow</span>
        </div>
      )}
      <div className="px-sm py-xs flex items-center gap-xs">
        <div className="flex-1 min-w-0">
          <p className="text-body-md text-on-surface truncate">{pres.title}</p>
          <p className="text-label-sm font-label-sm text-on-surface-variant">{pres.slide_count} slide{pres.slide_count === 1 ? '' : 's'}</p>
        </div>
        <button
          className={`btn btn-xs btn-secondary shrink-0 ${selected ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'}`}
          onClick={(e) => { e.stopPropagation(); onEdit?.(); }}
          onDoubleClick={(e) => e.stopPropagation()}
          title="Edit the slides"
        >Edit</button>
      </div>
    </div>
  );
}

const libTabCls = (active) => `tab tab-lib px-lg ${active ? 'tab-on' : ''}`;

// Pill sub-tab inside the Media panel (Files vs Live Inputs).
function MediaSubTab({ active, onClick, icon, children }) {
  return (
    <button
      onClick={onClick}
      className={`btn btn-sm btn-toggle ${active ? 'is-on' : ''}`}
    >
      <span className="material-symbols-outlined text-[15px]">{icon}</span>
      {children}
    </button>
  );
}

function FolderNode({ folder, activeFolderId, onSelect, depth }) {
  const isActive = activeFolderId === folder.id;
  return (
    <>
      <li
        className={`flex items-center gap-sm p-sm rounded cursor-pointer transition-colors ${
          isActive ? 'text-on-surface bg-surface-variant' : 'hover:bg-surface-variant'
        }`}
        style={{ paddingLeft: `${8 + depth * 12}px` }}
        onClick={() => onSelect(folder.id)}
      >
        <span className="material-symbols-outlined text-[16px]">folder</span>
        <span className="truncate">{folder.name}</span>
      </li>
      {folder.children?.map((child) => (
        <FolderNode key={child.id} folder={child} activeFolderId={activeFolderId} onSelect={onSelect} depth={depth + 1} />
      ))}
    </>
  );
}
