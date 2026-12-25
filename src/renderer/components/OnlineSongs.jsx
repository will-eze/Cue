import React, { createContext, forwardRef, useContext } from 'react';
import { Icon, useClickOrDouble } from '../ui/kit';
import { LIBRARY_HINT } from '../utils/libraryClick';
import { COPY_SITES } from '../utils/onlineSongs';

// Under the library's results, in the same list: the same search, online. A click reads the words, a double-click saves the song and adds it.
export const ROW = 46, BAR = 36;

// The library list draws only the rows in view, so what comes after them goes inside its scrolling box: one list, one scrollbar.
export const UnderList = createContext(null);
export const ListWithMore = forwardRef(function ListWithMore({ children, ...box }, ref) {
  return <div ref={ref} {...box}>{children}{useContext(UnderList)}</div>;
});

const firstLine = (text) => text.split('\n').find((l) => l.trim() && !/^\s*\[.*\]\s*$|^\s*\d+\.?\s*$|^\s*(verse|chorus|refrain|bridge|intro)\b[\s\d:.]*$/i.test(l)) || '';

function Row({ song, open, lit, saved, onOpen, onAdd }) {
  const click = useClickOrDouble(() => onOpen(song), () => onAdd(song));
  return (
    <button data-online-song onClick={click} title={LIBRARY_HINT.songs}
      style={{ height: ROW, ...(lit ? { background: '#1b335c', boxShadow: 'inset 0 0 0 1px #7db4ff' } : {}) }}
      className={`w-full flex items-center gap-md px-[12px] text-left border-b border-background cursor-pointer transition-colors ${open ? 'bg-surface-container-high' : 'hover:bg-surface-container-high/60'}`}>
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] leading-[18px] font-medium text-on-surface truncate">{song.title}</span>
        <span className="block text-[12px] leading-[16px] text-on-surface-variant truncate">{[song.artist, `“${firstLine(song.text).trim()}”`].filter(Boolean).join(' · ')}</span>
      </span>
      {saved ? <span className="flex items-center gap-xs shrink-0 text-[12px] text-tertiary"><Icon name="check" size={16} />In your library</span>
        : <span className="shrink-0 text-[12px] text-on-surface-variant">{song.site}</span>}
    </button>
  );
}

export default function OnlineSongs({ at, onSearch, openId, saved, onOpen, onAdd, waiting, onCopyFrom, onCancelCopy, litIdx }) {
  const { phase, songs, missed, q } = at;
  if (phase === 'idle') return null;
  const quiet = missed.length ? `${missed.join(', ')} didn’t answer` : '';
  const said = waiting ? `Copy the lyrics on ${waiting.site}, then come back here.`
    : phase === 'looking' && !songs.length ? 'Looking online…'
      : phase === 'offline' ? 'Can’t search online right now. Your library still works.'
        : phase === 'done' && !songs.length ? [at.had ? 'Nothing online that you don’t already have' : 'Not found online', quiet].filter(Boolean).join('. ')
          : ['Online', songs.length || null, quiet].filter(Boolean).join(' · ');
  return (
    <>
      {/* Stays in view at the foot of the panel until you reach it, then at the top while you read down */}
      <div data-online={phase} style={{ height: BAR }} className="sticky top-0 bottom-0 z-10 flex items-center gap-sm px-[12px] bg-surface-container-high">
        {phase === 'offline' && !waiting && <span className="flex text-on-surface-variant"><Icon name="cloud_off" size={16} /></span>}
        {phase === 'ready' && !waiting
          ? <button className="btn btn-xs btn-secondary min-w-0" onClick={onSearch}><Icon name="travel_explore" size={16} /><span className="truncate">Search online for “{q}”</span></button>
          : <span role="status" className="min-w-0 truncate text-[12px] text-on-surface-variant" title={said}>{said}</span>}
        {(phase === 'offline' || (phase === 'done' && missed.length > 0)) && !waiting && <button className="btn btn-xs btn-secondary shrink-0" onClick={onSearch}>Try again</button>}
        <span className="ml-auto flex items-center gap-xs shrink-0">
          {waiting ? <button className="btn btn-xs btn-ghost" onClick={onCancelCopy}>Cancel</button>
            : phase !== 'offline' && phase !== 'typing' && COPY_SITES.map((site) => (
              <button key={site} className="btn btn-xs btn-ghost" title={`Look for “${q}” on ${site} in your browser`} onClick={() => onCopyFrom(site)}><Icon name="open_in_new" size={14} />{site}</button>
            ))}
        </span>
      </div>
      {songs.map((s, i) => <Row key={s.id} song={s} open={openId === s.id} lit={i === litIdx} saved={saved.has(s.id)} onOpen={onOpen} onAdd={onAdd} />)}
    </>
  );
}
