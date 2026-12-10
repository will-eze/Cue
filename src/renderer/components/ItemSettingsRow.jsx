import React, { useState, useEffect } from 'react';
import ContextMenu from './ContextMenu';
import MediaPickerModal from './MediaPickerModal';
import { AutoAdvanceModal } from '../panels/RundownPanel';
import { useToast } from './Toast';
import { ensureThemeBg } from '../utils/ensureThemeBg';
import { isCuratedTheme } from '../utils/themeSort';
import {
  itemSettingsFor, backgroundSummary, themeSummary, advanceSummary, setItemBackgroundOverride,
} from '../utils/itemSettings';

// Item settings row under the preview monitor (audit H1): background override, per-item
// theme, auto-advance and loop for the item in PREVIEW, which used to be right-click
// only. Each chip shows the current state and opens the same picker / modal the rundown
// context menu uses, writing through the same services calls. Nothing here airs: a
// change reaches the screen the way it always has (the live theme re-send / next GO).
export default function ItemSettingsRow({ item, onRefresh }) {
  const toast = useToast();
  const [themes, setThemes] = useState([]);
  const [menu, setMenu] = useState(null);   // { x, y } theme menu anchor
  const [bgPicker, setBgPicker] = useState(false);
  const [advance, setAdvance] = useState(false);
  useEffect(() => {
    window.cue.themes.list()
      .then((list) => setThemes((list || []).filter((t) => (t.category || 'song') !== 'graphic')))
      .catch(() => {});
  }, [item?.id]);

  const has = itemSettingsFor(item);
  if (!item || !Object.values(has).some(Boolean)) return null;
  const chip = 'btn btn-xs btn-toggle btn-toggle-outline shrink-0 max-w-[180px]';
  const val = 'truncate min-w-0 text-on-surface';

  return (
    <div data-testid="item-settings" className="flex items-center gap-xs h-7 w-full min-w-0 overflow-x-auto custom-scrollbar flex-shrink-0">
      {has.background && (
        <button
          className={chip}
          disabled={!!item.song?.background_locked}
          title={item.song?.background_locked ? 'This song\'s background is locked' : 'Background for this item (overrides the theme)'}
          onClick={() => setBgPicker(true)}
        >
          <span className="material-symbols-outlined text-[13px]">wallpaper</span>
          <span className={val}>{backgroundSummary(item)}</span>
        </button>
      )}
      {has.theme && (
        <button
          className={chip}
          title="Theme for this item"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4 }); }}
        >
          <span className="material-symbols-outlined text-[13px]">palette</span>
          <span className={val}>{themeSummary(item, themes)}</span>
        </button>
      )}
      {has.advance && (
        <button
          className={`${chip} ${item.advance_seconds > 0 ? 'is-on' : ''}`}
          title="Auto-advance: step to the next slide on a timer"
          onClick={() => setAdvance(true)}
        >
          <span className="material-symbols-outlined text-[13px]">timer</span>
          <span className={val}>Auto {advanceSummary(item)}</span>
        </button>
      )}
      {has.loop && (
        <button
          className={`${chip} ${item.media_loop ? 'is-on' : ''}`}
          aria-pressed={!!item.media_loop}
          title={item.media_loop ? 'Loops when it reaches the end. Click to play once.' : 'Plays once. Click to loop it.'}
          onClick={async () => { await window.cue.services.setItemLoop(item.id, !item.media_loop); onRefresh?.(); }}
        >
          <span className="material-symbols-outlined text-[13px]">repeat</span>
          Loop {item.media_loop ? 'on' : 'off'}
        </button>
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            ...themes.filter((t) => isCuratedTheme(t) || t.id === item.theme_override_id).map((t) => ({
              label: t.id === item.theme_override_id ? `✓ ${t.name}` : t.name,
              onClick: async () => {
                setMenu(null);
                await ensureThemeBg(t, toast);
                await window.cue.services.setItemTheme(item.id, t.id);
                onRefresh?.();
              },
            })),
            ...(item.theme_override_id ? [{ separator: true }, {
              label: 'Reset to rundown theme',
              onClick: async () => { setMenu(null); await window.cue.services.setItemTheme(item.id, null); onRefresh?.(); },
            }] : []),
          ]}
        />
      )}
      {bgPicker && (
        <MediaPickerModal
          initialId={item.background_override?.id ?? null}
          onSelect={async (asset) => { await setItemBackgroundOverride(item, asset?.id ?? null); setBgPicker(false); onRefresh?.(); }}
          onClose={() => setBgPicker(false)}
        />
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
