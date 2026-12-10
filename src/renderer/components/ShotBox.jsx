import React, { useState, useEffect, useCallback } from 'react';
import { fillPlaceholders } from './GraphicsEditor';
import { normalizeLookStyle } from '../utils/presentationThemes';
import { useToast } from './Toast';
import { cleanErrorMessage } from '../utils/errorMessage';
import {
  fireGraphic, hideGraphic, graphicLiveDests, readDestOverride, loadThemeBrand,
  SHOTBOX_PIN_KEY, normalizePins, shotBoxGraphics, shotLabel,
} from '../utils/graphicsFire';

// Docked shot box (audit G1): Scenes and broadcast graphics, one click each, always
// visible above the Library, so firing a lower third never means leaving the song
// search. Lyrics and graphics run at the same time; this keeps both in reach.
//   - Scenes: click = recall (same as its 1–9 key).
//   - Graphics: the ones pinned in the Graphics tab (every graphic when none are pinned).
//     Click takes it to air; click again (it shows red while live) takes it off.
// Fires through utils/graphicsFire.js, the Graphics tab's own path, so the destination
// override, theme brand and "what's live" (matched by graphic id) are identical.
// Collapsible to a single slim line; the state is remembered on this machine.

const COLLAPSE_KEY = 'cue.shotbox.collapsed';

export default function ShotBox({ activeServiceId }) {
  const toast = useToast();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const toggleCollapsed = () => setCollapsed((v) => {
    const next = !v;
    try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* private mode */ }
    return next;
  });

  const [scenes, setScenes] = useState([]);
  const loadScenes = useCallback(() => { window.cue.scenes.list().then((l) => setScenes(l || [])); }, []);
  useEffect(() => {
    loadScenes();
    window.addEventListener('cue:scenes-changed', loadScenes);
    return () => window.removeEventListener('cue:scenes-changed', loadScenes);
  }, [loadScenes]);

  const [graphics, setGraphics] = useState([]);
  const loadGraphics = useCallback(() => { window.cue.graphics.list().then((l) => setGraphics(l || [])); }, []);
  useEffect(() => {
    loadGraphics();
    window.addEventListener('cue:graphics-changed', loadGraphics);
    return () => window.removeEventListener('cue:graphics-changed', loadGraphics);
  }, [loadGraphics]);

  const [pins, setPins] = useState([]);
  useEffect(() => {
    window.cue.settings.get(SHOTBOX_PIN_KEY).then((v) => setPins(normalizePins(v)));
    const h = (e) => setPins(normalizePins(e.detail));
    window.addEventListener('cue:shotbox-pins', h);
    return () => window.removeEventListener('cue:shotbox-pins', h);
  }, []);

  const [overlay, setOverlay] = useState(null);
  useEffect(() => {
    window.cue.output.overlay?.get?.().then((o) => { if (o) setOverlay(o); });
    return window.cue.on('output:overlay-changed', (o) => setOverlay(o));
  }, []);

  const [brand, setBrand] = useState(null);
  useEffect(() => {
    let alive = true;
    loadThemeBrand(activeServiceId, normalizeLookStyle).then((b) => { if (alive) setBrand(b); });
    return () => { alive = false; };
  }, [activeServiceId]);

  const { pinnedOnly, items } = shotBoxGraphics(graphics, pins);
  const liveCount = items.filter((g) => graphicLiveDests(g, overlay).length > 0).length;

  function shoot(g) {
    if (graphicLiveDests(g, overlay).length > 0) hideGraphic(g, overlay);
    else fireGraphic(g, { dest: readDestOverride(), brand, fill: fillPlaceholders });
  }
  async function recall(scene) {
    try { await window.cue.scenes.apply(scene); }
    catch (e) { toast.error(`Scene “${scene.name}” didn’t apply: ${cleanErrorMessage(e)}`); }
  }

  const empty = scenes.length === 0 && items.length === 0;

  return (
    <div
      data-testid="shot-box"
      className="shrink-0 flex items-center gap-sm h-9 px-sm border-b border-outline-variant/20 bg-surface-container-low min-w-0"
    >
      <button
        onClick={toggleCollapsed}
        aria-expanded={!collapsed}
        title={collapsed ? 'Show the shot box: Scenes and graphics in one click' : 'Hide the shot box'}
        className="btn btn-xs btn-ghost shrink-0"
      >
        <span className="material-symbols-outlined text-[14px]">{collapsed ? 'chevron_right' : 'expand_more'}</span>
        Shot box
        {collapsed && liveCount > 0 && (
          <span className="flex items-center gap-[3px] text-secondary tabular-nums">
            <span className="w-[5px] h-[5px] rounded-full bg-secondary" />{liveCount} on
          </span>
        )}
      </button>

      {!collapsed && (
        <div className="flex-1 min-w-0 flex items-center gap-xs overflow-x-auto custom-scrollbar">
          {empty && (
            <span className="text-[12px] text-on-surface-variant/70 truncate">
              Save a Scene or make a graphic in the Graphics tab, and it appears here to fire in one click.
            </span>
          )}

          {scenes.map((scene) => (
            <button
              key={`s${scene.id}`}
              onClick={() => recall(scene)}
              title={`Recall the scene “${scene.name}”${scene.hotkey ? ` (key ${scene.hotkey})` : ''}`}
              className="btn btn-xs btn-toggle btn-toggle-outline shrink-0"
            >
              {scene.hotkey
                ? <span className="tabular-nums font-bold text-primary">{scene.hotkey}</span>
                : <span className="material-symbols-outlined text-[13px]">auto_awesome_motion</span>}
              <span className="truncate max-w-[120px]">{scene.name}</span>
            </button>
          ))}

          {scenes.length > 0 && items.length > 0 && <span className="w-px h-4 bg-outline-variant/40 shrink-0" />}

          {items.map((g) => {
            const live = graphicLiveDests(g, overlay).length > 0;
            const label = shotLabel(g);
            return (
              <button
                key={`g${g.id}`}
                onClick={() => shoot(g)}
                aria-pressed={live}
                title={live ? `“${label}” is on air. Click to take it off.` : `Put “${label}” on air`}
                className={`btn btn-xs btn-toggle btn-toggle-outline shrink-0 ${live ? '!border-secondary/80 !text-secondary bg-secondary/10' : ''}`}
              >
                {live
                  ? <span className="w-[6px] h-[6px] rounded-full bg-secondary dot-pulse shrink-0" />
                  : <span className="material-symbols-outlined text-[13px]">{g.kind === 'ticker' ? 'text_rotation_none' : g.kind === 'countdown' ? 'timer' : g.kind === 'custom' ? 'code' : 'branding_watermark'}</span>}
                <span className="truncate max-w-[140px]">{label}</span>
              </button>
            );
          })}

          {!pinnedOnly && items.length > 0 && (
            <span className="text-[11px] text-on-surface-variant/60 shrink-0 pl-xs" title="Pin graphics on their cards in the Graphics tab to show only those here">
              Pin graphics in the Graphics tab to choose
            </span>
          )}
        </div>
      )}
    </div>
  );
}
