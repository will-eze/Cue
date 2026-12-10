import { useEffect, useSyncExternalStore } from 'react';
import { createGuardState } from './guardState';

// Tracks how many modal-like components are currently mounted. The
// document-level operator shortcuts in OperatorView stand down while
// one is open so Esc/Space/G/arrows don't fire transport actions under
// an open modal (e.g. pressing Esc to close a song editor should
// not also blank the live program). Full-screen editors register with
// useEditorGuard instead (audit E1): still a modal for the bare keys, but
// the transport strip and the ⌘G / ⌘. chords keep working over them.
const state = createGuardState();

export function hasOpenModal() { return state.hasOpenModal(); }
export function onlyEditorsOpen() { return state.onlyEditorsOpen(); }

// Register the calling component as an open modal for its lifetime.
// Call unconditionally at the top of the component function (Rules of Hooks),
// before any early returns.
export function useModalGuard() {
  useEffect(() => state.open(), []);
}

// For the full-screen editors (song, scripture, presentation, graphics).
export function useEditorGuard() {
  useEffect(() => state.open({ editor: true }), []);
}

// Same as useModalGuard but only counts while `active` is true — for components
// that stay mounted while closed (e.g. a dropdown menu with an `open` prop).
export function useModalGuardWhile(active) {
  useEffect(() => (active ? state.open() : undefined), [active]);
}

// Re-renders when editors open/close: number of editors open right now.
export function useEditorsOpen() {
  return useSyncExternalStore(state.subscribe, state.editorsOpen);
}
