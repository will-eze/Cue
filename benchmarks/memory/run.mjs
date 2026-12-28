// What does each part of Cue cost in memory? See README.md for how to read the results.
//   node run.mjs setup                      copy the app and test library, make test media
//   node run.mjs <situation> [...] [--label after] [--dsf 2] [--trace] [--rounds 3]
//   node run.mjs table [--label before]     the medians so far
// CUE_APP (packaged .app or win-unpacked folder), CUE_LIB (library to copy), CUE_BENCH (work folder).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { situations } from './situations.mjs';

process.noAsar = true; // run by Cue's own exe (Windows), app.asar must copy as a file, not open as a folder
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const MAC = process.platform === 'darwin';
const APP = process.env.CUE_APP || path.join(ROOT, 'out/look/Cue Preview.app');
const LIB = process.env.CUE_LIB || path.join(ROOT, 'out/look/test-library');
const WORK = process.env.CUE_BENCH || path.join(os.tmpdir(), 'cue-bench');
const RESULTS = path.join(HERE, 'results');
const app = path.join(WORK, MAC ? 'Cue Bench.app' : 'app');
const res = path.join(app, MAC ? 'Contents/Resources' : 'resources');
const exe = path.join(app, MAC ? 'Contents/MacOS/cue' : 'cue.exe');
const lib = process.env.CUE_LIBRARY || path.join(WORK, 'library'); // bad-sunday-check.mjs keeps its copy on a small disk of its own
const media = path.join(WORK, 'media');
const CDP = Number(process.env.CUE_PORT) || 9391, STATS = CDP + 1; // a CUE_PORT and CUE_BENCH each: checks can run side by side

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]?.startsWith('--') || argv[i + 1] == null ? true : argv[i + 1]; };
const label = flag('label', 'before'), dsf = String(flag('dsf', '1'));

