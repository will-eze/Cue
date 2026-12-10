// How a saved broadcast graphic goes on and off air. ONE path shared by the Graphics
// tab and the operator's docked shot box (audit G1), so a Take from either place sends
// the same payload to the same destinations and both light up the same "live" state.
// Pure except fireGraphic / hideGraphic (which call window.cue only when invoked), so
// the rules are unit-testable in node (graphicsFire.test.mjs).

// Inject the active theme's BRAND (accent colour + optional font) into a graphic's
// style at fire-time, so broadcast overlays cohere with the program theme without
// coupling to the per-slide bus (§ graphics↔theme correlation). Only fields the graphic
// opted into are touched: accent when style.accentSource === 'theme' (the default for
// NEW graphics — the accent is the title/message colour), font when fontSource === 'theme'.
// Resolved from the RUNDOWN theme → app default, at fire time only (never re-styles on air).
export function applyThemeBrand(style, kind, brand) {
  if (!brand) return style;
  const useAccent = style.accentSource === 'theme' && brand.accent;
  const useFont = style.fontSource === 'theme' && brand.font;
  if (!useAccent && !useFont) return style;
  const s = { ...style };
  if (kind === 'lower_third') {
    if (useAccent) s.title = { ...(s.title || {}), color: brand.accent };
    if (useFont) { s.name = { ...(s.name || {}), fontFamily: brand.font }; s.title = { ...(s.title || {}), fontFamily: brand.font }; }
  } else if (kind === 'countdown') {
    if (useAccent) s.message = { ...(s.message || {}), color: brand.accent };
    if (useFont) { s.time = { ...(s.time || {}), fontFamily: brand.font }; s.message = { ...(s.message || {}), fontFamily: brand.font }; }
  } else if (kind === 'ticker') {
    if (useFont) s.fontFamily = brand.font; // ticker text is white; accent left to the bar
  }
  return s;
}

export function parseGraphicStyle(g) {
  try { return g.style_json ? (typeof g.style_json === 'string' ? JSON.parse(g.style_json) : g.style_json) : {}; }
  catch { return {}; }
}

// Destination override — a toggleable SET of kinds. Empty set = "As saved" (use each
// graphic's saved target). Any combination is allowed (e.g. Online + Stream).
export const DEST_KINDS = ['screen', 'ndi', 'stream'];
export const DEST_OVERRIDE_KEY = 'cue.graphics.destOverride';
// Collapse a kind set to a fire target: empty → fall back; all three → 'all'; one →
// the string; otherwise the array of kinds (the overlay bus accepts kind arrays).
export const destToTarget = (dest, fallback) =>
  dest.length === 0 ? fallback
  : dest.length === DEST_KINDS.length ? 'all'
  : dest.length === 1 ? dest[0]
  : [...dest];

// The operator's current destination override (persisted by the Graphics tab).
export function readDestOverride(storage = globalThis.localStorage) {
  try { const s = storage?.getItem(DEST_OVERRIDE_KEY); const v = s ? JSON.parse(s) : []; return Array.isArray(v) ? v : []; }
  catch { return []; }
}

// Each overlay slot holds one occupant per destination kind: { screen, ndi, stream }.
export const SLOT_BY_KIND = { lower_third: 'nameTitle', ticker: 'ticker', countdown: 'countdown', custom: 'custom' };

// Which destination kinds this saved graphic is currently live on (match by id, never
// content — two graphics sharing a body would both light up). Ad-hoc fires (the quick
// ticker) carry no id, so no saved graphic falsely matches.
export function graphicLiveDests(g, overlay) {
  const slot = overlay?.[SLOT_BY_KIND[g?.kind]];
  if (!slot) return [];
  return DEST_KINDS.filter((k) => slot[k] && slot[k].id === g.id);
}

