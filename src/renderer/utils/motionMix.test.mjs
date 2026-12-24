// Run with: node --experimental-detect-module src/renderer/utils/motionMix.test.mjs
import { turnColours, moreLike, surprise, pictureColours } from './motionMix.js';
let pass = 0, fail = 0;
const ok = (l, v, x = '') => { if (v) pass++; else { fail++; console.error(`✗ ${l}`, x); } };
const light = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) + Math.min(...v); };
const HEX = /^#[0-9a-f]{6}$/;

ok('red to green', turnColours(['#ff0000'], 120)[0] === '#00ff00'); ok('all the way round', turnColours(['#1d4a7a'], 360)[0] === '#1d4a7a');
const sets = [['#0a1424', '#1d4a7a', '#3a8fa3'], ['#1a0b14', '#6b2340', '#c0583f'], ['#0f1013', '#33373f', '#6a717d']];
ok('dark stays dark', turnColours(sets[0], 77).every((c, i) => Math.abs(light(c) - light(sets[0][i])) <= 3));

const layer = (type, extra) => ({ type, on: true, opacity: 100, scale: 100, turn: 0, x: 0, y: 0, seed: 0, amount: 50, count: 3, ...extra });
const own = [['amount', 'Amount', 0, 100, 50], ['count', 'Count', 1, 7, 3, '']], layers = ['cross', 'dust', 'haze', 'rays', 'stars', 'bokeh', 'embers', 'beams', 'leak'].map((id) => ({ id, own })), filters = ['ribbed', 'ripple', 'blur', 'mirror', 'tiles', 'prism'].map((id) => ({ id, own: own.slice(0, 1) }));
const from = { sets, layers, filters, most: 6 }, kinds = { 'one layer': { colors: sets[0], layers: [layer('cross')], filters: [] }, 'full, with a filter, grey': { colors: sets[2], layers: ['cross', 'dust', 'haze', 'rays', 'stars', 'bokeh'].map((t) => layer(t)), filters: [{ type: 'ribbed', amount: 50 }] } };
const right = (l) => l.opacity <= 100 && l.scale <= 400 && Math.abs(l.turn) <= 180 && (l.amount == null || (l.amount >= 0 && l.amount <= 100 && l.count >= 1 && l.count <= 7 && Number.isInteger(l.count)));
for (const [name, s] of Object.entries(kinds)) for (let i = 0; i < 300; i++) {
  const nine = moreLike(s, from), seen = new Set([s, ...nine].map((v) => JSON.stringify(v)));
  if (nine.length !== 9 || seen.size !== 10 || nine.some((v) => !v.colors.every((c) => HEX.test(c)) || v.layers.length < 1 || v.layers.length > 6 || v.layers[0].type !== 'cross' || !v.layers.every((l) => l.scale == null || right(l)))) { ok(`nine of ${name}`, false, JSON.stringify(nine)); break; }
  if (i === 299) ok(name, true);
}
for (let i = 0; i < 200; i++) { const { settings: s } = surprise(Object.values(kinds).map((settings) => ({ settings })), from); if (!s.layers.every(right) || !s.colors.every((c) => HEX.test(c))) { ok('shuffle', false, JSON.stringify(s)); break; } }

const pixels = (...runs) => runs.flatMap(([n, ...c]) => Array(n).fill(c.length > 3 ? c : [...c, 255]).flat());
const logo = pictureColours(pixels([900, 255, 255, 255], [60, 214, 40, 50], [40, 20, 60, 140])); // red and navy on white
ok('logo: dark first', light(logo[0]) < 72, logo); ok('logo: its red', logo.includes('#d62832'), logo); ok('logo: its navy', logo.includes('#143c8c'), logo);
ok('see-through is ignored', !pictureColours(pixels([900, 0, 255, 0, 0], [50, 200, 30, 30])).some((c) => c.startsWith('#00ff')));
ok('one colour still gives two', pictureColours(pixels([50, 255, 255, 255])).length === 2); ok('empty picture', pictureColours(pixels([50, 0, 0, 0, 0])) === null);
console.log(`motionMix: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
