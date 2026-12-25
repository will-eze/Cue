// ── Motion backgrounds ────────────────────────────────────────────────────────
// Moving backgrounds drawn by the graphics chip: no video file and no decoder. Used by every output window (<script>)
// and by the operator (imported for its effect). window.CueMotion. The parts themselves are in motion-layers.js.
//
// - A background is a small settings file in the media library: {layers: [...], filters: [...], colors, speed, glow, ...}.
//   A file may instead name one of the ready-made ones: {look, colors, ...}. normalize() fills in whatever is missing, and
//   turns the files of the first version ({design, ...}, before v37.10) into the nearest new one in the same colours.
// - Each layer is drawn over the last into a picture with more steps of colour than a screen has, in real light, so
//   glows add up properly and slow fades have no lines in them. One last pass does the filters, the glow and the finish.
// - Every window works out its picture from the clock, so screens stay in step without talking to each other.
// - One hidden WebGL canvas per window draws them all, 30 times a second. Each place that shows one is a plain
//   canvas that takes a copy. (A page may only have about 16 WebGL canvases; the gallery shows more.)
// - Drawn at the real size of the place it shows, up to 4K. A graphics chip that can't keep up gets fewer pixels,
//   not fewer frames.
// - No usable graphics chip: a still gradient in the same colours, never a black screen.
(function () {
  const { HEAD, LAYERS, SYMBOLS, FILTERS, COLOURS, LOOKS } = window.CueMotionParts;
  const MOST = 3840, FPS = 30, MAX_LAYERS = 6, MAX_FILTERS = 3;
  const LOOP = 3600; // seconds. The clock wraps here, with a slow fade: bigger numbers make shaders stutter
  const FONTS = { clean: ['Clean', '700', 'Inter'], classic: ['Classic', '700', 'Cinzel'], tall: ['Tall', '400', 'Bebas Neue'], heavy: ['Heavy', '700', 'Archivo'] };
  const BLENDS = { normal: 'Over', add: 'Add light', screen: 'Screen', multiply: 'Darken' };

  // ── Settings ────────────────────────────────────────────────────────────────
  // [id, label, lowest, highest, usual, unit]
  const EVERY = [['opacity', 'Opacity', 0, 100, 100], ['level', 'Brightness', 0, 300, 100], ['contrast', 'Contrast', -100, 100, 0], ['soft', 'Softness', 0, 100, 25], ['speed', 'Speed', 0, 400, 100], ['seed', 'Variation', 0, 100, 0, '']];
  const PLACE = [['scale', 'Size', 10, 400, 100], ['turn', 'Turn', -180, 180, 0, '°'], ['x', 'Left and right', -200, 200, 0], ['y', 'Up and down', -200, 200, 0]];
  const WHOLE = [['speed', 'Speed', 0, 300, 100], ['darkness', 'Darken', 0, 90, 0], ['bright', 'Brightest', 20, 100, 52], ['glow', 'Glow', 0, 100, 0], ['edges', 'Darker edges', 0, 100, 0], ['clear', 'Clear behind words', 0, 100, 0], ['grain', 'Film grain', 0, 100, 0]];
  const TONE = [['contrast', 'Contrast', -100, 100, 0], ['saturation', 'Colour strength', 0, 200, 100], ['hue', 'Hue', -180, 180, 0, '°']];
  const lookBy = new Map(LOOKS.map((l) => [l.id, l]));
  // The first version's designs and shapes, and what draws them now.
  const OLD = { 'soft-mesh': 'colour-wash', silk: 'silk', 'grain-drift': 'colour-wash', aurora: 'northern-lights', dawn: 'dawn', 'rays-above': 'rays', 'rays-side': 'golden-light', halo: 'halo', bokeh: 'bokeh', 'candle-glow': 'candlelight', liquid: 'silk', swirl: 'silk', smoke: 'haze', ink: 'haze', marble: 'haze', waves: 'waves', ribbons: 'silk', 'floating-circles': 'bokeh', panels: 'eternal', orbit: 'bokeh', 'stained-glass': 'stained-glass', 'slow-spiral': 'silk', starfield: 'night-sky', 'drifting-snow': 'christmas-snow' };
  const OLD_LOOKS = { dawn: { layers: [{ type: 'sky', height: 25, sun: 0 }] }, rays: { layers: [{ type: 'rays' }], glow: 25 }, halo: { layers: [{ type: 'haze', opacity: 30 }, { type: 'arches', rings: 25, inner: 30 }], glow: 35 }, haze: { layers: [{ type: 'haze' }] } };
  const OLD_SHAPES = { waves: 'waves', ribbons: 'silk', circles: 'bokeh', rays: 'rays', clouds: 'haze', lines: 'lines', dots: 'dots', plain: 'wash' };
  const within = (to, from, list) => { for (const [k, , lo, hi, def] of list) to[k] = Number.isFinite(from[k]) ? Math.min(hi, Math.max(lo, from[k])) : def; return to; };
  const fields = (type) => { const d = LAYERS[type]; return [...d.own, ...EVERY.map((f) => (f[0] === 'soft' ? [...f.slice(0, 4), d.soft ?? 25] : f)), ...PLACE.map((f) => (d[f[0]] == null ? f : [...f.slice(0, 4), d[f[0]], f[5]]))]; };
  function layer(l) {
    const d = LAYERS[l.type], out = { type: l.type, on: l.on !== false, blend: Object.hasOwn(BLENDS, l.blend) ? l.blend : d.blend || 'normal', tint: Number.isInteger(l.tint) && l.tint >= 0 && l.tint < 6 ? l.tint : -1 };
    if (d.words) { out.words = String(l.words || d.words).slice(0, 400); out.font = Object.hasOwn(FONTS, l.font) ? l.font : 'clean'; }
    if (d.symbol) out.symbol = Object.hasOwn(SYMBOLS, l.symbol) ? l.symbol : d.symbol[0];
    return within(out, l, fields(l.type));
  }
  const filter = (f) => within({ type: f.type, on: f.on !== false }, f, FILTERS[f.type].own);
  const known = (s) => !!s && typeof s === 'object' && ((Array.isArray(s.layers) && s.layers.some((l) => l && (Object.hasOwn(LAYERS, l.type) || Object.hasOwn(OLD_SHAPES, l.shape)))) || lookBy.has(s.look) || Object.hasOwn(OLD, s.design));
  function normalize(s) {
    if (!known(s)) s = { look: 'golden-light' };
    if (s.design) {
      const pct = (v) => (Number.isFinite(v) ? v * 100 : undefined), id = OLD[s.design], shapes = (s.layers || []).filter((l) => l && Object.hasOwn(OLD_SHAPES, l.shape));
      s = { ...(shapes.length ? { layers: shapes.map((l) => ({ type: OLD_SHAPES[l.shape] })) } : OLD_LOOKS[id] || { look: id }), colors: s.colors, speed: pct(s.speed), darkness: pct(s.darkness), grain: pct(s.grain) };
    }
    const base = lookBy.get(s.look), hex = (c) => /^#[0-9a-f]{6}$/i.test(c), given = Array.isArray(s.colors) ? s.colors.filter(hex).slice(0, 6) : [];
    s = { ...base, ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)) };
    const out = { layers: (Array.isArray(s.layers) ? s.layers : []).filter((l) => l && Object.hasOwn(LAYERS, l.type)).slice(0, MAX_LAYERS).map(layer), filters: (Array.isArray(s.filters) ? s.filters : []).filter((f) => f && Object.hasOwn(FILTERS, f.type)).slice(0, MAX_FILTERS).map(filter) };
    out.colors = given.length > 1 ? given : base?.colors || COLOURS[0].colors;
    return within(out, s, [...WHOLE, ...TONE]);
  }
  const still = (s) => `linear-gradient(135deg, ${normalize(s).colors.slice(0, 3).join(', ')})`;
  const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const rgb = (h) => [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16) / 255));

  // ── Drawing ─────────────────────────────────────────────────────────────────
  // The last pass. p: the centre is 0 and the screen 1 high. Filters move where the picture is read from, one after another.
  const FINISH = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D u_scene; uniform vec2 u_resolution; uniform float u_time; uniform int u_kind[3]; uniform vec3 u_filter[3];
