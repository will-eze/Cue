import { app, BrowserWindow, ipcMain, dialog, screen, protocol, nativeImage, session } from 'electron';
import path from 'path';
import fs from 'fs';
import { Readable } from 'node:stream';
import { spawn } from 'node:child_process';
import v8 from 'node:v8';
import { initDb, closeDb } from './db/schema.js';
import { writeWhole, isFull, keepSpare, giveSpare } from './disk.js';
import { registerSongsIpc } from './ipc/songs.ipc.js';
import { registerServicesIpc } from './ipc/services.ipc.js';
import { registerMediaIpc } from './ipc/media.ipc.js';
import { registerOutputIpc } from './ipc/output.ipc.js';
import { registerSettingsIpc } from './ipc/settings.ipc.js';
import { registerBibleIpc } from './ipc/bible.ipc.js';
import { registerGraphicsIpc } from './ipc/graphics.ipc.js';
import { registerThemesIpc } from './ipc/themes.ipc.js';
import { registerPresentationsIpc } from './ipc/presentations.ipc.js';
import { registerRemoteIpc, applyRemoteConfig } from './ipc/remote.ipc.js';
import { registerFontsIpc } from './ipc/fonts.ipc.js';
import { registerYoutubeIpc } from './ipc/youtube.ipc.js';
import { registerScriptureDetectIpc } from './ipc/scripture-detect.ipc.js';
import { registerBackgroundLibraryIpc } from './ipc/background-library.ipc.js';
import { registerScenesIpc } from './ipc/scenes.ipc.js';
import { registerOutputPresetsIpc } from './ipc/output-presets.ipc.js';
import { registerLiveInputIpc } from './ipc/live-input.ipc.js';
import { registerPackagesIpc } from './ipc/packages.ipc.js';
import * as scriptureDetect from './scripture-detect/manager.js';
import * as youtube from './youtube/downloader.js';
import { purgeYoutubeItems } from './db/services.js';
import { autoSnapshot } from './db/backup.js';
import * as remoteServer from './remote/server.js';
import { seedBundledBibles } from './db/bible.js';
import { seedGhsHymnal } from './db/songs.js';
import { seedBundledThemes, preloadPresentationThemeBgs, ensureDefaultTheme, clearUnusedMixes } from './db/themes.js';
import * as outputManager from './output/manager.js';
import * as graphicsDb from './db/graphics.js';
import { isAvailable as ndiAvailable } from './output/ndi.js';
import { thumbCachePath, getThumbnailDir, fittedCachePath } from './db/media.js';
import { fittedPicture } from './media-fit.js';
import { initVideoFit, screenVideo, stopVideoFit } from './video-fit.js';
import { watchMemory } from './memory-watch.js';
import { ffmpegPath, installBinary, ensureBinaries } from './youtube/bin.js';
import * as whisperBin from './scripture-detect/whisper-bin.js';
import * as embedBin from './scripture-detect/embed-bin.js';
import { checkForUpdate } from './update/updater.js';
import { installAppMenu } from './app-menu.js';
import { initLog } from './log.js';
import * as settings from './db/settings.js';
import { parseRange } from './remote/media-serve.js';

// Favour memory over peak script speed in every Cue process: ~50 MB less at rest, more per output
// window. The switch covers pages; the main process has already started, so it is told directly.
app.commandLine.appendSwitch('js-flags', '--optimize-for-size');
v8.setFlagsFromString('--optimize-for-size');

