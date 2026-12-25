import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import SongEditor from './SongEditor';
import AnchoredMenu from './AnchoredMenu';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { useLyricsCopy, sectionChipClass } from '../utils/lyricsClipboard';
import { sectionLabels } from '../utils/sectionLabels';
import { useCopiedLyrics, COPY_SITES } from '../utils/onlineSongs';

// How a row was matched — shown as the confidence badge's tooltip so the operator
// can judge a guess ("similar title" deserves a look; "hymn number" doesn't).
const VIA_LABEL = {
  title: 'Matched by title',
  number: 'Matched by hymn number',
  firstline: 'Matched by a first lyric line',
  lyrics: 'Matched by lyrics',
  fuzzy: 'Matched by a similar title (check spelling)',
  online: 'Found online, not in your library yet. Read the words, then tick it',
  copied: 'The lyrics you copied. They are saved to your library when you add the songs',
  alias: 'Remembered: you matched this name to this song before',
};

// A song found online has the lyrics service's id until it is saved, a library song has a number.
const isOnline = (song) => typeof song?.id === 'string';
let rowKey = 0;

// Raw matcher rows → modal rows. Confident hits are pre-ticked; a repeat of a song
// already in the list starts unticked (usually a paste artefact, not a reprise).
function toRows(raw) {
  const seen = new Set();
  return raw.map((r) => {
    const dup = !!(r.match && seen.has(r.match.id));
    if (r.match) seen.add(r.match.id);
    return {
      ...r,
      key: ++rowKey,
      alternates: r.alternates || [],
      lines: r.lines || [r.input],
      selected: !dup && (r.confidence === 'exact' || r.confidence === 'high'),
      override: null,
    };
  });
}

const CONFIDENCE_META = {
  exact: { icon: 'check_circle', cls: 'text-tertiary', label: 'Exact' },
  high:  { icon: 'check_circle', cls: 'text-primary',  label: 'Match' },
  low:   { icon: 'warning',      cls: 'text-yellow-400', label: 'Fuzzy' },
  online: { icon: 'cloud_download', cls: 'text-primary', label: 'Found online' },
  none:  { icon: 'cancel',       cls: 'text-error',    label: 'Not found' },
  unchecked: { icon: 'cloud_off', cls: 'text-on-surface-variant', label: 'Not checked' },
};