uniform vec4 u_light; uniform vec4 u_tone; uniform vec3 u_base; out vec4 result;
vec2 hash2(vec2 p) { vec3 v = fract(floor(p).xyx * vec3(.1031, .1030, .0973)); v += dot(v, v.yzx + 33.33); return fract((v.xx + v.yz) * v.zy); }
mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec2 aspect; float px, blur = 0., prism = 0., prismSide = 0., shade = 1., mask = 1., rim = 0.;
void bend(int kind, vec3 f, inout vec2 u, vec2 p) {
  float a = f.x, turn = f.z * .01745329;
  if (kind == 1 || kind == 2) { u = spin(turn) * u; float w = mix(.012, .26, f.y); vec2 i = floor(u / w), v = u / w - i - .5; float k = 1. + 3.4 * a; float e = px / w;
    u.x = (i.x + .5 + v.x * k) * w; shade *= mix(1., (.72 + .5 * smoothstep(-.5, .5, v.x)) * smoothstep(.5, .5 - e * 2. - .02, abs(v.x)) + .0, .75 * a);
    if (kind == 2) { u.y = (i.y + .5 + v.y * k) * w; shade *= mix(1., (.8 + .35 * smoothstep(-.5, .5, v.y)) * smoothstep(.5, .5 - e * 2. - .02, abs(v.y)), .75 * a); u += (hash2(i) - .5) * w * a * 1.5; }
    u = spin(-turn) * u; }
  else if (kind == 3) { float g = mix(46., 5., f.y); vec2 v = spin(turn) * u * g; float t = u_time * .5; vec2 d = vec2(sin(v.y + t) + .5 * sin(v.y * 1.9 - t * 1.3 + v.x * .7) + .35 * sin(v.x * 2.3 + t * .8), cos(v.x * 1.1 - t * .9) + .5 * sin(v.x * 2.1 + t * 1.1 + v.y * .6)); u += d * a * .45 / g; }
  else if (kind == 4) { vec2 c = floor(p * mix(1080., 70., f.y)); u += (hash2(c + 4000.) - .5) * a * .11; }
  else if (kind == 5) blur += a * a * .16 + a * .012;
  else if (kind == 6) { prism += a * .035; prismSide = f.y; }
  else if (kind == 7) { u = spin(turn) * u; float m = (f.y - .5) * 1.2; if (a < 1.5) u.x = abs(u.x) - m; else { float n = floor(a + .5), g = 3.14159265 / n, r = length(u), h = atan(u.x, u.y); h = abs(mod(h + g, 2. * g) - g); u = r * vec2(sin(h), cos(h)) - vec2(m, 0.); } u = spin(-turn) * u; }
  else if (kind == 8) { float n = floor(a + .5), g = aspect.x * .96 / n, x = p.x / g + n * .5, i = clamp(floor(x), 0., n - 1.), c = (i + .5 - n * .5) * g, w = g * .5 * f.y, mid = 1. - abs(i + .5 - n * .5) / max(n * .5, 1.); w = min(w, .3); float top = .43 - (1. - mid) * f.z * .32 - w; vec2 d = vec2(p.x - c, p.y); float r = d.y > top ? length(d - vec2(0., top)) - w : abs(d.x) - w; r = max(r, -.45 - d.y); mask *= smoothstep(px, -px, r); rim += exp(-abs(r) * 150.) * .5 + smoothstep(.004 + px, .003, abs(r)) * .4; }
  else if (kind == 9) { float w = mix(.004, .045, f.y); vec2 i = floor(p / w) + .5, v = p / w - i; u = mix(u, u + i * w - p, min(1., a * 2.)); float e = px / w; shade *= mix(1., smoothstep(.42 + e, .42 - e - .12, length(v)) * 1.55, a * smoothstep(.45, .2, e)); }
}
vec3 at(vec2 u, float l) { return textureLod(u_scene, u / aspect + .5, l).rgb; }
// A small copy of the picture, spread smoothly. Read plainly, its pixels show as faint squares on a big screen.
vec3 wide(vec2 u, float level) { int l = int(min(level, floor(log2(u_resolution.y)) - 1.)); vec2 size = vec2(textureSize(u_scene, l)), x = (u / aspect + .5) * size - .5, f = fract(x); x -= f; vec2 g = 1. - f, a = g * g * g / 6., b = (4. - 6. * f * f + 3. * f * f * f) / 6., d = f * f * f / 6., c = 1. - a - b - d, m = a + b, n = c + d, p = (x - .5 + b / m) / size, q = (x + 1.5 + d / n) / size;
  float v = float(l); return m.y * (m.x * textureLod(u_scene, p, v).rgb + n.x * textureLod(u_scene, vec2(q.x, p.y), v).rgb) + n.y * (m.x * textureLod(u_scene, vec2(p.x, q.y), v).rgb + n.x * textureLod(u_scene, q, v).rgb); }
