import { cleanErrorMessage, orFull } from '../utils/errorMessage';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useModalGuard } from '../utils/modalGuard';
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
} from '@dnd-kit/core';
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import ContextMenu from '../components/ContextMenu';
import { useToast } from '../components/Toast';
import MediaPickerModal from '../components/MediaPickerModal';
import { SongPreview } from '../components/LibraryPreview';
import SongEditor from '../components/SongEditor';
import RundownThemeWindow, { RundownThemeButton } from '../components/RundownTheme';

import PresentationEditor from '../components/PresentationEditor';
import MediaThumb from '../components/MediaThumb';
import { formatElapsed } from '../../shared/operator-status';
import { rundownOptionLabel, todayIso } from '../utils/rundownLabel';
import { hasOwnLook, songHasBakedStyle } from '../utils/itemSettings';

// A section header (v37, audit W2): a slim divider row ("Worship", "Word"). It never
// airs and has no preview; Space and the arrows step over it. Double-click (or the
// context menu's Rename) edits the label inline: Enter saves, Esc cancels.
function HeaderRow({ item, tabStop, isSelected, editing, onStartEdit, onRename, onCancelEdit, onClick, onContextMenu }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const [draft, setDraft] = useState(item.content || '');
  useEffect(() => { if (editing) setDraft(item.content || ''); }, [editing, item.content]);
  const commit = () => { const t = draft.trim(); if (t && t !== item.content) onRename(t); else onCancelEdit(); };
  return (
    <div
      ref={setNodeRef}
      data-item-id={item.id}
      data-header="true"
      role="option"
      aria-selected={isSelected}
      tabIndex={tabStop ? 0 : -1}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.3 : 1 }}
      onClick={onClick}
      onDoubleClick={(e) => { e.stopPropagation(); onStartEdit(); }}
      onContextMenu={onContextMenu}
      className={`flex items-center gap-sm h-8 px-sm mt-xs cursor-pointer border-b border-outline-variant/40 group ${isSelected ? 'ring-1 ring-inset ring-primary/70 bg-primary/5' : 'hover:bg-surface-variant/50'}`}
      title="Double-click to rename"
    >
      <button
        className="drag-handle shrink-0 flex items-center justify-center opacity-0 group-hover:opacity-100"
        style={{ width: 24, margin: '0 -5px', color: '#8f9298' }}
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
        title="Drag to reorder"
        {...attributes}
        {...listeners}
        tabIndex={-1}
      >
        <svg width="6" height="10" viewBox="0 0 6 10" fill="currentColor">
          <circle cx="1.5" cy="1.5" r="1"/><circle cx="4.5" cy="1.5" r="1"/>
          <circle cx="1.5" cy="5" r="1"/><circle cx="4.5" cy="5" r="1"/>
          <circle cx="1.5" cy="8.5" r="1"/><circle cx="4.5" cy="8.5" r="1"/>
        </svg>
      </button>
      <span className="material-symbols-outlined text-[15px] text-on-surface-variant/80 shrink-0">segment</span>
      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); commit(); }
            else if (e.key === 'Escape') { e.preventDefault(); onCancelEdit(); }
          }}
          onBlur={commit}
          aria-label="Section name"
          className="flex-1 min-w-0 h-6 px-xs bg-surface-container-lowest border border-primary/60 rounded text-label-sm text-on-surface outline-none"
        />
      ) : (
        <span className="flex-1 min-w-0 truncate text-label-sm font-semibold tracking-wide text-on-surface-variant">{item.content || 'Section'}</span>
      )}
    </div>
  );
}

