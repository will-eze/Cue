// Runs the real packaged Cue with three things changed, so it can be measured on a machine
// somebody is using: pretend 1080p screens exist, no window is ever on the visible desktop or
// takes focus, and http://127.0.0.1:$CUE_BENCH_PORT/stats reports what each process holds.
// run.mjs copies this in as the app's entry point; Cue itself is untouched in cue.asar.
const Module = require('module');
const path = require('path');
const http = require('http');
const v8 = require('v8');
const vm = require('vm');
const electron = require('electron');
const { app } = electron;

const OFF = 20000; // far right of any real desktop
const real = path.join(process.resourcesPath, 'cue.asar');
const role = new WeakMap();

class BrowserWindow extends electron.BrowserWindow {
  constructor(o = {}) {
    const screenOut = !!o.fullscreen;
    const osr = !!o.webPreferences?.offscreen;
    super({
      ...o,
      fullscreen: false, alwaysOnTop: false, show: false, ...(screenOut ? { thickFrame: false } : {}), // no invisible border on Windows
      ...(osr ? {} : { x: screenOut ? o.x : OFF, y: screenOut ? o.y : 0, enableLargerThanScreen: true }),
    });
    const wc = this.webContents, send = wc.send.bind(wc); // a real new version must not open its window over a check
    wc.send = (what, ...a) => { if (what !== 'update:available' || a[0] === world.update) send(what, ...a); };
    role.set(this.webContents, osr ? 'offscreen' : screenOut ? 'screen' : 'operator');
    if (!osr) super.showInactive();
    if (screenOut) super.setBounds({ x: o.x, y: o.y, width: o.width, height: o.height }); // Windows trims it to leave room for a taskbar
  }
  show() { super.showInactive(); }
  focus() {}
  maximize() {}
  setFullScreen(on) { if (!on) setImmediate(() => { if (!this.isDestroyed()) this.emit('leave-full-screen'); }); } // Cue moves a window by leaving full screen and going back
  isFullScreen() { return role.get(this.webContents) === 'screen'; }
}

