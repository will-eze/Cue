import React, { useState, useCallback, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { useCopiedLyrics, COPY_SITES } from '../utils/onlineSongs';

// Online Song Finder — search by title/artist, clean the lyrics, edit them in place, then save into the
// library. SongSelect and Genius open in the operator's own browser: they copy the lyrics, and coming back here picks them up.
// copied: { text, title, site } opens straight on lyrics already copied. All scraping happens in main
// (window.cue.songs.scrape*); this is purely the search → pick → edit → save UI.
export default function SongScrapeModal({ copied, onClose, onSaved }) {
  useModalGuard();
  const [title, setTitle] = useState(copied?.title || '');
  const [artist, setArtist] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(null);   // null = not searched yet
  const [error, setError] = useState('');

  const [urlMode, setUrlMode] = useState(false);
  const [pageUrl, setPageUrl] = useState('');

  // The editable preview (populated after fetching a candidate / URL).
  const [loaded, setLoaded] = useState(null);      // { source }
  const [fetching, setFetching] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftAuthor, setDraftAuthor] = useState('');
  const [draftLyrics, setDraftLyrics] = useState('');
  const [saving, setSaving] = useState(false);


  const titleRef = useRef(null);
  const panelRef = useRef(null);
  useFocusTrap(panelRef);
  useEffect(() => { titleRef.current?.focus(); }, []);

  const runSearch = useCallback(async () => {
    const q = `${title} ${artist}`.trim();
    if (!q) return;
    setSearching(true); setError(''); setResults(null); setLoaded(null); cancelCopy();
    try {
      const res = await window.cue.songs.scrapeSearch(q);
      if (res.stale) return;
      if (!res.ok) { setError(res.error || 'Search failed.'); setResults([]); return; }
      setResults(res.results || []);
      if (res.results?.length) loadCandidate(res.results[0]); // the best match opens by itself; the list is there to swap
      if (!res.results?.length) setError(res.missed?.length ? `No matches, but ${res.missed.join(', ')} didn’t answer. Try again, or look on SongSelect or Genius.` : 'No matches found. Try a different title, or look on SongSelect or Genius.');
    } finally {
      setSearching(false);
    }
  }, [title, artist]);

  async function loadCandidate(candidate) {
    cancelCopy();
    setFetching(true); setError(''); setLoaded(null);
    try {
      const res = await window.cue.songs.scrapeFetch(candidate);
      if (!res.ok) { setError(res.error || 'Could not fetch the lyrics.'); return; }
      setLoaded({ source: res.source, id: candidate.id });
      setDraftTitle(res.title || candidate.title || '');
      setDraftAuthor(res.author || candidate.artist || '');
      setDraftLyrics(res.raw || '');
    } finally {
      setFetching(false);
    }
  }

  // Lyrics copied on SongSelect or Genius: show them.
  const [copying, copyFrom, cancelCopy] = useCopiedLyrics((text, { site }) => loadCandidate({ provider: 'text', text, title: title.trim(), artist: artist.trim(), url: site }));
  const openSite = (site) => { setError(''); setUrlMode(false); setLoaded(null); copyFrom(site, `${title} ${artist}`.trim()); };
  useEffect(() => { if (copied) loadCandidate({ provider: 'text', text: copied.text, title: copied.title, url: copied.site }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function loadFromUrl() {
    const url = pageUrl.trim();
    if (!/^https?:\/\//i.test(url)) { setError('Enter a valid http(s) lyrics page URL.'); return; }
    loadCandidate({ provider: 'url', url });
  }

  async function save() {
    if (!draftLyrics.trim()) { setError('Nothing to save. The lyrics are empty.'); return; }
    setSaving(true); setError('');
    try {
      // Re-parse the (possibly edited) lyrics text through the same pipeline so
      // sections reflect any operator edits, then create the song.
      const parsed = await window.cue.songs.scrapeFetch({
        provider: 'text', text: draftLyrics, title: draftTitle, artist: draftAuthor,
      });
      if (!parsed.ok) { setError(parsed.error || 'Could not parse the lyrics.'); return; }
      const id = await window.cue.songs.create({
        title: (draftTitle || 'Untitled').trim(),
        author: draftAuthor.trim() || null,
        copyright: parsed.copyright,
        sections: parsed.sections,
        arrangement: parsed.arrangement,
      });
      onSaved?.(id);
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-center justify-center p-lg"
      onClick={saving || fetching ? undefined : onClose}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Find Song Online" onClick={(e) => e.stopPropagation()}
        className="w-[920px] max-w-full h-[620px] max-h-full bg-surface-container-low rounded-xl border border-outline-variant/30 shadow-2xl ring-1 ring-white/5 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center gap-sm px-lg h-12 bg-surface-container-high border-b border-outline-variant/30 shrink-0">
          <span className="material-symbols-outlined text-primary">travel_explore</span>
          <span className="text-label-sm font-label-sm text-on-surface">Find Song Online</span>
          <button onClick={onClose} className="btn-icon ml-auto">
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Search bar */}
        <div className="px-lg py-sm border-b border-outline-variant/30 shrink-0 flex flex-col gap-sm">
          {!urlMode ? (
            <div className="flex items-end gap-sm">
              <label className="flex flex-col gap-[2px] flex-1">
                <span className="text-label-sm font-label-sm text-on-surface-variant">Song title</span>
                <input ref={titleRef} value={title} onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
                  placeholder="e.g. Oceans"
                  className="bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-1 text-body-md text-on-surface focus:outline-none focus:border-primary" />
              </label>
              <label className="flex flex-col gap-[2px] w-56">
                <span className="text-label-sm font-label-sm text-on-surface-variant">Artist (optional)</span>
                <input value={artist} onChange={(e) => setArtist(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
                  placeholder="e.g. Hillsong United"
                  className="bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-1 text-body-md text-on-surface focus:outline-none focus:border-primary" />
              </label>
              <button onClick={runSearch} disabled={searching || !`${title}${artist}`.trim()}
                className="btn btn-sm btn-primary">
                <span className="material-symbols-outlined text-[16px]">{searching ? 'hourglass_empty' : 'search'}</span>
                {searching ? 'Searching…' : 'Search'}
              </button>
            </div>
          ) : (
            <div className="flex items-end gap-sm">
              <label className="flex flex-col gap-[2px] flex-1">
                <span className="text-label-sm font-label-sm text-on-surface-variant">Lyrics page URL</span>
                <input value={pageUrl} onChange={(e) => setPageUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') loadFromUrl(); }}
                  placeholder="https://…  (AZLyrics, hymn sites, most lyrics pages)"
                  className="bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-1 text-body-md text-on-surface focus:outline-none focus:border-primary" />
              </label>
              <button onClick={loadFromUrl} disabled={fetching}
                className="btn btn-sm btn-primary">
                <span className="material-symbols-outlined text-[16px]">download</span> Fetch
              </button>
            </div>
          )}
          <div className="flex items-center gap-xs">
          {COPY_SITES.map((site) => (
            <button key={site} onClick={() => openSite(site)} disabled={!`${title}${artist}`.trim()} className="btn btn-xs btn-ghost">
              <span className="material-symbols-outlined text-[14px]">open_in_new</span>
              Find on {site}
            </button>
          ))}
          <button onClick={() => { setUrlMode((v) => !v); setError(''); }}
            className="btn btn-xs btn-ghost">
            <span className="material-symbols-outlined text-[14px]">{urlMode ? 'search' : 'link'}</span>
            {urlMode ? 'Search by title/artist instead' : 'Paste a lyrics URL instead'}
          </button>
          </div>
        </div>

        {/* Body: candidates | preview */}
        <div className="flex flex-1 min-h-0">
          {/* Candidates */}
          {!urlMode && (
            <div className="w-72 border-r border-outline-variant/30 overflow-y-auto shrink-0">
              {results === null ? (
                <Hint icon="search" text="Search for a song to see matches." />
              ) : results.length === 0 ? (
                <Hint icon="search_off" text="No matches." />
              ) : (
                <ul>
                  {results.map((r) => (
                    <li key={r.id}>
                      <button onClick={() => loadCandidate(r)}
                        className={`w-full flex items-center gap-sm px-sm py-sm text-left border-b border-outline-variant/20 hover:bg-surface-variant transition-colors cursor-pointer ${loaded?.id === r.id ? 'bg-primary/10' : ''}`}>
                        {r.thumb
                          ? <img src={r.thumb} alt="" className="w-9 h-9 rounded object-cover shrink-0 bg-black" />
                          : <span className="w-9 h-9 rounded bg-surface-container-high flex items-center justify-center shrink-0"><span className="material-symbols-outlined text-[16px] text-on-surface-variant/70">music_note</span></span>}
                        <span className="flex flex-col min-w-0">
                          <span className="text-body-md text-on-surface truncate">{r.title}</span>
                          <span className="text-label-sm font-label-sm text-on-surface-variant truncate">{[r.artist, r.state === 'same' ? 'Already in your library' : r.site].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Preview / edit */}
          <div className="flex-1 min-w-0 flex flex-col">
            {fetching ? (
              <Hint icon="hourglass_empty" spin text="Fetching lyrics…" />
            ) : copying ? (
              <Hint icon="content_copy" text={`Copy the lyrics on ${copying.site}, then come back here.`} />
            ) : !loaded ? (
              <Hint icon="lyrics" text={urlMode ? 'Paste a URL and Fetch to preview.' : 'Pick a result to preview and edit its lyrics.'} />
            ) : (
              <div className="flex flex-col flex-1 min-h-0 p-md gap-sm">
                <div className="flex gap-sm">
                  <label className="flex flex-col gap-[2px] flex-1">
                    <span className="text-label-sm font-label-sm text-on-surface-variant">Title</span>
                    <input value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)}
                      className="bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-1 text-body-md text-on-surface focus:outline-none focus:border-primary" />
                  </label>
                  <label className="flex flex-col gap-[2px] flex-1">
                    <span className="text-label-sm font-label-sm text-on-surface-variant">Author</span>
                    <input value={draftAuthor} onChange={(e) => setDraftAuthor(e.target.value)}
                      className="bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-1 text-body-md text-on-surface focus:outline-none focus:border-primary" />
                  </label>
                </div>
                <label className="flex flex-col gap-[2px] flex-1 min-h-0">
                  <span className="text-label-sm font-label-sm text-on-surface-variant">Lyrics</span>
                  <textarea value={draftLyrics} onChange={(e) => setDraftLyrics(e.target.value)}
                    spellCheck={false}
                    className="flex-1 min-h-0 resize-none bg-surface-container-lowest border border-outline-variant/30 rounded px-sm py-sm text-body-md text-on-surface font-mono leading-relaxed focus:outline-none focus:border-primary" />
                </label>
                {loaded.source && (
                  <p className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case truncate">
                    Source: {loaded.source}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-sm px-lg h-14 bg-surface-container-high border-t border-outline-variant/30 shrink-0">
          {error && <p className="text-label-sm font-label-sm text-error truncate">{error}</p>}
          <div className="ml-auto flex items-center gap-sm">
            <button onClick={onClose}
              className="btn btn-sm btn-ghost">
              Cancel
            </button>
            <button onClick={save} disabled={!loaded || saving || !draftLyrics.trim()}
              className="btn btn-sm btn-go">
              <span className="material-symbols-outlined text-[16px]">{saving ? 'hourglass_empty' : 'library_add'}</span>
              {saving ? 'Saving…' : 'Add to Library'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

function Hint({ icon, text, spin }) {
  return (
    <div className="flex flex-col items-center justify-center flex-1 h-full gap-sm text-on-surface-variant/70 px-lg text-center">
      <span className={`material-symbols-outlined text-4xl ${spin ? 'animate-spin' : ''}`}>{icon}</span>
      <span className="text-label-sm font-label-sm">{text}</span>
    </div>
  );
}
