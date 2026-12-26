// The choices behind "More like this", Shuffle and "From a picture" for motion backgrounds. No drawing here.
const hsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
};
const hex = (h, s, l) => '#' + [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('');

// Every colour moved the same way round the wheel, so they still go together and dark ones stay dark.
export const turnColours = (colors, degrees) => colors.map((c) => { const [h, s, l] = hsl(c); return hex((h + degrees + 360) % 360, s, l); });

const between = (a, b, random) => a + (b - a) * random(), pick = (list, random) => list[Math.floor(random() * list.length)];
// Every setting of a layer's or filter's own moved by up to `by` of its range.
const nudge = (item, own, by, random) => ({ ...item, ...Object.fromEntries(own.map(([id, , lo, hi, , unit]) => { const v = Math.min(hi, Math.max(lo, item[id] + (hi - lo) * by * (random() * 2 - 1))); return [id, unit === '' || hi - lo > 20 ? Math.round(v) : v]; })) });
const UPRIGHT = ['Faith', 'Church', 'Words', 'Sky and water']; // a cross, a window or the sea doesn't get tipped over
const OVER = ['dust', 'haze', 'bokeh', 'embers', 'stars', 'rays', 'beams', 'leak']; // what sits well on top of anything

// Nine versions of `s`. What it is made of stays, with at most one thing added or taken away. sets: colour sets.
// layers and filters: CueMotion.LAYERS and FILTERS. most: how many layers there may be.
export function moreLike(s, { sets, layers, filters, most }, random = Math.random) {
  const others = sets.filter((c) => c.join() !== s.colors.join()), grey = s.colors.every((c) => hsl(c)[1] < 0.12), own = (list, type) => list.find((x) => x.id === type).own;
  // No seed twice, or two of the nine can come out the same.
  const used = new Set(s.layers.map((l) => l.seed)), fresh = () => { let n = Math.floor(random() * 101); while (used.has(n)) n = (n + 1) % 101; used.add(n); return n; };
  const wheel = between(0, 360, random), tint = (by) => s.colors.map((c) => hex((wheel + by * 3.5 + 720) % 360, 0.35, hsl(c)[2])); // turning grey round the wheel gives the same grey
  const colour = (from, to) => ({ colors: grey ? tint(between(from, to, random)) : turnColours(s.colors, between(from, to, random)) });
  const shape = (by, more = {}) => ({ layers: s.layers.map((l) => ({ ...nudge(l, own(layers, l.type), by, random), seed: fresh(), ...more })) });
  const extra = () => { const type = pick(OVER.filter((t) => !s.layers.some((l) => l.type === t)), random); return s.layers.length < most ? { layers: [...s.layers, { type, opacity: Math.round(between(35, 70, random)), seed: fresh() }] } : { layers: s.layers.slice(0, -1) }; };
  const seen = () => (s.filters.length ? { ...shape(0.12), filters: s.filters.map((f) => nudge(f, own(filters, f.type), 0.4, random)) } : { filters: [{ type: pick(['ribbed', 'ripple', 'blur', 'mirror', 'tiles', 'prism'], random) }] });
  const place = () => ({ layers: s.layers.map((l) => { const k = between(0.7, 1.5, random), by = pick([-1, 1], random) * between(8, 25, random); return { ...l, scale: Math.min(400, Math.round(l.scale * k)), turn: UPRIGHT.includes(layers.find((x) => x.id === l.type).group) ? l.turn : Math.round(((l.turn + by + 540) % 360) - 180), seed: fresh() }; }) });
  return [colour(20, 45), colour(-45, -20), { colors: pick(others, random) }, shape(0.2), shape(0.45), extra(), seen(), place(), { ...shape(0.35), colors: pick(others, random) }].map((v) => ({ ...s, ...v }));
}

// Shuffle: a ready-made one, in other colours and moved about.
export function surprise(looks, { sets, layers }, random = Math.random) {
  const look = pick(looks, random), s = look.settings;
  return { look, settings: { ...s, colors: random() > 0.35 ? pick(sets, random) : s.colors, layers: s.layers.map((l) => ({ ...nudge(l, layers.find((x) => x.id === l.type).own, 0.25, random), seed: Math.floor(random() * 101) })) } };
}

// The main colours of a picture (RGBA bytes), darkest first, for a background: the first one is always dark.
// Strong colours count for more than the grey, black or white around a logo.
export function pictureColours(data, count = 4) {
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const key = (data[i] >> 4 << 8) | (data[i + 1] >> 4 << 4) | (data[i + 2] >> 4), b = bins.get(key) || [0, 0, 0, 0];
    b[0] += data[i]; b[1] += data[i + 1]; b[2] += data[i + 2]; b[3]++; bins.set(key, b);
  }
  const all = [...bins.values()].map(([r, g, b, n]) => { const rgb = [r / n, g / n, b / n], c = '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), [, s, l] = hsl(c); const vivid = s * (1 - Math.abs(2 * l - 1)); return { c, rgb, l, w: Math.sqrt(n) * (0.08 + vivid) }; }).sort((a, b) => b.w - a.w);
  if (!all.length) return null;
  const chosen = [];
  for (const gap of [90, 55, 30]) for (const x of all) if (chosen.length < count && x.w > all[0].w * 0.04 && chosen.every((y) => Math.hypot(...x.rgb.map((v, i) => v - y.rgb[i])) > gap)) chosen.push(x);
  chosen.sort((a, b) => a.l - b.l);
  const [h, s, l] = hsl(chosen[0].c), rest = chosen.map((x) => x.c);
  return l <= 0.14 && rest.length > 1 ? rest : [hex(h, Math.min(s, 0.6), Math.min(l, 0.08)), ...rest].slice(0, Math.max(2, count));
}
