// Unit tests for the preview item settings row (audit H1). Run with:
//   node src/renderer/utils/itemSettings.test.mjs
import { itemSettingsFor, advanceSummary, hasOwnLook, itemTitle, stem } from './itemSettings.js';
let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok('song: advance', same(itemSettingsFor({ item_type: 'song' }), { loop: false, advance: true }));
ok('scripture: advance', same(itemSettingsFor({ item_type: 'scripture' }), { loop: false, advance: true }));
ok('media: loop + advance', same(itemSettingsFor({ item_type: 'media' }), { loop: true, advance: true }));
ok('youtube: loop + advance', itemSettingsFor({ item_type: 'youtube' }).loop);
ok('slide: advance only', same(itemSettingsFor({ item_type: 'slide' }), { loop: false, advance: true }));
ok('header: nothing', !Object.values(itemSettingsFor({ item_type: 'header' })).some(Boolean));
ok('no item: nothing', !Object.values(itemSettingsFor(null)).some(Boolean));

ok('advance: off', advanceSummary({}) === 'Off' && advanceSummary({ advance_seconds: 0 }) === 'Off');
ok('advance: seconds', advanceSummary({ advance_seconds: 8 }) === '8s');
ok('advance: looping item', advanceSummary({ advance_seconds: 5, advance_loop: 'item' }) === '5s · loop');

ok('look: a plain song follows the rundown', !hasOwnLook({ item_type: 'song', song: {}, sections: [{ style_json: null }, { style_json: '{"runs":[{}],"textBox":{}}' }] }));
ok('look: theme, background, saved style, pinned background', [{ theme_override_id: 3 }, { background_override_id: 4 }, { item_type: 'song', sections: [{ style_json: '{"fontFamily":"Lato"}' }] }, { item_type: 'song', song: { background_locked: 1 } }].every(hasOwnLook));
ok('names', itemTitle({ song: { title: 'Abide' } }) === 'Abide' && stem('Harvest 1.5.jpg') === 'Harvest 1.5' && stem('Fire') === 'Fire');
console.log(`itemSettings: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
