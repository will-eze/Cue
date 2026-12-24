// The stage display's layout: a list of boxes in percent of a 1920x1080 frame, text sizes in px of that
// frame. Main cleans every layout through here on its way in and out of the database, so a setting that
// isn't kept below never reaches a screen. Drawn by src/output/stage-core.js.
export const clampPct = (v, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d; };
export function normBox(b, def) {
  b = b || {};
  return { x: clampPct(b.x, def.x), y: clampPct(b.y, def.y), w: clampPct(b.w, def.w || 100), h: clampPct(b.h, def.h || 100) };
}

export const DEFAULT_STAGE_LAYOUT = {
  elements: [
    { id: 'clock',   type: 'clock',          x: 2.5, y: 2.5,  w: 30.5, h: 12, hour12: true, showSeconds: true },
    { id: 'timer',   type: 'timer',          x: 34.5, y: 2.5, w: 31,   h: 12, showBar: true },
    { id: 'video',   type: 'videoCountdown', x: 67,  y: 2.5,  w: 30.5, h: 12 },
    { id: 'current', type: 'currentText',    x: 2.5, y: 16,   w: 95,   h: 54, align: 'center', color: '#ffffff', fit: 'auto', showRef: true },
    { id: 'next',    type: 'nextText',       x: 2.5, y: 71.5, w: 95,   h: 14, color: 'rgba(255,255,255,0.4)', align: 'center' },
    { id: 'message', type: 'message',        x: 2.5, y: 87.5, w: 95,   h: 10, align: 'center' },
  ],
};

// The settings each element has besides its box and alignment, with their defaults.
const FIT = { fit: 'auto', fontPx: 48 };
const SETTINGS = {
  currentText: { color: '#ffffff', fit: 'auto', fontPx: 88, showRef: true },
  nextText: { label: '', color: 'rgba(255,255,255,0.4)', fit: 'auto', fontPx: 26 },
  clock: { label: '', hour12: true, showSeconds: true, ...FIT },
  timer: { label: '', showBar: true, ...FIT },
  elapsedTimer: { label: '', ...FIT },
  videoCountdown: { label: '', ...FIT },
  message: { fontPx: 28 },
  staticText: { text: 'Text', color: '#e2e2e8', fit: 'auto', fontPx: 32 },
};

let seq = 1;
function normElement(e) {
  const settings = e && SETTINGS[e.type];
  if (!settings) return null;
  const out = {
    id: typeof e.id === 'string' && e.id ? e.id : `el_${Date.now()}_${seq++}`, type: e.type,
    ...normBox(e, { x: 0, y: 0, w: 30, h: 12 }),
    align: ['left', 'center', 'right'].includes(e.align) ? e.align : 'center',
  };
  for (const [k, d] of Object.entries(settings)) {
    if (k === 'fit') out.fit = e.fit === 'fixed' ? 'fixed' : 'auto';
    else if (k === 'fontPx') out.fontPx = Number(e.fontPx) > 0 ? Math.min(400, Number(e.fontPx)) : d;
    else out[k] = typeof e[k] === typeof d ? e[k] : d;
  }
  return out;
}
export function normalizeStageLayout(L) {
  const els = (L && Array.isArray(L.elements) ? L.elements : []).map(normElement).filter(Boolean);
  return { elements: els.length ? els : DEFAULT_STAGE_LAYOUT.elements.map(normElement) };
}
