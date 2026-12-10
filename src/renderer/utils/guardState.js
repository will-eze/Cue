// Counts behind useModalGuard / useEditorGuard (modalGuard.js), kept free of React so
// the rules are unit-testable (guardState.test.mjs).
//
// Every modal-like component counts as a modal; the bare operator keys stand down while
// any is open. The full-screen EDITORS (song, scripture, presentation, graphics) also
// count as editors (audit E1): while the only things open are editors, the transport
// strip shows over them and the deliberate ⌘G / ⌘. / ⌘⇧. chords still work, so fixing a
// typo on the live song never costs the operator GO or Clear. A picker or menu opened
// from inside an editor makes it "more than editors" and the chords stand down again.
export function createGuardState() {
  let modals = 0;
  let editors = 0;
  const listeners = new Set();
  const emit = () => { for (const fn of listeners) fn(); };
  return {
    open({ editor = false } = {}) {
      modals++; if (editor) editors++;
      emit();
      let closed = false;
      return () => {
        if (closed) return; // idempotent: React strict-mode double cleanup can't go negative
        closed = true;
        modals--; if (editor) editors--;
        emit();
      };
    },
    hasOpenModal: () => modals > 0,
    editorsOpen: () => editors,
    // Only editors open (≥1): the transport strip + ⌘ chords are live.
    onlyEditorsOpen: () => editors > 0 && modals === editors,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
