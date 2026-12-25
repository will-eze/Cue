// Auto fit, Max fit and Shrink to fit on every built-in song theme, in the real output template, hidden.
//   npx electron scripts/text-fit/main.cjs [folder for pictures]
// Fails if a word is cut off, the padding is under 5%, a lyric line breaks in a different place from one theme to
// the next, or the biggest theme's letters are more than 1.5 times the smallest's (themes with their own size left out).
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../..'), out = process.argv[2];
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cue-fit-')));
app.dock?.hide(); app.on('window-all-closed', () => {});
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 110000);
const themes = fs.readdirSync(path.join(ROOT, 'resources/themes')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'resources/themes', f)))).filter((t) => t.category === 'song');
const SAMPLES = {
  chorus: 'How great is our God\nSing with me',
  verse4: 'Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found\nWas blind but now I see',
  verse6: 'When I survey the wondrous cross\nOn which the Prince of glory died\nMy richest gain I count but loss\nAnd pour contempt on all my pride\nForbid it Lord that I should boast\nSave in the death of Christ my God',
  long2: 'When I survey the wondrous cross on which the Prince died\nMy richest gain I count but loss and pour contempt on all',
  scripture: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.',
};
const CLEAR = 0.0485; // 5%, less the pixel or two that rounding can take
const LYRICS = ['chorus', 'verse4', 'verse6', 'long2'];
// Letter height, breaks, and how much of the screen is clear, from the drawn words themselves.
const READ = `(() => { const el = document.getElementById('text'), cs = getComputedStyle(el), px = parseFloat(cs.fontSize);
  const c = document.createElement('canvas').getContext('2d'); c.font = cs.fontWeight + ' 200px ' + cs.fontFamily;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), rows = []; let l = 1e9, r = 0, t = 1e9, b = 0, last = null;
  for (let n = w.nextNode(); n; n = w.nextNode()) for (const m of n.data.matchAll(/\\S+/g)) { const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const q = g.getClientRects();
    if (q.length > 1) rows.push('WORD BROKEN ' + m[0]); const k = q[0]; if (last === null || k.top > last + 4) { rows.push(m[0]); last = k.top; } l = Math.min(l, k.left); r = Math.max(r, k.right); }
  t = el.firstElementChild.getBoundingClientRect().top; b = el.lastElementChild.getBoundingClientRect().bottom; // line boxes: a letter's own box has empty space above it
  return { cap: px * c.measureText('H').actualBoundingBoxAscent / 200, px, breaks: rows.join(' / '), rows: rows.length, side: Math.min(l, innerWidth - r) / innerWidth, ends: Math.min(t, innerHeight - b) / innerHeight }; })()`;