// Must be called synchronously before app is ready
protocol.registerSchemesAsPrivileged([
  { scheme: 'cue-media', privileges: { secure: true, standard: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
  { scheme: 'cue-thumb', privileges: { secure: true, standard: true, supportFetchAPI: true, bypassCSP: true, corsEnabled: true } },
]);

const MEDIA_MIME = {
  // Images
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  motion: 'application/json', // motion background settings
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', tiff: 'image/tiff',
  // Video
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  m4v: 'video/mp4', avi: 'video/x-msvideo', mkv: 'video/x-matroska',
  // Audio
  mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac',
  flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4',
  // Fonts (user-installed custom families)
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
};

let mainWindow;
let quitting = false;

// Global safety net. Electron's default for an uncaught main-process exception is a
// blocking error dialog, which stalls a live service; log and keep running instead.
// (No operator-notice channel exists for generic errors, so this is log-only.)
process.on('uncaughtException', (err) => {
  console.error('[Cue] uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Cue] unhandledRejection:', reason && reason.stack ? reason.stack : reason);
});

// Single instance: a second launch would open the same SQLite file and, worse, run the
// YouTube cache wipe / purge against the first instance's live session. The headless
// installer `--prefetch` run is exempt (it never opens a window or the DB).
const isPrefetchRun = process.argv.some((a) => a.startsWith('--prefetch'));
const gotInstanceLock = isPrefetchRun ? true : app.requestSingleInstanceLock();
if (!gotInstanceLock) {
  // exit(), not quit(): quit runs the will-quit handlers (YouTube wipeCache, DB snapshot)
  // against the FIRST instance's live data.
  app.exit(0);
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}
if (gotInstanceLock && !isPrefetchRun) initLog();
app.on('before-quit', () => { if (gotInstanceLock) quitting = true; });

// Containment guard for the cue-media:// / cue-thumb:// protocols. Every file they
// serve (media, thumbnails + their source, user fonts, yt-cache, bin) lives under
// userData, so a decoded path that resolves OUTSIDE userData is a traversal attempt
// (e.g. cue-media://localhost/etc/passwd) — reject it. path.resolve normalises any
// `..` segments, so this can't be walked around.
const VIDEO_FILE = /\.(mp4|webm|mov|m4v|avi|mkv)$/i;

function isUnderUserData(p) {
  const root = path.resolve(app.getPath('userData'));
  const resolved = path.resolve(p);
  return resolved === root || resolved.startsWith(root + path.sep);
}

function createMainWindow() {
  const isMac = process.platform === 'darwin';
  // Open at the primary display's work area (capped at 1920×1080) — a hard-coded
  // 1920×1080 opened larger than a 1366×768 / 125%-scaled laptop screen, and the
  // old 1280×720 minimum couldn't shrink to fit it either, so the right-hand
  // controls and bottom panels sat off-screen. The layout itself is responsive
  // down to the minimum below.
  const work = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(1920, work.width);
  const height = Math.min(1080, work.height);
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: Math.min(960, width),
    minHeight: Math.min(600, height),
    backgroundColor: '#111317',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    // Center traffic lights vertically in the 38px titlebar row
    ...(isMac ? { trafficLightPosition: { x: 16, y: 11 } } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // A window that opens on a small screen starts maximised so nothing is clipped.
  if (work.width < 1600 || work.height < 900) mainWindow.maximize();

  // App menu + operator zoom (Ctrl/⌘ +/−/0). See app-menu.js.
  installAppMenu(mainWindow);

  // Window control IPC for Windows custom titlebar. removeHandler first: macOS
  // re-creates the main window on dock-click (`activate`), and a second
  // ipcMain.handle for the same channel throws.
  for (const ch of ['window:minimize', 'window:maximize', 'window:close']) ipcMain.removeHandler(ch);
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize();
    else mainWindow?.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  // Windows/Linux: closing the operator window must quit the app, otherwise the
  // fullscreen output windows stay up with no UI. Confirm first if outputs are on.
  // macOS keeps its dock-click behaviour (operator window can be re-opened).
  mainWindow.on('close', (e) => {
    if (isMac || quitting) return;
    let outputsOn = false;
    try { outputsOn = !!outputManager.getState()?.outputsEnabled; } catch {}
    if (outputsOn) {
      const choice = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Quit', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Quit Cue',
        message: 'Outputs are still on. Quit Cue and close all outputs?',
      });
      if (choice !== 0) { e.preventDefault(); return; }
    }
    quitting = true;
    app.quit();
  });

  // Operator renderer recovery: outputs live in their own windows and keep running, so
  // if the operator UI dies, reload it and it re-reads output state from main on load.
  // Capped (3 per minute) so a crash on load can't spin forever. `unresponsive` is
  // log-only: a long import can legitimately block the UI for a while.
  const operatorReloads = [];
  const win = mainWindow;
  win.webContents.on('render-process-gone', (_e, details) => {
    const reason = details && details.reason;
    if (reason === 'clean-exit' || quitting) return;
    console.error('[Cue] operator renderer gone:', reason, details && details.exitCode);
    const now = Date.now();
    while (operatorReloads.length && now - operatorReloads[0] > 60000) operatorReloads.shift();
    if (operatorReloads.length >= 3) {
      console.error('[Cue] operator renderer crashed 3 times in 60s, not reloading again');
      // Say so. The alternative was a blank window while the room stayed live. Keep the
      // parent window: without one macOS runs the box modally and blocks the main
      // process, which would freeze NDI, the stream and every output behind it.
      dialog.showMessageBox(win, {
        type: 'error',
        buttons: ['Try again', 'Quit Cue'],
        defaultId: 0,
        cancelId: 0,
        title: 'Cue',
        message: 'The operator window keeps closing.',
        detail: 'Your screens are still showing what was last on air. Try again to bring the controls back. '
          + 'If it keeps happening, quit and reopen Cue. Help › Show Log File has the details.',
      }).then(({ response }) => {
        if (response === 1) { app.quit(); return; }
        operatorReloads.length = 0;
        if (!win.isDestroyed()) win.reload();
      }).catch(() => {});
      return;
    }
    operatorReloads.push(now);
    setTimeout(() => {
      try {
        if (!win.isDestroyed()) win.reload();
      } catch (err) { console.error('[Cue] operator reload failed:', err); }
    }, 300);
  });
  win.on('unresponsive', () => console.warn('[Cue] operator window unresponsive'));
  win.on('responsive', () => console.log('[Cue] operator window responsive again'));

  mainWindow.on('closed', () => { mainWindow = null; });
  return mainWindow;
}


ipcMain.handle('dialog:openFile', async (_event, options) => {
  const result = await dialog.showOpenDialog(mainWindow, options);
  return result;
});

// Headless "prefetch" mode, invoked by the Windows NSIS installer as
// `cue.exe --prefetch=bins,asr` so the user can OPTIONALLY pull the normally
// download-on-demand modules DURING installation. It reuses the app's own
// download routines (single source of truth for URLs/versions) — nothing here
// changes the runtime default, which remains download-on-demand. Runs before any
// window/DB boot and quits when done. `bins` = yt-dlp + ffmpeg; `asr` = the
// Whisper speech model + the MiniLM verse-embedding model. Failures are logged,
// never fatal — a module the installer couldn't fetch just falls back to its
// normal first-use download inside the running app.
async function runPrefetch(arg) {
  const wanted = new Set(
    String(arg.split('=')[1] || 'all').split(',').map((s) => s.trim()).filter(Boolean)
  );
  const all = wanted.has('all');
  const log = (m) => { try { process.stdout.write(`[prefetch] ${m}\n`); } catch {} };
  if (all || wanted.has('bins')) {
    try { log('media tools (yt-dlp + ffmpeg)…'); await ensureBinaries((p) => log(`bins ${p.pct ?? ''}`)); }
    catch (e) { log(`bins failed: ${e?.message || e}`); }
  }
  if (all || wanted.has('asr')) {
    try { log('speech model…'); await whisperBin.ensureModel(whisperBin.autoModel()); }
    catch (e) { log(`asr model failed: ${e?.message || e}`); }
    try { log('verse-embedding model…'); await embedBin.ensureModel(() => {}); }
    catch (e) { log(`embed model failed: ${e?.message || e}`); }
  }
  log('done');
}

async function boot() {
  if (!gotInstanceLock) return; // another instance owns the data; we are quitting
  const prefetchArg = process.argv.find((a) => a.startsWith('--prefetch'));
  if (prefetchArg) {
    await runPrefetch(prefetchArg);
    app.quit();
    return;
  }

  // Dev-mode Dock icon. In a packaged build the icon comes from the .app bundle
  // (packagerConfig.icon in forge.config.js); `npm start` runs the generic
  // Electron binary, so set it explicitly here. assets/ isn't packaged, so this
  // only fires in dev (app.getAppPath() is the repo root).
  if (process.platform === 'darwin' && !app.isPackaged && app.dock) {
    const dockIcon = nativeImage.createFromPath(path.join(app.getAppPath(), 'assets', 'icon.png'));
    if (!dockIcon.isEmpty()) app.dock.setIcon(dockIcon);
  }

  // Serve local media files via fs — avoids file:// CORS block from http://localhost
  // and bypasses net.fetch limitations with file:// URIs on some platforms.
  // URL format: cue-media://localhost/absolute/path/to/file
  // "localhost" is used as a dummy host so Chromium's standard-scheme parser
  // doesn't promote the first path segment to the hostname field.
  // Async handler — all fs access is non-blocking so concurrent media reads
  // (e.g. the same clip decoded by both an output window and the operator
  // preview) never stall the main thread mid-playback.
  protocol.handle('cue-media', async (request) => {
    const { pathname, searchParams } = new URL(request.url);
    let filePath = decodeURIComponent(pathname);
    // On Windows, URL pathname is /C:/... — strip the leading slash before the drive letter
    if (process.platform === 'win32' && /^\/[A-Za-z]:\//.test(filePath)) {
      filePath = filePath.slice(1);
    }
    if (!isUnderUserData(filePath)) {
      console.error('[cue-media] Blocked out-of-bounds path:', filePath);
      return new Response('Forbidden', { status: 403 });
    }
    const [, w, h] = /^(\d+)x(\d+)$/.exec(searchParams.get('fit') || '') || [];
    try {
      if (w && VIDEO_FILE.test(filePath)) filePath = screenVideo(filePath);
      let stat = await fs.promises.stat(filePath);
      let full = false; // asked for a smaller copy, got the original: maybe not next time, so don't keep the answer
      if (w && !VIDEO_FILE.test(filePath)) { // a picture for a screen this big
        const fitted = await fittedPicture(filePath, stat, Number(w), Number(h), fittedCachePath);
        if (fitted !== filePath) { filePath = fitted; stat = await fs.promises.stat(filePath); }
        else full = true;
      }
      const ext = path.extname(filePath).slice(1).toLowerCase();
      const mimeType = MEDIA_MIME[ext] || 'application/octet-stream';
      const rangeHeader = request.headers.get('range');

      // Media files use UUID names and never change — cache forever. ACAO lets the
      // output window tap program audio via Web Audio (captureStream) without the
      // cross-origin (file:// → cue-media://) media tainting the stream.
      const cacheHeaders = {
        'Cache-Control': full ? 'no-store' : 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
      };

      if (rangeHeader) {
        const range = parseRange(rangeHeader, stat.size);
        // A range at/past EOF (or malformed numerically) must not hand
        // fs.createReadStream an invalid window. Answer 416 so Chromium backs off.
        if (range === 'unsatisfiable') {
          return new Response(null, {
            status: 416,
            headers: { 'Content-Range': `bytes */${stat.size}`, 'Accept-Ranges': 'bytes' },
          });
        }
        if (range) {
        const { start, end } = range;
        const chunkSize = end - start + 1;
        // STREAM the requested range — never buffer it. A media element opens
        // playback with `bytes=0-` (the whole remaining file); reading that into one
        // allocation froze the main process and spiked memory on multi-GB videos,
        // while capping it to a fixed window starved the player of the (multi-MB)
        // moov index on hour-long clips, so it could only loop the first few seconds.
        // A lazy read stream serves ANY range with bounded memory and lets Chromium
        // read, seek and cancel freely. Chromium cancels the open-ended request and
        // re-asks for specific windows as it plays, so the full file is never read.
        const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 1 << 20 }); // 1 MB at a time: fewer reads
        stream.on('error', () => {}); // file vanished mid-stream (e.g. cache wiped) — drop quietly
        return new Response(Readable.toWeb(stream), {
          status: 206,
          headers: {
            'Content-Type': mimeType,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            ...cacheHeaders,
          },
        });
        }
      }

      // No (usable) range header (images, or a client that wants the whole file). Stream it
      // too, so a large asset never lands in a single buffer.
      const fullStream = fs.createReadStream(filePath);
      fullStream.on('error', () => {});
      return new Response(Readable.toWeb(fullStream), {
        headers: {
          'Content-Type': mimeType,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(stat.size),
          ...cacheHeaders,
        },
      });
    } catch (err) {
      console.error('[cue-media] Failed to serve:', filePath, err.code);
      // A player doesn't take "not found" for an answer: when a clip is deleted while it plays, it asks about 100 times a second for
      // ever and never reports an error. An empty file (asked from the start) and "past the end" (part-way) it does give up on.
      const range = request.headers.get('range'), headers = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
      if (range && /^bytes=0-/.test(range)) return new Response(new Uint8Array(0), { headers: { ...headers, 'Content-Length': '0' } });
      if (range) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */0' } });
      return new Response('Not found', { status: 404 });
    }
  });

  // Thumbnail protocol: serves a small, cached JPEG poster for a media asset so
  // grids/lists don't decode the full-resolution original for every tile. The
  // poster is generated lazily by the OS thumbnail service (QuickLook on macOS,
  // the shell thumbnail handler on Windows) — cross-platform, async, and able to
  // poster videos as well as images — then cached to userData/thumbnails keyed by
  // a hash of the source path. URL format: cue-thumb://localhost/absolute/path.
  const THUMB_MAX = 480;
  const THUMB_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff', 'svg']);
  const THUMB_VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'avi', 'mkv', 'm4v']);

  // Single-flight background provisioning of ffmpeg for video posters. ffmpeg is
  // otherwise only fetched on first YouTube use, so a fresh install with only
  // video assets would never get one — leaving videos QuickLook can't poster
  // (webm/mkv/avi, and the packaged app) with no thumbnail.
  let ffmpegThumbInstall = null;
  const ensureFfmpegForThumbs = () => {
    if (ffmpegPath() || ffmpegThumbInstall) return;
    ffmpegThumbInstall = installBinary('ffmpeg')
      .catch(() => {})
      .finally(() => { ffmpegThumbInstall = null; });
  };

  // Fallback video poster via ffmpeg: grab a single frame a second in (skips the
  // common black fade-in) and downscale it to fit THUMB_MAX. Used when the OS
  // thumbnail service can't poster a video — exotic codecs/containers, and the
  // sandboxed packaged app where QuickLook thumbnailing is restricted (there,
  // createThumbnailFromPath returns empty, so without this videos show no
  // thumbnail). Returns a JPEG Buffer, or null if ffmpeg is unavailable/fails.
  const ffmpegVideoThumb = (srcPath) => new Promise((resolve) => {
    const ff = ffmpegPath();
    if (!ff) return resolve(null);
    const run = (seekSec) => {
      const args = [
        '-ss', String(seekSec), '-i', srcPath, '-frames:v', '1',
        '-vf', `scale=${THUMB_MAX}:${THUMB_MAX}:force_original_aspect_ratio=decrease`,
        '-f', 'mjpeg', '-',
      ];
      const proc = spawn(ff, args, { stdio: ['ignore', 'pipe', 'ignore'] });
      const chunks = [];
      let killed = false;
      const timer = setTimeout(() => { killed = true; try { proc.kill('SIGKILL'); } catch {} }, 8000);
      proc.stdout.on('data', (c) => chunks.push(c));
      proc.on('error', () => { clearTimeout(timer); resolve(null); });
      proc.on('close', () => {
        clearTimeout(timer);
        const buf = Buffer.concat(chunks);
        if (!killed && buf.length) return resolve(buf);
        // A short clip may have no frame at 1s — retry from the very start once.
        if (seekSec > 0 && !killed) return run(0);
        resolve(null);
      });
    };
    run(1);
  });
  protocol.handle('cue-thumb', async (request) => {
    const { pathname } = new URL(request.url);
    let srcPath = decodeURIComponent(pathname);
    if (process.platform === 'win32' && /^\/[A-Za-z]:\//.test(srcPath)) srcPath = path.normalize(srcPath.slice(1)); // the Windows thumbnail service refuses forward slashes
    if (!isUnderUserData(srcPath)) {
      console.error('[cue-thumb] Blocked out-of-bounds path:', srcPath);
      return new Response('Forbidden', { status: 403 });
    }
    // Thumbnails are derived from immutable UUID-named files — cache forever.
    const cacheHeaders = { 'Cache-Control': 'public, max-age=31536000, immutable' };
    const cachePath = thumbCachePath(srcPath);

    // Already generated? Serve the cached JPEG.
    try {
      const cached = await fs.promises.readFile(cachePath);
      return new Response(cached, {
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(cached.length), ...cacheHeaders },
      });
    } catch {}

    // Generate via the OS thumbnail service, downscaled to THUMB_MAX.
    let buf = null;
    try {
      const img = await nativeImage.createThumbnailFromPath(srcPath, { width: THUMB_MAX, height: THUMB_MAX });
      if (img && !img.isEmpty()) buf = img.toJPEG(72);
    } catch {}

    if (buf && buf.length) {
      // Cache write is fire-and-forget so the first request isn't blocked on disk.
      writeWhole(cachePath, buf).catch(() => {});
      return new Response(buf, {
        headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(buf.length), ...cacheHeaders },
      });
    }

    // OS thumbnail service came up empty. For a video, try ffmpeg — it posters
    // codecs/containers QuickLook can't, and works in the sandboxed packaged app
    // where the OS service is restricted (its silent failure was why videos
    // showed no thumbnail). Cache the result exactly like the OS-generated path.
    const ext = path.extname(srcPath).slice(1).toLowerCase();
    if (THUMB_VIDEO_EXTS.has(ext)) {
      if (ffmpegPath()) {
        const jpg = await ffmpegVideoThumb(srcPath);
        if (jpg && jpg.length) {
          writeWhole(cachePath, jpg).catch(() => {});
          return new Response(jpg, {
            headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(jpg.length), ...cacheHeaders },
          });
        }
      } else {
        // ffmpeg isn't provisioned yet (only fetched lazily). Kick off a
        // single-flight background download so the NEXT request can poster this
        // video; return 404 for now (MediaThumb retries and recovers once ready).
        ensureFfmpegForThumbs();
      }
    }

    // Couldn't make a thumbnail. For an image, fall back to the original bytes so
    // the tile still renders; for anything else (e.g. a video ffmpeg also failed
    // on) return 404 so the renderer shows its own placeholder rather than
    // feeding video bytes into an <img>.
    if (THUMB_IMAGE_EXTS.has(ext)) {
      try {
        const data = await fs.promises.readFile(srcPath);
        return new Response(data, {
          headers: { 'Content-Type': MEDIA_MIME[ext] || 'image/jpeg', 'Content-Length': String(data.length), ...cacheHeaders },
        });
      } catch {}
    }
    return new Response('No thumbnail', { status: 404 });
  });

  // Content-Security-Policy (packaged only). In dev, Vite's HMR needs inline/eval +
  // ws:, so skip it there. The policy allows the app's one real remote dep: HuggingFace
  // (WebGPU ASR model fetch, allowRemoteModels:true). Fonts and icons are all bundled;
  // ORT-web WASM is served locally, needing only 'wasm-unsafe-eval' + blob workers. The
  // hardening that matters: scripts can't be inline or arbitrary-remote, no <object>,
  // locked base-uri/frames.
  if (app.isPackaged) {
    const CSP = [
      "default-src 'self'",
      "script-src 'self' 'wasm-unsafe-eval' blob:",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' cue-media: data:",
      // The background/theme library picker hotlinks each item's remote `thumb`
      // (manifest CDNs) into <img> tags — without these hosts the grids render
      // blank in the packaged app (CSP is dev-invisible). Origin `url` hosts
      // (e.g. videos.pexels.com) are fetched in main, not here, so omitted.
      "img-src 'self' cue-media: cue-thumb: data: blob: https://cdn.coverr.co https://images.unsplash.com https://images.pexels.com https://cdn.pixabay.com https://assets.mixkit.co",
      "media-src 'self' cue-media: blob:",
      "connect-src 'self' cue-media: cue-thumb: https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn-lfs.huggingface.co data: blob:",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-src 'none'",
    ].join('; ');
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({ responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [CSP] } });
    });
  }

  // Audio-output device selection: routing program audio via setSinkId requires
  // the 'speaker-selection' permission, and exposing device labels needs 'media'.
  // Electron's default grants these, but register an explicit allow-handler so the
  // in-room audio-output picker works reliably in packaged builds. The app loads
  // only local + known-trusted remote content, so granting requests is acceptable.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(true));

  const openLibrary = () => {
    initDb();
    seedBundledBibles();
    seedGhsHymnal();
    seedBundledThemes();
    try { outputManager.tidyTextFit(); } catch (e) { console.warn('[text size]', e.message); }
    try { clearUnusedMixes(); } catch (e) { console.warn('[themes] mixes', e.message); }
    ensureDefaultTheme(); // never a black first run — pick an offline Collection as the app default
    setImmediate(() => preloadPresentationThemeBgs().catch(() => {}));

    // Ephemeral YouTube downloads never survive a session. Wipe any leftover files
    // from a previous run (e.g. a crash where will-quit never fired), and drop the
    // single-use cues themselves so they don't reappear in the rundown and re-download.
    if (gotInstanceLock) {
      youtube.wipeCache();
      purgeYoutubeItems();
    }
  };
  try { openLibrary(); } catch (err) {
    if (!giveSpare(app.getPath('userData'))) throw err;
    console.warn('[Cue] the disk is full: opened the library with the room kept back for this.', err.message);
    closeDb(); openLibrary();
  }

  registerSongsIpc();
  registerServicesIpc();
  registerMediaIpc();
  registerSettingsIpc();
  registerOutputIpc();
  registerBibleIpc();
  registerGraphicsIpc();
  registerThemesIpc();
  registerPresentationsIpc();
  registerRemoteIpc();
  registerFontsIpc();
  registerYoutubeIpc();
  registerScriptureDetectIpc();
  registerBackgroundLibraryIpc();
  registerScenesIpc();
  registerOutputPresetsIpc();
  registerLiveInputIpc();
  registerPackagesIpc();

  createMainWindow();
  outputManager.setMainWindow(mainWindow);
  scriptureDetect.setMainWindow(mainWindow);
  // Non-critical: a detector/remote failure must not take the whole app down at boot.
  try { await scriptureDetect.init(); } catch (e) { console.error('[Cue] scripture detect init failed:', e); }

  initVideoFit({
    file: (src, ext) => fittedCachePath(src, '1920x1080', ext), dir: getThumbnailDir(),
    ffmpeg: ffmpegPath, getFfmpeg: async () => { ensureFfmpegForThumbs(); await ffmpegThumbInstall; return !!ffmpegPath(); },
    busy: () => !['idle', 'logo'].includes(outputManager.getState().displayMode) || outputManager.getStreamStatus().active || scriptureDetect.getConfig().running,
  });
  watchMemory({ canHelp: scriptureDetect.lighterWouldHelp, tell: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('memory:low'); } });

  // Network control API: read state from the manager, forward transport commands
  // to the renderer (which owns rundown/preview/live and resolves GO payloads),
  // and push STATE on every output change. Start it from saved settings.
  remoteServer.configure({
    getState: () => outputManager.getState(),
    onCommand: (cmd) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('remote:command', cmd);
    },
    // Program mirror: the current screen-kind program frame for a viewer that joins
    // the read-only /output surface.
    getProgram: () => outputManager.getProgramSnapshot(),
    // Broadcast-graphics bus — lets Stream Deck / Companion fire graphics directly
    // without going through the renderer IPC path.
    graphics: {
      graphicShow:    (d) => outputManager.graphicShow(d),
      graphicHide:    (t) => outputManager.graphicHide(t),
      tickerShow:     (d) => outputManager.tickerShow(d),
      tickerHide:     (t) => outputManager.tickerHide(t),
      customHide:     (t) => outputManager.customHide(t),
      countdownShow:  (d) => outputManager.countdownShow(d),
      countdownHide:  (t) => outputManager.countdownHide(t),
      countdownPause: (t) => outputManager.countdownPause(t),
      countdownResume:(t) => outputManager.countdownResume(t),
      // Saved-graphic list + fire/clear by id — the phone remote's "take graphic live".
      list:      () => graphicsDb.list(),
      overlay:   () => outputManager.getOverlay(),
      fireById:  (id, t) => outputManager.graphicShowById(id, t),
      clearById: (id, t) => outputManager.graphicClearById(id, t),
      pauseById:  (id) => outputManager.graphicPauseById(id),
      resumeById: (id) => outputManager.graphicResumeById(id),
    },
  });
  outputManager.setRemoteStateListener(() => remoteServer.pushState());
  // Push program bus deltas (slide / transport / overlay) to browser viewers.
  outputManager.setRemoteProgramListener((delta) => remoteServer.pushProgram(delta));
  try { await applyRemoteConfig(); } catch (e) { console.error('[Cue] remote config failed:', e); }

  const unresolvedChannels = await outputManager.init();
  // The startup send below can fire before React subscribes; let the renderer pull it once.
  ipcMain.removeHandler('output:getUnresolved');
  ipcMain.handle('output:getUnresolved', () => unresolvedChannels);
  mainWindow.webContents.once('did-finish-load', () => {
    if (unresolvedChannels.length > 0) {
      mainWindow.webContents.send('output:unresolved-channels', unresolvedChannels);
    }
    if (!ndiAvailable()) {
      mainWindow.webContents.send('output:ndi-unavailable');
    }
  });

  // Auto-check for updates a few seconds after launch (off the startup critical path).
  // Silent no-op on failure/up-to-date; a version the user already dismissed via
  // "Skip" doesn't re-prompt until something newer ships. Manual "Check for Updates"
  // in Settings is unaffected — it always queries fresh regardless of this skip.
  setTimeout(async () => {
    try {
      const res = await checkForUpdate();
      if (res.ok && res.isNewer && res.latest !== settings.get('update_skipped_version')) {
        mainWindow?.webContents.send('update:available', res);
      }
    } catch { /* silent — this is a background courtesy check */ }
  }, 4000);

  keepSpare(app.getPath('userData')).catch((e) => console.warn('[Cue] no room kept back:', e.message));

  // macOS dock-click with the operator window closed. Key on mainWindow, not the
  // window count — output windows stay open, so "no windows" never happened and
  // the operator could not be brought back. Re-point the managers at the new one.
  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) return;
    createMainWindow();
    outputManager.setMainWindow(mainWindow);
    scriptureDetect.setMainWindow(mainWindow);
  });
}

