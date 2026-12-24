// Every motion background and every part, hidden.   npx electron scripts/motion/check.cjs <what> [picture folder] [ids,ids]
//   looks     the ready-made ones: white words readable as they open, no flashing, moving, no colour steps
//   parts     every layer and filter alone, with each of its settings at both ends: draws, and Darken can make it readable
//   speed     how long a frame takes at 1080p. Needs the graphics chip to itself
//   sizes     as sharp as the screen up to 4K, fewer pixels on a slow chip, old files still open
//   pictures  sheets to look at: looks, layers and filters. Give a folder
// Nothing = all but the pictures. looks, parts and pictures can run at the same time.
const { app, BrowserWindow } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.resolve(__dirname, '../..'), [, , what = 'all', out, only] = process.argv, T0 = 1.8e12;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cue-motion-'))); app.dock?.hide(); app.on('window-all-closed', () => {});
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 170000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 800, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.on('console-message', (e) => { if (/error|motion/i.test(e.message)) console.log('[page]', e.message.slice(0, 600)); });
  const f = path.join(os.tmpdir(), `cue-motion-${process.pid}.html`);
  fs.writeFileSync(f, `<link rel="stylesheet" href="file://${ROOT}/src/fonts/fonts.css"><body style="margin:0;background:#111"><script src="file://${ROOT}/src/output/motion-layers.js"></script><script src="file://${ROOT}/src/output/motion-bg.js"></script>`);
  await win.loadFile(f); fs.unlinkSync(f);
  const js = (c) => win.webContents.executeJavaScript(c); let bad = 0;
  const say = (notes, name, text) => { if (notes.length) bad++; console.log(notes.length ? 'FAIL' : 'ok  ', name.padEnd(26), text, notes.length ? '  ' + notes.join('; ') : ''); };
  await js(`window.M = CueMotion; window.lin = Array.from({ length: 256 }, (_, v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; window.pen = c.getContext('2d', { willReadFrequently: true });
    window.lum = () => { const d = pen.getImageData(0, 0, 320, 180).data, o = new Float32Array(57600); for (let i = 0; i < o.length; i++) o[i] = 0.2126 * lin[d[i * 4]] + 0.7152 * lin[d[i * 4 + 1]] + 0.0722 * lin[d[i * 4 + 2]]; return o; };
    window.look = (s, times, gap) => { let peak = 0, flash = 0, move = 0; const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
      for (let i = 0; i < times; i++) { const now = ${T0} + i * gap; M.paint(pen, s, 320, 180, now); const a = lum(), mid = []; for (let y = 25; y < 155; y += 10) for (let x = 20; x < 300; x += 10) { let m = 0; for (let n = 0; n < 100; n++) m += a[(y + (n / 10 | 0)) * 320 + x + n % 10]; mid.push(m / 100); } mid.sort((p, q) => p - q); peak = Math.max(peak, mid[Math.floor(mid.length * .97)]);
        M.paint(pen, s, 320, 180, now + 333); const b = lum(); flash = Math.max(flash, Math.abs(mean(a) - mean(b))); let q = 0; for (let j = 0; j < a.length; j += 3) q += Math.abs(a[j] - b[j]); move = Math.max(move, q / (a.length / 3)); } return { contrast: 1.05 / (peak + .05), flash, move, broken: !Number.isFinite(peak) }; };
    Promise.all(['700 9px Inter', '700 9px Cinzel', '400 9px "Bebas Neue"', '700 9px Archivo'].map((f) => document.fonts.load(f))).then(() => { M.paint(pen, M.normalize({ look: 'jesus' }), 320, 180); return new Promise((r) => setTimeout(r, 300)); })`);
  const looks = (await js('M.LOOKS.map(({ id, name, colors }) => ({ id, name, colors }))')).filter((d) => !only || only.split(',').includes(d.id)), all = what === 'all';
  const { layers, filters } = await js('({ layers: M.LAYERS, filters: M.FILTERS })'), mine = layers.filter((l) => !only || only.split(',').includes(l.id));
  if (all || what === 'looks') for (const d of looks) {
    const r = await js(`look(M.normalize({ look: '${d.id}' }), 15, 4000)`), notes = [];
    if (r.contrast < 3) notes.push(`white words ${r.contrast.toFixed(1)} to 1`); if (r.flash > 0.05) notes.push(`flashes ${r.flash.toFixed(3)}`); if (r.move < 0.0002) notes.push('hardly moves');
    const flat = await js(`(() => { const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const p = c.getContext('2d', { alpha: false }); M.paint(p, M.normalize({ look: '${d.id}' }), 1920, 1080, ${T0}); const a = p.getImageData(0, 540, 1920, 1).data; let run = 0, most = 0; for (let x = 4; x < a.length; x += 4) { run = a[x] > 6 && a[x] === a[x - 4] && a[x + 1] === a[x - 3] && a[x + 2] === a[x - 2] ? run + 1 : 0; most = Math.max(most, run); } return most; })()`);
    if (flat > 60) notes.push(`${flat} pixels the same: colours will show steps`);
    say(notes, d.name, `contrast ${r.contrast.toFixed(1)}, movement ${(r.move * 1000).toFixed(1)}`);
  }
  if (all || what === 'parts') {
    const after = (s) => js(`(async () => { let s = M.normalize(${JSON.stringify(s)}); const b = await M.brightest(s); if (b == null || !Number.isFinite(b)) return { broken: true, contrast: 0 }; s = M.normalize({ ...s, darkness: M.darkenFor(s, b) }); return look(s, 3, 9000); })()`);
    for (const l of mine) { const notes = []; let n = 0; for (const [k, v] of [['as it comes'], ...l.own.flatMap(([id, , lo, hi]) => [[id, lo], [id, hi]]), ['soft', 0], ['soft', 100], ['contrast', 100], ['level', 300]]) { const r = await after({ colors: ['#101418', '#5577cc', '#ffffff'], layers: [{ type: l.id, ...(v == null ? {} : { [k]: v }) }] }); n++; if (r.broken) notes.push(`${k} ${v}: does not draw`); else if (r.contrast < 2.9) notes.push(`${k} ${v ?? ''}: white words ${r.contrast.toFixed(1)} to 1 after Darken`); if (r.flash > 0.05) notes.push(`${k} ${v}: flashes`); if (v == null && r.move < 0.00005) notes.push('does not move'); } say(notes, l.name, `${n} settings`); }
    for (const f of filters) { const notes = []; for (const [k, v] of [['as it comes'], ...f.own.flatMap(([id, , lo, hi]) => [[id, lo], [id, hi]])]) { const r = await after({ look: 'golden-light', filters: [{ type: f.id, ...(v == null ? {} : { [k]: v }) }] }); if (r.broken || r.contrast < 2.9) notes.push(`${k} ${v}: ${r.contrast.toFixed(1)}`); } say(notes, f.name, 'filter'); }
  }
  if (all || what === 'speed') {
    const cost = (s) => js(`(() => { const c = document.createElement('canvas'); c.width = 1920; c.height = 1080; const p = c.getContext('2d', { alpha: false, willReadFrequently: false }), s = M.normalize(${JSON.stringify(s)}); M.paint(p, s, 1920, 1080, ${T0}); p.getImageData(0, 0, 1, 1); const all = []; for (let i = 1; i <= 11; i++) { const t = performance.now(); M.paint(p, s, 1920, 1080, ${T0} + i * 33); p.getImageData(0, 0, 1, 1); all.push(performance.now() - t); } return all.sort((a, b) => a - b)[5]; })()`);
    const times = []; for (const [n, s] of [...looks.map((d) => [d.name, { look: d.id }]), ...(only ? [] : mine.map((l) => [`${l.name} alone`, { layers: [{ type: l.id }] }]))]) { const ms = await cost(s); times.push([ms, n]); if (ms > 16) say([`${ms.toFixed(1)} ms is over half of a frame`], n, ''); }
    times.sort((a, b) => b[0] - a[0]); console.log(`slowest of ${times.length} at 1080p: ${times.slice(0, 10).map(([ms, n]) => `${n} ${ms.toFixed(1)}`).join(', ')} ms`);
  }
  if (all || what === 'sizes') {
    const size = await js(`(async () => { const h = document.createElement('div'), px = (w) => { h.style.cssText = 'position:fixed;inset:0;width:' + w / devicePixelRatio + 'px;height:' + w * 9 / 16 / devicePixelRatio + 'px'; }; px(800); document.body.append(h); const wait = (ms) => new Promise((r) => setTimeout(r, ms)), at = () => h.firstChild.width, out = []; const m = M.mount(h, { look: 'silk' }); out.push(at());
      px(3840); await wait(200); out.push(at()); px(1920); await wait(200); out.push(at()); await wait(1500); out.push(at()); const real = WebGL2RenderingContext.prototype.getSyncParameter; WebGL2RenderingContext.prototype.getSyncParameter = () => 0; await wait(6500); out.push(at()); WebGL2RenderingContext.prototype.getSyncParameter = real; m.destroy(); h.remove(); return out.join(' '); })()`);
    say(size === '800 3840 1920 1920 960' ? [] : [`${size}, should be 800 3840 1920 1920 960`], 'sharpness', 'follows the screen up to 4K, drops on a slow chip');
    const old = await js(`['soft-mesh','silk','grain-drift','aurora','dawn','rays-above','rays-side','halo','bokeh','candle-glow','liquid','swirl','smoke','ink','marble','waves','ribbons','floating-circles','panels','orbit','stained-glass','slow-spiral','starfield','drifting-snow'].filter((design) => { const s = M.normalize({ design, colors: ['#111111', '#222222', '#333333'], darkness: .4 }); return !s.layers.length || s.colors[1] !== '#222222' || s.darkness !== 40; }).concat(M.normalize({ design: 'maker', layers: [{ shape: 'dots' }] }).layers[0].type === 'dots' ? [] : ['maker'], M.normalize(M.normalize({ look: 'jesus' })).layers[0].words === 'Jesus' ? [] : ['again'], M.normalize(null).layers.length ? [] : ['nothing'], M.known({ hello: 1 }) ? ['a wrong file'] : [])`);
    say(old, 'old files', 'open as the nearest new one, in their colours');
  }
  if (out && what === 'pictures') {
    fs.mkdirSync(out, { recursive: true });
    const sheet = async (file, items, w, cols, words) => fs.writeFileSync(path.join(out, file), Buffer.from((await js(`(async () => { const items = ${JSON.stringify(items)}, w = ${w}, h = Math.round(w * 9 / 16), cols = ${cols}, c = document.createElement('canvas'); c.width = cols * (w + 6); c.height = Math.ceil(items.length / cols) * (h + 24); const x = c.getContext('2d'); x.fillStyle = '#16181b'; x.fillRect(0, 0, c.width, c.height); const t = document.createElement('canvas'); t.width = 1920; t.height = 1080; const p = t.getContext('2d');
      for (const [i, [label, s]] of items.entries()) { M.paint(p, M.normalize(s), 1920, 1080, ${T0} + 21000); const X = (i % cols) * (w + 6), Y = Math.floor(i / cols) * (h + 24); x.imageSmoothingQuality = 'high'; x.drawImage(t, X, Y, w, h); if (${words}) { x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '500 ' + w / 15 + 'px Inter'; x.fillText('Amazing grace', X + w / 2, Y + h * .48); x.fillText('how sweet the sound', X + w / 2, Y + h * .63); } x.textAlign = 'left'; x.fillStyle = '#ddd'; x.font = '13px Inter'; x.fillText(label, X + 2, Y + h + 16); await 0; } return c.toDataURL('image/jpeg', .9); })()`)).split(',')[1], 'base64'));
    if (looks.length) await sheet('looks.jpg', looks.map((l) => [l.name, { look: l.id }]), 480, only ? 2 : 4, false);
    if (!only) { await sheet('looks with words.jpg', looks.map((l) => [l.name, { look: l.id }]), 330, 6, true); await sheet('layers.jpg', layers.map((l) => [l.name, { colors: ['#04060a', '#1b4fa8', '#5aa0f0', '#ffffff'], darkness: 0, layers: [{ type: l.id }] }]), 330, 6, false);
      await sheet('filters.jpg', ['golden-light', 'stained-glass', 'neon-cross'].flatMap((look) => filters.map((f) => [f.name, { look, filters: [{ type: f.id }] }])), 330, 5, false); }
    if (only) for (const d of looks) fs.writeFileSync(path.join(out, d.id + '.jpg'), Buffer.from((await js(`(() => { const t = document.createElement('canvas'); t.width = 1920; t.height = 1080; M.paint(t.getContext('2d'), M.normalize({ look: '${d.id}' }), 1920, 1080, ${T0} + 21000); return t.toDataURL('image/jpeg', .92); })()`)).split(',')[1], 'base64'));
  }
  console.log(bad ? `${bad} need work` : `motion backgrounds: ${what} fine`); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log(e); app.exit(1); });
