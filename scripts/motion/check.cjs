// Every motion background, every colour set, over a minute, hidden.   npx electron scripts/motion/check.cjs [picture folder] [design id]
// Design id 'parts': what the maker can build instead. Every shape with every movement and colour set, and every pair of shapes.
// 'parts-looks-1', 'parts-looks-2', 'parts-pictures' and 'parts-speed' split it up. The first three can run together, speed needs the chip to itself.
// Fails on a shader error, white words that would be hard to read at the brightest moment, flashing, or no movement.
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../..'), [, , out, only] = process.argv;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cue-motion-'))); app.dock?.hide(); app.on('window-all-closed', () => {});
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 115000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { offscreen: true } });
  win.webContents.on('console-message', (e) => { if (/error|motion/i.test(e.message)) console.log('[page]', e.message.slice(0, 300)); });
  const f = path.join(os.tmpdir(), `cue-motion-${process.pid}.html`);
  fs.writeFileSync(f, `<body style="margin:0;background:#111"><script src="file://${ROOT}/src/output/motion-shaders.js"></script><script src="file://${ROOT}/src/output/motion-bg.js"></script>`);
  await win.loadFile(f); fs.unlinkSync(f);
  const js = (c) => win.webContents.executeJavaScript(c);
  await js(`window.M = CueMotion; window.lin = Array.from({ length: 256 }, (_, v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; window.pen = c.getContext('2d', { willReadFrequently: true });
    window.lum = () => { const d = pen.getImageData(0, 0, 320, 180).data, o = new Float32Array(57600); for (let i = 0; i < o.length; i++) o[i] = 0.2126 * lin[d[i * 4]] + 0.7152 * lin[d[i * 4 + 1]] + 0.0722 * lin[d[i * 4 + 2]]; return o; };
    M.paint(pen, M.normalize({}), 320, 180); new Promise((r) => setTimeout(r, 400))`);
  if (/^parts/.test(only || '')) return parts(js, ...only.split('-').slice(1));
  const list = (await js('M.DESIGNS.map((d) => ({ id: d.id, name: d.name, sets: d.colors }))')).filter((d) => !only || only.split(',').includes(d.id));
  let bad = 0; const T0 = 1.8e12;
  for (const d of list) {
    const notes = [];
    for (let k = 0; k < d.sets.length; k++) {
      const r = await js(`(() => { const s = M.normalize({ design: '${d.id}', colors: ${JSON.stringify(d.sets[k])} }); let peak = 0, flash = 0, move = 0, prev = null; const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        for (let i = 0; i < 15; i++) { const now = ${T0} + i * 4000; M.paint(pen, s, 320, 180, now); const a = lum(); const mid = []; for (let y = 27; y < 153; y += 2) for (let x = 24; x < 296; x += 2) mid.push(a[y * 320 + x]); mid.sort((p, q) => p - q); peak = Math.max(peak, mid[Math.floor(mid.length * 0.97)]);
          M.paint(pen, s, 320, 180, now + 333); const b = lum(); flash = Math.max(flash, Math.abs(mean(a) - mean(b))); let q = 0; for (let j = 0; j < a.length; j += 3) q += Math.abs(a[j] - b[j]); move = Math.max(move, q / (a.length / 3)); }
        return { contrast: 1.05 / (peak + 0.05), flash, move }; })()`);
      if (r.contrast < 3) notes.push(`set ${k + 1}: white words ${r.contrast.toFixed(1)} to 1`);
      if (r.flash > 0.05) notes.push(`set ${k + 1}: flashes ${r.flash.toFixed(3)}`);
      if (r.move < 0.0002) notes.push(`set ${k + 1}: hardly moves`);
      if (!k) d.line = `contrast ${r.contrast.toFixed(1)}, movement ${(r.move * 1000).toFixed(1)}`;
    }
    const ms = await js(`(() => { const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const p = c.getContext('2d', { alpha: false, willReadFrequently: false }), s = M.normalize({ design: '${d.id}' }); const once = (i) => { M.paint(p, s, 1920, 1080, ${T0} + i * 33); }; once(0); p.getImageData(0, 0, 1, 1); const t = performance.now(); for (let i = 1; i <= 20; i++) { once(i); p.getImageData(0, 0, 1, 1); } const ms = (performance.now() - t) / 20;
      const a = p.getImageData(0, 540, 1920, 1).data; let same = 0; for (let x = 4; x < a.length; x += 4) same += a[x] === a[x - 4] && a[x + 1] === a[x - 3] && a[x + 2] === a[x - 2]; return { ms, same: same / 1919 }; })()`);
    if (ms.same > 0.75) notes.push(`${Math.round(ms.same * 100)}% flat: colours will show steps`);
    if (notes.length) bad++;
    console.log(`${notes.length ? 'FAIL' : 'ok  '} ${d.name.padEnd(20)} ${d.line}, ${ms.ms.toFixed(1)} ms a frame at 1080p, ${Math.round(ms.same * 100)}% flat${notes.length ? '  ' + notes.join('; ') : ''}`);
  }
  // As sharp as the place it shows, and smaller when the chip is always late.
  const size = await js(`(async () => { const h = document.createElement('div'); h.style.cssText = 'position:fixed;inset:0;width:' + 800 / devicePixelRatio + 'px;height:' + 450 / devicePixelRatio + 'px'; document.body.append(h); const wait = (ms) => new Promise((r) => setTimeout(r, ms)), at = () => h.firstChild.width, out = []; const m = M.mount(h, { design: 'waves' }); out.push(at());
    h.style.width = 1920 / devicePixelRatio + 'px'; h.style.height = 1080 / devicePixelRatio + 'px'; await wait(200); out.push(at()); await wait(2500); out.push(at()); const real = WebGL2RenderingContext.prototype.getSyncParameter; WebGL2RenderingContext.prototype.getSyncParameter = () => 0; await wait(4500); out.push(at()); WebGL2RenderingContext.prototype.getSyncParameter = real; m.destroy(); h.remove(); return out.join(' '); })()`);
  if (size !== '800 1920 1920 960') { bad++; console.log('FAIL sizes', size, 'should be 800 1920 1920 960'); } else console.log('ok   sharpness follows the screen, and drops on a slow chip');
  if (out) {
    fs.mkdirSync(out, { recursive: true });
    const draw = (pick, w, cols, words) => js(`(() => { const L = ${JSON.stringify(list.map((d) => ({ id: d.id, name: d.name, sets: d.sets })))}, items = L.flatMap(${pick}), w = ${w}, h = Math.round(w * 9 / 16), cols = ${cols}; const c = document.createElement('canvas'); c.width = cols * (w + 6); c.height = Math.ceil(items.length / cols) * (h + 26); const x = c.getContext('2d'); x.fillStyle = '#16181b'; x.fillRect(0, 0, c.width, c.height);
      const t = document.createElement('canvas'); t.width = 1920; t.height = 1080; const p = t.getContext('2d'); items.forEach((it, i) => { M.paint(p, M.normalize(it), 1920, 1080, ${T0} + (it.at || 21000)); const X = (i % cols) * (w + 6), Y = Math.floor(i / cols) * (h + 26); x.imageSmoothingQuality = 'high'; x.drawImage(t, X, Y, w, h); if (${words}) { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '500 ' + w / 15 + 'px sans-serif'; x.fillText('Amazing grace', X + w / 2, Y + h * .48); x.fillText('how sweet the sound', X + w / 2, Y + h * .63); } x.textAlign = 'left'; x.fillStyle = '#ddd'; x.font = '14px sans-serif'; x.fillText(it.label, X + 2, Y + h + 17); }); return c.toDataURL('image/jpeg', .88); })()`);
    const save = async (n, u) => fs.writeFileSync(path.join(out, n), Buffer.from((await u).split(',')[1], 'base64'));
    await save('designs.jpg', draw("(d) => [{ design: d.id, label: d.name }]", 330, 5, true));
    await save('colours.jpg', draw("(d) => d.sets.map((colors, k) => ({ design: d.id, colors, at: 45000, label: d.name + ' ' + (k + 1) }))", 230, 8, false));
  }
  console.log(bad ? `${bad} designs need work` : `motion: ${list.length} designs pass`); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log(e); app.exit(1); });

