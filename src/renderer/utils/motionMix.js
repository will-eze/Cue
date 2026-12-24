// The choices behind "More like this", Shuffle and "From a picture" for motion backgrounds. No drawing here.
const hsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
};
const hex = (h, s, l) => '#' + [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('');

// Every colour moved the same way round the wheel, so they still go together and dark ones stay dark.
export const turnColours = (colors, degrees) => colors.map((c) => { const [h, s, l] = hsl(c); return hex((h + degrees + 360) % 360, s, l); });

// Nine versions of `s`. The first shape never changes: that is what makes them "like this". sets: ready colour sets
// for this design. shapes and moves: the maker's, only used when `s` was built from parts.
export function moreLike(s, { sets, shapes, moves }, random = Math.random) {
  const between = (a, b) => a + (b - a) * random(), pick = (list) => list[Math.floor(random() * list.length)];
  const others = sets.filter((c) => c.join() !== s.colors.join()), grey = s.colors.every((c) => hsl(c)[1] < 0.12);
  const wheel = between(0, 360), tint = (by) => s.colors.map((c) => hex((wheel + by * 3.5 + 720) % 360, 0.35, hsl(c)[2])); // turning grey round the wheel gives the same grey
  const colour = (from, to) => ({ colors: grey ? tint(between(from, to)) : turnColours(s.colors, between(from, to)) });
  const size = (from, to) => ({ scale: s.scale * between(from, to) }), angle = (by) => ({ angle: ((s.angle + between(by / 2, by) * pick([-1, 1]) + 540) % 360) - 180 });
  const soft = () => ({ softness: s.softness > 0.5 ? between(0, 0.3) : between(0.6, 1) });
  const nine = [colour(20, 45), colour(-45, -20), { colors: pick(others) }, { ...size(1.4, 1.9), ...angle(20) }, { ...size(0.55, 0.75), ...soft() }];
  if (!s.layers) return [...nine, { x: s.x + between(-0.25, 0.25), y: s.y + between(-0.2, 0.2), ...size(0.8, 1.3) }, { ...angle(25), ...colour(50, 90) }, { ...soft(), ...colour(-90, -50) }, { colors: pick(others), ...size(0.7, 1.5), ...angle(15) }].map((v) => ({ ...s, ...v }));
  const [first, second] = s.layers;
  const move = () => ({ ...first, move: pick(moves.filter((m) => m.id !== first.move)).id, back: random() > 0.5 });
  const over = () => ({ shape: pick(shapes.filter((x) => x.id !== first.shape && x.id !== second?.shape)).id, move: pick(moves).id, back: random() > 0.5, size: between(0.5, 1.4), turn: 0, strength: between(0.3, 0.6) });
  return [...nine, { layers: [move(), second].filter(Boolean) }, { layers: [first, over()] }, second ? { layers: [first], ...colour(50, 90) } : { layers: [first, over()], ...colour(50, 90) },
    { layers: [move(), second].filter(Boolean), colors: pick(others), ...size(0.7, 1.5), ...angle(40), glow: between(0, 0.5), edges: between(0.2, 0.6) }].map((v) => ({ ...s, ...v }));
}

// Shuffle, for one built from parts.
export function surprise({ sets, shapes, moves }, random = Math.random) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const layer = () => ({ shape: pick(shapes).id, move: pick(moves).id, back: random() > 0.5 }), first = layer();
  return { design: 'maker', colors: pick(sets), layers: random() > 0.5 ? [first] : [first, { ...layer(), size: 0.5 + random() * 0.9, strength: 0.3 + random() * 0.35 }],
    scale: 0.7 + random() * 0.9, softness: random() * 0.8, angle: pick([0, 0, 0, -20, 15, 30]), edges: random() * 0.5, glow: random() > 0.7 ? 0.35 : 0 };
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
