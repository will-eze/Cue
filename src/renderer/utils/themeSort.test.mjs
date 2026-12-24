// Run with: node --experimental-detect-module src/renderer/utils/themeSort.test.mjs
import fs from 'node:fs';
import { backgroundOf, BACKGROUNDS } from './themeSort.js';
let pass = 0, fail = 0;
const is = (l, a, b) => { if (a === b) pass++; else { fail++; console.error(`✗ ${l}: ${a}, not ${b}`); } };
const t = (style, more = {}) => ({ style_json: style && JSON.stringify(style), ...more });

is('moving', backgroundOf(t({ bgMotion: { design: 'silk' } })), 'motion');
is('built-in video', backgroundOf(t({ bgRef: 'waves.mp4' })), 'video');
is('built-in photo', backgroundOf(t({ bgRef: 'hills.jpg' })), 'photo');
is('gradient', backgroundOf(t({ bgCss: 'linear-gradient(#000,#111)' })), 'gradient');
is('older slide theme gradient', backgroundOf(t({ bg: 'radial-gradient(#000,#111)' })), 'gradient');
is('one colour', backgroundOf(t({ bgCss: '#0f3d3e' })), 'plain');
is('nothing saved', backgroundOf(t(null)), 'plain');
is('broken style', backgroundOf({ style_json: '{' }), 'plain');
is('own video', backgroundOf(t(null, { background_path: '/m/a.MOV' })), 'video');
is('own motion', backgroundOf(t(null, { background_path: 'C:\\m\\a.motion' })), 'motion');
is('own photo beats the gradient it came from', backgroundOf(t({ bgCss: 'linear-gradient(#000,#111)' }, { background_path: '/m/a.jpg' })), 'photo');
const dir = new URL('../../../resources/themes/', import.meta.url), kinds = new Set(BACKGROUNDS.map((b) => b[0]));
for (const f of fs.readdirSync(dir)) is(f, kinds.has(backgroundOf(t(JSON.parse(fs.readFileSync(new URL(f, dir))).style))), true);

console.log(`themeSort: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
