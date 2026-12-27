import React, { useEffect, useState } from 'react';
import { streamChip, stageChip, graphicsOnAir, graphicsOnAirSlots } from '../../shared/operator-status';
import { clearAllGraphics } from '../utils/clearAllGraphics';

// "On air, but not on this screen" (operator audit V1–V3): the RTMP stream, the stage
// display's timer/message and the broadcast graphics all reach an audience without
// showing on the Operator view. These live in the App transport bar. The decisions
// (labels, tones, counts) are the pure, unit-tested helpers in shared/operator-status.js.

// Re-render once a second while `active` (elapsed / remaining readouts). Off otherwise,
// so an idle bar doesn't tick.
function useTick(active) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setN((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [active]);
}

const TONES = {
  live:  'border-secondary/60 bg-secondary-container/40 text-on-secondary-container hover:bg-secondary-container/60',
  warn:  'border-yellow-400/70 bg-yellow-400/15 text-yellow-300 hover:bg-yellow-400/25',
  error: 'border-error/60 bg-error-container/30 text-error hover:bg-error-container/50',
};

// V1 — streaming state. Red "Streaming 1:12:04" while live, yellow while starting or
// reconnecting, red-error when the stream errored or was stopped by a crash (that one
// stays up until clicked, because the online audience lost the feed). Click → Stream tab.
export function StreamStatusChip({ onOpen }) {
  const [status, setStatus] = useState(null);
  const [stoppedOnError, setStoppedOnError] = useState(false);
  useEffect(() => {
    let alive = true;
    window.cue.output.stream?.status?.().then((s) => { if (alive && s) setStatus(s); }).catch(() => {});
    const off = window.cue.on('stream:status', (s) => {
      if (!s) return;
      setStatus((prev) => ({ ...(prev || {}), ...s }));
      if (s.active) setStoppedOnError(false);
      else if (s.stoppedOnError) setStoppedOnError(true);
    });
    return () => { alive = false; off?.(); };
  }, []);

  const chip = streamChip(status, Date.now(), stoppedOnError);
  useTick(chip?.tone === 'live' || !!status?.offSince);
  if (!chip) return null;

  const detail = status?.detail ? ` ${status.detail}.` : '';
  return (
    <button
      onClick={() => { setStoppedOnError(false); onOpen?.(); }}
      title={`${chip.label}.${detail} Click to open the Stream tab.`}
      className={`btn btn-xs border min-w-0 shrink ${TONES[chip.tone]}`}
    >
      <span className="material-symbols-outlined text-[14px] shrink-0" style={{ fontVariationSettings: "'FILL' 1" }}>
        {chip.tone === 'live' ? 'sensors' : chip.tone === 'warn' ? 'sync' : 'error'}
      </span>
      {chip.tone === 'live' && <span aria-hidden="true" className="w-[5px] h-[5px] rounded-full bg-secondary shrink-0" />}
      <span className="truncate min-w-0 tabular-nums">{chip.label}</span>
    </button>
  );
}

// V2 — stage display state for the Stage button: the running presenter timer's readout
// and whether a message (typed, or a scheduled one inside its window) is on the stage
// display. Same IPC the Stage popover uses; main pushes on every change.
export function useStageStatus() {
  const [timer, setTimer] = useState(null);
  const [message, setMessage] = useState('');
  const [scheduled, setScheduled] = useState([]);
  useEffect(() => {
    let alive = true;
    const st = window.cue.output.stage;
    st?.getTimer?.().then((t) => { if (alive) setTimer(t || null); }).catch(() => {});
    st?.getMessage?.().then((m) => { if (alive) setMessage(m?.text || ''); }).catch(() => {});
    st?.getSchedule?.().then((s) => { if (alive) setScheduled(s || []); }).catch(() => {});
    const offT = window.cue.on('stage:timer', (t) => setTimer(t || null));
    const offM = window.cue.on('stage:message', (m) => setMessage(m?.text ?? ''));
    const offS = window.cue.on('stage:schedule', (m) => setScheduled(m?.scheduled || []));
    return () => { alive = false; offT?.(); offM?.(); offS?.(); };
  }, []);
  // Tick while a timer runs, or while scheduled messages can still come into their window.
  useTick(!!timer?.running || scheduled.length > 0);
  return stageChip(timer, message, scheduled, Date.now());
}

// V3 — broadcast graphics on air. Counted by graphic id across every slot and
// destination (never by text). Program Clear doesn't take these down, so the chip
// carries its own ✕ — the Graphics tab's "Clear all" path, with the same confirm step.
export function GraphicsOnAirChip() {
  const [overlay, setOverlay] = useState(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    let alive = true;
    window.cue.output.overlay?.get?.().then((o) => { if (alive && o) setOverlay(o); }).catch(() => {});
    const off = window.cue.on('output:overlay-changed', (o) => setOverlay(o));
    return () => { alive = false; off?.(); };
  }, []);

  const count = graphicsOnAir(overlay);
  useEffect(() => { if (count === 0) setConfirm(false); }, [count]);
  if (!count) return null;

  const slots = graphicsOnAirSlots(overlay);
  return (
    <div
      className="min-w-0 shrink flex items-center gap-xs h-7 pl-sm pr-[2px] rounded-md border border-secondary/50 bg-secondary-container/20 text-[12px] font-semibold text-on-secondary-container"
      title={`On air: ${slots.join(', ')}. Clear (Esc) doesn't take broadcast graphics down.`}
    >
      <span className="material-symbols-outlined text-[14px] shrink-0">layers</span>
      {/* While confirming, the label itself becomes the question (no run-on text). */}
      <span className={`truncate min-w-0 tabular-nums ${confirm ? 'text-on-surface' : ''}`}>
        {confirm ? `Take ${count === 1 ? 'it' : `all ${count}`} off air?` : `Graphics · ${count} on`}
      </span>
      {confirm ? (
        <>
          <button onClick={() => { setConfirm(false); clearAllGraphics(); }} className="btn btn-xs btn-secondary shrink-0">Clear</button>
          <button onClick={() => setConfirm(false)} className="btn btn-xs btn-ghost shrink-0">Cancel</button>
        </>
      ) : (
        <button
          onClick={() => setConfirm(true)}
          title="Take all broadcast graphics off air"
          aria-label="Take all broadcast graphics off air"
          className="btn-icon btn-icon-sm"
        >
          <span className="material-symbols-outlined text-[14px]">close</span>
        </button>
      )}
    </div>
  );
}
