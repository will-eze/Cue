import React from 'react';
import { BACKGROUNDS, backgroundOf } from '../utils/themeSort';

// Pick a kind of background above a list of themes. Only offers kinds the list has, and the one that is on.
export default function BackgroundFilter({ themes, value, onChange, className = '' }) {
  const n = {};
  for (const t of themes) { const k = backgroundOf(t); n[k] = (n[k] || 0) + 1; }
  const kinds = BACKGROUNDS.filter(([k]) => n[k] || k === value);
  if (kinds.length < 2 && value === 'all') return null;
  return (
    <div role="group" aria-label="Background" className={`flex items-center flex-wrap gap-[2px] ${className}`}>
      {[['all', 'All backgrounds'], ...kinds].map(([k, label]) => (
        <button key={k} data-background={k} onClick={() => onChange(k)} aria-pressed={value === k} className={`btn btn-xs btn-toggle ${value === k ? 'is-on' : ''}`}>
          {label}{k !== 'all' && <span className="tabular-nums opacity-70 ml-[5px]">{n[k] || 0}</span>}
        </button>
      ))}
    </div>
  );
}
