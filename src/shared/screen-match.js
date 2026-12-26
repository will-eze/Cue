// Which connected display a screen output belongs on. Pure, so it can be tested in plain node.
//   output:   { id, bounds, displayId }   where it was set up, and the display it was last on since Cue started
//   outputs:  every screen output, this one included
//   displays: what is connected now, { id, bounds }
// The position decides, with one exception: unplug a projector and Windows slides the others along into its place. The unplugged
// output must not then land on top of a screen that has its own, and that screen's output must follow it.
const same = (a, b) => !!a && !!b && ['x', 'y', 'width', 'height'].every((k) => a[k] === b[k]);

export function displayFor(output, outputs, displays) {
  const at = displays.find((d) => same(d.bounds, output.bounds)), own = displays.find((d) => d.id === output.displayId);
  const lost = outputs.some((o) => o.displayId != null && !displays.some((d) => d.id === o.displayId)); // one was unplugged
  if (!lost || !at) return at || own || null;
  const anothers = outputs.some((o) => o.id !== output.id && o.displayId === at.id && !same(o.bounds, at.bounds));
  return own || (anothers ? null : at);
}