function SortableItem({ item, index, tabStop, bgPath, look, isPreview, isLive, isSelected, liveSlideIdx, liveSlideCount, autoAdvanceStartAt, onClick, onDoubleClick, onContextMenu, onSetItemBackground }) {
  const [isDragOver, setIsDragOver] = useState(false);
  const canDropBg = item.item_type === 'song' || item.item_type === 'scripture';
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  const dndStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.3 : 1,
  };

  const label = item.item_type === 'song'
    ? item.song?.title || 'Unknown Song'
    : item.item_type === 'media'
    ? item.asset?.filename || 'Missing file'
    : item.item_type === 'scripture'
    ? item.scripture?.reference || item.title || 'Scripture'
    : item.item_type === 'presentation'
    ? item.presentation?.title || 'Presentation'
    : item.item_type === 'youtube'
    ? item.youtube?.title || 'YouTube video'
    : item.item_type === 'live-input'
    ? item.liveInput?.name || item.liveInput?.sourceName || 'Live Video'
    : (item.content?.split('\n')[0]?.trim()) || 'Slide';

  // Clip length on media / YouTube rows (audit H3): media_assets.duration_ms, or the
  // YouTube resolver's durationMs once known. Images have none, so nothing shows.
  const durMs = item.item_type === 'media' ? item.asset?.duration_ms
    : item.item_type === 'youtube' ? item.youtube?.durationMs : null;
  const durText = durMs > 0 ? ` · ${formatElapsed(durMs)}` : '';

  const sublabel = item.item_type === 'song'
    ? `Song${item.song?.author ? ' · ' + item.song.author : ''}`
    : item.item_type === 'media' ? `Media${durText}`
    : item.item_type === 'scripture'
    ? `Scripture${item.scripture?.versionAbbrev ? ' · ' + item.scripture.versionAbbrev : ''}`
    : item.item_type === 'presentation'
    ? `Presentation · ${item.slides?.length || 0} slide${item.slides?.length === 1 ? '' : 's'}`
    : item.item_type === 'youtube' ? `YouTube${durText}`
    : item.item_type === 'live-input' ? 'Live Input · NDI'
    : 'Quick text';

  // Live countdown for the auto-advance badge — ticks every second while live.
  const [, forceAdvTick] = useState(0);
  useEffect(() => {
    if (!isLive || !autoAdvanceStartAt || !item.advance_seconds) return;
    const id = setInterval(() => forceAdvTick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [isLive, autoAdvanceStartAt, item.advance_seconds]);
  const advanceRemaining = (isLive && autoAdvanceStartAt && item.advance_seconds > 0)
    ? Math.max(0, Math.ceil(item.advance_seconds - (Date.now() - autoAdvanceStartAt) / 1000))
    : null;

  const typeIcon = item.item_type === 'song' ? 'music_note'
    : item.item_type === 'media' ? 'play_circle'
    : item.item_type === 'scripture' ? 'menu_book'
    : item.item_type === 'presentation' ? 'slideshow'
    : item.item_type === 'youtube' ? 'smart_display'
    : item.item_type === 'live-input' ? 'videocam'
    : 'article';

  // Ephemeral YouTube download state, shown as a compact badge so the operator
  // knows when a cue is safe to take live (GO is soft-blocked until 'ready').
  const yt = item.item_type === 'youtube' ? item.youtube : null;
  const ytBadge = !yt ? null
    : yt.status === 'ready'       ? { text: 'READY',     cls: 'bg-tertiary/15 text-tertiary border border-tertiary/30' }
    : yt.status === 'setup'       ? { text: 'SETUP',     cls: 'bg-primary-container/20 text-primary border border-primary/30' }
    : yt.status === 'downloading' ? { text: `${Math.round(yt.percent || 0)}%`, cls: 'bg-primary-container/20 text-primary border border-primary/30' }
    : yt.status === 'processing'  ? { text: 'PROC',      cls: 'bg-primary-container/20 text-primary border border-primary/30' }
    : yt.status === 'resolving'   ? { text: 'RESOLVING', cls: 'bg-surface-variant text-on-surface-variant' }
    : yt.status === 'error'       ? { text: 'ERROR',     cls: 'bg-error/15 text-error border border-error/30' }
    : { text: 'QUEUED', cls: 'bg-surface-variant text-on-surface-variant' };

  return (
    <div
      ref={setNodeRef}
      data-item-id={item.id}
      role="option"
      aria-selected={isPreview || isSelected}
      aria-current={isLive ? 'true' : undefined}
      tabIndex={tabStop ? 0 : -1}
      style={{ ...dndStyle, minHeight: 44 }}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onDragOver={(e) => {
        if (!canDropBg || !e.dataTransfer.types.includes('cue/assetid')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragOver(true);
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setIsDragOver(false); }}
      onDrop={(e) => {
        setIsDragOver(false);
        if (!canDropBg) return;
        const assetId = Number(e.dataTransfer.getData('cue/assetid'));
        if (assetId) { e.preventDefault(); onSetItemBackground?.(item.id, assetId); }
      }}
      className={`flex items-center gap-sm px-sm cursor-pointer border-b border-background group ${
        isLive ? 'tally-live' : isPreview ? 'tally-preview' : 'tally-idle hover:bg-surface-container-high'
      } ${isSelected ? 'ring-1 ring-inset ring-primary/70 bg-primary/5' : ''} ${isDragOver ? 'ring-2 ring-inset ring-primary bg-primary/10' : ''}`}
    >
      {/* Drag handle */}
      <button
        className="drag-handle shrink-0 flex items-center justify-center opacity-0 group-hover:opacity-100"
        style={{ width: 24, margin: '0 -5px', color: '#8f9298' }}
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
        title="Drag to reorder"
        {...attributes}
        {...listeners}
        tabIndex={-1}
      >
        <svg width="6" height="10" viewBox="0 0 6 10" fill="currentColor">
          <circle cx="1.5" cy="1.5" r="1"/><circle cx="4.5" cy="1.5" r="1"/>
          <circle cx="1.5" cy="5" r="1"/><circle cx="4.5" cy="5" r="1"/>
          <circle cx="1.5" cy="8.5" r="1"/><circle cx="4.5" cy="8.5" r="1"/>
        </svg>
      </button>

      {/* Icon, or the background: of a media item, or of one that doesn't look like the rest of the rundown */}
      {(() => {
        const thumbPath = (item.item_type === 'media' || item.item_type === 'youtube' ? bgPath ?? item.asset?.path : look?.path) ?? null;
        return (
          <div className={`w-12 h-8 rounded-md overflow-hidden shrink-0 relative flex items-center justify-center ${isLive || isPreview ? 'bg-black/35' : 'bg-surface-container-highest'}`} style={look?.css ? { background: look.css } : undefined}>
            {thumbPath && (
              <MediaThumb path={thumbPath} className="absolute inset-0 w-full h-full object-cover" />
            )}
            <span
              className={`relative material-symbols-outlined text-[18px] ${thumbPath ? 'opacity-0' : ''} ${
                isLive || isPreview ? 'text-white' : 'text-on-surface-variant'
              }`}
            >
              {typeIcon}
            </span>
          </div>
        );
      })()}

      {/* Text */}
      <div className="flex-1 min-w-0">
        <p className={`text-label-sm font-semibold truncate ${isLive || isPreview ? 'text-white' : 'text-on-surface'}`}>
          {label}
        </p>
        <div className="flex items-center gap-sm min-w-0 mt-0.5">
          <p className={`text-[12px] leading-[16px] truncate ${look ? `min-w-0 ${isLive || isPreview ? 'text-white' : 'text-primary'}` : 'text-on-surface-variant shrink-0'}`} title={look ? `${look.name}, only on this item` : undefined}>{look ? look.name : sublabel}</p>
          {(item.song?.tags || []).length > 0 && (
            <div className="flex items-center gap-sm min-w-0 overflow-hidden">
              {item.song.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag.id}
                  className="flex items-center gap-[5px] text-[12px] leading-[16px] text-on-surface-variant whitespace-nowrap"
                  title={tag.name}
                >
                  <span aria-hidden="true" className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: tag.colour || '#8f9298' }} />
                  {tag.name}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* State badges */}
      <div className="flex items-center gap-xs shrink-0 pr-xs">
        {isLive && (
          <span className="state-plate state-live">
            Live
          </span>
        )}
        {isPreview && !isLive && (
          <span className="state-plate state-preview">
            Preview
          </span>
        )}
        {ytBadge && (
          <span
            title={yt.status === 'error' ? (yt.error || 'Download failed') : undefined}
            className={`font-label-sm text-[11px] font-bold px-xs py-[2px] rounded ${ytBadge.cls}`}
          >
            {ytBadge.text}
          </span>
        )}
        {(item.item_type === 'media' || item.item_type === 'youtube') && !!item.media_loop && (
          <span className="font-label-sm text-[11px] bg-primary-container/20 text-primary border border-primary/30 px-xs py-[2px] rounded">
            LOOP
          </span>
        )}
        {isLive && liveSlideCount > 1 && (
          <span className="font-label-sm text-[12px] text-white/80 tabular-nums">
            {liveSlideIdx + 1}/{liveSlideCount}
          </span>
        )}
        {item.advance_seconds > 0 && (
          <span
            className={`flex items-center gap-[2px] font-label-sm text-[11px] px-xs py-[2px] rounded tabular-nums ${
              advanceRemaining != null
                ? 'bg-tertiary/15 text-tertiary border border-tertiary/30'
                : 'bg-surface-variant text-on-surface-variant'
            }`}
            title={item.advance_loop === 'item' ? 'Auto-advance · loops this item' : 'Auto-advance · continues rundown'}
          >
            <span className="material-symbols-outlined text-[12px] leading-none">
              {item.advance_loop === 'item' ? 'repeat_one' : 'timer'}
            </span>
            {advanceRemaining != null ? `${advanceRemaining}s` : `${item.advance_seconds}s`}
          </span>
        )}
      </div>
    </div>
  );
}

// Set / clear an item's auto-advance interval. Presets cover the common pre-roll
// rotations; the field accepts any whole-second value. "Off" clears it (manual).
const ADVANCE_PRESETS = [5, 10, 15, 20, 30, 45, 60];

const LOOP_MODES = [
  { id: 'rundown', label: 'Continue rundown' },
  { id: 'item',    label: 'Loop this item' },
];

export function AutoAdvanceModal({ item, onApply, onClose }) {
  useModalGuard();
  const [secs, setSecs] = useState(item.advance_seconds > 0 ? String(item.advance_seconds) : '');
  const [loop, setLoop] = useState(item.advance_loop === 'item' ? 'item' : 'rundown');
  // Default on (matches the column default) so a brand-new auto-advance wraps.
  const [wrap, setWrap] = useState(item.advance_wrap !== 0);

  function apply(value) {
    const n = Math.round(Number(value));
    onApply(Number.isFinite(n) && n > 0 ? n : null, loop, wrap);
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/60"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-[340px] bg-surface-container-high border border-outline-variant/40 rounded-xl shadow-2xl ring-1 ring-white/5 p-lg">
        <h3 className="text-label-sm font-label-sm text-on-surface-variant mb-1">Auto-Advance</h3>

        <div className="grid grid-cols-4 gap-xs mb-md">
          {ADVANCE_PRESETS.map((p) => (
            <button
              key={p}
              onClick={() => setSecs(String(p))}
              className={`btn btn-sm btn-toggle btn-toggle-outline ${Number(secs) === p ? 'is-on' : ''}`}
            >
              {p}s
            </button>
          ))}
          <button
            onClick={() => apply(null)}
            className="btn btn-sm btn-secondary"
          >
            Off
          </button>
        </div>

        {/* Loop mode — what happens when the timer reaches the item's last slide. */}
        <p className="text-[11px] font-label-sm text-on-surface-variant/80 mb-xs">At end of item</p>
        <div className="flex flex-col gap-xs mb-md">
          {LOOP_MODES.map((m) => (
            <button
              key={m.id}
              onClick={() => setLoop(m.id)}
              className={`text-left px-sm py-xs rounded border cursor-pointer transition-colors ${
                loop === m.id
                  ? 'border-primary/60 bg-primary-container/20'
                  : 'border-outline-variant/30 hover:bg-surface-variant'
              }`}
            >
              <span className={`block text-[12px] font-bold ${loop === m.id ? 'text-primary' : 'text-on-surface'}`}>{m.label}</span>
            </button>
          ))}
        </div>

        {/* Wrap toggle — only meaningful in 'rundown' mode (item-loop always cycles). */}
        {loop === 'rundown' && (
          <button
            onClick={() => setWrap((w) => !w)}
            className="flex items-center gap-sm w-full text-left mb-md px-xs py-xs rounded hover:bg-surface-variant cursor-pointer transition-colors"
          >
            <span
              className={`shrink-0 w-8 h-[18px] rounded-full relative transition-colors ${wrap ? 'bg-primary' : 'bg-outline-variant/40'}`}
            >
              <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all ${wrap ? 'left-[16px]' : 'left-[2px]'}`} />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold text-on-surface">Wrap at the end</span>
              <span className="block text-[11px] text-on-surface-variant/80 leading-snug">{wrap ? 'Back to the first item' : 'Stop after the last slide'}</span>
            </span>
          </button>
        )}

        <div className="flex items-center gap-sm">
          <input
            autoFocus
            type="number"
            min="1"
            value={secs}
            onChange={(e) => setSecs(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') apply(secs); if (e.key === 'Escape') onClose(); }}
            placeholder="Custom seconds…"
            className="flex-1 min-w-0 bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-xs text-[12px] font-mono text-on-surface outline-none focus:border-primary"
          />
          <button
            onClick={() => apply(secs)}
            className="btn btn-sm btn-primary shrink-0"
          >
            Set
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

export default function RundownPanel({
  services, activeServiceId, serviceData, previewItemId, liveItemId,
  selectedIds = new Set(),
  liveSlideIdx = 0, liveSlideCount = 0, autoAdvanceStartAt = null,
  onSelectService, onClickItem, onToggleSelect, onRangeSelect, onSetSelection, onClearSelection,
  onBulkDelete, onBulkSetBackground,
  onDoubleClickItem, onReorder, onRemoveItem, onDuplicate,
  onAddService, onRenameService, onDeleteService, onRefresh, onSongEdited, onSetItemBackground, resolveItemBg, itemLook,
  onOpenAdd, onAddHeader, onRenameItem, onDuplicateService, onEditQuickText,
}) {
  const toast = useToast();
  const [renamingHeaderId, setRenamingHeaderId] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [marquee, setMarquee] = useState(null);          // {x0,y0,x1,y1} viewport coords while dragging
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBgPicker, setBulkBgPicker] = useState(false);
  const listRef = useRef(null);
  const panelRef = useRef(null);
  const suppressClickRef = useRef(false); // set after a marquee so the trailing click doesn't reset selection
  const [showNewService, setShowNewService] = useState(false);
  const [newServiceTitle, setNewServiceTitle] = useState('');
  const [renamingService, setRenamingService] = useState(false);
  const [renameTitle, setRenameTitle] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [themeFor, setThemeFor] = useState(null); // 'rundown', or the id of the item whose theme is being chosen
  const themedItem = serviceData?.items?.find((i) => i.id === themeFor) || null;
  const closeTheme = useCallback(() => setThemeFor(null), []);
  // "Change theme…" in the song and scripture editors (LookBar.jsx).
  useEffect(() => {
    const open = (e) => setThemeFor(e.detail);
    window.addEventListener('cue:choose-theme', open);
    return () => window.removeEventListener('cue:choose-theme', open);
  }, []);
  const [advanceForItem, setAdvanceForItem] = useState(null);
  const [previewSong, setPreviewSong] = useState(null);
  const [editSong, setEditSong] = useState(null);
  const [songItemId, setSongItemId] = useState(null); // the item the previewed or edited song was opened from
  const [editPresentation, setEditPresentation] = useState(null);
  // When the selection clears (e.g. after a bulk delete), drop the inline confirm.
  useEffect(() => { if (selectedIds.size < 2) setConfirmBulkDelete(false); }, [selectedIds]);

  // ContextMenu key opens the context menu for the current preview item without a mouse.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'ContextMenu' || !previewItemId) return;
      const el = listRef.current?.querySelector(`[data-item-id="${previewItemId}"]`);
      if (!el) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const it = (serviceData?.items || []).find((i) => i.id === previewItemId);
      if (it) setContextMenu({ x: r.left + 40, y: r.bottom, item: it });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [previewItemId, serviceData]);

  // Click outside the rundown panel deselects. Disabled while the bulk background
  // picker is open (it's a portal'd modal that operates ON the selection, so clicking
  // it must not wipe what it's about to apply to). Row/marquee/bar clicks are inside
  // the panel and so never trigger it.
  useEffect(() => {
    if (selectedIds.size === 0 || bulkBgPicker) return;
    const onDown = (e) => {
      if (panelRef.current && !panelRef.current.contains(e.target)) onClearSelection?.();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [selectedIds, bulkBgPicker, onClearSelection]);

  // Scroll the live row into view when the live item changes (Space at a boundary,
  // auto-advance, network remote). block:'nearest' is a no-op when already visible.
  useEffect(() => {
    if (!liveItemId) return;
    listRef.current
      ?.querySelector(`[data-item-id="${liveItemId}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [liveItemId]);

  // Scroll the preview row into view when arrow-key navigation moves to a new item.
  useEffect(() => {
    if (!previewItemId) return;
    listRef.current
      ?.querySelector(`[data-item-id="${previewItemId}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [previewItemId]);

  const items = serviceData?.items || [];

  // An added item lands at the end of the list: bring it into view, so adding is seen.
  const seenRef = useRef({ service: null, ids: new Set() });
  useEffect(() => {
    const seen = seenRef.current;
    const added = seen.service === activeServiceId && seen.ids.size ? items.filter((i) => !seen.ids.has(i.id)).at(-1) : null;
    if (serviceData?.id === activeServiceId) seenRef.current = { service: activeServiceId, ids: new Set(items.map((i) => i.id)) };
    if (added) listRef.current?.querySelector(`[data-item-id="${added.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [serviceData]); // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return;
    const oldIdx = items.findIndex((i) => i.id === active.id);
    const newIdx = items.findIndex((i) => i.id === over.id);
    onReorder(arrayMove(items, oldIdx, newIdx).map((i) => i.id));
  }

  // Modifier-aware row click: Ctrl/Cmd toggles, Shift selects a range, plain click
  // previews (and clears selection). Suppressed right after a marquee drag so the
  // trailing click doesn't wipe the freshly-dragged selection.
  function handleRowClick(item, e) {
    if (suppressClickRef.current) return;
    if (e.metaKey || e.ctrlKey) onToggleSelect?.(item.id);
    else if (e.shiftKey) onRangeSelect?.(item.id);
    else onClickItem(item);
  }

  // Marquee select — a drag starting on empty list space (never on a drag handle,
  // which dnd-kit owns). Tracks in viewport coords and hit-tests each row's rect;
  // dnd-kit reorder is unaffected because its listeners live only on the handle.
  function handleListMouseDown(e) {
    if (e.button !== 0 || e.target.closest('.drag-handle')) return;
    const startX = e.clientX, startY = e.clientY;
    let started = false;
    const onMove = (ev) => {
      if (!started && Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 6) return;
      started = true;
      const box = { x0: startX, y0: startY, x1: ev.clientX, y1: ev.clientY };
      setMarquee(box);
      const lo = Math.min(box.y0, box.y1), hi = Math.max(box.y0, box.y1);
      const ids = [];
      listRef.current?.querySelectorAll('[data-item-id]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.bottom >= lo && r.top <= hi) {
          const id = Number(el.getAttribute('data-item-id'));
          if (!Number.isNaN(id)) ids.push(id);
        }
      });
      onSetSelection?.(ids);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (started) { suppressClickRef.current = true; setTimeout(() => { suppressClickRef.current = false; }, 0); }
      setMarquee(null);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  async function handleCreateService() {
    const title = newServiceTitle.trim() ||
      new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    await onAddService(title);
    setShowNewService(false);
    setNewServiceTitle('');
  }

  function startRename() {
    const svc = services.find((s) => s.id === activeServiceId);
    setRenameTitle(svc?.title || '');
    setRenamingService(true);
    setConfirmDelete(false);
  }

  async function confirmRename() {
    if (renameTitle.trim()) await onRenameService?.(renameTitle.trim());
    setRenamingService(false);
  }

  async function confirmDeleteService() {
    setConfirmDelete(false);
    await onDeleteService?.();
  }

  async function handleExportPdf() {
    if (!activeServiceId || exporting) return;
    if (typeof window.cue?.services?.exportPdf !== 'function') {
      toast.error('PDF export is unavailable. Restart the app to load the latest version.');
      return;
    }
    setExporting(true);
    try {
      await window.cue.services.exportPdf(activeServiceId);
    } catch (err) {
      console.error('Rundown PDF export failed:', err);
      toast.error(orFull(err, `Couldn't export the rundown PDF: ${cleanErrorMessage(err)}`));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div ref={panelRef} className="flex flex-col h-full bg-surface-container-low rounded-lg border border-outline-variant/30 overflow-hidden">
      {/* Panel header */}
      <div className="px-md py-sm bg-surface-container-high border-b border-outline-variant/30 shrink-0">
        <h2 className="text-label-sm font-label-sm text-on-surface-variant mb-1">Rundown</h2>

        {renamingService ? (
          /* Inline rename input */
          <div className="flex items-center gap-xs">
            <input
              autoFocus
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmRename();
                if (e.key === 'Escape') setRenamingService(false);
              }}
              className="flex-1 min-w-0 bg-surface-container-lowest border border-primary/40 rounded px-sm py-xs text-[12px] font-label-sm text-on-surface outline-none focus:border-primary"
            />
            <button
              onClick={confirmRename}
              className="shrink-0 w-6 h-6 flex items-center justify-center text-tertiary hover:text-tertiary/80 cursor-pointer transition-colors"
              title="Confirm rename"
            >
              <span className="material-symbols-outlined text-[15px]">check</span>
            </button>
            <button
              onClick={() => setRenamingService(false)}
              className="btn-icon btn-icon-sm"
              title="Cancel"
            >
              <span className="material-symbols-outlined text-[15px]">close</span>
            </button>
          </div>
        ) : confirmDelete ? (
          /* Inline delete confirmation */
          <div className="flex items-center gap-sm">
            <span className="text-[11px] font-mono text-danger shrink-0">Delete rundown?</span>
            <button
              onClick={confirmDeleteService}
              className="btn btn-xs btn-danger"
            >Delete</button>
            <button
              onClick={() => setConfirmDelete(false)}
              className="btn btn-xs btn-ghost"
            >Cancel</button>
          </div>
        ) : (
          /* Normal service select row */
          <div className="flex flex-wrap items-center gap-xs">
            <select
              title={(() => { const s = services.find((x) => x.id === activeServiceId); return s && rundownOptionLabel(s, todayIso()); })()}
              value={activeServiceId || ''}
              onChange={(e) => onSelectService(Number(e.target.value))}
              className="flex-1 min-w-[128px] h-6 bg-surface-container-lowest border border-outline-variant/30 rounded px-sm text-[12px] font-label-sm text-on-surface outline-none cursor-pointer"
            >
              {services.length === 0 && <option value="">No rundowns</option>}
              {/* Date + title, today's marked (audit W3); newest first from services.list(). */}
              {(() => { const today = todayIso(); return services.map((s) => (
                <option key={s.id} value={s.id}>{rundownOptionLabel(s, today)}</option>
              )); })()}
            </select>
            {activeServiceId && (
              <>
                <button
                  onClick={handleExportPdf}
                  disabled={exporting}
                  title="Export lyrics as PDF"
                  className="btn-icon btn-icon-sm"
                >
                  <span className="material-symbols-outlined text-[13px]">{exporting ? 'hourglass_empty' : 'picture_as_pdf'}</span>
                </button>
                {onDuplicateService && (
                  <button
                    onClick={onDuplicateService}
                    title="Duplicate rundown"
                    aria-label="Duplicate rundown"
                    className="btn-icon btn-icon-sm"
                  >
                    <span className="material-symbols-outlined text-[13px]">content_copy</span>
                  </button>
                )}
                <button
                  onClick={startRename}
                  title="Rename rundown"
                  className="btn-icon btn-icon-sm"
                >
                  <span className="material-symbols-outlined text-[13px]">edit</span>
                </button>
                <button
                  onClick={() => setConfirmDelete(true)}
                  title="Delete rundown"
                  className="btn-icon btn-icon-danger btn-icon-sm"
                >
                  <span className="material-symbols-outlined text-[13px]">delete</span>
                </button>
              </>
            )}
            {/* Creates a new RUNDOWN, not an item (audit H2): labelled and outlined so it
                no longer reads as the filled "add item" button operators reached for.
                Adding items is the "Add…" button in the footer (command palette). */}
            <button
              onClick={() => setShowNewService(true)}
              title="New rundown"
              aria-label="New rundown"
              className="btn btn-xs btn-secondary shrink-0"
            >
              <span className="material-symbols-outlined text-[14px]">add</span>
              New
            </button>
          </div>
        )}
      </div>

      {activeServiceId && serviceData && (
        <RundownThemeButton serviceData={serviceData} open={themeFor === 'rundown'} onClick={() => setThemeFor('rundown')} />
      )}

      {/* New service input */}
      {showNewService && (
        <div className="flex gap-sm px-sm py-xs bg-surface-container border-b border-outline-variant/20 shrink-0">
          <input
            autoFocus
            className="flex-1 bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-xs text-[12px] font-label-sm text-on-surface outline-none"
            placeholder="Rundown title…"
            value={newServiceTitle}
            onChange={(e) => setNewServiceTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateService();
              if (e.key === 'Escape') { setShowNewService(false); setNewServiceTitle(''); }
            }}
          />
          <button
            onClick={handleCreateService}
            className="btn btn-sm btn-primary shrink-0"
          >
            Create
          </button>
          <button
            onClick={() => { setShowNewService(false); setNewServiceTitle(''); }}
            title="Cancel"
            aria-label="Cancel new rundown"
            className="shrink-0 text-on-surface-variant hover:text-on-surface cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Bulk-action bar — appears when 2+ items are selected (Ctrl/Shift-click or marquee) */}
      {selectedIds.size >= 2 && (
        <div className="flex items-center gap-sm px-sm py-xs bg-primary-container/10 border-b border-primary/30 shrink-0">
          <span className="text-[11px] font-label-sm text-primary shrink-0">
            {selectedIds.size} selected
          </span>
          <div className="flex-1" />
          {confirmBulkDelete ? (
            <>
              <span className="text-[11px] font-mono text-danger shrink-0">Delete {selectedIds.size}?</span>
              <button
                onClick={() => { setConfirmBulkDelete(false); onBulkDelete?.(); }}
                className="btn btn-xs btn-danger"
              >Delete</button>
              <button
                onClick={() => setConfirmBulkDelete(false)}
                className="btn btn-xs btn-ghost"
              >Cancel</button>
            </>
          ) : (
            <>
              <button
                onClick={() => setBulkBgPicker(true)}
                title="Background for the selection"
                className="btn btn-sm btn-secondary"
              >
                <span className="material-symbols-outlined text-[13px]">wallpaper</span>
                Background
              </button>
              <button
                onClick={() => setConfirmBulkDelete(true)}
                className="btn btn-xs btn-danger"
              >
                <span className="material-symbols-outlined text-[13px]">delete</span>
                Delete
              </button>
              <button
                onClick={() => onClearSelection?.()}
                title="Clear selection"
                className="btn-icon btn-icon-sm"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Items list */}
      <div ref={listRef} onMouseDown={handleListMouseDown} className="flex-1 overflow-y-auto relative">
        {!serviceData ? (
          <div className="flex flex-col items-center justify-center h-full gap-xs text-on-surface-variant/80 px-lg text-center">
            <span className="material-symbols-outlined text-4xl">calendar_today</span>
            <span className="text-label-sm font-label-sm">
              {services.length === 0 ? 'No rundown yet' : 'Select a Rundown'}
            </span>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-xs text-on-surface-variant/80 px-lg text-center">
            <span className="material-symbols-outlined text-4xl">playlist_add</span>
            <span className="text-label-sm font-label-sm">Empty rundown</span>
          </div>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
              <div role="listbox" aria-label="Rundown items" aria-multiselectable="true">
              {items.map((item, index) => (
                item.item_type === 'header' ? (
                  <HeaderRow
                    key={item.id}
                    item={item}
                    tabStop={item.id === (items.some((i) => i.id === previewItemId) ? previewItemId : items[0]?.id)}
                    isSelected={selectedIds.has(item.id)}
                    editing={renamingHeaderId === item.id}
                    onStartEdit={() => setRenamingHeaderId(item.id)}
                    onCancelEdit={() => setRenamingHeaderId(null)}
                    onRename={(t) => { setRenamingHeaderId(null); onRenameItem?.(item.id, t); }}
                    onClick={(e) => handleRowClick(item, e)}
                    onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY, item }); }}
                  />
                ) : (
                <SortableItem
                  key={item.id}
                  item={item}
                  index={index}
                  tabStop={item.id === (items.some((i) => i.id === previewItemId) ? previewItemId : items[0]?.id)}
                  bgPath={resolveItemBg ? resolveItemBg(item) : null}
                  look={itemLook?.(item) || null}
                  isPreview={item.id === previewItemId}
                  isLive={item.id === liveItemId}
                  isSelected={selectedIds.has(item.id)}
                  liveSlideIdx={item.id === liveItemId ? liveSlideIdx : 0}
                  liveSlideCount={item.id === liveItemId ? liveSlideCount : 0}
                  autoAdvanceStartAt={item.id === liveItemId ? autoAdvanceStartAt : null}
                  onClick={(e) => handleRowClick(item, e)}
                  onDoubleClick={() => onDoubleClickItem(item)}
                  onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY, item }); }}
                  onSetItemBackground={onSetItemBackground}
                />
                )
              ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {/* Footer */}
      {serviceData && (
        <div className="px-md py-xs border-t border-background shrink-0 flex items-center gap-sm">
          <span className="text-[11px] font-label-sm text-on-surface-variant/80 truncate min-w-0">
            {(() => { const n = items.filter((i) => i.item_type !== 'header').length; return `${n} ${n !== 1 ? 'items' : 'item'}`; })()}
          </span>
          {/* The rundown's own add-item control (audit H2): opens the command palette. */}
          {onOpenAdd && (
            <button
              onClick={onOpenAdd}
              title={`Find and add (${window.cue.platform === 'darwin' ? '⌘K' : 'Ctrl+K'})`}
              className="btn btn-xs btn-ghost ml-auto shrink-0"
            >
              <span className="material-symbols-outlined text-[14px]">add</span>
              Add…
            </button>
          )}
        </div>
      )}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={() => setContextMenu(null)}
          items={contextMenu.item.item_type === 'header' ? [
            { label: 'Rename', onClick: () => { setRenamingHeaderId(contextMenu.item.id); setContextMenu(null); } },
            { label: 'Duplicate', onClick: () => { onDuplicate?.(contextMenu.item.id); setContextMenu(null); } },
            { separator: true },
            { label: 'Remove Section Header', danger: true, onClick: () => { onRemoveItem(contextMenu.item.id); setContextMenu(null); } },
          ] : [
            {
              label: 'Duplicate',
              onClick: () => { onDuplicate?.(contextMenu.item.id); setContextMenu(null); },
            },
            ...(contextMenu.item.item_type === 'slide' && onEditQuickText ? [{
              label: 'Edit Text…',
              onClick: () => { onEditQuickText(contextMenu.item); setContextMenu(null); },
            }] : []),
            ...(onAddHeader ? [{
              label: 'Add Section Header Above',
              onClick: async () => {
                const before = contextMenu.item.id;
                setContextMenu(null);
                const id = await onAddHeader('New section', before);
                if (id) setRenamingHeaderId(id);
              },
            }] : []),
            ...(contextMenu.item.item_type === 'song' ? [
              { separator: true },
              {
                label: 'Preview',
                onClick: () => { setPreviewSong(contextMenu.item.song); setSongItemId(contextMenu.item.id); setContextMenu(null); },
              },
              {
                label: 'Edit',
                onClick: async () => {
                  const full = await window.cue.songs.get(contextMenu.item.song.id);
                  setEditSong(full);
                  setSongItemId(contextMenu.item.id);
                  setContextMenu(null);
                },
              },
            ] : []),
            ...(['song', 'scripture', 'presentation', 'slide'].includes(contextMenu.item.item_type) ? [
              { separator: true },
              {
                label: hasOwnLook(contextMenu.item) ? 'Change theme for this item' : 'Set theme for this item',
                onClick: () => { setThemeFor(contextMenu.item.id); setContextMenu(null); },
              },
              ...(hasOwnLook(contextMenu.item) ? [{
                label: 'Reset to rundown theme',
                onClick: async () => {
                  const it = contextMenu.item; setContextMenu(null);
                  await window.cue.services.setItemTheme(it.id, null);
                  // A look saved into the song by an older version of Cue comes out of the song.
                  if (songHasBakedStyle(it)) { await window.cue.themes.resetSongToTheme(it.song.id); onSongEdited?.(); }
                  onRefresh?.();
                },
              }] : []),
            ] : []),
            ...(contextMenu.item.item_type === 'presentation' ? [
              { separator: true },
              {
                label: 'Edit Presentation',
                onClick: () => { setEditPresentation({ id: contextMenu.item.ref_id }); setContextMenu(null); },
              },
            ] : []),
            ...((contextMenu.item.item_type === 'media' || contextMenu.item.item_type === 'youtube') ? [
              { separator: true },
              {
                label: contextMenu.item.media_loop ? 'Disable Loop' : 'Enable Loop',
                onClick: async () => {
                  await window.cue.services.setItemLoop(contextMenu.item.id, !contextMenu.item.media_loop);
                  onRefresh?.();
                  setContextMenu(null);
                },
              },
            ] : []),
            ...(contextMenu.item.item_type === 'youtube' ? [
              {
                label: 'Re-download',
                onClick: () => { window.cue.youtube.prefetch(contextMenu.item.content); setContextMenu(null); },
              },
            ] : []),
            { separator: true },
            {
              label: contextMenu.item.advance_seconds > 0
                ? `Auto-Advance: ${contextMenu.item.advance_seconds}s`
                : 'Auto-Advance…',
              onClick: () => { setAdvanceForItem(contextMenu.item); setContextMenu(null); },
            },
            ...(services.filter((s) => s.id !== activeServiceId).length > 0 ? [
              { separator: true },
              {
                label: 'Copy to Rundown ›',
                submenu: services.filter((s) => s.id !== activeServiceId).map((s) => ({
                  label: s.title,
                  onClick: async () => {
                    const item = contextMenu.item;
                    await window.cue.services.addItems(s.id, [item]);
                    setContextMenu(null);
                    toast.success(`Copied to "${s.title}"`);
                  },
                })),
              },
              {
                label: 'Move to Rundown ›',
                submenu: services.filter((s) => s.id !== activeServiceId).map((s) => ({
                  label: s.title,
                  onClick: async () => {
                    const item = contextMenu.item;
                    await window.cue.services.addItems(s.id, [item]);
                    onRemoveItem(item.id);
                    setContextMenu(null);
                    toast.success(`Moved to "${s.title}"`);
                  },
                })),
              },
            ] : []),
            { separator: true },
            {
              label: 'Remove from Rundown',
              danger: true,
              onClick: () => { onRemoveItem(contextMenu.item.id); setContextMenu(null); },
            },
          ]}
        />
      )}

      {themeFor && serviceData && (themeFor === 'rundown' || themedItem) && (
        <RundownThemeWindow key={themeFor} serviceData={serviceData} item={themedItem} liveItemId={liveItemId} onChanged={onRefresh} onClose={closeTheme} />
      )}

      {advanceForItem && (
        <AutoAdvanceModal
          item={advanceForItem}
          onApply={async (seconds, loop, wrap) => {
            await window.cue.services.setItemAdvance(advanceForItem.id, seconds, loop, wrap);
            onRefresh?.();
            setAdvanceForItem(null);
          }}
          onClose={() => setAdvanceForItem(null)}
        />
      )}

      {previewSong && (
        <SongPreview
          song={previewSong}
          onClose={() => setPreviewSong(null)}
          onEdit={async (song) => {
            const full = await window.cue.songs.get(song.id);
            setPreviewSong(null);
            setEditSong(full);
          }}
          onAddToRundown={() => setPreviewSong(null)}
        />
      )}

      {editSong !== null && (
        <SongEditor
          song={editSong}
          item={serviceData?.items?.find((i) => i.id === songItemId)}
          onClose={() => setEditSong(null)}
          onSave={() => { setEditSong(null); onRefresh?.(); onSongEdited?.(); }}
        />
      )}

      {editPresentation !== null && (
        <PresentationEditor
          presentationId={editPresentation.id || null}
          onClose={() => setEditPresentation(null)}
          onSave={() => { setEditPresentation(null); onRefresh?.(); }}
        />
      )}

      {/* Bulk background picker — applies to every selected song/scripture (locked skipped) */}
      {bulkBgPicker && (
        <MediaPickerModal
          initialId={null}
          onSelect={async (asset) => {
            await onBulkSetBackground?.(asset?.id ?? null);
            setBulkBgPicker(false);
          }}
          onClose={() => setBulkBgPicker(false)}
        />
      )}

      {/* Marquee selection rectangle (viewport-fixed while dragging) */}
      {marquee && (
        <div
          className="fixed z-[70] border border-primary/70 bg-primary/10 pointer-events-none rounded-sm"
          style={{
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0),
          }}
        />
      )}
    </div>
  );
}