async function parts(js, just, half) {
  let bad = 0; const T0 = 1.8e12, say = (ok, name, text) => { if (!ok) bad++; if (!ok || !name.includes('+')) console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(24), text); };
  const { shapes, moves, colours } = await js('({ shapes: M.SHAPES, moves: M.MOVES, colours: M.MAKER_COLOURS })');
  // Contrast as the operator would get it: measured here, not with CueMotion.brightest, and after its "Darken".
  const look = (settings) => js(`(async () => { let s = M.normalize(${JSON.stringify(settings)}); const bright = await M.brightest(s); if (bright == null) return { error: true };
    const asIs = s.darkness; s = M.normalize({ ...s, darkness: M.darkenFor(s, bright) }); let peak = 0, flash = 0, move = 0; const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    for (let i = 0; i < 8; i++) { const now = ${T0} + i * 7500; M.paint(pen, s, 320, 180, now); const a = lum(), mid = []; for (let y = 27; y < 153; y += 2) for (let x = 24; x < 296; x += 2) mid.push(a[y * 320 + x]); mid.sort((p, q) => p - q); peak = Math.max(peak, mid[Math.floor(mid.length * .97)]);
      M.paint(pen, s, 320, 180, now + 333); const b = lum(); flash = Math.max(flash, Math.abs(mean(a) - mean(b))); let q = 0; for (let j = 0; j < a.length; j += 3) q += Math.abs(a[j] - b[j]); move = Math.max(move, q / (a.length / 3)); }
    return { contrast: 1.05 / (peak + .05), flash, move, darkened: s.darkness > asIs }; })()`);
  const judge = (r) => (r.error ? 'does not draw' : [r.contrast < 3 && `white words ${r.contrast.toFixed(1)} to 1 even after Darken`, r.flash > 0.05 && `flashes ${r.flash.toFixed(3)}`, r.move < 0.0001 && `hardly moves ${r.move.toFixed(5)}`].filter(Boolean).join('; '));
  if (!just || just === 'looks') for (const s of shapes.filter((_, i) => !half || i % 2 === half - 1)) {
    const start = await look(s.start), wrong = judge(start) || (start.darkened && 'the starting look needs darkening'); say(!wrong, `${s.name}, as it opens`, wrong || `contrast ${start.contrast.toFixed(1)}, movement ${(start.move * 1000).toFixed(1)}`);
    const seen = []; for (const [i, m] of moves.entries()) for (const back of m.back ? [false, true] : [false]) seen.push([`${m.name}${back ? ' back' : ''}`, { design: 'maker', colors: colours[i], layers: [{ shape: s.id, move: m.id, back }] }]);
    colours.forEach((colors, i) => seen.push([`colours ${i + 1}`, { design: 'maker', colors, layers: [{ shape: s.id }] }]));
    const notes = []; for (const [n, v] of seen) { const w = judge(await look(v)); if (w) notes.push(`${n}: ${w}`); } say(!notes.length, `${s.name}, all choices`, notes.join('; ') || `${seen.length} looks`);
  }
  const cost = (settings) => js(`(() => { const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const p = c.getContext('2d', { alpha: false, willReadFrequently: false }), s = M.normalize(${JSON.stringify(settings)}); M.paint(p, s, 1920, 1080, ${T0}); p.getImageData(0, 0, 1, 1); const all = []; for (let i = 1; i <= 12; i++) { const t = performance.now(); M.paint(p, s, 1920, 1080, ${T0} + i * 33); p.getImageData(0, 0, 1, 1); all.push(performance.now() - t); } return all.sort((a, b) => a - b)[6]; })()`);
  if (!just || just === 'speed') {
  const most = await cost({ design: 'bokeh' }), times = []; // the dearest of the 24, timed here so a busy computer slows both
  for (const a of shapes) for (const b of [null, ...shapes]) { const ms = await cost({ design: 'maker', glow: 0.5, edges: 0.5, clear: 0.5, layers: [{ shape: a.id }, ...(b ? [{ shape: b.id }] : [])] }); times.push([ms, `${a.name}${b ? ` + ${b.name}` : ''}`]); say(ms <= most, `${a.name} + ${b?.name || 'nothing'}`, `${ms.toFixed(1)} ms, dearer than Bokeh at ${most.toFixed(1)}`); }
  times.sort((x, y) => y[0] - x[0]); console.log(`slowest of ${times.length}: ${times.slice(0, 3).map(([ms, n]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}. Bokeh ${most.toFixed(1)} ms`);
  }
  if (out && (!just || just === 'pictures')) {
    fs.mkdirSync(out, { recursive: true });
    const sheet = async (file, items, w, cols, words) => fs.writeFileSync(path.join(out, file), Buffer.from((await js(`(() => { const items = ${JSON.stringify(items)}, w = ${w}, h = Math.round(w * 9 / 16), cols = ${cols}, c = document.createElement('canvas'); c.width = cols * (w + 6); c.height = Math.ceil(items.length / cols) * (h + 24); const x = c.getContext('2d'); x.fillStyle = '#16181b'; x.fillRect(0, 0, c.width, c.height); const t = document.createElement('canvas'); t.width = 1920; t.height = 1080; const p = t.getContext('2d');
      items.forEach(([label, s], i) => { M.paint(p, M.normalize(s), 1920, 1080, ${T0} + 21000); const X = (i % cols) * (w + 6), Y = Math.floor(i / cols) * (h + 24); x.imageSmoothingQuality = 'high'; x.drawImage(t, X, Y, w, h); if (${words}) { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '500 ' + w / 15 + 'px sans-serif'; x.fillText('Amazing grace', X + w / 2, Y + h * .48); x.fillText('how sweet the sound', X + w / 2, Y + h * .63); } x.textAlign = 'left'; x.fillStyle = '#ddd'; x.font = '13px sans-serif'; x.fillText(label, X + 2, Y + h + 16); }); return c.toDataURL('image/jpeg', .88); })()`)).split(',')[1], 'base64'));
    await sheet('maker, starting looks.jpg', shapes.map((s) => [s.name, s.start]), 480, 3, true);
    await sheet('maker, movements and colours.jpg', shapes.flatMap((s, k) => colours.slice(0, 6).map((colors, i) => [`${s.name}, colours ${i + 1}`, { design: 'maker', colors, layers: [{ shape: s.id, move: moves[(i + k) % moves.length].id }] }])), 300, 6, false);
    await sheet('maker, pairs.jpg', shapes.flatMap((a, i) => shapes.map((b, j) => [`${a.name} + ${b.name}`, { design: 'maker', colors: colours[(i + j) % colours.length], layers: [{ shape: a.id }, { shape: b.id, move: 'rise', size: 0.8, strength: 0.6 }] }])), 240, 8, false);
  }
  console.log(bad ? `${bad} need work` : `motion maker: ${just || 'everything'} fine`); app.exit(bad ? 1 : 0);
}
