// Unit tests for the first-run display picker (audit W5). Run with:
//   node src/renderer/utils/firstRun.test.mjs
import { firstRunNeeded, rankDisplays, planDisplaySetup, monitorFor } from './firstRun.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('fresh install: needed', firstRunNeeded({}));
ok('screen channel with no display: needed', firstRunNeeded({ channels: [{ id: 1, type: 'screen' }], monitors: [] }));
ok('screen channel with a display: not needed', !firstRunNeeded({ channels: [{ id: 1, type: 'screen' }], monitors: [{ channel_id: 1 }] }));
ok('monitor on a deleted channel does not count', firstRunNeeded({ channels: [{ id: 1, type: 'screen' }], monitors: [{ channel_id: 9 }] }));
ok('active NDI rig counts as set up', !firstRunNeeded({ channels: [{ id: 2, type: 'ndi', active: 1 }] }));
ok('inactive NDI does not', firstRunNeeded({ channels: [{ id: 2, type: 'ndi', active: 0 }] }));
ok('done / skipped: never again', !firstRunNeeded({ done: true }));

const ds = rankDisplays([
  { id: 1, primary: true, label: 'Built-in', bounds: { x: 0, y: 0, width: 1512, height: 982 } },
  { id: 2, primary: false, label: 'Projector', bounds: { x: 1512, y: 0, width: 1920, height: 1080 } },
]);
ok('external display first', ds[0].id === 2 && ds[0].selectable);
ok('primary last and not selectable', ds[1].id === 1 && !ds[1].selectable);
ok('only the laptop screen: nothing selectable', !rankDisplays([{ id: 1, primary: true }]).some((d) => d.selectable));
ok('no displays', rankDisplays(undefined).length === 0);

ok('reuses the first full-screen screen channel', same(planDisplaySetup([{ id: 4, type: 'ndi', template: 'fullscreen' }, { id: 5, type: 'screen', template: 'lowerthird' }, { id: 6, type: 'screen', template: 'fullscreen' }]), { channelId: 6, create: null }));
ok('no channel → create one', planDisplaySetup([]).create.template === 'fullscreen' && planDisplaySetup([]).create.type === 'screen');
ok('monitor stores bounds, not an index', same(monitorFor({ label: 'P', bounds: { x: 1, y: 2, width: 3, height: 4 } }), { display_bounds: '{"x":1,"y":2,"width":3,"height":4}', label: 'P' }));
console.log(`firstRun: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