vec3 soft(vec2 u, float r) { if (r < px) return at(u, 0.); float l = max(log2(r / px * .42), 0.); vec3 c = vec3(0.); float turn = hash2(gl_FragCoord.xy).x * .6; for (float i = 0.; i < 20.; i++) { float a = i * 2.39996 + turn; c += at(u + r * sqrt((i + .5) / 20.) * vec2(cos(a), sin(a)), l); } return c / 20.; }
void main() { aspect = vec2(u_resolution.x / u_resolution.y, 1.); px = 1. / u_resolution.y; vec2 p = (gl_FragCoord.xy - .5 * u_resolution) / u_resolution.y, u = p;
  for (int i = 0; i < 3; i++) if (u_kind[i] > 0) bend(u_kind[i], u_filter[i], u, p);
  vec3 c; if (prism > 0.) { vec2 d = u * prism * mix(1., smoothstep(.15, 1., length(p)) * 2., prismSide) + vec2(prism * .25 * (1. - prismSide), 0.); c = vec3(soft(u - d, blur).r, soft(u, blur).g, soft(u + d, blur).b); } else c = soft(u, blur);
  float dry = dot(c, vec3(.2126, .7152, .0722));
  if (u_light.x > 0.) { vec3 b = vec3(0.); float top = floor(log2(u_resolution.y)) - 2., w = 0.; for (float l = 2.; l < 7.5; l++) { if (l > top) break; float k = exp2(-(l - 2.) * .28); b += k * wide(u, l); w += k; } b /= w; c += b * u_light.x * 1.5 + b * b * u_light.x * 1.6; }
  float lit = dot(c, vec3(.2126, .7152, .0722)), glow = lit - dry;
  c *= shade; c = mix(u_base * .35, c, mask) + rim * mask * c * .8 + rim * u_base * 2.;
  float y = dot(c, vec3(.2126, .7152, .0722)); c = max(mix(vec3(y), c, u_tone.y), 0.); if (u_tone.x != 0.) c = pow(c / .16, vec3(1. + u_tone.x * (u_tone.x > 0. ? 1.1 : .65))) * .16;
  if (u_tone.z != 0.) { float a = u_tone.z, s = sin(a), k = cos(a); vec3 n = vec3(.57735); c = max(c * k + cross(n, c) * s + n * dot(n, c) * (1. - k), 0.); }
  c *= 1. - u_light.y * .92 * smoothstep(.25, 1.05, length(p * vec2(.85, 1.2)));
  c = mix(c, u_base * .5, u_light.z * .88 * smoothstep(1., .25, length(p / vec2(.95, .52))));
  // The brightest it may get. It looks at the light around each spot, so a wide bright area comes down until white words
  // can be read on it, and a thin line or a spark stays as bright as it was.
  if (u_tone.w < .995) { float most = pow(u_tone.w, 2.2), l = max(log2(u_resolution.y / 30.), 0.); y = dot(c, vec3(.2126, .7152, .0722));
    float round_ = dot(mix(wide(u, floor(l)), wide(u, floor(l) + 1.), fract(l)), vec3(.2126, .7152, .0722)), fine = smoothstep(1.6, 4., dry / (round_ + .04)); round_ = min((round_ + glow) * clamp(y / max(lit, 1e-4), 0., 2.), 4.); float a = mix(round_, min(y, 2.), .22) * mix(1., .42, fine); float k = inversesqrt(1. + a * a / (most * most)), top = max(max(c.r, max(c.g, c.b)), 1e-4);
    // Held back, a pale colour would turn grey. It gets deeper instead: cream goes to gold, a cool white to blue.
    vec3 deep = pow(c / top, vec3(1. + 2.6 * (1. - k) * min(c.r, min(c.g, c.b)) / top)); deep.g *= 1. - .17 * (1. - k) * max(deep.r - deep.b, 0.) * step(deep.g, deep.r); c = deep * y * k / max(dot(deep, vec3(.2126, .7152, .0722)), 1e-4); }
  float over = max(c.r, max(c.g, c.b)); if (over > .8) c = mix(c, vec3(max(over, 1.)), clamp((over - .8) * .5, 0., .85)); c = min(c, 1.);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1. / 2.4)) - .055, step(.0031308, c)) * (1. - u_light.w);
  // Noise smaller than one step of colour. Without it slow dark fades show as contour lines on a big screen.
  vec2 h = hash2(gl_FragCoord.xy + 9000.); result = vec4(c + (h.x + h.y - 1.) / 255., 1.); }`;
  const PASTE = `#version 300 es