// A single library song the operator can preview or pick — used both for the
// matched/alternate list and for live search-to-replace results.
function SongOption({ song, current, onPick, onPreview, isPreviewing }) {
  return (
    <div className={`w-full flex items-center gap-sm px-md py-sm text-left transition-colors ${
      isPreviewing ? 'bg-primary/10' : 'hover:bg-surface-variant'
    }`}>
      <button onClick={() => onPick(song)} className="flex items-center gap-sm min-w-0 flex-1 cursor-pointer text-left">
        <span className="material-symbols-outlined text-[16px] text-on-surface-variant shrink-0">{isOnline(song) ? 'cloud_download' : 'music_note'}</span>
        <span className="text-body-md text-on-surface truncate">{song.title}</span>
        {song.author && <span className="text-label-sm font-label-sm text-on-surface-variant truncate">— {song.author}</span>}
        {current && <span className="ml-auto text-label-sm font-label-sm text-on-surface-variant shrink-0">current</span>}
      </button>
      <button aria-label="Preview lyrics"
        onClick={() => onPreview(song)}
        title="Preview lyrics"
        className={`shrink-0 cursor-pointer transition-colors ${isPreviewing ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
      >
        <span className="material-symbols-outlined text-[16px]">visibility</span>
      </button>
    </div>
  );
}

function ResultRow({ row, index, dupOf, onChange, onPreview, onCreate, onSplit, onFindOnline, onCopyFrom, copyingFrom, previewId }) {
  const [open, setOpen] = useState(false);
  const [showLines, setShowLines] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const pickerBtnRef = useRef(null);
  const searchRef = useRef(null);
  // A manual override (picked or just-created) is trusted regardless of the
  // original match confidence, so it gets its own "Chosen" badge.
  const overridden = !!row.override;
  const meta = overridden
    ? { icon: isOnline(row.override) ? 'cloud_download' : 'check_circle', cls: 'text-tertiary', label: 'Chosen' }
    : CONFIDENCE_META[row.confidence === 'none' && row.unchecked && !row.searched ? 'unchecked' : row.confidence];

  useEffect(() => { if (open) setTimeout(() => searchRef.current?.focus(), 0); }, [open]);

  // Debounced library search for the replace-with picker.
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    if (!term) { setResults([]); setSearching(false); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const hits = await window.cue.songs.search(term);
        setResults(Array.isArray(hits) ? hits.slice(0, 12) : []);
      } catch { setResults([]); }
      setSearching(false);
    }, 180);
    return () => clearTimeout(t);
  }, [q, open]);

  const effective = row.override ?? row.match;

  function pick(song) {
    onChange({ ...row, override: song, selected: true });
    onPreview(song);
    setOpen(false);
    setQ('');
  }
  function clearOverride() {
    onChange({ ...row, override: null, selected: row.confidence !== 'none' });
    setOpen(false);
    setQ('');
  }
  function create() {
    // Hand the new-song flow a title (the typed search, or the pasted title) and the
    // pasted lyrics already split into sections when the paste carried them;
    // apply the saved song back onto this row.
    onCreate({
      title: q.trim() || row.parsed?.title || row.input,
      parsed: row.parsed,
      text: row.parsed ? null : row.input,
      apply: (song) => onChange({ ...row, override: song, selected: true }),
    });
    setOpen(false);
    setQ('');
  }
  // Found online: put the words right in the editor, which also saves it to the library.
  function editOnline() {
    onCreate({ title: effective.title, parsed: effective, apply: (song) => onChange({ ...row, override: song, selected: true }) });
  }

  return (
    <div className={`rounded-lg border transition-colors ${
      previewId && effective && previewId === effective.id
        ? 'border-primary/60 bg-primary/10'
        : row.selected
          ? 'border-primary/40 bg-primary/5'
          : 'border-outline-variant/30 bg-surface-container'
    }`}>
    <div className="flex items-center gap-md px-md py-sm">
      {/* Select toggle */}
      <input
        type="checkbox"
        checked={!!row.selected}
        disabled={!effective}
        onChange={(e) => onChange({ ...row, selected: e.target.checked })}
        className="accent-primary w-4 h-4 cursor-pointer flex-shrink-0 disabled:cursor-not-allowed disabled:opacity-40"
      />

      {/* Input snippet (title or lyric line the operator pasted) */}
      <span className="w-6 shrink-0 text-right text-label-sm text-on-surface-variant tabular-nums">{index + 1}</span>
      <div className="flex-1 min-w-0 basis-0">
        <p className="text-body-md text-on-surface font-medium truncate" title={row.query || row.input}>{row.input}</p>
        {(row.lines.length > 1 || dupOf != null) && (
          <p className="flex items-center gap-sm text-label-sm text-on-surface-variant mt-[1px]">
            {row.lines.length > 1 && (
              <button
                onClick={() => setShowLines((v) => !v)}
                aria-expanded={showLines}
                title={showLines ? 'Hide the pasted lines' : 'Show the pasted lines in this row'}
                className="flex items-center gap-[2px] min-w-0 hover:text-on-surface cursor-pointer"
              >
                <span className="truncate">
                  {row.lyrics ? `Pasted lyrics · ${row.lines.length} lines` : `${row.lines.length} lines combined`}
                </span>
                <span className={`material-symbols-outlined text-[16px] shrink-0 transition-transform ${showLines ? 'rotate-180' : ''}`}>expand_more</span>
              </button>
            )}
            {dupOf != null && (
              <span className="shrink-0 text-yellow-400" title="This song is already earlier in the list">Repeat of #{dupOf + 1}</span>
            )}
          </p>
        )}
      </div>

      {/* Arrow */}
      <span className="material-symbols-outlined text-on-surface-variant/70 text-[16px] shrink-0">arrow_forward</span>

      {/* Matched song — click to preview */}
      <div className="flex-1 min-w-0 basis-0">
        {effective ? (
          <div className="flex items-center gap-xs min-w-0">
          <button
            onClick={() => onPreview(effective)}
            title="Preview lyrics"
            className="flex items-center gap-sm min-w-0 flex-1 cursor-pointer text-left group/match"
          >
            <span className={`material-symbols-outlined text-[16px] shrink-0 ${meta.cls}`}>{meta.icon}</span>
            <span className="text-body-md text-on-surface truncate group-hover/match:underline">{effective.title}</span>
            {effective.author && (
              <span className="text-label-sm font-label-sm text-on-surface-variant truncate hidden lg:block">— {effective.author}</span>
            )}
          </button>
          {isOnline(effective) && (
            <button onClick={editOnline} title="Edit the words before adding" aria-label="Edit the words before adding" className="btn-icon-sm shrink-0">
              <span className="material-symbols-outlined text-[16px]">edit</span>
            </button>
          )}
          </div>
        ) : row.searching ? (
          <div className="flex items-center gap-sm min-w-0 text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] shrink-0 animate-spin" style={{ animationDuration: '1s' }}>progress_activity</span>
            <span className="text-body-md truncate">Looking online…</span>
          </div>
        ) : (
          <div className="flex items-center flex-wrap gap-sm min-w-0">
            <span className={`material-symbols-outlined text-[16px] shrink-0 ${meta.cls}`}>{meta.icon}</span>
            <span className="text-body-md text-on-surface-variant">{copyingFrom ? `Copy the lyrics on ${copyingFrom}, then come back here` : row.searched && row.unchecked ? 'Not found, but some sites didn’t answer' : row.searched ? 'Not in library or online' : row.unchecked ? 'Not in library. Not checked online' : 'Not in library'}</span>
            <button
              onClick={create}
              title={row.parsed ? 'Create from the pasted lyrics' : 'Create with this title'}
              className="btn btn-xs btn-go ml-sm shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              {row.parsed ? 'Create from lyrics' : 'Create song'}
            </button>
            {row.alternates.some(isOnline) && (
              <button onClick={() => setOpen(true)} className="btn btn-xs btn-secondary shrink-0">See similar songs</button>
            )}
            {(row.searched || row.alternates.some(isOnline)) && !row.lyrics && COPY_SITES.map((site) => (
              <button key={site} onClick={() => onCopyFrom(site)} title={`Look for it on ${site} in your browser`} className="btn btn-xs btn-ghost shrink-0">
                <span className="material-symbols-outlined text-[14px]">open_in_new</span>{site}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Confidence badge */}
      {!(row.searching && !effective) && <span title={overridden ? 'Chosen by you' : (VIA_LABEL[row.via] || (row.confidence === 'none' ? 'No library song matched' : ''))} className={`shrink-0 text-label-sm font-label-sm px-sm py-[2px] rounded-full border ${
        overridden || row.confidence === 'exact' ? 'text-tertiary border-tertiary/40 bg-tertiary/10'
        : row.confidence === 'high' || row.confidence === 'online' ? 'text-primary border-primary/40 bg-primary/10'
        : row.confidence === 'low'  ? 'text-yellow-400 border-yellow-400/40 bg-yellow-400/10'
        : 'text-error border-error/40 bg-error/10'
      }`}>
        {meta.label}
      </span>}

      {/* Replace / pick-different toggle (available on every row) */}
      <div className="relative shrink-0">
        <button aria-label="Search for a different song"
          ref={pickerBtnRef}
          onClick={() => setOpen((o) => !o)}
          title="Search for a different song"
          className={`cursor-pointer transition-colors ${open ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'}`}
        >
          <span className="material-symbols-outlined text-[18px]">search</span>
        </button>

        <AnchoredMenu
          open={open}
          anchorRef={pickerBtnRef}
          onClose={() => setOpen(false)}
          align="right"
          className="w-80 bg-surface-container-high border border-outline-variant/40 rounded-lg shadow-2xl ring-1 ring-white/5 flex flex-col max-h-96"
        >
            {/* Search field */}
            <div className="p-sm border-b border-outline-variant/20 shrink-0">
              <div className="flex items-center gap-sm bg-surface-container-lowest border border-outline-variant/30 rounded-lg px-sm focus-within:border-primary/60">
                <span className="material-symbols-outlined text-[16px] text-on-surface-variant">search</span>
                <input
                  ref={searchRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search the library…"
                  className="flex-1 bg-transparent py-sm text-body-md text-on-surface focus:outline-none placeholder:text-on-surface-variant/60"
                />
                {q && (
                  <button title="Close" aria-label="Close" onClick={() => setQ('')} className="btn-icon">
                    <span className="material-symbols-outlined text-[18px]">close</span>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-y-auto custom-scrollbar py-xs">
              {q.trim() ? (
                <>
                  {searching && (
                    <div className="px-md py-sm text-label-sm font-label-sm text-on-surface-variant">Searching…</div>
                  )}
                  {!searching && results.length === 0 && (
                    <div className="px-md py-sm text-label-sm font-label-sm text-on-surface-variant/70">No songs found</div>
                  )}
                  {results.map((s) => (
                    <SongOption key={s.id} song={s} onPick={pick} onPreview={onPreview} isPreviewing={previewId === s.id} />
                  ))}
                </>
              ) : (
                <>
                  {effective && (
                    <SongOption song={effective} current onPick={clearOverride} onPreview={onPreview} isPreviewing={previewId === effective.id} />
                  )}
                  {row.alternates.length > 0 && (
                    <div className="px-md pt-sm pb-xs text-label-sm font-label-sm text-on-surface-variant/70">Other matches</div>
                  )}
                  {row.alternates
                    .filter((alt) => !effective || alt.id !== effective.id)
                    .map((alt) => (
                      <SongOption key={alt.id} song={alt} onPick={pick} onPreview={onPreview} isPreviewing={previewId === alt.id} />
                    ))}
                  {!effective && row.alternates.length === 0 && !row.searching && (
                    <div className="px-md py-sm text-label-sm font-label-sm text-on-surface-variant/70">Type to search the library</div>
                  )}
                </>
              )}
            </div>

            {/* Wrongly combined? Match each pasted line on its own. */}
            {row.lines.length > 1 && !row.lyrics && (
              <button
                onClick={() => { setOpen(false); onSplit(); }}
                className="shrink-0 border-t border-outline-variant/20 px-md py-sm flex items-center gap-sm text-left hover:bg-surface-variant transition-colors cursor-pointer text-on-surface"
              >
                <span className="material-symbols-outlined text-[18px]">call_split</span>
                <span className="text-body-md truncate">Split into {row.lines.length} separate songs</span>
              </button>
            )}

            {/* Typed another title, or the library guess is wrong? Look for the words online. */}
            <button
              onClick={() => { onFindOnline(q.trim() || row.input); setQ(''); }}
              disabled={row.searching}
              className="shrink-0 border-t border-outline-variant/20 px-md py-sm flex items-center gap-sm text-left hover:bg-surface-variant transition-colors cursor-pointer disabled:opacity-50 text-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]">travel_explore</span>
              <span className="text-body-md truncate">{row.searching ? 'Looking online…' : `Find “${q.trim() || row.input}” online`}</span>
            </button>

            {/* Not in the library? Create it. */}
            <button
              onClick={create}
              className="shrink-0 border-t border-outline-variant/20 px-md py-sm flex items-center gap-sm text-left hover:bg-surface-variant transition-colors cursor-pointer text-tertiary"
            >
              <span className="material-symbols-outlined text-[18px]">add_circle</span>
              <span className="text-body-md truncate">
                {q.trim() ? `Create “${q.trim()}”…` : row.parsed ? `Create “${row.parsed.title || row.input}” from pasted lyrics…` : 'Create new song…'}
              </span>
            </button>
        </AnchoredMenu>
      </div>
    </div>
      {showLines && row.lines.length > 1 && (
        <ol className="pl-[88px] pr-md pb-sm space-y-[2px]">
          {row.lines.map((l, i) => (
            <li key={i} className="text-body-md text-on-surface-variant truncate" title={l}>{l}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

// Pasted lines that were read as notes (a greeting, a key, a link), not songs. Shown so
// the operator can tell "left out on purpose" from "missed".
function IgnoredLines({ lines }) {
  const [open, setOpen] = useState(false);
  if (!lines?.length) return null;
  return (
    <div className="px-lg py-sm text-label-sm text-on-surface-variant">
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-xs hover:text-on-surface cursor-pointer">
        {lines.length} line{lines.length === 1 ? '' : 's'} skipped (not songs)
        <span className={`material-symbols-outlined text-[16px] transition-transform ${open ? 'rotate-180' : ''}`}>expand_more</span>
      </button>
      {open && <ul className="pt-xs space-y-[2px]">{lines.map((l, i) => <li key={i} className="truncate" title={l}>{l}</li>)}</ul>}
    </div>
  );
}

// Input-step side pane: what the matcher sees in the paste, updated as you type.
function DetectedPane({ live, text }) {
  const rows = live.text === text ? live.rows : null;
  const matched = rows ? rows.filter((r) => r.match).length : 0;
  return (
    <div className="w-80 shrink-0 border-l border-outline-variant/20 bg-surface-container-lowest flex flex-col min-h-0">
      <div className="px-lg py-md border-b border-outline-variant/20 shrink-0 flex items-center justify-between gap-sm">
        <p className="text-body-md font-semibold text-on-surface">
          {rows ? `${rows.length} song${rows.length === 1 ? '' : 's'} detected` : 'Detected songs'}
        </p>
        {live.busy && <span className="material-symbols-outlined text-[16px] text-on-surface-variant animate-spin" style={{ animationDuration: '1s' }}>progress_activity</span>}
        {!live.busy && rows && rows.length > 0 && (
          <span className="text-label-sm text-on-surface-variant tabular-nums">{matched} in library</span>
        )}
      </div>
      <div className="flex-1 overflow-y-auto custom-scrollbar py-xs">
        {!rows || rows.length === 0 ? (
          <p className="px-lg py-md text-body-md text-on-surface-variant/70">
            {text.trim() ? (live.busy ? 'Reading the list…' : 'No songs found in this text yet.') : 'None yet'}
          </p>
        ) : rows.map((r, i) => {
          const meta = CONFIDENCE_META[r.confidence] || CONFIDENCE_META.none;
          return (
            <div key={i} className="flex items-start gap-sm px-lg py-[6px]" title={r.match ? `→ ${r.match.title}` : 'Not in the library'}>
              <span className="w-5 shrink-0 text-right text-label-sm text-on-surface-variant tabular-nums pt-[2px]">{i + 1}</span>
              <span className={`material-symbols-outlined text-[16px] shrink-0 pt-[2px] ${meta.cls}`}>{meta.icon}</span>
              <div className="min-w-0">
                <p className="text-body-md text-on-surface truncate">{r.input}</p>
                {r.match && r.match.title.toLowerCase() !== r.input.toLowerCase() && (
                  <p className="text-label-sm text-on-surface-variant truncate">{r.match.title}</p>
                )}
              </div>
            </div>
          );
        })}
        {rows && <IgnoredLines lines={live.ignored} />}
      </div>
    </div>
  );
}

// Right-hand pane: full lyrics of whichever song is being previewed.
function PreviewPane({ song, loading }) {
  const ref = useRef(null);
  useLyricsCopy(ref);
  return (
    <div className="w-96 shrink-0 border-l border-outline-variant/20 bg-surface-container-lowest flex flex-col min-h-0">
      {!song ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-sm p-lg text-center">
          <span className="material-symbols-outlined text-on-surface-variant/70 text-4xl">lyrics</span>
        </div>
      ) : (
        <>
          <div className="px-lg py-md border-b border-outline-variant/20 shrink-0">
            <p className="text-body-lg font-bold text-on-surface truncate" title={song.title}>{song.title}</p>
            {song.author && <p className="text-label-sm font-label-sm text-on-surface-variant truncate">{song.author}</p>}
          </div>
          <div ref={ref} className="flex-1 overflow-y-auto custom-scrollbar p-lg space-y-lg select-text">
            {loading ? (
              <div className="flex items-center justify-center py-xl">
                <span className="material-symbols-outlined text-primary text-3xl animate-spin" style={{ animationDuration: '1s' }}>progress_activity</span>
              </div>
            ) : !song.sections || song.sections.length === 0 ? (
              <p className="text-label-sm font-label-sm text-on-surface-variant/70">No lyrics stored</p>
            ) : (
              song.sections.map((sec, i, all) => (
                <div key={i} data-sec>
                  {sec.type && (
                    <div className="mb-sm"><span data-sec-label className={sectionChipClass(sec.type)}>{sectionLabels(all)[i]}</span></div>
                  )}
                  <p data-sec-body className="text-body-md text-on-surface whitespace-pre-wrap leading-relaxed">{(sec.content || '').split('⁂').map((t) => t.trim()).filter(Boolean).join('\n\n')}</p>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function SongListImportModal({ onCancel, onAddManyToRundown }) {
  useModalGuard();
  const trapRef = React.useRef(null);
  useFocusTrap(trapRef);
  const [step, setStep] = useState('input'); // 'input' | 'matching' | 'results' | 'adding'
  const [text, setText] = useState('');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [preview, setPreview] = useState(null);       // { id, title, author }
  const [previewData, setPreviewData] = useState(null); // full song w/ sections
  const [previewLoading, setPreviewLoading] = useState(false);
  const [creating, setCreating] = useState(null);     // { prefillTitle, prefillSections, apply }
  const textareaRef = useRef(null);
  const previewCache = useRef(new Map());

  useEffect(() => {
    function handleKey(e) {
      // Don't close the list modal on Escape while the song editor is layered over it.
      if (e.key === 'Escape' && step !== 'matching' && step !== 'adding' && !creating) onCancel();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onCancel, step, creating]);

  useEffect(() => {
    if (step === 'input') textareaRef.current?.focus();
  }, [step]);

  // Load full lyrics whenever the previewed song changes (cached per id).
  useEffect(() => {
    if (!preview) { setPreviewData(null); return; }
    const id = preview.id;
    if (previewCache.current.has(id)) { setPreviewData(previewCache.current.get(id)); setPreviewLoading(false); return; }
    let alive = true;
    setPreviewData({ ...preview, sections: null });
    setPreviewLoading(true);
    (async () => {
      try {
        const full = await window.cue.songs.get(id);
        if (!alive) return;
        const data = full || { ...preview, sections: [] };
        previewCache.current.set(id, data);
        setPreviewData(data);
      } catch {
        if (alive) setPreviewData({ ...preview, sections: [] });
      } finally {
        if (alive) setPreviewLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [preview]);

  function requestPreview(song) {
    if (isOnline(song)) previewCache.current.set(song.id, song); // its words came with it
    if (song && song.id) setPreview({ id: song.id, title: song.title, author: song.author });
  }

  function startCreate({ title, text, parsed, apply }) {
    setCreating({
      prefillTitle: title || '',
      prefillAuthor: parsed?.author || '',
      prefillCopyright: parsed?.copyright || '',
      prefillSections: parsed?.sections?.length ? parsed.sections : (text ? [{ type: 'verse', content: text }] : []),
      prefillArrangement: parsed?.arrangement || null,
      apply,
    });
  }

  // Look for songs the library doesn't have, one after another. What is found waits for the operator to read and tick it;
  // nothing is saved before "Add". Only a song with the very same title is offered by itself, the rest go under the search icon.
  const [offline, setOffline] = useState(false); // no site answered: the rest of the list is not checked, which is not the same as not found
  const looking = useRef(0);
  useEffect(() => () => { looking.current = -1; }, []);
  async function findOnline(list, term, again = false, second = false) {
    const run = looking.current;
    const patch = (key, change) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...change(r) } : r)));
    // A library song that only has the pasted words somewhere in its lyrics is a weak guess: the very same title online beats it.
    const weak = (r) => r.confidence === 'none' || (r.confidence === 'low' && r.via === 'lyrics');
    const todo = term ? list : list.filter((r) => weak(r) && !r.override && !r.lyrics && r.input.length <= 80);
    if (!todo.length) return;
    setError(null); setOffline(false);
    todo.forEach((r) => patch(r.key, () => ({ searching: true, searched: false, unchecked: false })));
    const partial = [];
    for (const row of todo) {
      const res = navigator.onLine === false ? { ok: false } : await window.cue.songs.findOnline(term || row.input, { again }).catch(() => ({ ok: false }));
      again = false; // ask the sites that were down once more, not for every song
      if (looking.current !== run) return; // closed, or back to the text
      if (!res.ok) {
        setOffline(true);
        const rest = new Set([...partial, ...todo.slice(todo.indexOf(row))].map((r) => r.key)); // what was already found stays
        setRows((prev) => prev.map((r) => (rest.has(r.key) ? { ...r, searching: false, searched: false, unchecked: true } : r)));
        return;
      }
      const partly = !res.songs.length && res.missed?.length > 0; // some sites didn't answer: "not found" would be a guess
      if (partly) partial.push(row);
      patch(row.key, (r) => {
        const best = res.songs.find((s) => s.same), others = [...res.songs, ...[r.match, ...r.alternates].filter((a) => a && !res.songs.some((s) => s.id === a.id))];
        const offer = best && !r.override && !r.selected && weak(r);
        return { searching: false, searched: !res.songs.length, unchecked: partly, alternates: others, ...(offer ? { match: best, confidence: 'online', via: 'online' } : {}) };
      });
    }
    if (partial.length && !second) await findOnline(partial, term, true, true); // a slow moment is usually over by now
  }

  const checkRest = () => findOnline(rows.filter((r) => r.unchecked), null, true);
  const recheck = useRef(checkRest);
  recheck.current = checkRest;
  useEffect(() => {
    if (!offline || step !== 'results') return undefined;
    const back = () => recheck.current();
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [offline, step]);

  // Lyrics copied on SongSelect or Genius go straight into the row they were looked up for.
  const [copying, copyFrom, cancelCopy] = useCopiedLyrics(async (words, { title, about: key }) => {
    const r = await window.cue.songs.scrapeFetch({ provider: 'text', text: words, title });
    if (!r.ok) { setError(r.error); return; }
    const song = { id: `copied-${key}-${Date.now()}`, title: r.title, author: r.author, copyright: r.copyright, sections: r.sections, arrangement: r.arrangement };
    setRows((prev) => prev.map((x) => (x.key === key ? { ...x, override: song, via: 'copied', selected: true } : x)));
    requestPreview(song);
  });

  // Live detection while typing/pasting: the operator sees how the list was split
  // and what matched BEFORE committing, so a bad split is obvious immediately.
  const [live, setLive] = useState({ text: '', rows: null, ignored: [], busy: false });
  const [ignored, setIgnored] = useState([]); // pasted lines the matcher left out on purpose
  useEffect(() => {
    if (step !== 'input') return;
    const t = text;
    if (!t.trim()) { setLive({ text: '', rows: null, ignored: [], busy: false }); return; }
    setLive((l) => ({ ...l, busy: true }));
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const res = await window.cue.songs.readSetList(t);
        if (alive) setLive({ text: t, rows: Array.isArray(res?.rows) ? res.rows : null, ignored: res?.ignored || [], busy: false });
      } catch { if (alive) setLive({ text: t, rows: null, ignored: [], busy: false }); }
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [text, step]);

  async function handleMatch() {
    if (!text.trim()) return;
    setError(null);
    setStep('matching');
    try {
      // Reuse the live result when it's for exactly this text.
      const res = live.text === text && live.rows ? live : await window.cue.songs.readSetList(text);
      const raw = res?.rows;
      if (!Array.isArray(raw)) throw new Error('No response from the matcher.');
      setIgnored(res.ignored || []);
      // Pre-tick only confident hits. Fuzzy/ambiguous matches still show their best
      // guess + alternates, but the operator opts in so a wrong guess isn't added silently.
      const mapped = toRows(raw);
      setRows(mapped);
      setStep('results');
      // Auto-preview the first row that has a match so the pane isn't empty.
      const firstMatch = mapped.find((r) => r.match);
      if (firstMatch) requestPreview(firstMatch.match);
      findOnline(mapped);
    } catch (e) {
      // Surface the failure instead of silently bouncing back to an unchanged screen.
      setError(e?.message || 'Matching failed. Reopen the app if it was just updated.');
      setStep('input');
    }
  }

  // Replace one combined row with a row per pasted line, each matched on its own.
  async function splitRow(i) {
    const row = rows[i];
    if (!row || row.lines.length < 2) return;
    try {
      const parts = await Promise.all(row.lines.map((l) => window.cue.songs.matchTitles(l)));
      const replacement = toRows(parts.flat());
      setRows((prev) => [...prev.slice(0, i), ...replacement, ...prev.slice(i + 1)]);
      findOnline(replacement);
    } catch (e) {
      setError(e?.message || 'Could not split that entry.');
    }
  }

  async function handleAdd() {
    if (!selectedCount) return;
    setStep('adding');
    // Save the ticked online songs first. If one fails, the list comes back with the saved ones already in place.
    const saved = new Map();
    const inLibrary = (r) => { const s = r.override ?? r.match; return saved.has(s?.id) ? { ...r, override: saved.get(s.id) } : r; };
    try {
      for (const r of rows) {
        const s = r.override ?? r.match;
        if (!r.selected || !isOnline(s) || saved.has(s.id)) continue;
        const id = await window.cue.songs.create({ title: s.title, author: s.author || null, copyright: s.copyright || null, sections: s.sections, arrangement: s.arrangement });
        saved.set(s.id, { id, title: s.title, author: s.author });
      }
    } catch (e) {
      setRows((prev) => prev.map(inLibrary));
      setError(e?.message || 'Could not save a song.');
      setStep('results');
      return;
    }
    const done = rows.map(inLibrary);
    const ids = done.filter((r) => r.selected && (r.override ?? r.match)).map((r) => (r.override ?? r.match).id);
    // Remember the operator's judgement: a pasted name they corrected (or a
    // check-this guess they ticked) is matched straight away next time.
    const pairs = done
      .filter((r) => r.selected && !r.lyrics && (r.override ?? r.match)
        && (r.override || r.confidence === 'low' || r.via === 'fuzzy'))
      .map((r) => ({ alias: r.input, songId: (r.override ?? r.match).id }));
    if (pairs.length) { try { await window.cue.songs.rememberAliases(pairs); } catch { /* best-effort */ } }
    try {
      await onAddManyToRundown(ids);
    } finally {
      onCancel();
    }
  }

  const selectedCount = rows.filter((r) => r.selected && (r.override ?? r.match)).length;
  const notFoundCount = rows.filter((r) => r.confidence === 'none' && !r.override).length;
  const uncheckedCount = rows.filter((r) => r.unchecked && !r.searching && !r.override).length;
  const onlineCount = rows.filter((r) => isOnline(r.override ?? r.match)).length;
  const checkCount = rows.filter((r) => r.confidence === 'low' && !r.override).length;
  const totalCount = rows.length;
  // Duplicate detection follows overrides: "Repeat of #N" for a song already above.
  const dupOf = (() => {
    const first = new Map();
    return rows.map((r, i) => {
      const id = (r.override ?? r.match)?.id;
      if (id == null) return null;
      if (first.has(id)) return first.get(id);
      first.set(id, i);
      return null;
    });
  })();
  const selectable = rows.filter((r) => r.override ?? r.match);
  const allSelected = selectable.length > 0 && selectable.every((r) => r.selected);

  return createPortal(
    <>
    <div
      className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50 p-4"
      onClick={step === 'matching' || step === 'adding' ? undefined : onCancel}
    >
      <div
        ref={trapRef} role="dialog" aria-modal="true"
        className="bg-surface-container-low border border-outline-variant/30 rounded-xl w-full max-w-[88rem] max-h-[88vh] flex flex-col shadow-2xl ring-1 ring-white/5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-lg py-md border-b border-outline-variant/20 bg-surface-container-high rounded-t-xl flex-shrink-0 flex items-center justify-between gap-md">
          <div className="flex items-center gap-sm min-w-0">
            <span className="material-symbols-outlined text-primary">format_list_bulleted_add</span>
            <div className="min-w-0">
              <h2 className="text-headline-md font-bold text-on-surface tracking-tight">Paste song list</h2>
              <p className="text-label-sm font-label-sm text-on-surface-variant">
                {step === 'input'
                  ? 'Titles or lyrics'
                  : step === 'matching'
                    ? 'Matching…'
                    : step === 'adding'
                      ? `Adding ${selectedCount} to rundown…`
                      : `${totalCount} song${totalCount === 1 ? '' : 's'} found · ${selectedCount} selected${checkCount ? ` · ${checkCount} to check` : ''}${onlineCount ? ` · ${onlineCount} found online, read before adding` : ''}${notFoundCount ? ` · ${notFoundCount} not in library` : ''}`
                }
              </p>
            </div>
          </div>
          <button title="Close" aria-label="Close"
            onClick={onCancel}
            disabled={step === 'matching' || step === 'adding'}
            className="btn-icon"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
          {(step === 'input' || step === 'matching') && (
            <>
              <div className="p-lg flex flex-col gap-md h-full flex-1 min-w-0 overflow-y-auto custom-scrollbar">
                <p className="text-body-md text-on-surface-variant">Singer names, keys and “x2” are ignored</p>
                <textarea
                  ref={textareaRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={step === 'matching'}
                  placeholder={"Praise\n1. Way Maker – Mary (Key: E)\n2. Goodness of God\n\nWorship\nAs the deer panteth for the water\nGHS 47"}
                  className="flex-1 min-h-[240px] bg-surface-container-lowest border border-outline-variant/30 rounded-lg p-md text-body-md text-on-surface leading-relaxed resize-none focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/20 disabled:opacity-50 placeholder:text-on-surface-variant/60"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleMatch();
                  }}
                />
                {error && (
                  <div className="flex items-start gap-sm px-md py-sm rounded-lg border border-error/40 bg-error/10 text-error">
                    <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
                    <p className="text-body-md">{error}</p>
                  </div>
                )}
              </div>
              <DetectedPane live={live} text={text} />
            </>
          )}

          {step === 'results' && (
            <>
              <div className="flex-1 min-w-0 overflow-y-auto custom-scrollbar px-lg py-sm space-y-xs">
                {rows.length === 0 && (
                  <div className="py-xl text-center text-body-md text-on-surface-variant">
                    No songs found
                  </div>
                )}
                {rows.length > 0 && (
                  <div className="flex items-center gap-md px-md py-xs">
                    <label className="flex items-center gap-sm cursor-pointer text-label-sm text-on-surface-variant hover:text-on-surface">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(e) => setRows((prev) => prev.map((r) => ((r.override ?? r.match) ? { ...r, selected: e.target.checked } : r)))}
                        className="accent-primary w-4 h-4 cursor-pointer"
                      />
                      {allSelected ? 'Deselect all' : 'Select all matched'}
                    </label>
                  </div>
                )}
                {rows.map((row, i) => (
                  <ResultRow
                    key={row.key}
                    index={i}
                    onFindOnline={(term) => findOnline([row], term, true)}
                    onCopyFrom={(site) => copyFrom(site, (row.query || row.input).split(/\s+[-–—|]\s+/)[0].trim(), row.key)}
                    copyingFrom={copying?.about === row.key ? copying.site : null}
                    dupOf={dupOf[i]}
                    onSplit={() => splitRow(i)}
                    row={row}
                    previewId={preview?.id ?? null}
                    onPreview={requestPreview}
                    onCreate={startCreate}
                    onChange={(updated) => setRows((prev) => prev.map((r, j) => (j === i ? updated : r)))}
                  />
                ))}
                <IgnoredLines lines={ignored} />
              </div>
              <PreviewPane song={previewData} loading={previewLoading} />
            </>
          )}

          {step === 'adding' && (
            <div className="flex flex-col items-center justify-center py-xl gap-md w-full">
              <span className="material-symbols-outlined text-primary text-5xl animate-spin" style={{ animationDuration: '1s' }}>
                progress_activity
              </span>
              <p className="text-body-md text-on-surface-variant">
                Adding {selectedCount} song{selectedCount === 1 ? '' : 's'} to rundown…
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-lg py-md border-t border-outline-variant/20 bg-surface-container-high rounded-b-xl flex-shrink-0 flex items-center justify-between gap-sm">
          <div className="flex items-center gap-sm min-w-0">
            {step === 'results' && (
              <button
                onClick={() => { looking.current++; cancelCopy(); setOffline(false); setStep('input'); setRows([]); setPreview(null); setError(null); }}
                className="btn btn-xs btn-ghost"
              >
                <span className="material-symbols-outlined text-[14px]">arrow_back</span>
                Edit
              </button>
            )}
            {step === 'results' && error && <p className="text-label-sm text-error truncate">{error}</p>}
            {step === 'results' && !error && (offline || uncheckedCount > 0) && (
              <p role="status" className="flex items-center gap-sm min-w-0 text-label-sm text-on-surface-variant">
                {offline && <span className="material-symbols-outlined text-[16px] shrink-0">cloud_off</span>}
                <span className="truncate">{offline ? `Can’t search online right now. ${uncheckedCount} not checked` : `Some sites didn’t answer for ${uncheckedCount} ${uncheckedCount === 1 ? 'song' : 'songs'}`}</span>
                <button onClick={checkRest} className="btn btn-xs btn-secondary shrink-0">Try again</button>
              </p>
            )}
          </div>
          <div className="flex items-center gap-sm shrink-0">
            <button
              onClick={onCancel}
              disabled={step === 'matching' || step === 'adding'}
              className="btn btn-ghost"
            >
              Cancel
            </button>
            {(step === 'input' || step === 'matching') && (
              <button
                onClick={handleMatch}
                disabled={!text.trim() || step === 'matching'}
                className="btn btn-primary"
              >
                {step === 'matching' && <span className="material-symbols-outlined text-[14px] animate-spin" style={{ animationDuration: '1s' }}>progress_activity</span>}
                {step === 'matching' ? 'Matching…' : 'Match songs'}
              </button>
            )}
            {step === 'results' && (
              <button
                onClick={handleAdd}
                disabled={selectedCount === 0}
                className="btn btn-go"
              >
                Add {selectedCount || ''} song{selectedCount === 1 ? '' : 's'} to rundown
              </button>
            )}
          </div>
        </div>
      </div>
    </div>

      {/* New-song editor — a SIBLING of the backdrop (not a child), so clicks inside
          it don't bubble through the React tree to the backdrop's onCancel. */}
      {creating && (
        <SongEditor
          song={{
            prefillTitle: creating.prefillTitle,
            prefillAuthor: creating.prefillAuthor,
            prefillCopyright: creating.prefillCopyright,
            prefillSections: creating.prefillSections,
            prefillArrangement: creating.prefillArrangement,
          }}
          onClose={() => setCreating(null)}
          onSave={async (newId) => {
            try {
              if (newId) {
                const full = await window.cue.songs.get(newId);
                if (full) {
                  const s = { id: full.id, title: full.title, author: full.author };
                  creating.apply?.(s);
                  previewCache.current.set(s.id, full);
                  requestPreview(s);
                }
              }
            } catch { /* keep the row unmatched if the lookup fails */ }
            setCreating(null);
          }}
        />
      )}
    </>,
    document.body
  );
}