app.whenReady().then(async () => {
  let bad = 0; const fail = (m) => { bad++; console.log('  FAIL', m); };
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, frame: false, webPreferences: { offscreen: true, preload: path.join(__dirname, 'preload.cjs'), contextIsolation: false, sandbox: false } });
  win.webContents.on('console-message', (e) => { if (/error/i.test(e.message)) console.log('[page]', e.message.slice(0, 200)); });
  await win.loadFile(path.join(ROOT, 'src/output/fullscreen.html'));
  const js = (c) => win.webContents.executeJavaScript(c);
  await js('Promise.all([...document.fonts].map((f) => f.load().catch(() => 0))).then(() => 1)');
  const show = (style, text) => js(`__cbs.onSlideUpdate(${JSON.stringify({ type: 'content', text, styleJson: { ...style, bgRef: undefined }, textFit: 'auto', backgroundPath: null, transition: { type: 'none' } })}); ${READ}`);
  for (const [name, text] of Object.entries(SAMPLES)) {
    const all = [];
    for (const t of themes) all.push({ t, ...(await show(t.style, text)) });
    // A theme that puts its words in part of the screen has less room: compare only the ones that use all of it.
    const usual = all.filter((a) => !a.t.style.autoScale && !a.t.style.textBox).sort((a, b) => a.cap - b.cap);
    const ratio = usual.at(-1).cap / usual[0].cap, breaks = Map.groupBy(all.filter((a) => !a.t.style.textBox), (a) => a.breaks);
    console.log(`${name.padEnd(10)} letters ${usual[0].cap.toFixed(0)} to ${usual.at(-1).cap.toFixed(0)}, middle ${usual[usual.length >> 1].cap.toFixed(0)}, ${ratio.toFixed(2)} times; lines ${[...new Set(all.map((a) => a.rows))]}; smallest ${usual[0].t.name}, biggest ${usual.at(-1).t.name}`);
    if (ratio > 1.5) fail(`${ratio.toFixed(2)} times`);
    for (const a of all) {
      if (a.side < CLEAR || a.ends < CLEAR) fail(`${a.t.name}: only ${(a.side * 100).toFixed(1)}% clear at the sides, ${(a.ends * 100).toFixed(1)}% above and below`);
      if (a.breaks.includes('WORD BROKEN')) fail(`${a.t.name}: ${a.breaks}`);
    }
    if (LYRICS.includes(name) && breaks.size > 1) for (const [k, v] of breaks) fail(`breaks at ${k}: ${v.length} themes, such as ${v[0].t.name}`);
  }
  // A theme's own ceiling, a box to the very edge, and inline styling.
  const base = themes.find((t) => t.name === 'Modern Worship').style;
  const narrow = themes.find((t) => t.name === 'Headline').style;
  const [one, small, large, edge] = [await show(narrow, SAMPLES.verse6), await show({ ...narrow, autoScale: 60 }, SAMPLES.verse6), await show({ ...narrow, autoScale: 130 }, SAMPLES.verse6), await show({ ...base, textBox: { x: 0, y: 0, w: 100, h: 100 } }, SAMPLES.verse6)];
  if (Math.abs(small.cap / one.cap - 0.6) > 0.02 || large.cap / one.cap < 1.1) fail(`a theme's own size: 60% gave ${(small.cap / one.cap).toFixed(2)}, 130% gave ${(large.cap / one.cap).toFixed(2)}`);
  if (edge.side < CLEAR || edge.ends < CLEAR) fail(`text box to the edge: ${JSON.stringify(edge)}`);
  const runs = await show({ ...base, runs: [{ start: 0, end: 7, bold: true }, { start: 60, end: 70, color: '#ff0000' }] }, SAMPLES.long2);
  if (runs.breaks !== (await show(base, SAMPLES.long2)).breaks) fail(`bold words moved a break: ${runs.breaks}`);
  // The three ways, on a song: auto and shrink keep one size all through it, shrink never breaks a line, max is never smaller.
  const LONG = 'And though this world with devils filled should threaten to undo us we will not fear', song = [SAMPLES.verse6, 'Hallelujah', SAMPLES.verse4, SAMPLES.chorus];
  const sized = (textFit, style, text, songText = song) => js(`__cbs.onSlideUpdate(${JSON.stringify({ type: 'content', text, songText, styleJson: { ...style, bgRef: undefined }, textFit, backgroundPath: null, transition: { type: 'none' } })}); ${READ}`);
  for (const t of themes) {
    const own = !!t.style.textBox, seen = {}; // a theme with its words in part of the screen may have to break a line
    for (const fit of ['auto', 'shrink', 'max']) { seen[fit] = []; for (const s of [...song].reverse()) seen[fit].push(await sized(fit, t.style, s)); }
    for (const fit of ['auto', 'shrink']) if (!own && new Set(seen[fit].map((x) => x.px)).size > 1) fail(`${t.name}, ${fit}: not one size, ${seen[fit].map((x) => x.px)}`);
    [...song].reverse().forEach((s, i) => { if (!own && seen.shrink[i].rows !== s.split('\n').length) fail(`${t.name}, shrink: a line broke, ${seen.shrink[i].breaks}`); if (seen.max[i].px < seen.auto[i].px - 1 || seen.max[i].px < seen.shrink[i].px - 1) fail(`${t.name}, max: ${seen.max[i].px} against ${seen.auto[i].px} and ${seen.shrink[i].px}`); });
    if (seen.auto[0].px < seen.shrink[0].px - 1) fail(`${t.name}: auto ${seen.auto[0].px} is smaller than shrink ${seen.shrink[0].px}`);
    for (const x of Object.values(seen).flat()) if (x.side < CLEAR || x.ends < CLEAR || x.breaks.includes('WORD BROKEN')) fail(`${t.name}: ${JSON.stringify(x)}`);
  }
  // One very long line makes its own slide small, not the song. One nobody could read breaks.
  const mixed = [LONG, SAMPLES.chorus], [long, rest, alone] = [await sized('shrink', base, LONG, mixed), await sized('shrink', base, SAMPLES.chorus, mixed), await sized('shrink', base, SAMPLES.chorus, [SAMPLES.chorus])];
  if (long.rows !== 1 && long.px < 60 || rest.px !== alone.px || long.px >= rest.px) fail(`a long line: ${long.px} on ${long.rows} lines, the rest ${rest.px}, usually ${alone.px}`);
  const endless = await sized('shrink', base, `${LONG} ${LONG}`, [`${LONG} ${LONG}`, SAMPLES.chorus]); if (endless.rows < 2 || endless.px < 40) fail(`an endless line: ${endless.px} on ${endless.rows}`);
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    for (const n of ['Headline', 'Cathedral', 'Grace', 'Modern Worship', 'Starlit', 'Vintage Press', 'Broadcast', 'Basilica', 'Cinema', 'Reverence']) {
      await show(themes.find((t) => t.name === n).style, SAMPLES.verse4); await new Promise((r) => setTimeout(r, 250));
      fs.writeFileSync(path.join(out, `${n}.png`), (await win.webContents.capturePage()).resize({ width: 960 }).toPNG());
    }
  }
  console.log(bad ? `${bad} problems` : `text fit: ${themes.length} themes pass`); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log(e); app.exit(1); });
