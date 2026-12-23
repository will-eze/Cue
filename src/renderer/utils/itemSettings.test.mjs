// Unit tests for the preview item settings row (audit H1). Run with:
//   node src/renderer/utils/itemSettings.test.mjs
import { itemSettingsFor, backgroundSummary, themeSummary, advanceSummary, setItemBackgroundOverride } from './itemSettings.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('song: background, theme, advance', same(itemSettingsFor({ item_type: 'song' }), { background: true, theme: true, loop: false, advance: true }));
ok('scripture: background, theme, advance', same(itemSettingsFor({ item_type: 'scripture' }), { background: true, theme: true, loop: false, advance: true }));
ok('media: loop + advance', same(itemSettingsFor({ item_type: 'media' }), { background: false, theme: false, loop: true, advance: true }));
ok('youtube: loop + advance', itemSettingsFor({ item_type: 'youtube' }).loop);
ok('slide: advance only', same(itemSettingsFor({ item_type: 'slide' }), { background: false, theme: false, loop: false, advance: true }));
ok('header: nothing', !Object.values(itemSettingsFor({ item_type: 'header' })).some(Boolean));
ok('no item: nothing', !Object.values(itemSettingsFor(null)).some(Boolean));

ok('bg: from theme', backgroundSummary({}) === 'From theme');
ok('bg: override filename', backgroundSummary({ background_override: { filename: 'sky.jpg' } }) === 'sky.jpg');
ok('bg: locked song wins', backgroundSummary({ song: { background_locked: 1 }, background_override: { filename: 'x' } }) === 'Locked');
ok('theme: inherit', themeSummary({}) === 'Same as rundown');
ok('theme: named', themeSummary({ theme_override_id: 3 }, [{ id: 3, name: 'Night' }]) === 'Night');
ok('theme: unknown id', themeSummary({ theme_override_id: 9 }, []) === 'Custom');
ok('advance: off', advanceSummary({}) === 'Off' && advanceSummary({ advance_seconds: 0 }) === 'Off');
ok('advance: seconds', advanceSummary({ advance_seconds: 8 }) === '8s');
ok('advance: looping item', advanceSummary({ advance_seconds: 5, advance_loop: 'item' }) === '5s · loop');

{
  const calls = [];
  globalThis.window = { cue: { services: { setItemBackground: async (...a) => calls.push(['item', ...a]) }, songs: { setBackground: async (...a) => calls.push(['song', ...a]) } } };
  await setItemBackgroundOverride({ id: 4, item_type: 'song', song: { id: 7 } }, 12);
  await setItemBackgroundOverride({ id: 5, item_type: 'scripture' }, null);
  ok('song override writes item + song; scripture item only', same(calls, [['item', 4, 12], ['song', 7, 12], ['item', 5, null]]));
}
console.log(`itemSettings: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
