// Unit tests for the shared graphics take/clear path and the shot box rules (audit G1).
// Run with: node src/renderer/utils/graphicsFire.test.mjs
import {
  applyThemeBrand, destToTarget, readDestOverride, graphicLiveDests, buildGraphicFire, buildGraphicHide,
  normalizePins, togglePin, shotBoxGraphics, shotLabel, fireGraphic, hideGraphic,
} from './graphicsFire.js';

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// destinations
ok('empty override → graphic default', destToTarget([], 'ndi') === 'ndi');
ok('all three → all', destToTarget(['screen', 'ndi', 'stream'], 'ndi') === 'all');
ok('one → string', destToTarget(['screen'], 'ndi') === 'screen');
ok('two → array', same(destToTarget(['ndi', 'stream'], 'x'), ['ndi', 'stream']));
ok('override read from storage', same(readDestOverride({ getItem: () => '["screen"]' }), ['screen']));
ok('bad storage JSON → []', same(readDestOverride({ getItem: () => '{oops' }), []));
ok('non-array storage → []', same(readDestOverride({ getItem: () => '{"a":1}' }), []));
ok('no storage → []', same(readDestOverride(null), []));

// brand
ok('no brand → style unchanged', same(applyThemeBrand({ a: 1 }, 'lower_third', null), { a: 1 }));
ok('accent applied to LT title only when opted in',
  applyThemeBrand({ accentSource: 'theme' }, 'lower_third', { accent: '#f00' }).title.color === '#f00'
  && applyThemeBrand({}, 'lower_third', { accent: '#f00' }).title === undefined);

// live matching is by id, per kind
const overlay = {
  nameTitle: { screen: { id: 1 }, ndi: { id: 1 }, stream: null },
  ticker: { screen: null, ndi: { id: 9 }, stream: null },
  custom: { screen: null, ndi: null, stream: null },
  countdown: { screen: null, ndi: null, stream: null },
};
const lt = { id: 1, kind: 'lower_third', name: 'Pastor', title: 'Lead', target: 'ndi', style_json: '{}' };
const lt2 = { id: 2, kind: 'lower_third', name: 'Pastor', title: 'Lead' };
ok('LT 1 live on screen + ndi', same(graphicLiveDests(lt, overlay), ['screen', 'ndi']));
ok('same text, other id → not live', same(graphicLiveDests(lt2, overlay), []));
ok('null overlay → not live', same(graphicLiveDests(lt, null), []));

// fire payloads
{
  const f = buildGraphicFire(lt, { dest: [] });
  ok('LT fires graphic.show to its saved target', f.method === 'graphic.show' && f.payload.target === 'ndi' && f.payload.id === 1 && f.payload.name === 'Pastor');
  ok('override wins', buildGraphicFire(lt, { dest: ['screen'] }).payload.target === 'screen');
  ok('no saved target → ndi', buildGraphicFire({ id: 3, kind: 'ticker', text: 'Hi' }).payload.target === 'ndi');
  ok('ticker → ticker.show', buildGraphicFire({ id: 3, kind: 'ticker', text: 'Hi', speed: 80 }).method === 'ticker.show');
  const cd = buildGraphicFire({ id: 4, kind: 'countdown', text: 'Starts in', style_json: JSON.stringify({ mode: 'countdown', durationSec: 300 }) });
  ok('countdown keeps authoring spec', cd.method === 'countdown.show' && cd.payload.durationSec === 300 && cd.payload.label === 'Starts in' && cd.payload.onEnd === 'hold');
  const cu = buildGraphicFire({ id: 5, kind: 'custom', html: '<b>{{name}}</b>', name: 'X' }, { fill: (h, g) => h.replace('{{name}}', g.name) });
  ok('custom fills placeholders', cu.method === 'graphic.showCustom' && cu.payload.html === '<b>X</b>');
  ok('auto-dismiss carried', buildGraphicFire({ id: 6, kind: 'lower_third', style_json: '{"autoDismissSec":8}' }).payload.autoDismissSec === 8);
  ok('unknown kind → null', buildGraphicFire({ id: 7, kind: 'weird' }) === null);
}

// hide targets only where it is live
ok('hide LT on both live kinds', same(buildGraphicHide(lt, overlay), { method: 'graphic.hide', target: ['screen', 'ndi'] }));
ok('hide ticker on ndi', same(buildGraphicHide({ id: 9, kind: 'ticker' }, overlay), { method: 'ticker.hide', target: 'ndi' }));
ok('hide not-live → null', buildGraphicHide(lt2, overlay) === null);

// fire / hide call window.cue.output
{
  const calls = [];
  globalThis.window = { cue: { output: {
    graphic: { show: (p) => calls.push(['show', p.target]), hide: (t) => calls.push(['hide', t]) },
  } } };
  fireGraphic(lt, { dest: ['stream'] });
  hideGraphic(lt, overlay);
  hideGraphic(lt2, overlay); // not live → no call
  ok('fire + hide hit the output API', same(calls, [['show', 'stream'], ['hide', ['screen', 'ndi']]]));
}

// pins
ok('normalize pins drops junk + dupes', same(normalizePins([3, '4', 3, 'x', -1, 0, 2.5, null]), [3, 4]));
ok('non-array pins → []', same(normalizePins('3'), []));
ok('toggle adds', same(togglePin([1], 2), [1, 2]));
ok('toggle removes', same(togglePin([1, 2], 1), [2]));
ok('toggle on junk', same(togglePin(null, '5'), [5]));

// shot box contents
{
  const gs = [lt, lt2, { id: 3, kind: 'ticker', text: 'Hi' }];
  ok('nothing pinned → every graphic', same(shotBoxGraphics(gs, []), { pinnedOnly: false, items: gs }));
  ok('pinned → only those, in pin order', same(shotBoxGraphics(gs, [3, 1]).items.map((g) => g.id), [3, 1]) && shotBoxGraphics(gs, [3, 1]).pinnedOnly);
  ok('stale pins dropped', same(shotBoxGraphics(gs, [99, 2]).items.map((g) => g.id), [2]));
  ok('only stale pins → every graphic', shotBoxGraphics(gs, [99]).pinnedOnly === false);
  ok('no graphics → empty', shotBoxGraphics(undefined, [1]).items.length === 0);
}
ok('label: LT name', shotLabel(lt) === 'Pastor');
ok('label: ticker text', shotLabel({ kind: 'ticker', text: 'Welcome' }) === 'Welcome');
ok('label: countdown fallback', shotLabel({ kind: 'countdown' }) === 'Countdown');
ok('label: custom label', shotLabel({ kind: 'custom', label: 'Bug' }) === 'Bug');
ok('label: null', shotLabel(null) === '');

console.log(`graphicsFire: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
