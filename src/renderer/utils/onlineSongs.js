import { useCallback, useEffect, useRef, useState } from 'react';

// Songs from the internet, for the library search. It only ever adds to the screen: the library's own results never wait for it.
//   phase: idle (nothing typed) · typing · ready (the library already found plenty: it asks only when pressed) · looking · done · offline
const IDLE = { q: '', phase: 'idle', songs: [], missed: [], had: 0 };
const PAUSE = 600, RETRY = 20000;
const sorted = (list = []) => { const songs = list.filter((s) => s.state !== 'same'); return { songs, had: list.length - songs.length }; }; // the library's own copy is already listed

export function useOnlineSongs(query, on, plenty) {
  const q = query.trim();
  const [at, setAt] = useState(IDLE);
  const turn = useRef(0), enough = useRef(plenty);
  enough.current = plenty;

  const run = useCallback(async (term, how, quiet) => {
    const mine = ++turn.current;
    if (!quiet) setAt({ ...IDLE, q: term, phase: 'looking' });
    const res = navigator.onLine === false ? { ok: false } : await window.cue.songs.scrapeSearch(term, how).catch(() => ({ ok: false }));
    if (turn.current !== mine) return;
    if (res.ok) setAt({ q: term, phase: 'done', ...sorted(res.results), missed: res.missed || [] });
    else setAt({ ...IDLE, q: term, phase: res.stale ? 'ready' : 'offline' });
  }, []);

  useEffect(() => {
    turn.current++;
    if (!on || q.length < 3) { setAt(IDLE); return undefined; }
    setAt({ ...IDLE, q, phase: 'typing' });
    const t = setTimeout(() => { if (enough.current) setAt({ ...IDLE, q, phase: 'ready' }); else run(q); }, PAUSE);
    return () => clearTimeout(t);
  }, [q, on, run]);

  // The library's own search came in late, and it was fewer after all.
  useEffect(() => { if (!plenty && at.phase === 'ready') run(at.q); }, [plenty]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => window.cue.on('songScrape:part', ({ query: term, results }) => {
    setAt((a) => (a.q === term && a.phase === 'looking' ? { ...a, ...sorted(results) } : a));
  }), []);

  // Still on screen when the network comes back: look again by itself. Wifi that never answers sends no such signal, so also try now and then.
  const down = at.phase === 'offline' ? at.q : null;
  useEffect(() => {
    if (!down) return undefined;
    const again = () => run(down, { again: true }, true);
    window.addEventListener('online', again);
    const t = setInterval(again, RETRY);
    return () => { window.removeEventListener('online', again); clearInterval(t); };
  }, [down, run]);

  return [at, () => run(q, { again: true })];
}

// Sites that only open for a person. Cue opens the search in their own browser. When they come back with lyrics copied, it has them.
const OPEN = {
  SongSelect: (q) => `https://songselect.ccli.com/search/results?search=${q}`,
  Genius: (q) => `https://genius.com/search?q=${q}`,
};
export const COPY_SITES = Object.keys(OPEN);

// -> [waiting: { site, title, about } | null, open(site, title, about), cancel]. onText(lyrics, waiting) runs once per visit.
export function useCopiedLyrics(onText) {
  const [waiting, setWaiting] = useState(null);
  const before = useRef(''), got = useRef(onText);
  got.current = onText;
  async function open(site, title, about) {
    before.current = await window.cue.youtube.readClipboard();
    setWaiting({ site, title, about });
    window.cue.openExternal(OPEN[site](encodeURIComponent(title)));
  }
  useEffect(() => {
    if (!waiting) return undefined;
    const look = async () => {
      const text = await window.cue.youtube.readClipboard();
      if (text === before.current || text.split('\n').filter((l) => l.trim()).length < 4) return;
      setWaiting(null);
      got.current(text, waiting);
    };
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [waiting]);
  return [waiting, open, () => setWaiting(null)];
}
