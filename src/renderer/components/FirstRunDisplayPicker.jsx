import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { SETUP_DONE_KEY, firstRunNeeded, rankDisplays, planDisplaySetup, monitorFor } from '../utils/firstRun';

// First-run "Choose your output screen" (audit W5). Shown on a first install and never again. Picking a display puts a full-screen output on
// it (a screen channel + a monitor keyed by display_bounds).
// Settings › Output Channels is always there for anything more.
export default function FirstRunDisplayPicker({ onDone }) {
  const [state, setState] = useState(null); // null = checking; { displays } when shown
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [done, channels, monitors, displays] = await Promise.all([
      window.cue.settings.get(SETUP_DONE_KEY),
      window.cue.output.channels.list(),
      window.cue.output.monitors.list(),
      window.cue.output.screens.list(),
    ]);
    if (!firstRunNeeded({ channels, monitors, done: done === true })) { setState(false); return; }
    setState({ displays: rankDisplays(displays), channels });
    await window.cue.settings.set(SETUP_DONE_KEY, true); // once, even if Cue is closed with this open
  }, []);
  const refresh = async () => { const displays = rankDisplays(await window.cue.output.screens.list()); setState((s) => ({ ...s, displays })); };
  useEffect(() => { load().catch(() => setState(false)); }, [load]);

  function finish() {
    setState(false);
    onDone?.();
  }

  async function choose(display) {
    setBusy(true); setError('');
    try {
      const plan = planDisplaySetup(state.channels);
      const channelId = plan.channelId ?? (await window.cue.output.channels.create(plan.create)).id;
      await window.cue.output.monitors.create(channelId, monitorFor(display));
      finish();
    } catch (e) {
      setError(`Couldn't set up that display: ${e?.message || e}. You can do it in Settings › Output Channels.`);
    } finally { setBusy(false); }
  }

  if (!state) return null;
  return <Dialog state={state} busy={busy} error={error} onChoose={choose} onRefresh={refresh} onSkip={finish} />;
}

function Dialog({ state, busy, error, onChoose, onRefresh, onSkip }) {
  useModalGuard();
  const panelRef = useRef(null);
  useFocusTrap(panelRef);
  const any = state.displays.some((d) => d.selectable);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Choose your output screen"
        data-testid="first-run-display"
        className="w-[520px] max-w-[92vw] bg-surface-container-high border border-outline-variant/40 rounded-xl ring-1 ring-white/5 shadow-2xl p-lg flex flex-col gap-md"
      >
        <div className="flex items-center gap-sm">
          <span className="material-symbols-outlined text-[20px] text-tertiary">cast</span>
          <h2 className="text-body-lg text-on-surface font-medium">Choose your output screen</h2>
        </div>
        <p className="text-label-sm text-on-surface-variant -mt-xs">Change it any time in Settings › Output Channels</p>
        <div className="flex flex-col gap-xs">
          {state.displays.map((d) => (
            <button
              key={d.id}
              disabled={!d.selectable || busy}
              onClick={() => onChoose(d)}
              title={d.selectable ? `Show the output on ${d.label}` : 'This is the screen Cue is running on. A full-screen output here would cover Cue.'}
              className="btn btn-secondary justify-start h-auto py-sm text-left"
            >
              <span className="material-symbols-outlined text-[18px]">{d.primary ? 'laptop_mac' : 'tv'}</span>
              <span className="flex-1 min-w-0">
                <span className="block truncate leading-snug text-on-surface">{d.label}</span>
                <span className="block text-[11px] text-on-surface-variant">
                  {d.bounds?.width}×{d.bounds?.height}{d.primary ? ' · this screen (Cue is here)' : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
        {!any && (
          <p className="text-label-sm text-on-surface-variant">
            Only this screen is connected. Plug in your output screen, then press Check again.
          </p>
        )}
        {error && <p className="text-label-sm text-error">{error}</p>}
        <div className="flex items-center justify-end gap-sm">
          <button onClick={onRefresh} disabled={busy} className="btn btn-ghost mr-auto">
            <span className="material-symbols-outlined text-[16px]">refresh</span>Check again
          </button>
          <button onClick={onSkip} disabled={busy} className="btn btn-secondary">Skip, I'll set it up later</button>
        </div>
      </div>
    </div>
  );
}
