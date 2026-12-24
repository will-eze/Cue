// ── Motion backgrounds ────────────────────────────────────────────────────────
// Moving abstract backgrounds drawn by the graphics chip: no video file and no decoder. Used by every output
// window (<script>) and by the operator (imported for its effect). window.CueMotion.
//
// - A background is a small settings file in the media library: {design, colors, speed, scale, x, y, angle,
//   softness, darkness, grain}. normalize() fills in what's missing, so old files keep working.
// - design 'maker' is one the operator built from parts: it adds {layers: [{shape, move, back}, {..., size, turn,
//   strength}], glow, edges, clear}. Two layers at most: check.cjs holds every pair to the cost of the 24.
// - Every window works out its picture from the clock, so screens stay in step without talking to each other.
// - One hidden WebGL canvas per window draws them all, 30 times a second. Each place that shows one is a plain
//   canvas that takes a copy. (A page may only have about 16 WebGL canvases; the gallery shows 24.)
// - Drawn at the real size of the place it shows, up to 1920x1080. A graphics chip that can't keep up gets fewer
//   pixels, not fewer frames.
// - No usable graphics chip: a still gradient in the same colours, never a black screen.
(function () {
  const W = 1920, FPS = 30;
  const LOOP = 3600; // seconds. The clock wraps here, with a slow fade: bigger numbers make shaders stutter
  const HEAD = `#version 300 es
precision highp float;
uniform float u_time; uniform vec2 u_resolution; uniform vec4 u_colors[5]; uniform float u_colorsCount;
uniform float u_scale; uniform float u_rotation; uniform vec2 u_shift; uniform float u_soft;
out vec4 fragColor;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }
vec3 col(float i) { return u_colors[int(mod(i, max(u_colorsCount, 1.)))].rgb; }
vec3 ramp(float t) { t = clamp(t, 0., 1.) * (u_colorsCount - 1.); return mix(col(floor(t)), col(min(floor(t) + 1., u_colorsCount - 1.)), smoothstep(0., 1., fract(t))); }
// p: centre is 0, the screen is 1 high, y up.  q: the same, moved, turned and sized by the operator.
void main_(vec2 p, vec2 q, float t);
void main() { vec2 p = (gl_FragCoord.xy - .5 * u_resolution) / u_resolution.y; float r = u_rotation * 3.14159 / 180.;
  vec2 q = p - u_shift; q = mat2(cos(r), -sin(r), sin(r), cos(r)) * q / u_scale; main_(p, q, u_time); fragColor.a = 1.; }
`;
  const OWN = {
    swirl: `void main_(vec2 p, vec2 q, float t) { float r = length(q) + .001, a = atan(q.y, q.x); float w = a + 1.9 * log(r + .12) - t * .09 + .5 * fbm(q * 1.6 + t * .03);
      float k = .5 + .5 * sin(w * 2.), k2 = .5 + .5 * sin(w * 3. + 1.3 + t * .05); float e = mix(3., 1., u_soft); vec3 c = mix(col(0.), col(1.), pow(k, e)); c = mix(c, col(2.), pow(k2, e + 1.) * .5 * smoothstep(.02, .5, r));
      fragColor.rgb = c * (.45 + .6 * smoothstep(0., .75, r)); }`,
    smoke: `void main_(vec2 p, vec2 q, float t) { vec2 u = q * 1.7 + vec2(0., -t * .05); vec2 a = vec2(fbm(u + vec2(t * .03, 1.7)), fbm(u + vec2(8.3, -t * .025))); vec2 b = vec2(fbm(u + 3. * a + vec2(1.7, 9.2) + t * .02), fbm(u + 3. * a + vec2(8.3, 2.8)));
      float f = fbm(u + 3.2 * b); float k = smoothstep(.34 - .1 * u_soft, .72 + .1 * u_soft, f); fragColor.rgb = mix(col(0.), col(1.), k * .9) * (.75 + .5 * a.x); }`,
    panels: `void main_(vec2 p, vec2 q, float t) { vec3 c = col(0.);
      for (float i = 0.; i < 9.; i++) { float w = .13 + .16 * hash(i + 2.); float x = (fract(hash(i) + t * .006 * (hash(i + 6.) > .5 ? 1. : -1.) * (.5 + hash(i + 8.))) - .5) * 2.7; float u = (q.x + q.y * .22 - x) / w; float e = .02 + .5 * u_soft;
        float k = smoothstep(1. + e, 1. - e, abs(u)); float light = .3 + .7 * smoothstep(-1., 1., u) * (.65 + .35 * smoothstep(-.6, .5, q.y)); c = mix(c, col(1. + mod(i, max(u_colorsCount - 1., 1.))) * light, k * .42); } fragColor.rgb = c; }`,
    silk: `void main_(vec2 p, vec2 q, float t) { vec2 u = q * vec2(1.1, 1.5); u += .22 * vec2(sin(u.y * 2.1 + t * .11), cos(u.x * 1.7 - t * .09)); u += .1 * vec2(sin(u.y * 4.3 - t * .07), cos(u.x * 3.9 + t * .08));
      float f = sin(u.x * 3.2 + u.y * 5.2 + t * .1), g = sin(u.x * 6.1 - u.y * 2.6 - t * .07 + 2. * f); float h = .5 + .32 * f + .18 * g; float fold = pow(.5 + .5 * sin(h * 6.283 + u.x), mix(3., 1.2, u_soft));
      fragColor.rgb = ramp(h * .85) * (.5 + .5 * fold); }`,
    aurora: `void main_(vec2 p, vec2 q, float t) { vec3 c = col(0.) * (1. - .35 * (q.y + .5));
      for (float i = 0.; i < 3.; i++) { float x = q.x * (1.1 + i * .3) + i * 5.; float edge = -.12 + .16 * i + .22 * (fbm(vec2(x + t * .05, t * .04 + i * 9.)) - .5) * 2.;
        float up = q.y - edge; float streak = .55 + .45 * fbm(vec2(x * 7. + t * .12, t * .1 + i * 3.)); float band = smoothstep(-.03 - .05 * u_soft, .03, up) * exp(-max(up, 0.) * (3.2 - 1.4 * u_soft));
        c += col(1. + i) * band * streak * .62; } fragColor.rgb = c; }`,
    dawn: `void main_(vec2 p, vec2 q, float t) { float n = fbm(q * vec2(1.2, 2.4) + vec2(t * .05, -t * .025)); float y = q.y + .5 + (n - .5) * (.28 + .3 * u_soft);
      vec3 c = ramp(.92 - y * 1.05) * mix(.5, .72, smoothstep(.75, -.1, y)); float sun = exp(-length((q - vec2(0., -.5)) * vec2(.7, 1.5)) * (4.2 - u_soft)); c += col(u_colorsCount - 1.) * sun * (.34 + .06 * sin(t * .25)); fragColor.rgb = c; }`,
    bokeh: `void main_(vec2 p, vec2 q, float t) { vec3 c = col(0.) * (.8 + .5 * fbm(q * 1.4 + t * .02));
      for (float i = 0.; i < 34.; i++) { float d = .35 + .65 * hash(i + .3); vec2 at = vec2(fract(hash(i) + t * .012 * d * (hash(i + 9.) - .5) * 2.) * 2.3 - 1.15, fract(hash(i + 4.) + t * .014 * d) * 1.5 - .75);
        float r = .04 + .13 * hash(i + 7.) * d, l = length(q - at), e = .004 + .05 * u_soft; if (l > r + e) continue; float disc = smoothstep(r + e, r - e, l) * (.62 + .38 * smoothstep(r * .5, r, l)); float away = .55 + .45 * smoothstep(.1, .5, length(at * vec2(.7, 1.)));
        c += col(1. + mod(i, max(u_colorsCount - 1., 1.))) * disc * (.2 + .24 * hash(i + 2.)) * (.7 + .3 * sin(t * .35 * d + i)) * away; } fragColor.rgb = c; }`,
    candle: `void main_(vec2 p, vec2 q, float t) { vec3 c = col(0.) * .9;
      for (float i = 0.; i < 7.; i++) { float s = .55 + .6 * hash(i + 3.); vec2 at = vec2((i - 3.) * .31 + .16 * (hash(i) - .5), -.36 + .2 * hash(i + 5.)); float f = .84 + .16 * noise(vec2(t * .9 * s + i * 11., i));
        vec2 d = (q - at) * vec2(1.2, .8); float l = length(d); c += col(1.) * exp(-l * (5.4 - 2.2 * u_soft) / s) * .42 * f; c += col(2.) * exp(-l * (15. - 5. * u_soft) / s) * .5 * f; }
      fragColor.rgb = c; }`,
    waves: `void main_(vec2 p, vec2 q, float t) { vec3 c = mix(col(0.), col(1.), .25 + .25 * (q.y + .5));
      for (float i = 0.; i < 6.; i++) { float a = .045 + .018 * i; float y = .24 - i * .115 + a * sin(q.x * (1.7 + .35 * i) + t * (.16 + .03 * i) + i * 1.7) + a * .6 * sin(q.x * (3.1 - .2 * i) - t * .11 + i * 4.);
        float e = .003 + .09 * u_soft; float k = smoothstep(y + e, y - e, q.y); vec3 w = ramp((i + 1.) / 6.); c = mix(c, w * (.72 + .3 * smoothstep(y - .28, y, q.y)), k * .8); } fragColor.rgb = c; }`,
    ribbons: `void main_(vec2 p, vec2 q, float t) { vec3 c = col(0.);
      for (float i = 0.; i < 5.; i++) { float ph = i * 1.31; float y = .3 * sin(q.x * 1.25 + t * .13 + ph) * cos(q.x * .55 - t * .07 + ph * 2.) + (i - 2.) * .1;
        float w = .035 + .06 * (.5 + .5 * sin(q.x * 1.6 - t * .17 + ph * 3.)); float d = abs(q.y - y); float e = .004 + .1 * u_soft; float k = smoothstep(w + e, max(w - e, 0.), d);
        float shine = .55 + .45 * smoothstep(-w, w, q.y - y); c = mix(c, col(1. + mod(i, max(u_colorsCount - 1., 1.))) * shine, k * .62); } fragColor.rgb = c; }`,
    stars: `void main_(vec2 p, vec2 q, float t) { vec3 c = mix(col(0.), col(1.), smoothstep(.35, .8, fbm(q * 1.5 + vec2(t * .008, 3.))) * .8);
      for (float l = 0.; l < 3.; l++) { float g = 9. + l * 10.; vec2 u = q * g + vec2(t * (.05 + .03 * l), l * 13.), id = floor(u); vec2 at = vec2(hash2(id + l), hash2(id + 41. + l)) * .7 + .15; float h = hash2(id + 7.3 + l);
        float s = (.022 + .05 * h * h) * (.7 + .8 * u_soft) * (1. + .3 * l), d = length(fract(u) - at); c += col(2.) * step(.72, h) * exp(-d * d / (s * s)) * (.6 + .4 * sin(t * (.4 + h) + h * 40.)) * (.95 - .2 * l); }
      fragColor.rgb = c; }`,
    snow: `void main_(vec2 p, vec2 q, float t) { vec3 c = mix(col(1.), col(0.), smoothstep(-.7, .5, q.y)) * .85;
      for (float l = 0.; l < 4.; l++) { float g = 3.2 + l * 2.8; vec2 u = q * g; u.y += t * (.1 + .03 * l); u.x += .3 * sin(t * .12 + l * 2.) + l * 3.7; vec2 id = floor(u); float h = hash2(id + l * 17.);
        vec2 at = vec2(.5 + .26 * sin(t * .25 + h * 30.), .2 + .6 * hash2(id + 5. + l)); float r = .035 + .055 * h, d = length(fract(u) - at); c += col(2.) * step(.62, h) * smoothstep(r * (1.2 + 1.8 * u_soft), 0., d) * (.6 - .1 * l); }
      fragColor.rgb = c; }`,
  };

  // ── Parts for the maker ─────────────────────────────────────────────────────
  // A shape answers (which colour 0..1, how strongly it covers 0..1). They go on for ever in every direction, so
  // any movement works. ph: how far it has moved, for rays, whose source has to stay where it is.
  const SHAPES = {
    waves: { name: 'Waves', glsl: `vec2 waves(vec2 q, float ph, float t) { float v = q.y * 3.2, f = floor(v), e = .008 + .3 * u_soft; vec2 o = vec2(0.);
      for (float j = 2.; j > -1.5; j--) { float i = f + j; float y = i + .5 + .36 * sin(q.x * (1.7 + .5 * hash(i)) + t * .16 + i * 1.7) + .2 * sin(q.x * 3.1 - t * .11 + i * 4.);
        o = mix(o, vec2(abs(fract(i / 6.) * 2. - 1.), .5 + .5 * smoothstep(y - 1.1, y, v)), smoothstep(y + e, y - e, v)); } return o; }` },
    ribbons: { name: 'Ribbons', glsl: `vec2 ribbons(vec2 q, float ph, float t) { float v = q.y * 2.6, f = floor(v), e = .01 + .3 * u_soft; vec2 o = vec2(0.);
      for (float j = -1.; j < 1.5; j++) { float i = f + j; float d = v - i - .5 - .45 * sin(q.x * 1.25 + t * .13 + i * 1.31) * cos(q.x * .55 - t * .07 + i * 2.62), w = .1 + .2 * (.5 + .5 * sin(q.x * 1.6 - t * .17 + i * 3.93));
        o = mix(o, vec2(abs(fract(i / 5.) * 2. - 1.), .45 + .5 * smoothstep(-w, w, d)), smoothstep(w + e, max(w - e, 0.), abs(d)) * .9); } return o; }` },
    circles: { name: 'Circles', glsl: `vec2 circles(vec2 q, float ph, float t) { vec2 u = q * 2.1, f = floor(u); float e = .012 + .28 * u_soft; vec2 o = vec2(0.);
      for (float y = -1.; y < 1.5; y++) for (float x = -1.; x < 1.5; x++) { vec2 id = f + vec2(x, y); float h = hash2(id), g = hash2(id + 31.7); if (g < .25) continue;
        float r = .16 + .38 * h, l = length(u - id - .5 - .28 * vec2(sin(t * .15 + h * 30.), cos(t * .12 + g * 50.))), k = smoothstep(r + e, r - e, l) * (.5 + .4 * smoothstep(r * .3, r, l));
        o = vec2(mix(o.x, g * 1.3 - .3, k), 1. - (1. - o.y) * (1. - k * .75)); } return o; }` },
    rays: { name: 'Rays', still: true, glsl: `vec2 rays(vec2 q, float ph, float t) { vec2 d = q - vec2(0., .72); float a = atan(d.x, -d.y), l = length(d);
      float n = .6 * noise(vec2(a * 5. + ph * 3. + 40., t * .06)) + .4 * noise(vec2(a * 13. - ph * 4. + 90., t * .08 + 9.));
      return vec2(1.05 - l * .7, pow(smoothstep(.22, .85, n), mix(1.9, .8, u_soft)) * exp(-l * .75) * 1.25 + .4 * exp(-l * l * 9.)); }` },
    clouds: { name: 'Clouds', glsl: `vec2 clouds(vec2 q, float ph, float t) { vec2 u = q * 1.6, a = vec2(fbm(u + vec2(t * .03, 1.7)), fbm(u + vec2(8.3, -t * .025))); float f = fbm(u + 2.6 * a);
      return vec2(a.x * 1.6 - .3, smoothstep(.3 - .1 * u_soft, .72 + .12 * u_soft, f)); }` },
    lines: { name: 'Lines', glsl: `vec2 lines(vec2 q, float ph, float t) { float v = (.6 * noise(q * 1.3 + vec2(0., t * .025)) + .4 * noise(q * 2.1 + vec2(5., -t * .03))) * 13.;
      float d = abs(fract(v) - .5) / (fwidth(v) * u_resolution.y + 1e-4), w = max(.0016, .7 / u_resolution.y); return vec2(floor(v) / 11., smoothstep(w + .0012 + .02 * u_soft, w * .6, d) * .85); }` },
    dots: { name: 'Dots', glsl: `vec2 dots(vec2 q, float ph, float t) { vec2 u = q * 15., id = floor(u); float n = noise(id * .16 + vec2(t * .1, 0.)) * .65 + noise(id * .31 - vec2(0., t * .08)) * .35;
      float r = .05 + .38 * smoothstep(.25, .8, n), e = max(.03 + .2 * u_soft, fwidth(u.y)); return vec2(n * 1.4 - .2, smoothstep(r + e, r - e, length(fract(u) - .5)) * (.35 + .6 * n)); }` },
    plain: { name: 'Plain colour', glsl: `vec2 plain(vec2 q, float ph, float t) { float n = .55 * noise(q * .8 + vec2(t * .03, 0.)) + .45 * noise(q * 1.25 + vec2(7., -t * .035)); return vec2(smoothstep(.15, .85, n), .3 + .65 * noise(q * .7 + vec2(3., t * .04))); }` },
  };
  const MOVES = [['drift', 'Drift', 'Left', 'Right'], ['rise', 'Rise', 'Down', 'Up'], ['turn', 'Turn', 'Anticlockwise', 'Clockwise'], ['breathe', 'Breathe'], ['ripple', 'Ripple', 'Inwards', 'Outwards']];
  // L: (movement, direction, size, turn). Moves on the screen first and turns after, so Up is up at any angle.
  const makerSource = ([a, b]) => `uniform vec4 u_first; uniform vec4 u_second; uniform vec4 u_light;
${[...new Set([a, b].filter(Boolean).map((l) => l.shape))].map((k) => SHAPES[k].glsl).join('\n')}
vec2 place(vec2 p, vec4 L, float t, bool fixedSource, out float ph) { float go = L.y * t; ph = 0.;
  if (L.x < 1.5) { if (fixedSource) ph = go * .03; else if (L.x < .5) p.x -= go * .028; else { p.x += .05 * sin(p.y * 2. + t * .15); p.y -= go * .028; } }
  else if (L.x < 2.5) { if (fixedSource) ph = go * .05; else { float a = go * .03; p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p; } }
  else if (L.x < 3.5) p *= 1. + .2 * sin(t * .22);
  else { float l = length(p); p += p / (l + .3) * .09 * sin(l * 8. - go * .5); }
  float r = (u_rotation + L.w) * 3.14159 / 180.; return mat2(cos(r), -sin(r), sin(r), cos(r)) * p / (u_scale * L.z); }
vec3 hue(float k) { k = clamp(k, 0., 1.) * max(u_colorsCount - 2., 0.); return mix(col(1. + floor(k)), col(min(2. + floor(k), u_colorsCount - 1.)), smoothstep(0., 1., fract(k))); }
void main_(vec2 p, vec2 q, float t) { vec2 s = p - u_shift; float ph; vec2 u = place(s, u_first, t, ${!!SHAPES[a.shape].still}, ph), k = ${a.shape}(u, ph, t); vec3 c = mix(col(0.), hue(k.x), clamp(k.y, 0., 1.));
  ${b ? `u = place(s, u_second, t + 50., ${!!SHAPES[b.shape].still}, ph); k = ${b.shape}(u, ph, t + 50.); c = mix(c, hue(1. - k.x), clamp(k.y, 0., 1.) * u_light.w);` : ''}
  vec2 g = p - vec2(.4 * sin(t * .05), .2 + .1 * cos(t * .07)); c += u_light.x * (hue(1.) * .4 * exp(-dot(g, g) * 3.) + c * c * .6);
  c *= 1. - u_light.y * smoothstep(.25, 1.05, length(p * vec2(.85, 1.2)));
  c = mix(c, col(0.) * .6, u_light.z * .85 * smoothstep(1., .3, length(p / vec2(.95, .52)))); fragColor.rgb = c; }`;

  // The designs. map(s) = the shader's own settings from the operator's.
  const mix = (a, b, k) => a + (b - a) * k;
  const DESIGNS = [
    { id: 'soft-mesh', name: 'Soft mesh', group: 'Soft colour', shader: 'mesh-gradient', rate: 0.35, colors: [['#0b1d3a', '#1f5f8b', '#0f3d3e', '#7a3e6d'], ['#2b0f1c', '#8a2d3b', '#c2713b', '#3a1530'], ['#0d2b26', '#1f6b57', '#7fae6a', '#123a4a'], ['#101316', '#343b43', '#5a646e', '#1d2226']], map: (s) => ({ u_distortion: mix(1, 0.6, s.softness), u_swirl: 0.25, u_grainMixer: 0, u_grainOverlay: 0 }) },
    { id: 'silk', name: 'Silk', group: 'Soft colour', own: 'silk', rate: 1.3, colors: [['#141c2e', '#2f4a73', '#6e86a8', '#1d2a45'], ['#2a1118', '#7d2e3e', '#b8747a', '#421a24'], ['#1c1a14', '#6b5a35', '#b09a63', '#322b1b'], ['#0f2322', '#2a6460', '#74a79c', '#173736']] },
    { id: 'grain-drift', name: 'Grain drift', group: 'Soft colour', shader: 'grain-gradient', rate: 0.6, back: 0, object: true, colors: [['#0a0f1a', '#1c4e80', '#3a8fb7', '#12263f'], ['#170b0b', '#8c2f1b', '#d0803a', '#3a120f'], ['#0b1410', '#2d6a4f', '#74a57f', '#13291f'], ['#140d18', '#6b2f5c', '#b56576', '#2a1530']], map: (s) => ({ u_softness: mix(0.4, 1, s.softness), u_intensity: 0.5, u_noise: 0.3, u_shape: 4 }) },
    { id: 'aurora', name: 'Aurora', group: 'Soft colour', own: 'aurora', rate: 1, colors: [['#050b18', '#1fa37a', '#2b7fb0', '#5b8f4e'], ['#0a0714', '#a04a86', '#3d6fb5', '#2a9d8f'], ['#0b0a12', '#c26a3d', '#a13d5a', '#d3a04c']] },
    { id: 'dawn', name: 'Dawn', group: 'Soft colour', own: 'dawn', rate: 1, colors: [['#16243f', '#4b4a6b', '#b5695a', '#e6a45c'], ['#0e1b2b', '#23566b', '#5e9a94', '#d9c08a'], ['#1b0f22', '#5a2445', '#a8434a', '#e08a4f']] },
    { id: 'rays-above', name: 'Rays from above', group: 'Light', shader: 'god-rays', rate: 0.5, back: 0, object: true, y: -0.62, colors: [['#0a1322', '#dbe7f5', '#7fa8d6'], ['#1a0f07', '#ffd9a0', '#d98a3d'], ['#08170f', '#d8f0c8', '#6aa972'], ['#140a14', '#f3d3dc', '#b56a8a']], map: (s, c) => ({ u_colorBloom: c[1], u_density: 0.35, u_spotty: 0.3, u_midSize: 0.15, u_midIntensity: 0.25, u_intensity: mix(0.7, 0.42, s.softness), u_bloom: 0.2 }) },
    { id: 'rays-side', name: 'Rays from the side', group: 'Light', shader: 'god-rays', rate: 0.5, back: 0, object: true, x: -0.58, y: -0.35, colors: [['#0d1a14', '#f2e6b8', '#8fb07a'], ['#0b1220', '#cfe3ff', '#5f8fc9'], ['#1c0d08', '#ffcf9a', '#c9673a']], map: (s, c) => ({ u_colorBloom: c[1], u_density: 0.2, u_spotty: 0.45, u_midSize: 0.1, u_midIntensity: 0.2, u_intensity: mix(0.55, 0.32, s.softness), u_bloom: 0.15 }) },
    { id: 'halo', name: 'Halo', group: 'Light', shader: 'smoke-ring', rate: 0.5, back: 0, object: true, zoom: 0.95, colors: [['#0a0c12', '#a8772f', '#5c3416'], ['#080d18', '#4f86c4', '#1f3f70'], ['#120a10', '#b5607f', '#5a2440']], map: (s) => ({ u_thickness: mix(0.2, 0.6, s.softness), u_radius: 0.4, u_innerShape: 0.8, u_noiseScale: 2.2, u_noiseIterations: 6 }) },
    { id: 'bokeh', name: 'Bokeh', group: 'Light', own: 'bokeh', rate: 1, colors: [['#0b0f1c', '#e2a65a', '#c46a4a', '#6f8fbf'], ['#0a1612', '#7fc29b', '#d9d08a', '#4a9a8c'], ['#160c14', '#d97f9a', '#e0b07a', '#8a6fb0']] },
    { id: 'candle-glow', name: 'Candle glow', group: 'Light', own: 'candle', rate: 1, colors: [['#120906', '#c4621f', '#ffd28a'], ['#0c0a0f', '#9a4a5e', '#f2c7a8'], ['#0a0d10', '#5e7f96', '#e6eef2']] },
    { id: 'liquid', name: 'Liquid', group: 'Flow', shader: 'warp', rate: 0.45, colors: [['#081a24', '#0f4c5c', '#3a8c8c', '#0b2b38'], ['#1a0b12', '#6d1f3a', '#b3543c', '#331020'], ['#0c1020', '#28407a', '#5a7fc0', '#141c38']], map: (s) => ({ u_proportion: 0.42, u_softness: mix(0.35, 1, s.softness), u_shape: 2, u_shapeScale: 0.2, u_distortion: 0.55, u_swirl: 0.9, u_swirlIterations: 9 }) },
    { id: 'swirl', name: 'Swirl', group: 'Flow', own: 'swirl', rate: 1.2, colors: [['#0a1222', '#1e3f66', '#3d7399', '#142842'], ['#1a0d0a', '#6b2f1c', '#a86238', '#331711'], ['#0c1712', '#285440', '#5e8f6c', '#153024']] },
    { id: 'smoke', name: 'Smoke', group: 'Flow', own: 'smoke', rate: 1.2, colors: [['#0c0f14', '#5b6675'], ['#0e0b14', '#6b4f7a'], ['#0b1412', '#4a7468'], ['#150d08', '#8a5a38']] },
    { id: 'ink', name: 'Ink', group: 'Flow', shader: 'simplex-noise', rate: 0.25, zoom: 1.7, colors: [['#0a0d14', '#1a2f4f', '#2f5f86', '#0f1a2c'], ['#120a0d', '#4f1a2c', '#8a3f4a', '#24101a'], ['#0a120f', '#1a4438', '#3f7f66', '#0f241d']], map: (s) => ({ u_stepsPerColor: 2, u_softness: mix(0.3, 1, s.softness) }) },
    { id: 'marble', name: 'Marble', group: 'Flow', shader: 'neuro-noise', rate: 0.3, three: true, zoom: 1.5, colors: [['#0a1016', '#1d3a4a', '#7fb0bd'], ['#140d08', '#54371c', '#d0a566'], ['#0f0f12', '#383b44', '#a3a8b4'], ['#100a14', '#43264f', '#b07fb8']], map: (s) => ({ u_brightness: mix(0.12, 0.02, s.softness), u_contrast: mix(0.45, 0.2, s.softness) }) },
    { id: 'waves', name: 'Waves', group: 'Flow', own: 'waves', rate: 1.6, colors: [['#071a2b', '#0e3a5c', '#1f6f8b', '#4fa3a5'], ['#1c0b16', '#5c1f3d', '#a4465a', '#d98a6a'], ['#0b1a12', '#1f4d36', '#4c8a5c', '#a3b86c'], ['#0f1115', '#2a2f38', '#4d5563', '#7a8494']] },
    { id: 'ribbons', name: 'Ribbons', group: 'Flow', own: 'ribbons', rate: 1.4, colors: [['#0a0f1c', '#2c5f9e', '#3fa7a3', '#c98a4b'], ['#140a12', '#a13f6a', '#d07a4f', '#6a4fa0'], ['#0a1410', '#3f8f6a', '#b0b85a', '#2f7f8f']] },
    { id: 'floating-circles', name: 'Floating circles', group: 'Shapes', shader: 'metaballs', rate: 0.35, back: 0, object: true, zoom: 1.15, colors: [['#0b1220', '#274b7a', '#3f8fa0', '#7a4f7f'], ['#170c0a', '#8a3a24', '#c98a45', '#6a2440'], ['#0a1512', '#2f6f58', '#86a860', '#2a5a70']], map: () => ({ u_size: 0.62, u_count: 10 }) },
    { id: 'panels', name: 'Panels', group: 'Shapes', own: 'panels', rate: 1.2, colors: [['#0a0f1a', '#2f6db0', '#3aa39a', '#a8506e'], ['#140b08', '#c2603a', '#d9a54c', '#8a2f4a'], ['#0b130f', '#4a9a6e', '#a8b458', '#2f7a8a']] },
    { id: 'orbit', name: 'Orbit', group: 'Shapes', shader: 'dot-orbit', rate: 0.5, back: 0, zoom: 3.6, colors: [['#0a0f18', '#3a6ea5', '#5fb0a8', '#d09a55'], ['#130c0f', '#a14a5e', '#d8925a', '#6f5a9e'], ['#0f1113', '#5a6470', '#8a95a3', '#3a424c']], map: () => ({ u_stepsPerColor: 2, u_size: 0.85, u_sizeRange: 0.7, u_spreading: 1 }) },
    { id: 'stained-glass', name: 'Stained glass', group: 'Shapes', shader: 'voronoi', rate: 0.25, zoom: 3.4, colors: [['#1b3566', '#661a2b', '#8a5c20', '#1a4f3e'], ['#1d3a5c', '#276a70', '#4a3466', '#764a27'], ['#66231a', '#8f5a24', '#4a1a34', '#703c22']], map: (s) => ({ u_stepsPerColor: 2, u_colorGlow: [1, 0.9, 0.7, 1], u_colorGap: [0.02, 0.02, 0.03, 1], u_distortion: 0.4, u_gap: mix(0.06, 0.02, s.softness), u_glow: 0.12 }) },
    { id: 'slow-spiral', name: 'Slow spiral', group: 'Shapes', shader: 'spiral', rate: 0.3, two: true, object: true, zoom: 1.7, colors: [['#0b1019', '#274060'], ['#160d0a', '#5f3520'], ['#0c1310', '#29503d'], ['#110d15', '#49315a']], map: (s) => ({ u_density: 0.7, u_distortion: 0.1, u_strokeWidth: 0.5, u_strokeTaper: 0, u_strokeCap: 0, u_noise: 0.2, u_noiseFrequency: 0.2, u_softness: mix(0.4, 1, s.softness) }) },
    { id: 'starfield', name: 'Starfield', group: 'Sky', own: 'stars', rate: 1, colors: [['#04070f', '#16264a', '#e8f0ff'], ['#0a0612', '#3a1f4a', '#ffe9d6'], ['#040c0e', '#123a3f', '#e0fff5']] },
    { id: 'drifting-snow', name: 'Drifting snow', group: 'Sky', own: 'snow', rate: 1, colors: [['#0d1a2b', '#2f4a66', '#e6f0f7'], ['#14101f', '#43365f', '#efe6f5'], ['#1a0c0e', '#5c2a2a', '#f7e6d8']] },
  ];
  const MAKER = { id: 'maker', name: 'Your own', maker: true, rate: 1, colors: [['#0a1424', '#1d4a7a', '#3a8fa3', '#8fc7b5'], ['#1a0b14', '#6b2340', '#c0583f', '#eda95e'], ['#0b1712', '#1f5a44', '#6f9f5a', '#d3cf86'], ['#120d1c', '#4b2f63', '#a3507a', '#e59a7f'], ['#07181c', '#0f5560', '#2f9c95', '#e0c67a'], ['#0f1013', '#33373f', '#6a717d', '#b4bac4'], ['#160d08', '#5e3518', '#b07a35', '#ecd19a'], ['#0b0f1f', '#2a3a8a', '#4f86d6', '#d88a5a']] };
  // Where each shape starts in the maker: finished looks, never a blank page.
  const STARTS = [
    { colors: MAKER.colors[0], layers: [{ shape: 'waves', move: 'drift' }], softness: 0.2, darkness: 0.4, edges: 0.3 },
    { colors: MAKER.colors[1], layers: [{ shape: 'ribbons', move: 'rise' }], softness: 0.3, angle: -20, edges: 0.3 },
    { colors: MAKER.colors[4], layers: [{ shape: 'circles', move: 'rise' }], softness: 0.35, edges: 0.4 },
    { colors: MAKER.colors[7], layers: [{ shape: 'rays', move: 'turn' }, { shape: 'circles', move: 'rise', size: 0.4, strength: 0.25 }], softness: 0.5 },
    { colors: MAKER.colors[3], layers: [{ shape: 'clouds', move: 'drift' }], softness: 0.4, edges: 0.4 },
    { colors: MAKER.colors[2], layers: [{ shape: 'plain', move: 'drift' }, { shape: 'lines', move: 'drift', back: true, strength: 0.55 }], softness: 0.1, darkness: 0.35, edges: 0.4 },
    { colors: MAKER.colors[5], layers: [{ shape: 'dots', move: 'ripple' }], softness: 0.1, edges: 0.5 },
    { colors: MAKER.colors[6], layers: [{ shape: 'plain', move: 'breathe' }], softness: 0.5, darkness: 0.36, glow: 0.3, edges: 0.4 },
  ];
  const byId = new Map([...DESIGNS, MAKER].map((d) => [d.id, d]));

  // ── Settings ────────────────────────────────────────────────────────────────
  const LIMITS = { speed: [0, 3, 1], scale: [0.4, 3, 1], x: [-1, 1, 0], y: [-1, 1, 0], angle: [-180, 180, 0], softness: [0, 1, 0.25], darkness: [0, 0.9, 0.15], grain: [0, 1, 0] };
  const LIGHT = { glow: [0, 1, 0], edges: [0, 1, 0], clear: [0, 1, 0] }, SECOND = { size: [0.3, 3, 1], turn: [-180, 180, 0], strength: [0, 1, 0.6] }; // the maker's own
  function normalize(s) {
    s = s && typeof s === 'object' ? s : {};
    const d = byId.get(s.design) || DESIGNS[0], out = { design: d.id };
    const own = Array.isArray(s.colors) ? s.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 5) : [];
    const within = (to, from, limits) => { for (const [k, [lo, hi, def]] of Object.entries(limits)) to[k] = Number.isFinite(from[k]) ? Math.min(hi, Math.max(lo, from[k])) : def; return to; };
    out.colors = d.maker && own.length > 1 ? own : d.colors[0].map((c, i) => own[i] || c);
    within(out, s, LIMITS);
    if (d.maker) {
      const layers = (Array.isArray(s.layers) ? s.layers : []).filter((l) => l && Object.hasOwn(SHAPES, l.shape)).slice(0, 2);
      out.layers = (layers.length ? layers : [{ shape: 'waves' }]).map((l, i) => within({ shape: l.shape, move: MOVES.some(([m]) => m === l.move) ? l.move : 'drift', back: !!l.back }, l, i ? SECOND : {}));
      within(out, s, LIGHT);
    }
    return out;
  }
  const still = (s) => `linear-gradient(135deg, ${normalize(s).colors.slice(0, 3).join(', ')})`;
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).concat(1);

  // ── Drawing ─────────────────────────────────────────────────────────────────
  const frozenOnes = new Set(); // stills waiting for the texture
  let gl = null, sheet = null, dead = false, grit = null;
  const programs = new Map();
  // Some designs need this texture. Until it's here they draw squares, so stills are drawn again when it is.
  const ready = (() => { const img = window.CuePaperShaders.noise(); return img.decode().then(() => { grit = img; if (gl) texture(); for (const m of frozenOnes) m.redraw(); }, () => {}); })();
  function start() {
    if (gl || dead) return !!gl;
    sheet = document.createElement('canvas');
    sheet.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; programs.clear(); }); // tried again at the next frame
    gl = sheet.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) { dead = true; return false; }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    if (grit) texture();
    return true;
  }
  function texture() {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, grit);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  }
  // Added to the end of every design: darkness, then noise smaller than one step of colour. Without the noise, slow
  // dark fades show as contour lines on a big screen. Both have to happen before the colour is rounded.
  const finish = (src) => src.replace(/void main\(/, 'uniform float u_dark;\n$&').replace(/fragColor = vec4\(color, opacity\);\s*}\s*$|fragColor\.a = 1\.; }/, (end) => end.replace(/}\s*$/, `
  fragColor.rgb = fragColor.rgb * (1. - u_dark) + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.; }`));
  function program(d, s) {
    const key = d.maker ? `maker ${s.layers.map((l) => l.shape).join(' ')}` : d.own || d.shader, own = d.own || d.maker;
    if (programs.has(key)) return programs.get(key);
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${key}: ${gl.getShaderInfoLog(s)}`); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, own ? '#version 300 es\nin vec4 a_position; void main() { gl_Position = a_position; }' : window.CuePaperShaders.vertex));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, finish(own ? HEAD + (d.maker ? makerSource(s.layers) : OWN[d.own]) : window.CuePaperShaders.fragment[d.shader])));
    gl.bindAttribLocation(p, 0, 'a_position');
    gl.linkProgram(p);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(p, i); at[u.name.replace('[0]', '')] = { loc: gl.getUniformLocation(p, u.name), type: u.type }; }
    const made = { p, at }; programs.set(key, made); return made;
  }
  function set(at, values) {
    for (const [k, v] of Object.entries(values)) {
      const u = at[k]; if (!u) continue;
      if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v.flat());
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.BOOL || u.type === gl.SAMPLER_2D || u.type === gl.INT) gl.uniform1i(u.loc, v ? Number(v) : 0);
      else gl.uniform1f(u.loc, v);
    }
  }
  // One frame of settings `s` at `seconds`, w x h, onto the hidden canvas.
  function frame(s, seconds, w, h) {
    const d = byId.get(s.design), { p, at } = program(d, s), c = s.colors.map(rgb), t = seconds * s.speed * d.rate;
    if (sheet.width < w || sheet.height < h) { sheet.width = Math.max(sheet.width, w); sheet.height = Math.max(sheet.height, h); } // only grows: resizing it for every place is slow
    gl.viewport(0, 0, w, h); gl.useProgram(p);
    const base = { u_time: t, u_resolution: [w, h], u_dark: s.darkness };
    const layer = (l) => l && [MOVES.findIndex(([m]) => m === l.move), l.back ? -1 : 1, l.size ?? 1, l.turn ?? 0];
    if (d.maker) set(at, { u_first: layer(s.layers[0]), u_second: layer(s.layers[1]), u_light: [s.glow, s.edges, s.clear, s.layers[1]?.strength ?? 0] });
    if (d.own || d.maker) set(at, { ...base, u_colors: c.concat(Array(5).fill(c[0])).slice(0, 5), u_colorsCount: c.length, u_scale: s.scale, u_rotation: s.angle, u_shift: [s.x, -s.y], u_soft: s.softness });
    else {
      const front = d.back === 0 ? c.slice(1) : c;
      const colors = d.two ? { u_colorBack: c[0], u_colorFront: c[1] } : d.three ? { u_colorBack: c[0], u_colorMid: c[1], u_colorFront: c[2] } : { u_colors: front, u_colorsCount: front.length, u_colorBack: c[0] };
      // Paper's own sizing: `object` designs are one thing on the screen, the rest are endless patterns.
      const world = d.object ? { u_fit: 2, u_worldWidth: 0, u_worldHeight: 0 } : { u_fit: d.shader === 'mesh-gradient' ? 2 : 0, u_worldWidth: 0, u_worldHeight: 0 };
      set(at, { ...base, ...world, ...colors, u_pixelRatio: w / 1920, u_scale: s.scale * (d.zoom || 1), u_rotation: s.angle, u_originX: 0.5, u_originY: 0.5, u_offsetX: s.x + (d.x || 0), u_offsetY: s.y + (d.y || 0), u_noiseTexture: 0, ...d.map(s, c) });
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  let tile = null; // film grain
  function grain(pen, amount, w, h) {
    if (!tile) { tile = document.createElement('canvas'); tile.width = tile.height = 256; const x = tile.getContext('2d'), i = x.createImageData(256, 256); for (let k = 0; k < i.data.length; k += 4) { i.data[k] = i.data[k + 1] = i.data[k + 2] = Math.random() * 255; i.data[k + 3] = 255; } x.putImageData(i, 0, 0); }
    pen.globalCompositeOperation = 'overlay'; pen.globalAlpha = amount * 0.35; pen.fillStyle = pen.createPattern(tile, 'repeat'); pen.fillRect(0, 0, w, h);
    pen.globalCompositeOperation = 'source-over'; pen.globalAlpha = 1;
  }
  // Paints settings `s` into a 2D context. False = there is no graphics chip to do it.
  function paint(pen, s, w, h, now = Date.now()) {
    if (!start() || gl.isContextLost()) return false;
    const t = (now / 1000) % LOOP;
    const copy = () => pen.drawImage(sheet, 0, sheet.height - h, w, h, 0, 0, w, h);
    frame(s, t, w, h); pen.globalAlpha = 1; copy();
    if (LOOP - t < 4) { frame(s, t - LOOP, w, h); pen.globalAlpha = 1 - (LOOP - t) / 4; copy(); pen.globalAlpha = 1; }
    if (s.grain > 0) grain(pen, s.grain, w, h);
    return true;
  }

  // How bright it gets where the words go, 0 to 1, looking at 24 moments spread over the hour. Null = can't tell.
  // White words need 3 to 1, which is a peak of 0.3. One moment at a time, so a page never stops for it.
  async function brightest(settings, wanted = () => true) {
    const s = normalize(settings), c = document.createElement('canvas'), w = c.width = 192, h = c.height = 108, pen = c.getContext('2d', { willReadFrequently: true });
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); let peak = 0;
    for (let i = 0; i < 24; i++) {
      if (!wanted()) return null;
      try { if (!paint(pen, s, w, h, (2 + i * 149) * 1000)) return null; } catch { return null; }
      const d = pen.getImageData(0, 0, w, h).data, mid = [];
      for (let y = 16; y < 92; y += 2) for (let x = 14; x < 178; x += 2) { const k = (y * w + x) * 4; mid.push(0.2126 * lin(d[k]) + 0.7152 * lin(d[k + 1]) + 0.0722 * lin(d[k + 2])); }
      peak = Math.max(peak, mid.sort((a, b) => a - b)[Math.floor(mid.length * 0.97)]);
      await new Promise((r) => setTimeout(r, 0));
    }
    return peak;
  }
  const READABLE = 0.27; // a little under, for the moments it did not look at
  // The darkness that makes white words readable over something this bright.
  const darkenFor = (s, peak) => (peak <= READABLE ? s.darkness : Math.min(0.9, Math.ceil((1 - (1 - s.darkness) * (0.22 / peak) ** (1 / 2.2)) * 50) / 50));

  // ── Showing one ─────────────────────────────────────────────────────────────
  const shown = new Set();
  let timer = null, detail = 1, fence = null, late = 0;
  function tick() {
    const now = Date.now();
    // Has the chip finished the last frame? If it is late for most of two seconds, everything is drawn smaller, down
    // to 960 wide. It stays that way until the window opens again, so the picture never keeps changing.
    if (gl && fence) {
      late = Math.max(0, late + (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED ? -1 : 1));
      gl.deleteSync(fence); fence = null;
      if (late > 40 && detail > 0.5) { late = 0; detail = detail > 0.7 ? 0.67 : 0.5; console.warn(`[cue-motion] drawing at ${detail} size to keep up`); for (const m of shown) m.fit(); }
    }
    for (const m of shown) m.draw(now);
    if (gl && !gl.isContextLost()) { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
  }
  // Fills `host` with the background. still: one frame, redrawn only when its settings change. width: a fixed size,
  // for grids. Otherwise it is as sharp as the place it shows.
  function mount(host, settings, { still: frozen = false, width: fixed = 0, fps = FPS } = {}) {
    const c = document.createElement('canvas'); let width, height;
    const size = () => {
      const real = Math.max(host.clientWidth, host.clientHeight * 16 / 9) * devicePixelRatio;
      const w = fixed || Math.min(W, Math.ceil((real || W) / 160) * 160) * detail;
      const was = width; width = Math.round(w); height = Math.round(w * 9 / 16); return was !== width;
    };
    size(); c.width = width; c.height = height;
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block';
    host.append(c);
    const pen = c.getContext('2d', { alpha: false });
    let s = normalize(settings), last = 0, broken = false;
    const m = {
      draw(now) {
        if (!c.isConnected) { if (last) m.destroy(); return; } // its page part was cleared
        if (now - last < 1000 / fps - 8) return;
        last = now;
        if (!c.width) { c.width = width; c.height = height; } // the chip may be back
        try { if (paint(pen, s, width, height, now)) { broken = false; return; } } catch (e) { if (!broken) console.error('[cue-motion]', e.message); }
        broken = true; c.style.background = still(s); c.width = 0;
      },
      fit() { if (!broken && size()) { c.width = width; c.height = height; last = 0; m.draw(Date.now()); } },
      update(next) { s = normalize(next); last = 0; if (frozen) m.draw(Date.now()); },
      redraw() { last = 0; if (c.isConnected) m.draw(Date.now()); frozenOnes.delete(m); },
      destroy() { grows?.disconnect(); frozenOnes.delete(m); shown.delete(m); if (!shown.size) { clearInterval(timer); timer = null; } c.remove(); },
    };
    const grows = fixed ? null : new ResizeObserver(() => m.fit()); grows?.observe(host);
    m.draw(Date.now());
    if (frozen && !grit) frozenOnes.add(m);
    if (!frozen) { shown.add(m); timer ??= setInterval(tick, 1000 / FPS); }
    return m;
  }

  // ── Files ───────────────────────────────────────────────────────────────────
  const files = new Map(); // url -> settings
  const isMotion = (p) => /\.motion(\?|$)/i.test(String(p || ''));
  async function load(url) {
    if (files.has(url)) return files.get(url);
    let s = null;
    await ready;
    try { s = await (await fetch(url)).json(); } catch (e) { console.error('[cue-motion] could not read', url, e.message); }
    s = normalize(s); files.set(url, s); if (files.size > 40) files.delete(files.keys().next().value);
    return s;
  }
  window.CueMotion = { DESIGNS: DESIGNS.map(({ id, name, group, colors }) => ({ id, name, group, colors })), LIMITS,
    SHAPES: Object.entries(SHAPES).map(([id, { name }], i) => ({ id, name, start: { design: 'maker', ...STARTS[i] } })), MOVES: MOVES.map(([id, name, back, forward]) => ({ id, name, back, forward })), MAKER_COLOURS: MAKER.colors, MAKER_LIMITS: { ...LIGHT, ...SECOND },
    brightest, darkenFor, READABLE, normalize, still, mount, paint, load, loaded: (url) => files.get(url), isMotion };
})();