const screens = Array.from({ length: Number(process.env.CUE_BENCH_SCREENS) || 3 }, (_x, i) => i + 1).map((n) => {
  const b = { x: OFF + n * 2000, y: 0, width: 1920, height: 1080 };
  return { id: 9000 + n, label: `Bench ${n}`, bounds: b, workArea: b, size: { width: 1920, height: 1080 }, workAreaSize: { width: 1920, height: 1080 }, scaleFactor: 1, rotation: 0 };
});
// The pretend screens connected now, each where it is now: /set?world={"unplugged":[1],"at":{"2":1}} takes the first away and
// slides the second into its place, as Windows does. Cue hears of it from Electron's own events.
const connected = () => screens.filter((_s, i) => !world.unplugged?.includes(i + 1)).map((s) => {
  const at = screens[(world.at?.[s.id - 9000] || s.id - 9000) - 1].bounds;
  return { ...s, bounds: at, workArea: at };
});
const screen = new Proxy({}, {
  get(_t, k) {
    if (k === 'getAllDisplays') return () => [electron.screen.getPrimaryDisplay(), ...connected()];
    if (k === 'getDisplayMatching') return (b) => connected().find((d) => d.bounds.x === b.x) || electron.screen.getDisplayMatching(b);
    const v = electron.screen[k];
    return typeof v === 'function' ? v.bind(electron.screen) : v;
  },
});
// No camera or microphone prompt in front of whoever is using the machine.
const systemPreferences = new Proxy({}, {
  get(_t, k) {
    if (k === 'askForMediaAccess') return async () => false;
    const v = electron.systemPreferences[k];
    return typeof v === 'function' ? v.bind(electron.systemPreferences) : v;
  },
});
// What a check says about the outside world: /set?world={...}. net: { 'host': answer | 'off' | 'hang' | 'portal' }, '*' for the
// rest. copied: what the clipboard holds. files: what the file chooser returns. Unset, everything is real, except that no
// browser is ever opened in front of whoever is using the machine: /world lists the pages asked for.
const world = { opened: [], asked: [], ...JSON.parse(process.env.CUE_BENCH_WORLD || '{}') }; // CUE_BENCH_WORLD: how it is when Cue opens
const realFetch = globalThis.fetch;
globalThis.fetch = async (to, o = {}) => {
  const url = String(to?.url || to), host = new URL(url).hostname, say = world.net && (world.net[host] ?? world.net['*']);
  if (say === undefined) return realFetch(to, o);
  world.asked.push(url);
  if (say === 'off') throw new TypeError('fetch failed');
  if (say === 'hang') return new Promise((_ok, no) => { o.signal?.addEventListener('abort', () => no(o.signal.reason)); });
  if (say === 'portal') return new Response('<html>Sign in to the wifi</html>', { headers: { 'content-type': 'text/html' } });
  const q = (new URL(url).searchParams.get('q') || new URL(url).searchParams.get('search') || '').toLowerCase().replace(/ worship$/, '');
  return Response.json(Array.isArray(say) ? say : say[q] || []);
};
const stand = (name, own) => new Proxy({}, { get(_t, k) { if (k in own) return own[k]; const v = electron[name][k]; return typeof v === 'function' ? v.bind(electron[name]) : v; } });
const shell = stand('shell', { openExternal: async (u) => { world.opened.push(u); } });
const clipboard = stand('clipboard', { readText: () => world.copied ?? electron.clipboard.readText() });
const dialog = stand('dialog', { showErrorBox: (title, text) => console.error('[error box]', title, text), showOpenDialog: async (...a) => (world.files ? { canceled: false, filePaths: world.files } : electron.dialog.showOpenDialog(...a)) });
const patched = new Proxy({}, {
  get: (_t, k) => ({ BrowserWindow, screen, systemPreferences, shell, clipboard, dialog })[k] ?? electron[k],
  has: (_t, k) => k in electron,
});
const load = Module._load;
Module._load = function (id, ...rest) { return id === 'electron' ? patched : load.call(this, id, ...rest); };

app.setActivationPolicy?.('accessory'); // no dock icon
app.commandLine.appendSwitch('disable-audio-output'); // 'mute-audio' plays silence, which still holds the speaker
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

v8.setFlagsFromString('--expose_gc');
const gc = vm.runInNewContext('gc');
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/heap') { res.end(v8.writeHeapSnapshot(url.searchParams.get('to'))); return; }
  if (url.pathname === '/tell') { electron.webContents.getAllWebContents().find((w) => w.getURL().includes('index.html'))?.send(url.searchParams.get('what')); res.end(); return; } // as if main sent it
  if (url.pathname === '/set') {
    const said = JSON.parse(url.searchParams.get('world')), was = connected(); Object.assign(world, said); const now = connected();
    if (said.update) electron.webContents.getAllWebContents().find((w) => w.getURL().includes('index.html'))?.send('update:available', said.update); // as if a new version came out
    for (const d of was) if (!now.some((n) => n.id === d.id)) electron.screen.emit('display-removed', {}, d);
    for (const d of now) { const w = was.find((x) => x.id === d.id); if (!w) electron.screen.emit('display-added', {}, d); else if (w.bounds !== d.bounds) electron.screen.emit('display-metrics-changed', {}, d, ['bounds']); }
    res.end(); return;
  }
  if (url.pathname === '/world') { res.end(JSON.stringify(world)); return; }
  if (url.searchParams.get('gc')) gc();
  const pages = electron.webContents.getAllWebContents().map((w) => ({
    pid: w.getOSProcessId(), role: role.get(w) || 'other', url: w.getURL().split('/').pop().slice(0, 60),
  }));
  res.end(JSON.stringify({ t: Date.now(), metrics: app.getAppMetrics(), pages, main: process.memoryUsage() }));
}).listen(Number(process.env.CUE_BENCH_PORT), '127.0.0.1');

app.setAppPath(real);
require(path.join(real, '.vite/build/index.js'));