precision highp float; uniform sampler2D u_tex; uniform vec2 u_resolution; out vec4 result; void main() { result = texture(u_tex, gl_FragCoord.xy / u_resolution); }`;
  const KINDS = Object.keys(FILTERS);

  const frozenOnes = new Set(); // stills, drawn again when a font arrives
  let gl = null, sheet = null, dead = false, deep = true;
  const programs = new Map(), scenes = new Map(), halves = new Map(), pictures = new Map(), fonts = new Set();
  function start() {
    if (gl || dead) return !!gl;
    sheet = document.createElement('canvas');
    sheet.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; for (const m of [programs, scenes, halves, pictures]) m.clear(); }); // tried again at the next frame
    gl = sheet.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: false });
    if (!gl) { dead = true; return false; }
    deep = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    return true;
  }
  function program(key) {
    const have = programs.get(key); if (have) { have.used = Date.now(); return have; }
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`${key}: ${gl.getShaderInfoLog(s)}`); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, '#version 300 es\nin vec4 a_position; void main() { gl_Position = a_position; }'));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, key === 'finish' ? FINISH : key === 'paste' ? PASTE : key.endsWith(' first') ? HEAD.replace('\n', '\n#define FIRST\n') + (LAYERS[key.slice(0, -6)].both || '') + LAYERS[key.slice(0, -6)].first : HEAD + (LAYERS[key].both || '') + LAYERS[key].glsl));
    gl.bindAttribLocation(p, 0, 'a_position');
    gl.linkProgram(p); for (const s of gl.getAttachedShaders(p)) { gl.detachShader(p, s); gl.deleteShader(s); }
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const at = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(p, i); at[u.name.replace('[0]', '')] = { loc: gl.getUniformLocation(p, u.name), type: u.type }; }
    const made = { p, at, used: Date.now() }; programs.set(key, made); return made;
  }
  function set(at, values) {
    for (const [k, v] of Object.entries(values)) {
      const u = at[k]; if (!u) continue;
      if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.INT) gl.uniform1iv(u.loc, v);
      else if (u.type === gl.SAMPLER_2D) gl.uniform1i(u.loc, v);
      else gl.uniform1fv(u.loc, [].concat(v));
    }
  }
  // Somewhere to draw: kept by name, the oldest goes when there are more than `most`.
  function target(kept, key, w, h, levels, most) {
    const have = kept.get(key);
    if (have) { have.used = Date.now(); kept.delete(key); kept.set(key, have); return have; }
    for (const [k, old] of kept) { if (kept.size < most) break; gl.deleteTexture(old.tex); gl.deleteFramebuffer(old.to); kept.delete(k); }
    const tex = gl.createTexture(), to = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, levels, deep ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const made = { tex, to, used: Date.now() }; kept.set(key, made); return made;
  }
  // Gives graphics memory back: whatever wasn't drawn into for a few seconds goes, and the hidden canvas shrinks to the
  // biggest picture still being drawn. Everything is made again when it is next needed.
  let sweeper = null, big = [0, 0];
  function sweep() {
    sweeper = null; if (!gl || gl.isContextLost()) return;
    for (const kept of [scenes, halves]) for (const [k, t] of kept) if (Date.now() - t.used > 3000) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.to); kept.delete(k); }
    // The dozen last used stay, so going back to a background is instant. A list of pictures needs fifty, once.
    for (const [k, m] of [...programs].sort((a, c) => c[1].used - a[1].used).slice(12)) if (Date.now() - m.used > 3000) { gl.deleteProgram(m.p); programs.delete(k); }
    if (!big[0]) for (const [k, t] of pictures) { gl.deleteTexture(t); pictures.delete(k); }
    if (sheet.width > Math.max(big[0], 1) || sheet.height > Math.max(big[1], 1)) { sheet.width = Math.max(big[0], 1); sheet.height = Math.max(big[1], 1); }
    if (big[0]) sweeper = setTimeout(sweep, 4000);
    big = [0, 0];
  }
  // The picture the layers are added up in, one for each size in use.
  const scene = (w, h) => target(scenes, `${w}x${h}`, w, h, Math.floor(Math.log2(Math.max(w, h))) + 1, 4);
  // Words and symbols are drawn once with a pen, then read by the layer. Words: four rows, 16 letters' heights long, that repeat.
  function picture(l) {
    const key = l.words ? `${l.font} ${l.words}` : `symbol ${l.symbol}`, have = pictures.get(key);
    if (have) return have;
    const c = document.createElement('canvas'), pen = c.getContext('2d', { willReadFrequently: false });
    if (l.words) {
      c.width = 4096; c.height = 1024; pen.fillStyle = '#000'; pen.fillRect(0, 0, 4096, 1024); pen.fillStyle = '#fff'; pen.textBaseline = 'alphabetic';
      const [, weight, family] = FONTS[l.font], face = `${weight} 100px "${family}"`, list = l.words.toUpperCase().split(/[,\n]+/).map((w) => w.trim()).filter(Boolean); if (!list.length) list.push('JESUS');
      if (!fonts.has(family)) document.fonts.load(face).catch(() => {}).then(() => { fonts.add(family); if (gl) for (const [k, t] of pictures) if (k.startsWith(l.font + ' ')) { gl.deleteTexture(t); pictures.delete(k); } for (const m of frozenOnes) m.redraw(); });
      pen.font = face; const tall = pen.measureText('H').actualBoundingBoxAscent || 72, size = (100 * 206) / tall; pen.font = `${weight} ${size}px "${family}", sans-serif`;
      let n = 0;
      for (let row = 0; row < 4; row++) {
        const run = []; let wide = 0; do { const word = list[n++ % list.length], w = pen.measureText(word).width + 120; run.push([word, wide]); wide += w; } while (wide < 3700 || (list.length > 1 && run.length < 2));
        pen.save(); pen.beginPath(); pen.rect(0, row * 256, 4096, 256); pen.clip(); pen.translate(0, row * 256 + 231); pen.scale(4096 / wide, 1); for (const [word, x] of run) pen.fillText(word, x + 60, 0); pen.restore();
      }
    } else {
      c.width = c.height = 1024; pen.fillStyle = '#000'; pen.fillRect(0, 0, 1024, 1024); pen.fillStyle = '#fff'; pen.translate(102, 102); pen.scale(8.2, 8.2); pen.fill(new Path2D(SYMBOLS[l.symbol].path), SYMBOLS[l.symbol].hole ? 'evenodd' : 'nonzero'); if (SYMBOLS[l.symbol].dot) { pen.fillStyle = '#000'; pen.beginPath(); pen.arc(50, 50, SYMBOLS[l.symbol].dot, 0, 7); pen.fill(); }
    }
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, l.words ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const [k, t] of pictures) { if (pictures.size < 12) break; gl.deleteTexture(t); pictures.delete(k); }
    pictures.set(key, tex); return tex;
  }
  const own = (list, l) => list.map(([k, , , , , unit]) => (unit == null ? l[k] / 100 : l[k]));
  // One frame of settings `s` at `seconds`, w x h, onto the hidden canvas.
  function frame(s, seconds, w, h) {
    big = [Math.max(big[0], w), Math.max(big[1], h)]; sweeper ??= setTimeout(sweep, 4000);
    if (sheet.width < w || sheet.height < h) { sheet.width = Math.max(sheet.width, w); sheet.height = Math.max(sheet.height, h); } // only sweep() makes it smaller: resizing it for every place is slow
    const c = s.colors.map(rgb), time = (seconds * s.speed) / 100, colors = c.concat(Array(6).fill(c[0])).slice(0, 6).flat();
    const draw = (l, { p, at }, tex, W, H) => {
      gl.useProgram(p); if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
      set(at, { u_time: (time * l.speed) / 100 + l.seed * 41, u_resolution: [W, H], u_colors: colors, u_count: c.length, u_tint: l.tint < c.length ? l.tint : -1, u_soft: l.soft / 100, u_tex: 0, u_own: own(LAYERS[l.type].own, l).concat(0, 0, 0, 0, 0, 0).slice(0, 6),
        u_place: [(l.x / 200) * (16 / 9), l.y / 200, (l.turn * Math.PI) / 180, l.scale / 100], u_level: [l.opacity / 100, l.level / 100, l.contrast / 100, l.blend === 'add' || l.blend === 'normal' ? 0 : 1] });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    // Layers with no hard edge anywhere (half: true) are drawn at half the size first, for a quarter of the work.
    const drawn = s.layers.filter((l) => l.on && l.opacity > 0).map((l) => [l, program(l.type), (l.words || l.symbol) && picture(l), LAYERS[l.type].first ? program(`${l.type} first`) : LAYERS[l.type].half && w >= 640 && program(l.type)]), W = Math.ceil(w / 2), H = Math.ceil(h / 2), paste = drawn.some((d) => d[3]) && program('paste');
    gl.activeTexture(gl.TEXTURE0); gl.disable(gl.BLEND); gl.viewport(0, 0, W, H);
    drawn.forEach((d, i) => { if (!d[3]) return; const small = target(halves, `${i} ${W}x${H}`, W, H, 1, 8); gl.bindFramebuffer(gl.FRAMEBUFFER, small.to); draw(d[0], d[3], null, W, H); if (LAYERS[d[0].type].first) { d[2] = small.tex; d[3] = null; } else d[3] = small.tex; });
    const to = scene(w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, to.to); gl.viewport(0, 0, w, h); gl.clearColor(...c[0], 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND);
    for (const [l, made, tex, small] of drawn) {
      if (l.blend === 'add') gl.blendFunc(gl.ONE, gl.ONE); else if (l.blend === 'screen') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR); else if (l.blend === 'multiply') gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (!small) { draw(l, made, tex, w, h); continue; }
      gl.useProgram(paste.p); gl.bindTexture(gl.TEXTURE_2D, small); set(paste.at, { u_tex: 0, u_resolution: [w, h] }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, to.tex);
    const bends = s.filters.filter((f) => f.on); if (s.glow > 0 || s.bright < 100 || bends.some((f) => f.type === 'blur')) gl.generateMipmap(gl.TEXTURE_2D);
    const { p, at } = program('finish'), three = (get, none) => [0, 1, 2].flatMap((i) => (bends[i] ? get(bends[i]) : none)); gl.useProgram(p);
    set(at, { u_scene: 0, u_resolution: [w, h], u_time: time, u_base: c[0], u_kind: three((f) => KINDS.indexOf(f.type) + 1, 0), u_filter: three((f) => own(FILTERS[f.type].own, f).concat(0, 0).slice(0, 3), [0, 0, 0]), u_light: [s.glow / 100, s.edges / 100, s.clear / 100, s.darkness / 100], u_tone: [s.contrast / 100, s.saturation / 100, (s.hue * Math.PI) / 180, s.bright / 100] });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  let tile = null; // film grain
  function grain(pen, amount, w, h) {
    if (!tile) { tile = document.createElement('canvas'); tile.width = tile.height = 256; const x = tile.getContext('2d'), i = x.createImageData(256, 256); for (let k = 0; k < i.data.length; k += 4) { i.data[k] = i.data[k + 1] = i.data[k + 2] = Math.random() * 255; i.data[k + 3] = 255; } x.putImageData(i, 0, 0); }
    pen.globalCompositeOperation = 'overlay'; pen.globalAlpha = (amount / 100) * 0.35; pen.fillStyle = pen.createPattern(tile, 'repeat'); pen.fillRect(0, 0, w, h);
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
    let peak = 0;
    for (let i = 0; i < 24; i++) {
      if (!wanted()) return null;
      try { if (!paint(pen, s, w, h, (2 + i * 149) * 1000)) return null; } catch { return null; }
      const d = pen.getImageData(0, 0, w, h).data, mid = [];
      // The average of each square about as big as a letter: a thin line of light doesn't hide a word, a bright patch does.
      for (let y = 15; y < 93; y += 6) for (let x = 12; x < 180; x += 6) { let sum = 0; for (let n = 0; n < 36; n++) { const k = ((y + ((n / 6) | 0)) * w + x + (n % 6)) * 4; sum += 0.2126 * lin(d[k] / 255) + 0.7152 * lin(d[k + 1] / 255) + 0.0722 * lin(d[k + 2] / 255); } mid.push(sum / 36); }
      peak = Math.max(peak, mid.sort((a, b) => a - b)[Math.floor(mid.length * 0.97)]);
      await new Promise((r) => setTimeout(r, 0));
    }
    return peak;
  }
  // A small still picture for a grid: an image, made once and kept, so a wall of backgrounds costs the graphics chip nothing.
  // They are drawn one at a time with a breath between, or opening a grid would freeze the window.
  const snaps = new Map(); let queue = Promise.resolve();
  function snap(settings, width) {
    const s = normalize(settings), key = `${width} ${JSON.stringify(s)}`;
    if (snaps.has(key)) return snaps.get(key);
    const made = { url: null };
    made.ready = queue = queue.then(async () => {
      await new Promise((r) => setTimeout(r, 0));
      await Promise.all(s.layers.filter((l) => l.words).map((l) => document.fonts.load(`${FONTS[l.font][1]} 100px "${FONTS[l.font][2]}"`).catch(() => {})));
      const c = document.createElement('canvas'); c.width = width; c.height = Math.round(width * 9 / 16);
      try { if (paint(c.getContext('2d', { alpha: false }), s, c.width, c.height, 60000)) { const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); if (b) made.url = URL.createObjectURL(b); } } catch (e) { console.error('[cue-motion]', e.message); }
      if (!made.url) snaps.delete(key); // no graphics chip just now: the grid shows still() and asks again next time
      return made.url;
    });
    for (const [k, old] of snaps) { if (snaps.size < 300) break; if (old.url) URL.revokeObjectURL(old.url); snaps.delete(k); }
    snaps.set(key, made); return made;
  }
  const READABLE = 0.27; // a little under, for the moments it did not look at
  // The darkness that makes white words readable over something this bright.
  const darkenFor = (s, peak) => (peak <= READABLE ? s.darkness : Math.min(90, Math.ceil((1 - (1 - s.darkness / 100) * (0.22 / peak) ** (1 / 2.2)) * 100)));

  // ── Showing one ─────────────────────────────────────────────────────────────
  const shown = new Set();
  let timer = null, detail = 1, fence = null, late = 0, drops = 0;
  function tick() {
    const now = Date.now();
    // Has the chip finished the last frame? If it is late for most of two seconds, everything is drawn smaller, down
    // to 960 wide. The next background starts sharp again, until the third that was too much: then this is a slow computer,
    // and it stays that way until the window opens again. A new one gets a second and a half to settle first.
    if (gl && fence) {
      late = late < 0 ? late + 1 : Math.max(0, late + (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED ? -1 : 1));
      gl.deleteSync(fence); fence = null;
      const least = 960 / Math.max(960, ...[...shown].map((m) => m.full()));
      if (late > 40 && detail > least) { late = 0; if (detail === 1) drops++; detail = Math.max(least, detail * (detail === 1 ? 0.67 : 0.75)); console.warn(`[cue-motion] drawing at ${detail.toFixed(2)} size to keep up`); for (const m of shown) m.fit(); }
    }
    for (const m of shown) m.draw(now);
    if (gl && !gl.isContextLost()) { fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
  }
  // Fills `host` with the background. still: one frame, redrawn only when its settings change. width: a fixed size,
  // for grids. Otherwise it is as sharp as the place it shows.
  function mount(host, settings, { still: frozen = false, width: fixed = 0, fps = FPS } = {}) {
    const c = document.createElement('canvas'); let width, height, seen = true, sized = Date.now();
    // The size it has on the glass: a monitor is a 1920 wide slide scaled down, and drawing that in full is 4K on a Retina screen.
    const full = () => { const box = host.getBoundingClientRect(), real = Math.max(box.width, box.height * 16 / 9) * devicePixelRatio; return fixed || Math.min(MOST, Math.ceil((real || 1920) / 160) * 160); };
    const size = () => {
      const w = fixed || full() * detail;
      const was = width; width = Math.round(w); height = Math.round(w * 9 / 16); return was !== width;
    };
    if (!fixed && !frozen) { late = -45; if (drops < 3) detail = 1; }
    size(); c.width = width; c.height = height;
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block';
    host.append(c);
    const pen = c.getContext('2d', { alpha: false });
    let s = normalize(settings), last = 0, broken = false;
    const m = {
      full,
      draw(now) {
        if (!seen && last) return;
        if (!c.isConnected) { if (last) m.destroy(); return; } // its page part was cleared
        if (now - last < 1000 / fps - 8) return;
        last = now;
        if (!fixed && now - sized > 1000) { sized = now; if (size()) { c.width = width; c.height = height; } } // scaling a monitor doesn't tell the ResizeObserver
        if (!c.width) { c.width = width; c.height = height; } // the chip may be back
        try { if (paint(pen, s, width, height, now)) { broken = false; return; } } catch (e) { if (!broken) console.error('[cue-motion]', e.message); }
        broken = true; c.style.background = still(s); c.width = 0;
      },
      fit() { if (!broken && size()) { c.width = width; c.height = height; last = 0; m.draw(Date.now()); } },
      update(next) { s = normalize(next); last = 0; if (frozen) m.draw(Date.now()); },
      redraw() { last = 0; if (c.isConnected) m.draw(Date.now()); },
      destroy() { grows?.disconnect(); sight?.disconnect(); frozenOnes.delete(m); shown.delete(m); if (!shown.size) { clearInterval(timer); timer = null; } c.remove(); },
    };
    const grows = fixed ? null : new ResizeObserver(() => m.fit()); grows?.observe(host);
    const sight = fixed && !frozen ? new IntersectionObserver(([e]) => { seen = e.isIntersecting; }) : null; sight?.observe(host); // a grid scrolled out of sight costs nothing
    m.draw(Date.now());
    if (frozen) frozenOnes.add(m);
    if (!frozen) { shown.add(m); timer ??= setInterval(tick, 1000 / FPS); }
    return m;
  }

  // ── Files ───────────────────────────────────────────────────────────────────
  const files = new Map(); // url -> settings
  const isMotion = (p) => /\.motion(\?|$)/i.test(String(p || ''));
  async function load(url) {
    if (files.has(url)) return files.get(url);
    let s = null;
    try { s = await (await fetch(url)).json(); } catch (e) { console.error('[cue-motion] could not read', url, e.message); }
    s = normalize(s); files.set(url, s); if (files.size > 40) files.delete(files.keys().next().value);
    return s;
  }
  const uses = (d, word) => ((d.both || '') + (d.first || '') + d.glsl).includes(word); // a layer with no soft edge has no Softness to offer
  const list = (from, more) => Object.entries(from).map(([id, d]) => ({ id, name: d.name, ...more?.(id, d) }));
  window.CueMotion = {
    LAYERS: list(LAYERS, (type, d) => ({ group: d.group, words: !!d.words, symbols: d.symbol || null, own: d.own, blend: d.blend || 'normal', every: fields(type).slice(d.own.length, d.own.length + EVERY.length).filter(([id]) => id !== 'soft' || uses(d, 'u_soft')), place: fields(type).slice(-PLACE.length) })),
    FILTERS: list(FILTERS, (_, d) => ({ own: d.own })), SYMBOLS: list(SYMBOLS), BLENDS: Object.entries(BLENDS).map(([id, name]) => ({ id, name })), FONTS: Object.entries(FONTS).map(([id, [name]]) => ({ id, name })),
    COLOURS, WHOLE, TONE, MAX_LAYERS, MAX_FILTERS, LOOKS: LOOKS.map((l) => ({ id: l.id, name: l.name, group: l.group, also: l.also, colors: l.colors, settings: normalize({ look: l.id }) })), layer, filter, known,
    brightest, darkenFor, READABLE, normalize, still, snap, mount, paint, load, loaded: (url) => files.get(url), isMotion };
})();
