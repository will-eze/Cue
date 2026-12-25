// Writes the theme families that sit on motion backgrounds, one file per colour.   node scripts/build-motion-themes.mjs
// Backgrounds are the general ones in src/output/motion-layers.js, set up around centred words: flames, horizons and
// ridges stay under them. Special Sundays are left to "Make a theme". Then: npm run check:themes
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../resources/themes'), START = 51; // file numbers and order in the list
const stars = (opacity, amount = 45) => ({ type: 'stars', opacity, amount, dust: 0 }), dust = (opacity) => ({ type: 'dust', opacity });
// name, font, size, line spacing, background, versions: name and colours (base, deep, mid, light), more style
const FAMILIES = [
  ['Harbour', 'Lato', 88, 1.16, { look: 'sunset-sea', glow: 25, layers: [{ type: 'sky', height: 28, sun: 22 }, { type: 'water', line: 24, shine: 75 }] },
    { Blue: ['#040b18', '#123a63', '#3f86b8', '#d3ebf7'], Rose: ['#0d0610', '#6a1f3b', '#cf5f48', '#ffc9a0'], Slate: ['#07090c', '#2a3541', '#6f8394', '#e3eaee'] }],
  ['Northlight', 'Jost', 88, 1.14, { look: 'northern-lights', darkness: 12 },
    { Green: ['#02060f', '#0f8f6a', '#2b8fb8', '#8fd6a0'], Rose: ['#08040e', '#a8325e', '#5a3fa0', '#f0a0b8'], Amber: ['#0a0604', '#b8641a', '#8a2f3a', '#ffd08a'] }],
  ['Firmament', 'Poppins', 80, 1.2, { look: 'heavens-open', darkness: 24 },
    { Blue: ['#020614', '#0b2f8f', '#2f7df0', '#dcecff'], Gold: ['#0f0703', '#8a430c', '#e0953a', '#ffe6b0'], Silver: ['#050709', '#2f3d4c', '#8b9bab', '#f4f8fb'] }],
  ['Canopy', 'Montserrat', 84, 1.14, { look: 'golden-light', darkness: 18, saturation: 82, edges: 25 },
    { Green: ['#04100b', '#17452f', '#5a8f5c', '#e6efc4'], Blue: ['#03101a', '#0f4262', '#3f93b8', '#dff2f7'], Amber: ['#0d0703', '#7a3d0e', '#d98a2b', '#ffe3a8'] }, { bold: true }],
  ['Vigil Light', 'EB Garamond', 98, 1.12, { look: 'candlelight', layers: [{ type: 'bokeh', opacity: 24, size: 35 }, { type: 'candles', tall: 14, flame: 40, count: 9 }] },
    { Amber: ['#080403', '#5a2a10', '#c9762e', '#fff0cc'], Rose: ['#0b0406', '#5c1f2c', '#c8656a', '#ffe2d8'], Silver: ['#05080b', '#24384a', '#7f9db5', '#f2f8fc'] }],
  ['First Light', 'DM Serif Display', 92, 1.1, { look: 'planet-dawn', layers: [{ type: 'stars', opacity: 55, dust: 25 }, { type: 'horizon', y: -52, reach: 60 }] },
    { Gold: ['#0a0603', '#7a4310', '#e09a3c', '#fff0cf'], Teal: ['#021010', '#0a5552', '#36b3a0', '#e4fbf3'], Crimson: ['#0c0304', '#7d1720', '#e0503c', '#ffdcc4'] }],
  ['Ridgeline', 'Lora', 84, 1.16, { look: 'mountains', layers: [{ type: 'sky', height: 34, sun: 16, fade: 45 }, { type: 'hills', height: 20, rows: 4, mist: 65, y: -18 }] },
    { Dawn: ['#0f1a2c', '#4f6791', '#e59a6c', '#ffdfae'], Dusk: ['#0c0711', '#4d2b5e', '#b0708a', '#f3cfae'], Mist: ['#0a1214', '#345058', '#7fa09c', '#e6efe6'] }],
  ['Kindle', 'Archivo', 88, 1.1, { look: 'holy-fire', layers: [{ type: 'fire', height: 26, y: -24 }, { type: 'embers', amount: 55 }] },
    { Amber: ['#0c0403', '#7d1408', '#e2541a', '#ffc46b'], Blue: ['#02050f', '#0c2f8a', '#3f86ee', '#d5e8ff'], Rose: ['#0c0308', '#6e1038', '#d8457a', '#ffd0d8'] }, { bold: true }],
  ['Nightwatch', 'Cormorant Garamond', 100, 1.08, { look: 'night-sky', clear: 45, layers: [{ type: 'stars', amount: 50, dust: 80 }] },
    { Navy: ['#02040c', '#1b2f6b', '#8fa8e8', '#ffffff'], Plum: ['#0a0410', '#4a1a55', '#b884c0', '#fff0f6'], Ember: ['#0a0403', '#5e2412', '#d08a5c', '#fff1dc'] }],
  ['Threshold', 'Cinzel', 74, 1.22, { look: 'doorway', clear: 60, darkness: 30, layers: [{ type: 'arches', scale: 215, y: -10, rings: 25, inner: 90, shade: 75 }, { type: 'dust', opacity: 45 }] },
    { Gold: ['#080403', '#5a2a10', '#c9762e', '#fff0cc'], Blue: ['#03060f', '#173a7c', '#5f93e0', '#e4efff'], Rose: ['#0c0308', '#5c0f2c', '#b83a52', '#ffd6c9'] }],
  ['Rosette', 'Marcellus', 80, 1.18, { look: 'stained-glass', darkness: 30, saturation: 78, edges: 30, layers: [{ type: 'glass', size: 34, light: 80 }] },
    { Jewel: ['#05060a', '#1b4fa8', '#b3202f', '#e0a020', '#1f8a5b'], Cool: ['#04070d', '#1b4fa8', '#1f8a8b', '#7fb0e0', '#5a3fa0'], Warm: ['#0a0504', '#b3202f', '#e0702a', '#f0b84a', '#7a1f3b'] },
    { textBox: { x: 14, y: 14, w: 72, h: 72 }, treatment: { glass: { enabled: true, tint: '#08090c', opacity: 0.72, blur: 10, radius: 10, pad: 56 } } }],
  ['Crossway', 'Playfair Display', 84, 1.14, { look: 'cross-and-light', darkness: 22, layers: [{ type: 'crosslight', size: 170, y: 32, thick: 38, light: 55 }, { type: 'dust', opacity: 45 }] },
    { Gold: ['#0d0703', '#7a3d0e', '#d98a2b', '#ffe3a8'], Blue: ['#020614', '#0b2f8f', '#2f7df0', '#dcecff'], Crimson: ['#0c0303', '#6e1410', '#d04a34', '#ffd3bd'] }],
  ['Assembly', 'Bebas Neue', 122, 1.06, { look: 'stage-lights', darkness: 24, layers: [{ type: 'haze', opacity: 25 }, { type: 'spots', count: 6, width: 24 }] },
    { Teal: ['#02100f', '#0a4b4a', '#2ba08f', '#e2f4d2'], Blue: ['#020614', '#0b2f8f', '#2f7df0', '#dcecff'], Amber: ['#0c0502', '#7a300c', '#e07f2a', '#ffe0b0'] }],
  ['Prism', 'Archivo', 88, 1.12, { look: 'sun-glass', darkness: 22 },
    { Orange: ['#080202', '#b3200c', '#f0701a', '#ffc670'], Blue: ['#02040c', '#0f2fa0', '#3f8af0', '#c8e4ff'], Green: ['#020a07', '#0c5a3c', '#3aa878', '#d6f5d8'] }, { bold: true }],
  ['Overture', 'Jost', 88, 1.14, { look: 'arc-lines', clear: 45, darkness: 14, layers: [{ type: 'glow', y: -60, radius: 70, opacity: 22, tint: 1 }, { type: 'arcs', radius: 88, band: 24 }] },
    { Plum: ['#0a0410', '#4a1a55', '#a8478c', '#ffd0d8'], Blue: ['#02060f', '#12357e', '#4a8fe0', '#dcefff'], Gold: ['#0b0603', '#6a3a10', '#d0923c', '#fff0c8'] }],
  ['Fathom', 'Inter', 78, 1.2, { look: 'deep-blue', darkness: 14 },
    { Blue: ['#01040c', '#0a2a6b', '#2f6fc0', '#b9dcff'], Green: ['#010a08', '#0a4a3c', '#2f957a', '#c4f2de'], Plum: ['#08030f', '#3c1a6b', '#8a55b8', '#ecd4ff'] }, { bold: true }],
  ['Quietude', 'Inter', 62, 1.34, { look: 'silk', darkness: 30, speed: 70 },
    { Charcoal: ['#08090b', '#22262c', '#4a525c', '#a9b3bd'], 'Deep Teal': ['#020c0e', '#0b3a40', '#1f6e72', '#9fd0c8'], Burgundy: ['#0c0308', '#4a0f26', '#8c2f46', '#e0a89c'] }],
];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',');
let n = START;
for (const f of fs.readdirSync(DIR)) if (/^motion-/.test(f)) fs.unlinkSync(path.join(DIR, f));
for (const [family, fontFamily, fontSize, lineSpacing, bg, versions, more = {}] of FAMILIES) for (const [version, colors] of Object.entries(versions)) {
  const name = `${family} ${version}`, dark = rgb(colors[0]);
  const style = { collection: 'Families', family, version, fontFamily, color: '#ffffff', fontSize, lineSpacing, ...more,
    textShadow: { enabled: true, x: 0, y: 2, blur: 20, color: 'rgba(0,0,0,0.6)' }, bgMotion: { ...bg, colors }, accent: { enabled: true, color: colors[3] },
    ltBar: { css: `linear-gradient(to top, rgba(${dark},0.94) 0%, rgba(${dark},0.82) 70%, rgba(${dark},0) 100%)` }, lt: { fontFamily, fontSize: Math.round(fontSize * 0.63) } };
  fs.writeFileSync(path.join(DIR, `motion-${String(n - START + 1).padStart(2, '0')}-${name.toLowerCase().replace(/ /g, '-')}.json`), JSON.stringify({ name, category: 'song', sort_order: n - 551, style }, null, 2) + '\n');
  n++;
}
console.log(`${n - START} themes in ${FAMILIES.length} families`);
