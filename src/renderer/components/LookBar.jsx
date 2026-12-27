import React from 'react';
import { ThemeToggle } from './ThemeControls';

const SCREENS = [['fullscreen', 'Full screen'], ['lowerthird', 'Lower third']];

// Above the controls in the song and scripture editors: the screen being edited, whose look it has, and whether the
// lower third follows the full screen. onMatch(true | false) is the switch.
export default function LookBar({ screen, onScreen, status, note, resetLabel, onReset, separate, onMatch }) {
  return (
    <div className="flex items-center gap-x-md gap-y-xs px-md py-sm border-b border-outline-variant/30 bg-surface-container flex-wrap flex-shrink-0">
      <div role="tablist" aria-label="Screen to edit" className="flex gap-[2px] shrink-0">
        {SCREENS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={screen === id} onMouseDown={(e) => e.preventDefault()} onClick={() => onScreen(id)}
            className={`btn btn-sm btn-toggle ${screen === id ? 'is-on' : ''}`}>{label}</button>
        ))}
      </div>
      {screen === 'lowerthird' && onMatch && (
        <span className="flex items-center gap-sm shrink-0 text-[13px] text-on-surface">
          Match full screen<ThemeToggle label="Match full screen" on={!separate} onChange={onMatch} />
        </span>
      )}
      <span className="flex items-center gap-sm min-w-0 ml-auto h-7 text-[13px] text-on-surface-variant">
        <span className="truncate" data-look-status>{status}{note && ` · ${note}`}</span>
        {onReset && <button onMouseDown={(e) => e.preventDefault()} onClick={onReset} className="btn btn-sm btn-secondary shrink-0">{resetLabel}</button>}
      </span>
    </div>
  );
}

// In place of the controls when a theme decides the look, so nothing they did would show. choose: 'rundown' or an item's id
// (RundownPanel opens its theme window).
export function DecidedElsewhere({ text, choose, instead, onInstead }) {
  return (
    <div className="flex items-center gap-sm px-md py-md border-b border-outline-variant/30 bg-surface-container flex-wrap flex-shrink-0">
      <span className="text-[13px] text-on-surface mr-auto">{text}</span>
      <button onClick={() => chooseTheme(choose)} className="btn btn-sm btn-secondary shrink-0">Change theme…</button>
      <button onClick={onInstead} className="btn btn-sm btn-ghost shrink-0">{instead}</button>
    </div>
  );
}
export const chooseTheme = (which) => window.dispatchEvent(new CustomEvent('cue:choose-theme', { detail: which }));
