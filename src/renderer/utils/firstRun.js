// First-run "Choose your output screen" (operator audit W5). A fresh install used
// to land on an amber "No screens" with the operator left to find Settings › Output
// Channels. Pure rules here (firstRun.test.mjs); FirstRunDisplayPicker does the IPC.

export const SETUP_DONE_KEY = 'setup_display_done';

// Show the picker only when nothing is set up to show the audience a picture: no
// screen channel has a display assigned (NDI-only rigs count as set up), and it has
// never been shown. `done` is saved the moment it opens, and at launch for any library
// that isn't brand new (initDb), so a relaunch or an update never brings it back.
export function firstRunNeeded({ channels = [], monitors = [], done = false } = {}) {
  if (done) return false;
  if ((channels || []).some((c) => c.type === 'ndi' && c.active)) return false;
  const screenIds = new Set((channels || []).filter((c) => c.type !== 'ndi').map((c) => c.id));
  return !(monitors || []).some((m) => screenIds.has(m.channel_id));
}

// Displays in the order to offer them: external displays first (the output screen is almost
// never the laptop's own screen), then the primary, which is NOT selectable — a
// full-screen output there would cover the operator's own window mid-service.
export function rankDisplays(displays = []) {
  const list = (displays || []).map((d) => ({ ...d, selectable: !d.primary }));
  return list.sort((a, b) => (a.primary === b.primary ? 0 : a.primary ? 1 : -1));
}

// Which channel the chosen display goes on: the first full-screen screen channel, or a
// new one to create. Never display_index — the monitor stores display_bounds.
export function planDisplaySetup(channels = []) {
  const existing = (channels || []).find((c) => c.type !== 'ndi' && (c.template || 'fullscreen') === 'fullscreen');
  if (existing) return { channelId: existing.id, create: null };
  return { channelId: null, create: { name: 'Main screen', type: 'screen', template: 'fullscreen' } };
}

export function monitorFor(display) {
  return { display_bounds: JSON.stringify(display.bounds), label: display.label || 'Output screen' };
}
