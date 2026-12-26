// When to try a dropped stream again, and how to tell that it dropped. Pure, so it can be tested in plain node.
export const TRIES = 5, STUCK_MS = 15000;

// Milliseconds to wait before attempt number `tries`, or null to give up. A stream that never started has a wrong address or key.
// One that was on air is tried for as long as it takes: the internet can be off for ten minutes, and nobody is watching for it.
export function retryIn(tries, wasLive) {
  if (!wasLive && tries > TRIES) return null;
  return Math.min(3000 * 2 ** (tries - 1), wasLive ? 10000 : 30000);
}

// Follows ffmpeg's own count of the frames it has sent. When the internet drops, the connection often just goes quiet: ffmpeg waits
// for minutes and Cue would call that live.
export function watchFrames(now) {
  let frames = -1, moved = now;
  return {
    saw(text, t) { const n = Number([...text.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1] ?? -1); if (n > frames) { frames = n; moved = t; } },
    stuck: (t) => t - moved > STUCK_MS,
  };
}