// The output call that takes `g` to air: { method, payload } where method names a
// window.cue.output function path. `fill` = GraphicsEditor's fillPlaceholders (custom
// HTML), passed in so this module stays React-free.
export function buildGraphicFire(g, { dest = [], brand = null, fill = (h) => h } = {}) {
  const target = destToTarget(dest, g?.target || 'ndi');
  const style = applyThemeBrand(parseGraphicStyle(g), g.kind, brand);
  const autoDismissSec = Number(style.autoDismissSec) || 0;
  const bgPath = g.background_path || null;
  const bgFit = style.bgFit || null;
  if (g.kind === 'lower_third') return { method: 'graphic.show', payload: { id: g.id, name: g.name, title: g.title, style, target, autoDismissSec, bgPath, bgFit } };
  if (g.kind === 'ticker') return { method: 'ticker.show', payload: { id: g.id, text: g.text, speed: g.speed, style, target, autoDismissSec, bgPath, bgFit } };
  if (g.kind === 'countdown') return { method: 'countdown.show', payload: {
    id: g.id, mode: style.mode, source: style.source, durationSec: style.durationSec,
    targetClock: style.targetClock, format: style.format, showSeconds: style.showSeconds,
    label: g.text || '', endMessage: style.endMessage || '', onEnd: style.onEnd || 'hold',
    onEndMediaId: style.onEndMediaId || null,
    audioMediaId: style.audioMediaId || null, audioLoop: !!style.audioLoop,
    style: { time: style.time, message: style.message }, target, bgPath, bgFit,
  } };
  if (g.kind === 'custom') return { method: 'graphic.showCustom', payload: { id: g.id, html: fill(g.html, g), target, autoDismissSec, bgPath, bgFit } };
  return null;
}

// The output call that takes `g` off the destinations it is live on, or null.
export function buildGraphicHide(g, overlay) {
  const dests = graphicLiveDests(g, overlay);
  if (!dests.length) return null;
  const target = destToTarget(dests, dests[0]); // all kinds → 'all', one → string, else array
  const method = g.kind === 'lower_third' ? 'graphic.hide'
    : g.kind === 'ticker' ? 'ticker.hide'
    : g.kind === 'countdown' ? 'countdown.hide'
    : g.kind === 'custom' ? 'graphic.hideCustom' : null;
  return method ? { method, target } : null;
}

function callOutput(method, arg) {
  const [ns, fn] = method.split('.');
  return window.cue.output[ns][fn](arg);
}
export function fireGraphic(g, opts) {
  const f = buildGraphicFire(g, opts);
  if (f) callOutput(f.method, f.payload);
}
export function hideGraphic(g, overlay) {
  const h = buildGraphicHide(g, overlay);
  if (h) callOutput(h.method, h.target);
}

// Active theme brand (accent + display font) for graphics that opt into inheriting it:
// the rundown theme → app default. Async (reads settings/themes over IPC).
export async function loadThemeBrand(activeServiceId, normalizeLookStyle) {
  try {
    let themeId = null;
    if (activeServiceId) themeId = (await window.cue.services.get(activeServiceId))?.theme_id || null;
    if (!themeId) themeId = Number(await window.cue.settings.get('default_theme_id')) || null;
    if (!themeId) return null;
    const t = (await window.cue.themes.list()).find((x) => x.id === themeId);
    const norm = t?.style_json ? (normalizeLookStyle(JSON.parse(t.style_json)) || {}) : {};
    return { accent: norm.accent?.color || null, font: norm.fontFamily || null };
  } catch { return null; }
}

// ── Shot box (audit G1) ─────────────────────────────────────────────────────
// Graphics pinned to the shot box are stored as an id list in settings
// (`shotbox_graphic_ids`) — no schema change. With nothing pinned the box shows every
// saved graphic, so it is useful before any setup.
export const SHOTBOX_PIN_KEY = 'shotbox_graphic_ids';

export function normalizePins(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) { const n = Number(x); if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n); }
  return out;
}

export function togglePin(pins, id) {
  const p = normalizePins(pins);
  const n = Number(id);
  return p.includes(n) ? p.filter((x) => x !== n) : [...p, n];
}

// What the shot box lists: pinned graphics in pin order (stale ids dropped), or every
// graphic when nothing that still exists is pinned.
export function shotBoxGraphics(graphics, pins) {
  const list = Array.isArray(graphics) ? graphics : [];
  const p = normalizePins(pins);
  const byId = new Map(list.map((g) => [g.id, g]));
  const pinned = p.map((id) => byId.get(id)).filter(Boolean);
  return pinned.length ? { pinnedOnly: true, items: pinned } : { pinnedOnly: false, items: list };
}

// Short button label for a graphic in the shot box.
export function shotLabel(g) {
  if (!g) return '';
  if (g.kind === 'ticker') return g.label || g.text || 'Ticker';
  if (g.kind === 'countdown') return g.label || g.text || 'Countdown';
  if (g.kind === 'custom') return g.label || g.name || 'Custom';
  return g.name || g.label || 'Lower third';
}
