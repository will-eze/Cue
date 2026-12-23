// Where the operator was, so a reloaded operator window can pick up mid-service. The
// output windows survive an operator crash and stay on air, but the reloaded UI used to
// come back with nothing marked live: Space did nothing and there was no way to step on
// from the slide the room was looking at. Main keeps the last session in memory; this
// decides what of it still holds. Pure — it restores MARKERS only, and nothing here (or
// in its caller) may send to air.

export function makeSession({ serviceId, previewItemId, previewSlideIdx, liveItemId, liveSlideIdx, liveLtPage, liveScripture }) {
  return {
    serviceId: serviceId ?? null,
    previewItemId: previewItemId ?? null,
    previewSlideIdx: previewSlideIdx || 0,
    liveItemId: liveItemId ?? null,
    liveSlideIdx: liveSlideIdx || 0,
    liveLtPage: liveLtPage || 0,
    liveScripture: liveScripture || null,
  };
}

// session — what main remembered. state — outputManager.getState(). items — the
// reloaded rundown's items. slideCount(item) — slides the item has now.
// Returns { preview, live, liveScripture }, each null when it no longer holds: the
// output went idle, the item was deleted, or a slide index is past the end.
export function resumePlan(session, state, items, slideCount = () => Infinity) {
  const none = { preview: null, live: null, liveScripture: null };
  if (!session) return none;
  const at = (id, idx) => {
    const item = (items || []).find((i) => i.id === id && i.item_type !== 'header');
    if (!item) return null;
    return { itemId: id, slideIdx: Math.max(0, Math.min(idx || 0, slideCount(item) - 1)) };
  };
  const onAir = !!state?.livePayload && state.displayMode !== 'idle';
  const live = onAir && !session.liveScripture ? at(session.liveItemId, session.liveSlideIdx) : null;
  return {
    preview: at(session.previewItemId, session.previewSlideIdx),
    live: live && { ...live, ltPage: live.slideIdx === session.liveSlideIdx ? session.liveLtPage : 0 },
    liveScripture: onAir ? session.liveScripture : null,
  };
}