app.whenReady().then(boot).catch((err) => {
  console.error('[Cue] Startup failed:', err && err.stack ? err.stack : err);
  let dataDir = '(unknown)';
  try { dataDir = app.getPath('userData'); } catch {}
  try {
    dialog.showErrorBox(
      'Cue could not start',
      (isFull(dataDir) ? 'This computer’s disk is full. Free up some space, then open Cue again.\n\n'
        : 'Something went wrong while Cue was starting up, so it has to close.\n\n') +
      'Your data has not been deleted.\n\n' +
      `Database: ${path.join(dataDir, 'cue.db')}\n` +
      `Automatic backups: ${path.join(dataDir, 'backups')}\n\n` +
      `Details: ${(err && err.message) || err}\n\n` +
      'If this keeps happening, restart your computer and try again. If it still fails, ' +
      'contact support and keep the folders above untouched.'
    );
  } catch {}
  app.exit(1);
});

app.on('window-all-closed', () => {
  if (!gotInstanceLock) return;
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  if (!gotInstanceLock) return; // never touch the first instance's data
  // Auto-backup FIRST, while the cue.db handle is still open (it checkpoints the WAL).
  autoSnapshot();
  outputManager.closeAll();
  remoteServer.stop();
  scriptureDetect.dispose();
  stopVideoFit();
  // Single-use clips: delete every downloaded YouTube file on quit.
  youtube.wipeCache();
});
