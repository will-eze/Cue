// Unit tests for Duplicate rundown (audit W1). Run with: node src/shared/rundown-copy.test.mjs
import { itemsToCopy, copyTitle, skippedCount, COPY_COLUMNS } from './rundown-copy.js';

let pass = 0, fail = 0;
const ok = (l, c) => { if (c) pass++; else { fail++; console.error(`✗ ${l}`); } };

const items = [
  { id: 5, order_index: 2, item_type: 'youtube', content: 'https://youtu.be/x', media_loop: 0 },
  { id: 3, order_index: 0, item_type: 'song', ref_id: 7, background_override_id: 4, theme_override_id: 9, advance_seconds: 8, advance_loop: 'item', advance_wrap: 0, notes: 'key of G', media_loop: 0 },
  { id: 4, order_index: 1, item_type: 'header', content: 'Word' },
  { id: 6, order_index: 3, item_type: 'media', ref_id: 11, media_loop: 1 },
  { id: 8, order_index: 4, item_type: 'live-input', content: '{"sourceName":"CAM"}' },
];
const out = itemsToCopy(items);
ok('YouTube cues are not copied', out.every((r) => r.item_type !== 'youtube') && out.length === 4);
ok('running order kept', out.map((r) => r.item_type).join() === 'song,header,media,live-input');
ok('order_index renumbered 0..n-1', out.map((r) => r.order_index).join() === '0,1,2,3');
ok('song keeps background, theme, auto-advance, notes',
  out[0].ref_id === 7 && out[0].background_override_id === 4 && out[0].theme_override_id === 9
  && out[0].advance_seconds === 8 && out[0].advance_loop === 'item' && out[0].advance_wrap === 0 && out[0].notes === 'key of G');
ok('header label kept', out[1].content === 'Word');
ok('media loop kept', out[2].media_loop === 1);
ok('live input descriptor kept', out[3].content === '{"sourceName":"CAM"}');
ok('defaults filled (loop 0, wrap 1)', out[1].media_loop === 0 && out[1].advance_wrap === 1);
ok('no ids or service ids leak into the copy', out.every((r) => !('id' in r) && !('service_id' in r)));
ok('every copy column present', out.every((r) => COPY_COLUMNS.every((c) => c in r)));
ok('source not mutated', items[0].item_type === 'youtube' && items[1].order_index === 0);
ok('empty / bad input', itemsToCopy(null).length === 0 && itemsToCopy([null]).length === 0);
ok('ties on order_index fall back to id', itemsToCopy([{ id: 2, order_index: 0, item_type: 'slide' }, { id: 1, order_index: 0, item_type: 'song' }])[0].item_type === 'song');
ok('skipped count', skippedCount(items) === 1 && skippedCount(undefined) === 0);

ok('title: first copy', copyTitle('Sunday service') === 'Sunday service (copy)');
ok('title: second copy', copyTitle('Sunday service', ['Sunday service (copy)']) === 'Sunday service (copy 2)');
ok('title: copy of a copy does not stack', copyTitle('Sunday service (copy)', ['Sunday service (copy)']) === 'Sunday service (copy 2)');
ok('title: copy 2 of copy 3', copyTitle('X (copy 3)', ['X (copy)', 'X (copy 2)']) === 'X (copy 3)');
ok('title: blank', copyTitle('') === 'Untitled rundown (copy)');

console.log(`rundown-copy: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
