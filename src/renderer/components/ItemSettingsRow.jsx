import React, { useState } from 'react';
import { AutoAdvanceModal } from '../panels/RundownPanel';
import { itemSettingsFor, advanceSummary } from '../utils/itemSettings';

// Under the preview monitor: auto-advance and loop for the item in Preview, with the same window the rundown's
// right-click uses. Its look isn't here: the rundown has one Theme button (RundownTheme.jsx).
export default function ItemSettingsRow({ item, onRefresh }) {
  const [advance, setAdvance] = useState(false);
  const has = itemSettingsFor(item);
  if (!item || !Object.values(has).some(Boolean)) return null;
  const chip = 'btn btn-xs btn-toggle btn-toggle-outline text-on-surface shrink-0 max-w-[220px]';
  const name = 'font-medium opacity-75 mr-[2px]';
  const val = 'truncate min-w-0 leading-4';

  return (
    <div data-testid="item-settings" className="item-settings flex items-center gap-xs h-7 w-full min-w-0 overflow-x-auto custom-scrollbar flex-shrink-0">
      {has.advance && (
        <button
          className={`${chip} ${item.advance_seconds > 0 ? 'is-on' : ''}`}
          title="Next slide on a timer"
          onClick={() => setAdvance(true)}
        >
          <span className={val}><span className={name}>Auto-advance</span> {advanceSummary(item)}</span>
        </button>
      )}
      {has.loop && (
        <button
          className={`${chip} ${item.media_loop ? 'is-on' : ''}`}
          aria-pressed={!!item.media_loop}
          title={item.media_loop ? 'Play once' : 'Loop'}
          onClick={async () => { await window.cue.services.setItemLoop(item.id, !item.media_loop); onRefresh?.(); }}
        >
          <span className="material-symbols-outlined text-[13px]">repeat</span>
          Loop {item.media_loop ? 'on' : 'off'}
        </button>
      )}

      {advance && (
        <AutoAdvanceModal
          item={item}
          onApply={async (seconds, loop, wrap) => {
            await window.cue.services.setItemAdvance(item.id, seconds, loop, wrap);
            setAdvance(false);
            onRefresh?.();
          }}
          onClose={() => setAdvance(false)}
        />
      )}
    </div>
  );
}
