// What is wrong right now, in words for the person at the desk: what happened, what the room sees, what to do.
// Pure, so it can be tested in plain node. Main gathers the facts (output/manager.js) and App.jsx shows one notice for each,
// which stays until it is put right or closed.
//   screens: [{ id, name, stopped }]   outputs with nothing on their screen. stopped: the screen is there, the output keeps failing
//   sound:   { from, to }              the output that should play the sound, and the name of the one playing it now
//   check:   [names]                   outputs put on a screen by its position alone, with one missing when Cue opened
//   files:   [{ path, name, kind, missing, lostOn: [names] }]   lostOn: the outputs that no longer show it
//   disk:    'full' | 'spare' | 'low' | null        backup: { full, last: Date | null } | null
export const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

const day = (d, now) => `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).replace(',', '')} at ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;

const WITHOUT = { // what an output shows once the file is lost, and what to do
  background: (on, s) => `${on} show${s} the words on a plain background. Choose another background for this item.`,
  clip: (on, s) => `${on} ha${s ? 's' : 've'} nothing to show. Go to the next item.`,
  slide: (on, s) => `${on} show${s} the slide without it.`,
  logo: (on, s) => `${on} show${s} no logo. Choose another in Settings.`,
  graphic: (on, s) => `${on} show${s} the graphic without it.`,
  music: () => 'The countdown carries on without its music.',
};

function file({ name, kind, missing, lostOn }) {
  const what = `${kind === 'logo' ? 'The logo ' : ''}“${name}”`;
  if (lostOn.length) return `${what} can’t be ${missing ? 'found' : 'opened'}. ${WITHOUT[kind](list(lostOn), lostOn.length === 1 ? 's' : '')}`;
  return `${what} has been deleted or moved. It is still ${kind === 'music' ? 'playing' : 'on the screens'} for now. Choose another before you use it again.`;
}

export function troubles({ screens = [], sound = null, check = [], files = [], disk = null, backup = null }, now = new Date()) {
  const out = screens.map((s) => {
    const moved = sound?.from === s.id ? (sound.to ? ` The sound now comes from ${sound.to}.` : ' No other screen can play the sound.') : '';
    return { id: `screen:${s.id}`, kind: 'error', screen: s.id, name: s.name, message: s.stopped
      ? `${s.name} keeps failing and has been stopped.${moved} Turn Outputs off and on, or restart Cue.`
      : `${s.name} has no screen. It comes back by itself when the screen is plugged in.${moved}` };
  });
  if (screens.length && check.length) out.push({ id: 'check', kind: 'error', message: `A screen was missing when Cue opened. Check that ${list(check)} ${check.length > 1 ? 'are on the right screens' : 'is on the right screen'}.` });
  for (const f of files) out.push({ id: `file:${f.path}`, kind: 'error', message: file(f) });
  if (disk === 'full') out.push({ id: 'disk', kind: 'error', message: 'This computer’s disk is full. The screens carry on, but Cue can’t save anything. Free up some space.' });
  if (disk === 'spare') out.push({ id: 'disk', kind: 'error', message: 'This computer’s disk is full. Cue opened with the last space it keeps back. Free up some more before you close it.' });
  if (disk === 'low') out.push({ id: 'disk', kind: 'info', message: 'Less than 2 GB is free on this computer. Free up some space, or Cue may not be able to save.' });
  if (backup) out.push({ id: 'backup', kind: 'info', message: `Cue couldn’t make a backup when it last closed${backup.full ? ', because the disk was full' : ''}. ${backup.last ? `The last good one is from ${day(backup.last, now)}.` : 'There is no older one.'}` });
  return out;
}
