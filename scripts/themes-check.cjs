// The theme families in the real output page, with their real backgrounds, hidden.   npx electron scripts/themes-check.cjs [picture folder] [part of a name, or a|b]
// Fails if the words aren't at least 4.5 to 1 against what is behind them (3 to 1 on photos with a shade), or don't fit.
const { app, BrowserWindow, protocol, net } = require('electron');
const path = require('path'), fs = require('fs'), os = require('os'), { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..'), out = process.argv[2], CACHE = path.join(os.tmpdir(), 'cue-theme-check'); fs.mkdirSync(CACHE, { recursive: true });
protocol.registerSchemesAsPrivileged([{ scheme: 'cue-media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'cue-themes-'))); app.dock?.hide(); app.on('window-all-closed', () => {});
setTimeout(() => { console.log('TIMEOUT'); app.exit(1); }, 170000);
const themes = fs.readdirSync(path.join(ROOT, 'resources/themes')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'resources/themes', f)))).filter((t) => t.style.family && new RegExp(process.argv[3] || '').test(t.name));
const manifest = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'resources/media-manifest.json')))).find(Array.isArray);
const WORDS = 'Amazing grace how sweet the sound\nThat saved a wretch like me\nI once was lost but now am found\nWas blind but now I see';
const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
app.whenReady().then(async () => {
  protocol.handle('cue-media', async (r) => { const u = new URL(r.url); const x = await net.fetch(pathToFileURL(decodeURIComponent(u.pathname)).href); return new Response(x.body, { headers: { 'Access-Control-Allow-Origin': '*' } }); });
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, frame: false, webPreferences: { offscreen: true, preload: path.join(__dirname, 'text-fit/preload.cjs'), contextIsolation: false, sandbox: false } });
  win.webContents.on('console-message', (e) => { if (/error|fail/i.test(e.message)) console.log('[page]', e.message.slice(0, 200)); });
  await win.loadFile(path.join(ROOT, 'src/output/fullscreen.html')); const js = (c) => win.webContents.executeJavaScript(c);
  await js('Promise.all([...document.fonts].map((f) => f.load().catch(() => 0))).then(() => 1)');
  await js('{ const now = Date.now; window.__shift = 0; Date.now = () => now() + window.__shift; } 1'); // moving backgrounds follow the clock: this moves it
  let bad = 0; const pics = [];
  for (const t of themes) {
    const s = t.style; let bg = null;
    if (s.bgMotion) { bg = path.join(CACHE, t.name.replace(/\W/g, '') + '.motion'); fs.writeFileSync(bg, JSON.stringify(s.bgMotion)); }
    if (s.bgRef) { bg = path.join(CACHE, path.basename(s.bgRef)); if (!fs.existsSync(bg)) fs.writeFileSync(bg, Buffer.from(await (await fetch(manifest.find((m) => m.file === s.bgRef).url)).arrayBuffer())); }
    await js(`document.getElementById('text-wrap').style.visibility = ''; __cbs.onSlideUpdate(${JSON.stringify({ type: 'content', text: WORDS, copyright: 'Amazing Grace, John Newton', styleJson: s, textFit: 'auto', backgroundPath: bg, transition: { type: 'none' } })}); 1`);
    await new Promise((r) => setTimeout(r, s.bgRef ? 900 : 350));
    const box = await js(`(() => { let l = 1e9, t = 1e9, r = 0, b = 0; for (const e of document.querySelectorAll('#text > div')) { const g = document.createRange(); g.selectNodeContents(e); for (const k of g.getClientRects()) { l = Math.min(l, k.left); r = Math.max(r, k.right); } const k = e.getBoundingClientRect(); t = Math.min(t, k.top); b = Math.max(b, k.bottom); } return { l, t, r, b, px: parseFloat(document.getElementById('text').style.fontSize), copy: document.getElementById('copyright').getBoundingClientRect().top + 8 }; })()`);
    pics.push((await win.webContents.capturePage()).resize({ width: 480 }).toJPEG(88));
    if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, `${t.name}.jpg`), pics.at(-1)); }
    await js(`document.querySelectorAll('#text, #copyright').forEach((e) => { e.style.opacity = 0; }); 1`); await new Promise((r) => setTimeout(r, 90));
    const c = [1, 3, 5].map((i) => parseInt(s.color.slice(i, i + 2), 16)), w = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    let contrast = 99; // the worst of eight moments over five minutes, for a moving background
    for (let at = 0; at < (s.bgMotion ? 8 : 1); at++) {
    if (at) { await js(`window.__shift = ${at * 41300}; 1`); await new Promise((r) => setTimeout(r, 110)); }
    const shot = await win.webContents.capturePage(), { width } = shot.getSize(), d = shot.toBitmap(), L = [];
    for (let y = Math.max(0, Math.round(box.t)); y < Math.min(1080, box.b); y += 5) for (let x = Math.round(box.l); x < box.r; x += 5) { const i = (y * width + x) * 4; L.push(0.2126 * lin(d[i + 2]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i])); }
    L.sort((a, b) => a - b); const worst = w > 0.4 ? L[Math.floor(L.length * 0.97)] : L[Math.floor(L.length * 0.03)];
    contrast = Math.min(contrast, (Math.max(w, worst) + 0.05) / (Math.min(w, worst) + 0.05));
    }
    await js(`window.__shift = 0; document.querySelectorAll('#text, #copyright').forEach((e) => { e.style.opacity = ''; }); 1`);
    const notes = []; if (contrast < 4.5) notes.push(`contrast ${contrast.toFixed(1)}`); if (box.l < 90 || box.r > 1830 || box.t < 50 || box.b > 1032) notes.push('outside the safe area'); if (box.b > box.copy) notes.push('runs into the copyright line');
    if (notes.length) bad++;
    console.log(notes.length ? 'FAIL' : 'ok  ', t.name.padEnd(24), `contrast ${contrast.toFixed(1)}  ${Math.round(box.px)}px`, notes.join('; '));
  }
  console.log(bad ? `${bad} need work` : `themes: ${themes.length} pass`); app.exit(bad ? 1 : 0);
}).catch((e) => { console.log(e); app.exit(1); });
