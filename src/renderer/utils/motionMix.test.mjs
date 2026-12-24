// Run with: node --experimental-detect-module src/renderer/utils/motionMix.test.mjs
import { turnColours, moreLike, surprise, pictureColours } from './motionMix.js';
let pass = 0, fail = 0;
const ok = (l, v, x = '') => { if (v) pass++; else { fail++; console.error(`✗ ${l}`, x); } };
const light = (c) => { const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return Math.max(...v) + Math.min(...v); };
const HEX = /^#[0-9a-f]{6}$/;

ok('red to green', turnColours(['#ff0000'], 120)[0] === '#00ff00'); ok('all the way round', turnColours(['#1d4a7a'], 360)[0] === '#1d4a7a');
const sets = [['#0a1424', '#1d4a7a', '#3a8fa3'], ['#1a0b14', '#6b2340', '#c0583f'], ['#0f1013', '#33373f', '#6a717d']];
ok('dark stays dark', turnColours(sets[0], 77).every((c, i) => Math.abs(light(c) - light(sets[0][i])) <= 3));

const shapes = ['waves', 'rays', 'dots', 'lines'].map((id) => ({ id })), moves = ['drift', 'rise', 'turn'].map((id) => ({ id })), from = { sets, shapes, moves };
const base = { speed: 1, scale: 1, x: 0, y: 0, angle: 0, softness: 0.2, darkness: 0.1, grain: 0 };
const kinds = { 'a design': { ...base, design: 'silk', colors: sets[0] }, 'one shape': { ...base, design: 'maker', colors: sets[0], layers: [{ shape: 'waves', move: 'drift', back: false }] },
  'two shapes, grey': { ...base, design: 'maker', colors: sets[2], layers: [{ shape: 'waves', move: 'drift' }, { shape: 'rays', move: 'rise', size: 1, strength: 0.5 }] } };
for (const [name, s] of Object.entries(kinds)) for (let i = 0; i < 200; i++) {
  const nine = moreLike(s, from), seen = new Set([s, ...nine].map((v) => JSON.stringify(v)));
  if (nine.length !== 9 || seen.size !== 10 || nine.some((v) => v.design !== s.design || !v.colors.every((c) => HEX.test(c)) || (s.layers ? v.layers.length < 1 || v.layers.length > 2 || v.layers[0].shape !== 'waves' : v.layers))) { ok(`nine of ${name}`, false, JSON.stringify(nine)); break; }
  if (i === 199) ok(name, true);
}
for (let i = 0; i < 200; i++) { const s = surprise(from); if (s.layers.length > 2 || !s.layers.every((l) => shapes.some((x) => x.id === l.shape))) ok('shuffle', false, JSON.stringify(s)); }

const pixels = (...runs) => runs.flatMap(([n, ...c]) => Array(n).fill(c.length > 3 ? c : [...c, 255]).flat());
const logo = pictureColours(pixels([900, 255, 255, 255], [60, 214, 40, 50], [40, 20, 60, 140])); // red and navy on white
ok('logo: dark first', light(logo[0]) < 72, logo); ok('logo: its red', logo.includes('#d62832'), logo); ok('logo: its navy', logo.includes('#143c8c'), logo);
ok('see-through is ignored', !pictureColours(pixels([900, 0, 255, 0, 0], [50, 200, 30, 30])).some((c) => c.startsWith('#00ff')));
ok('one colour still gives two', pictureColours(pixels([50, 255, 255, 255])).length === 2); ok('empty picture', pictureColours(pixels([50, 0, 0, 0, 0])) === null);
console.log(`motionMix: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