// ── DevTools connection ──────────────────────────────────────────────────────
export class Page {
  static async open(url) {
    const p = new Page(); p.ws = new WebSocket(url); p.id = 0; p.wait = new Map(); p.on = {};
    await new Promise((ok, no) => { p.ws.onopen = ok; p.ws.onerror = no; });
    p.ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { p.wait.get(d.id)?.(d); p.wait.delete(d.id); } else p.on[d.method]?.(d.params); };
    return p;
  }
  send(method, params = {}) { return new Promise((r) => { const id = ++this.id; this.wait.set(id, r); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
    return r.result?.result?.value;
  }
  close() { this.ws.close(); }
}
export const targets = async () => (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).filter((t) => t.type === 'page');
const stats = async (gc) => (await fetch(`http://127.0.0.1:${STATS}/stats${gc ? '?gc=1' : ''}`)).json();

// ── Start and stop ───────────────────────────────────────────────────────────
const decoders = () => { // macOS decodes video in helper processes outside the app
  if (!MAC) return [];
  try { return execFileSync('pgrep', ['-f', 'VTDecoderXPCService']).toString().trim().split('\n').map(Number); } catch { return []; }
};
export async function start({ fresh = true } = {}) {
  if (fresh) for (const s of ['', '-wal', '-shm']) {
    fs.rmSync(path.join(lib, `cue.db${s}`), { force: true, recursive: true, maxRetries: 20, retryDelay: 250 }); // recursive: the retries need it
    if (!s) fs.copyFileSync(path.join(lib, 'base.db'), path.join(lib, 'cue.db'));
  }
  query(`INSERT OR REPLACE INTO settings (key, value) VALUES ('whats_new_seen', '"999.0.0"'), ('setup_display_done', 'true')`); // neither window opens over a check
  const before = decoders();
  const log = fs.openSync(path.join(WORK, 'app.log'), 'w');
  const env = { ...process.env, CUE_BENCH_PORT: String(STATS) };
  delete env.ELECTRON_RUN_AS_NODE; // on Windows Cue's own exe runs this script, as Node
  const child = spawn(exe, [`--user-data-dir=${lib}`, `--remote-debugging-port=${CDP}`, `--force-device-scale-factor=${dsf}`,
    ...(MAC ? [] : ['--disable-features=CalculateNativeWinOcclusion'])], // or Windows stops drawing the off-desktop windows
    { stdio: ['ignore', log, log], env });
  let op;
  for (let i = 0; i < 100 && !op; i++) {
    await wait(300);
    if (child.exitCode != null) throw new Error(`Cue stopped at launch, see ${WORK}/app.log`);
    try { const t = (await targets()).find((x) => /main_window\/index\.html/.test(x.url)); if (t) op = await Page.open(t.webSocketDebuggerUrl); } catch {}
  }
  if (!op) { child.kill('SIGKILL'); throw new Error('operator window never appeared'); }
  for (let i = 0; i < 60; i++) { await wait(250); if (await op.eval('!!window.cue && document.querySelectorAll("button").length > 10')) break; }
  await op.eval(`[...document.querySelectorAll('button')].find((b) => /Skip, I/.test(b.textContent))?.click()`);
  const cue = {
    child, op, decodersBefore: before,
    do: (body) => op.eval(`(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms)); ${body} })()`),
    set: (world) => fetch(`http://127.0.0.1:${STATS}/set?world=${encodeURIComponent(JSON.stringify(world))}`), // see shim.cjs
    world: async () => (await fetch(`http://127.0.0.1:${STATS}/world`)).json(),
    async stop() {
      op.close(); child.kill('SIGTERM');
      for (let i = 0; i < 40 && child.exitCode == null && child.signalCode == null; i++) await wait(250);
      if (child.exitCode == null && child.signalCode == null) child.kill('SIGKILL');
      for (const c of cue.extra) c.kill('SIGKILL');
    },
    extra: [],
  };
  return cue;
}

// ── Measuring ────────────────────────────────────────────────────────────────
// macOS: "memory footprint", the number Activity Monitor shows. Unlike resident size it still
// counts pages that were compressed or swapped out, so a busy machine doesn't flatter Cue.
function footprint(pids) {
  const out = execFileSync('top', ['-l', '1', '-stats', 'pid,mem', ...pids.flatMap((p) => ['-pid', String(p)])], { maxBuffer: 1 << 24 }).toString();
  const mb = {};
  for (const m of out.matchAll(/^\s*(\d+)\s+([\d.]+)([BKMG])/gm)) mb[m[1]] = m[2] * { B: 1e-6, K: 1 / 1024, M: 1, G: 1024 }[m[3]];
  return mb;
}
// Windows: graphics memory taken from ordinary memory by a built-in graphics chip. It isn't in private
// bytes, so it is recorded beside the total and not added to it.
function sharedGraphics(pids) {
  const out = execFileSync('powershell', ['-NoProfile', '-Command', "(Get-Counter '\\GPU Process Memory(*)\\Shared Usage').CounterSamples | ForEach-Object { $_.InstanceName + ' ' + $_.CookedValue }"]).toString();
  return Math.round([...out.matchAll(/pid_(\d+)_\S* (\d+)/g)].filter((m) => pids.includes(Number(m[1]))).reduce((a, m) => a + Number(m[2]), 0) / 1048576);
}
const VIDEO = `(() => { let shown = 0, dropped = 0; const v = [...document.querySelectorAll('video')];
  for (const e of v) { const q = e.getVideoPlaybackQuality(); shown += q.totalVideoFrames; dropped += q.droppedVideoFrames; }
  return { videos: v.length, playing: v.filter((e) => !e.paused).length, shown, dropped }; })()`;
async function eachPage(expr, command) {
  return Promise.all((await targets()).map(async (t) => {
    const p = await Page.open(t.webSocketDebuggerUrl);
    try { if (command) return await p.send(command); return { url: t.url.split('/').pop().slice(0, 50), ...(await p.eval(expr)) }; } catch { return { url: t.url }; } finally { p.close(); }
  }));
}
export async function measure(cue, { gc = false } = {}) {
  if (gc) await eachPage(null, 'HeapProfiler.collectGarbage');
  const v0 = await eachPage(VIDEO), a = await stats(gc);
  await wait(3000);
  const b = await stats(), v1 = await eachPage(VIDEO);
  const secs = (b.t - a.t) / 1000;
  const was = new Map(a.metrics.map((m) => [m.pid, m.cpu.cumulativeCPUUsage]));
  const pageOf = new Map(b.pages.map((p) => [p.pid, p]));
  const dec = decoders().filter((p) => !cue.decodersBefore.includes(p));
  let ff = [];
  if (MAC) try { ff = execFileSync('pgrep', ['-P', String(cue.child.pid), 'ffmpeg']).toString().trim().split('\n').map(Number); } catch {}
  const mb = MAC ? footprint([...b.metrics.map((m) => m.pid), ...dec, ...ff]) : {};
  const procs = b.metrics.map((m) => {
    const pg = pageOf.get(m.pid);
    return {
      name: m.type === 'Browser' ? 'main' : m.type === 'GPU' ? 'graphics' : pg ? `${pg.role} ${pg.url.replace(/\?.*/, '')}` : `${m.type} ${m.name || ''}`.trim(),
      mb: Math.round(MAC ? mb[m.pid] : (m.memory.privateBytes ?? m.memory.workingSetSize) / 1024),
      cpu: Math.round(((m.cpu.cumulativeCPUUsage - (was.get(m.pid) ?? 0)) / secs) * 100),
    };
  });
  for (const p of dec) procs.push({ name: 'macOS video decoder', mb: Math.round(mb[p]), cpu: 0 });
  for (const p of ff) procs.push({ name: 'ffmpeg', mb: Math.round(mb[p]), cpu: 0 });
  const video = v1.map((v, i) => ({ url: v.url, videos: v.videos, playing: v.playing, fps: Math.round((v.shown - (v0[i]?.shown ?? 0)) / secs), dropped: v.dropped - (v0[i]?.dropped ?? 0) })).filter((v) => v.videos);
  return {
    total: procs.reduce((s, p) => s + (p.mb || 0), 0), cpu: procs.reduce((s, p) => s + p.cpu, 0), procs, video,
    mainHeap: Object.fromEntries(Object.entries(b.main).map(([k, x]) => [k, Math.round(x / 1048576)])),
    ...(MAC ? {} : { sharedGraphics: sharedGraphics(b.metrics.map((m) => m.pid)), freeMB: Math.round(os.freemem() / 1048576) }),
    load: Math.round(os.loadavg()[0]), pressure: MAC ? Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'])) : null,
  };
}
// Chromium's own breakdown (pictures, video, graphics, scripts) per process.
export async function memoryTrace() {
  const v = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json();
  const b = await Page.open(v.webSocketDebuggerUrl); const ev = [];
  b.on['Tracing.dataCollected'] = (p) => ev.push(...p.value);
  const done = new Promise((r) => { b.on['Tracing.tracingComplete'] = r; });
  await b.send('Tracing.start', { traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'], memoryDumpConfig: { triggers: [] } } });
  await b.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' });
  await b.send('Tracing.end'); await done; b.close();
  const names = {}, out = {};
  for (const e of ev) if (e.name === 'process_name') names[e.pid] = e.args.name;
  for (const e of ev) {
    const al = e.args?.dumps?.allocators; if (!al) continue;
    const row = (out[`${names[e.pid]} ${e.pid}`] ??= {});
    for (const [k, d] of Object.entries(al)) {
      const size = parseInt(d.attrs?.effective_size?.value ?? d.attrs?.size?.value ?? '0', 16) / 1048576;
      if (size >= 2 && k.split('/').length <= 3) row[k.replace(/0x[0-9a-f]+/gi, '*')] = Math.round((row[k.replace(/0x[0-9a-f]+/gi, '*')] || 0) + size);
    }
  }
  return out;
}

// A machine short of memory swaps to disk: stop well before a run could fill it.
function room() {
  const d = fs.statfsSync(WORK), gb = (d.bavail * d.bsize) / 1e9;
  if (gb < 1.5) throw new Error(`only ${gb.toFixed(1)} GB of disk free, stopping`);
}

// ── Setup ────────────────────────────────────────────────────────────────────
const query = (sql, tries = 20) => { // Windows can hold the file for a moment after Cue has closed
  try { const d = new DatabaseSync(path.join(lib, 'cue.db')); try { d.exec(sql); } finally { d.close(); } } catch (e) {
    if (!tries || !/disk I\/O|locked|busy/i.test(e.message)) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250); query(sql, tries - 1);
  }
};
async function setup() {
  fs.mkdirSync(media, { recursive: true });
  const copy = (a, b) => (MAC ? execFileSync('cp', ['-Rc', a, b]) : fs.cpSync(a, b, { recursive: true }));
  if (!fs.existsSync(app)) {
    copy(APP, app);
    fs.renameSync(path.join(res, 'app.asar'), path.join(res, 'cue.asar'));
    fs.renameSync(path.join(res, 'app.asar.unpacked'), path.join(res, 'cue.asar.unpacked'));
  }
  fs.mkdirSync(path.join(res, 'app'), { recursive: true });
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json')));
  fs.writeFileSync(path.join(res, 'app/package.json'), JSON.stringify({ name: 'cue', productName: 'Cue', version, main: 'shim.cjs' }));
  fs.copyFileSync(path.join(HERE, 'shim.cjs'), path.join(res, 'app/shim.cjs'));
  const ff = (name, ...a) => { const f = path.join(media, name); if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', ...a, f]); return f; };
  // Moving gradients with grain: about as hard to compress and decode as real footage. No sound.
  const clip = (name, w, h, rate) => ff(name, '-i', `gradients=s=${w}x${h}:r=30:d=60:speed=0.02:nb_colors=4`, '-vf', 'noise=alls=6:allf=t', '-pix_fmt', 'yuv420p',
    '-c:v', MAC ? 'h264_videotoolbox' : 'libx264', '-b:v', rate, '-movflags', '+faststart');
  const photo = (name, w, h) => ff(name, '-i', `gradients=s=${w}x${h}:nb_colors=6`, '-vf', 'noise=alls=12', '-frames:v', '1', '-q:v', '3');
  const files = { photo1080: photo('photo1080.jpg', 1920, 1080), photo4k: photo('photo4k.jpg', 3840, 2160), photo24mp: photo('photo24mp.jpg', 6000, 4000), photo96mp: photo('photo96mp.jpg', 12000, 8000), video1080: clip('video1080.mp4', 1920, 1080, '6M'), video4k: clip('video4k.mp4', 3840, 2160, '18M') };
  fs.rmSync(lib, { recursive: true, force: true });
  copy(LIB, lib);
  // Picture paths in the library are absolute: point them at this copy before Cue opens it.
  const moved = path.join(lib, 'media') + path.sep;
  const sql = `UPDATE media_assets SET path = '${moved.replace(/'/g, "''")}' || replace(path, rtrim(path, replace(replace(path, '\\', '/'), '/', '')), '');`;
  query(`${sql} DELETE FROM channel_monitors; DELETE FROM output_channels; DELETE FROM service_items; DELETE FROM services; PRAGMA wal_checkpoint(TRUNCATE);`);
  fs.copyFileSync(path.join(lib, 'cue.db'), path.join(lib, 'base.db'));
  const cue = await start();
  console.log(await cue.do(`
    const files = ${JSON.stringify(files)}; const ids = {};
    for (const [k, f] of Object.entries(files)) { await window.cue.media.import([f]); ids[k] = Math.max(...(await window.cue.media.listAll()).map((m) => m.id)); }
    const s = await window.cue.services.create({ title: 'Benchmark', date: '2026-12-27' }); const sid = s.id ?? s;
    const song = { item_type: 'song', ref_id: 12 };
    const items = await window.cue.services.addItems(sid, [song, song, song, ...Object.values(ids).map((id) => ({ item_type: 'media', ref_id: id, media_loop: 1 }))]);
    await window.cue.services.setItemBackground(items[0], ids.photo1080);
    await window.cue.services.setItemBackground(items[1], ids.video1080);
    await window.cue.services.setItemBackground(items[2], ids.video4k);
    return JSON.stringify({ ids, sid, items });`));
  await cue.stop();
  query('PRAGMA wal_checkpoint(TRUNCATE);');
  fs.copyFileSync(path.join(lib, 'cue.db'), path.join(lib, 'base.db'));
}

// ── Results ──────────────────────────────────────────────────────────────────
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
function table() {
  const f = path.join(RESULTS, `${label}.jsonl`);
  const rows = fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const by = Map.groupBy(rows, (r) => `${r.situation}${r.dsf === '1' ? '' : ` @${r.dsf}x`} | ${r.step}`);
  let prev;
  for (const [k, rs] of by) {
    const t = median(rs.map((r) => r.total)), sit = k.split(' | ')[0];
    const names = [...new Set(rs.flatMap((r) => r.procs.map((p) => p.name)))];
    const parts = names.map((n) => [n, median(rs.map((r) => r.procs.filter((p) => p.name === n).reduce((s, p) => s + p.mb, 0)))]).sort((a, b) => b[1] - a[1]);
    const spread = `${Math.min(...rs.map((r) => r.total))}-${Math.max(...rs.map((r) => r.total))}`;
    const d = prev?.sit === sit ? `${t - prev.t >= 0 ? '+' : ''}${t - prev.t}` : '';
    console.log(`${k.padEnd(44)} ${String(t).padStart(5)} MB ${d.padStart(6)}  cpu ${String(median(rs.map((r) => r.cpu))).padStart(3)}%  n=${rs.length} ${spread}  ${parts.filter((p) => p[1] > 15).map((p) => p.join(' ')).join(', ')}`);
    prev = { sit, t };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rounds = Number(flag('rounds', 1));
  const names = argv.filter((a, i) => !a.startsWith('--') && !['--label', '--dsf', '--rounds'].includes(argv[i - 1]));
  if (names[0] === 'setup') await setup();
  else if (names[0] === 'table') table();
  else {
    fs.mkdirSync(RESULTS, { recursive: true });
    for (let r = 0; r < rounds; r++) for (const n of names) {
      if (!situations[n]) throw new Error(`no situation "${n}". There are: ${Object.keys(situations).join(', ')}`);
      room();
      const cue = await start();
      try {
        const step = async (name, act, o = {}) => {
          room();
          if (act) await act();
          await wait(o.settle ?? 4000);
          const m = await measure(cue, o);
          fs.appendFileSync(path.join(RESULTS, `${label}.jsonl`), JSON.stringify({ situation: n, step: name, dsf, ...m }) + '\n');
          console.log(`${n} | ${name}: ${m.total} MB cpu ${m.cpu}% [${m.procs.map((p) => `${p.name} ${p.mb}`).join(', ')}] ${JSON.stringify(m.video)} ${MAC ? `load ${m.load} pressure ${m.pressure}` : `graphics ${m.sharedGraphics} free ${m.freeMB}`}`);
          if (flag('trace')) fs.writeFileSync(path.join(RESULTS, `trace-${label}-${n}-${name.replace(/\W+/g, '-')}.json`), JSON.stringify(await memoryTrace(), null, 1));
          return m;
        };
        await step('just opened');
        await situations[n](cue, step);
      } catch (e) { process.exitCode = 1; if (/disk free/.test(e.message)) throw e; console.error(`${n} FAILED: ${e.message}`);
      } finally { await cue.stop(); }
    }
  }
}
