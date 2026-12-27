// Pure helpers for the operator transport bar's "on air but not on this screen"
// chips (stream, stage timer/message, broadcast graphics). No electron / DOM / Node
// deps so they are unit-testable in plain `node` (operator-status.test.mjs).

import { resolveActive } from './stage-schedule.js';

// 1:12:04 for an hour or more, 4:05 under an hour. Negative input clamps to 0.
export function formatElapsed(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

// MM:SS with a leading minus for an overrun (matches the Stage popover readout).
export function formatTimer(sec) {
  let s = Math.round(Number(sec) || 0);
  const neg = s < 0;
  s = Math.abs(s);
  return `${neg ? '-' : ''}${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// What the transport bar shows for the RTMP stream, from main's `stream:status`
// (`{ active, state, startedAt, detail }`; state is rtmp.js's idle | starting | live |
// reconnecting | error). Returns null when there is nothing to show.
//   tone: 'live' (red, on air) | 'warn' (connecting / reconnecting) | 'error'
// `endedWithError` is set by the caller when a stream that WAS active stopped on an
// error (e.g. the compositor kept crashing) — the online audience lost the feed, so
// it stays visible until the operator looks at it.
export function streamChip(status, now = Date.now(), endedWithError = false) {
  const st = status || {};
  if (!st.active) {
    if (endedWithError) return { tone: 'error', label: 'Stream stopped' };
    return null;
  }
  if (st.state === 'live') {
    const label = st.startedAt ? `Streaming ${formatElapsed(now - st.startedAt)}` : 'Streaming';
    return { tone: 'live', label };
  }
  if (st.state === 'error') return { tone: 'error', label: 'Stream error' };
  if (st.offSince) return { tone: 'warn', label: `Stream off for ${formatElapsed(now - st.offSince)}, reconnecting` }; // it was live
  if (st.state === 'reconnecting') return { tone: 'warn', label: 'Reconnecting…' };
  return { tone: 'warn', label: 'Starting stream…' };
}

// A window that covers GO (a new version) only opens when nothing is on: ms to wait first, or null for not now. Outputs off counts
// as the end after a minute: turning them off and on again is what Cue itself suggests when a screen fails.
export function quietIn({ displayMode, outputsEnabled, streaming }) {
  if (streaming) return null;
  if (displayMode === 'idle') return 0;
  return outputsEnabled ? null : 60000;
}

// Remaining seconds on the stage presenter timer (`{ totalSeconds, remainingSeconds,
// running, startedAt }` from main), recomputed from the absolute anchor.
export function stageTimerRemaining(timer, now = Date.now()) {
  if (!timer) return 0;
  if (timer.running && timer.startedAt) return (timer.remainingSeconds || 0) - (now - timer.startedAt) / 1000;
  return timer.remainingSeconds ?? timer.totalSeconds ?? 0;
}

// Stage button state: the running timer's readout, and whether a message is on the
// stage display (typed message, or a scheduled one inside its window right now).
export function stageChip(timer, message, scheduled, now = Date.now()) {
  const running = !!(timer && timer.running && timer.totalSeconds > 0);
  const remaining = running ? stageTimerRemaining(timer, now) : null;
  const typed = !!(message && String(message).trim());
  const sched = Array.isArray(scheduled) ? resolveActive(scheduled, now) : null;
  return {
    timerText: running ? formatTimer(remaining) : null,
    overrun: running && remaining < 0,
    messageUp: typed || !!sched,
  };
}

const OVERLAY_SLOTS = ['nameTitle', 'ticker', 'custom', 'countdown'];
const OVERLAY_KINDS = ['screen', 'ndi', 'stream'];

// Distinct broadcast graphics on air across every slot and destination kind. A
// graphic is identified by its `id` (never its text — two graphics sharing a body are
// still two graphics); the same graphic live on several kinds counts once. An ad-hoc
// fire with no id (the quick ticker) counts once per slot.
export function graphicsOnAir(overlay) {
  const seen = new Set();
  if (!overlay) return 0;
  for (const slot of OVERLAY_SLOTS) {
    const s = overlay[slot];
    if (!s) continue;
    for (const kind of OVERLAY_KINDS) {
      const occ = s[kind];
      if (!occ) continue;
      seen.add(`${slot}:${occ.id != null ? occ.id : 'adhoc'}`);
    }
  }
  return seen.size;
}

const SLOT_LABELS = { nameTitle: 'lower third', ticker: 'ticker', custom: 'custom graphic', countdown: 'countdown' };

// Which overlay slots have anything on air (any destination kind), as readable labels in
// a fixed order — for the transport-bar chip's tooltip ("lower third, ticker").
export function graphicsOnAirSlots(overlay) {
  if (!overlay) return [];
  return OVERLAY_SLOTS.filter((slot) => {
    const s = overlay[slot];
    return !!(s && OVERLAY_KINDS.some((k) => s[k]));
  }).map((slot) => SLOT_LABELS[slot]);
}
