// What's New, shown once after an update. Newest first. Written for whoever runs the service: what they
// can do now, or what no longer goes wrong. No file names, no setting names, nothing about how it was built.
export const SEEN_KEY = 'whats_new_seen';

export const RELEASES = [
  {
    version: '37.14.0',
    items: [
      { icon: 'travel_explore', title: 'Find songs you don’t have yet', text: 'Search the Song Library as usual. If a song isn’t there, Cue looks online and lists what it finds under your own. Double-click one to save it and add it to the rundown.' },
      { icon: 'palette', title: 'Style each screen its own way', text: 'The full screen and the lower third can now look different, in themes, songs and scripture. Give the lower third its own colour, or no bar at all.' },
      { icon: 'verified_user', title: 'Your service keeps going', text: 'Unplug a screen and the sound carries on. Delete a background video by mistake and it stays up behind the words. If the internet drops during a stream, Cue reconnects by itself.' },
      { icon: 'notifications_active', title: 'Cue tells you what’s wrong', text: 'If a screen, a file or a backup needs attention, a plain message says so and stays until it’s sorted.' },
      { icon: 'text_fields', title: 'No more clipped letters', text: 'Slanted, outlined and shadowed words now show in full on every screen.' },
    ],
  },
];

const parts = (v) => String(v || '').split('.').map(Number);
const newer = (a, b) => { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };

// The releases to show someone who last saw `seen`. Someone from before this page existed sees the newest only.
export function newsSince(seen, releases = RELEASES) {
  return seen ? releases.filter((r) => newer(r.version, seen)) : releases.slice(0, 1);
}
