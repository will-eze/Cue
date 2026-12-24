import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// One entry per row of part 0's table in plan/next-features-2026-12.md. Each starts from a fresh
// launch, adds one thing at a time, and measures after each: the difference is what it costs.
// Two quick clicks: a double-clicked theme listens for those, not for a dblclick event.
export const useTheme = (n) => `for (const detail of [1, 2]) document.querySelectorAll('[data-theme-id]')[${n}]?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));`;
const row = (n) => `document.querySelectorAll('[data-item-id]')[${n}]`;
export const ROW = { song: 0, songVideo: 1, songVideo4k: 2, photo1080: 3, photo4k: 4, photo24mp: 5, photo96mp: 6, video1080: 7, video4k: 8 };
const drawn = (n) => `for (let i = 0; i < 100 && !${row(n)}; i++) await wait(100);`; // a busy computer takes a moment to draw the rundown
export const preview = (cue, k) => cue.do(`${drawn(ROW[k])} ${row(ROW[k])}.click();`);
export const live = (cue, k) => cue.do(`${drawn(ROW[k])} ${row(ROW[k])}.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); await wait(400); const s = await window.cue.output.getState(); if (s.displayMode !== 'content') throw new Error('nothing went live: ' + s.displayMode);`);
export const screen = (cue, n, template = 'fullscreen') => cue.do(`
  const s = (await window.cue.output.screens.list()).find((x) => x.label === 'Bench ${n}');
  const c = await window.cue.output.channels.create({ name: '${template} ${n}', type: 'screen', template: '${template}' });
  await window.cue.output.monitors.create(c.id, { display_bounds: JSON.stringify(s.bounds), label: s.label });`);
export const tab = (cue, name) => cue.do(`const b = [...document.querySelectorAll('button.tab')].find((x) => x.textContent.trim().startsWith('${name}')); if (!b) throw new Error('no tab ${name}'); b.click();`);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ndiViewer = (cue, name) => new Promise((ok, no) => {
  const c = spawn(process.execPath, [path.join(HERE, 'ndi-viewer.cjs'), name], { stdio: ['ignore', 'pipe', 'inherit'] });
  cue.extra.push(c); const t = setTimeout(() => no(new Error('NDI viewer got no picture')), 15000);
  c.stdout.once('data', () => { clearTimeout(t); ok(c); });
});
const open = (cue, t, re) => cue.do(`[...document.querySelectorAll('button.tab')].find((b) => b.textContent.trim().startsWith('${t}')).click(); await wait(500);
  const n = document.querySelectorAll('*').length; [...document.querySelectorAll('button')].find((b) => ${re}.test(b.textContent)).click(); await wait(900);
  if (document.querySelectorAll('*').length < n + 30) throw new Error('${t} editor did not open');`);
const shut = (cue) => cue.do(`const n = document.querySelectorAll('*').length; for (const re of [/^(close)?(Cancel|Close|Done|Discard)$/, /^Discard/]) { [...document.querySelectorAll('button')].filter((b) => b.offsetWidth && (re.test(b.textContent.trim()) || re.test(b.getAttribute('aria-label') || '') || re.test(b.title))).pop()?.click(); await wait(600); }
  if (document.querySelectorAll('*').length > n - 20) throw new Error('did not close');`);
const ndi = (cue) => cue.do(`await window.cue.output.channels.create({ name: 'Bench', type: 'ndi', template: 'fullscreen' });`);

export const situations = {
  // Cue on its own.
  async open() {},
  // Operator monitors, no outputs.
  async monitors(cue, step) {
    for (const k of ['song', 'photo1080', 'video1080']) {
      await step(`${k} in Preview`, () => preview(cue, k));
      await step(`${k} Live`, () => live(cue, k));
    }
  },
  // Each output, with a still picture behind a song.
  async outputs(cue, step) {
    await step('song live, no outputs', () => live(cue, 'song'));
    await step('one screen', () => screen(cue, 1));
    await step('two screens', () => screen(cue, 2));
    await step('plus stage', () => screen(cue, 3, 'stage'));
  },
  // A motion background instead of the video. Reloads the operator page so the rundown picks it up.
  async motion(cue, step) {
    await cue.do(`const a = await window.cue.media.saveMotion({ name: 'Bench', settings: window.CueMotion.normalize({ design: 'waves' }) });
      const [s] = await window.cue.services.list(); const f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, a.id);
      setTimeout(() => location.reload(), 50);`);
    await new Promise((r) => setTimeout(r, 6000));
    await step('motion background, no outputs', () => live(cue, 'song'));
    await step('one screen', () => screen(cue, 1));
    await step('two screens', () => screen(cue, 2));
  },
  // The same video background on more and more surfaces.
  async video(cue, step) {
    await step('video background, no outputs', () => live(cue, 'songVideo'));
    await step('one screen', () => screen(cue, 1));
    await step('two screens', () => screen(cue, 2));
    await step('plus stage', () => screen(cue, 3, 'stage'));
  },
  async video4k(cue, step) {
    await step('4K video background, no outputs', () => live(cue, 'songVideo4k'));
    await step('one screen', () => screen(cue, 1));
    await step('two screens', () => screen(cue, 2));
    await step('back to a photo', () => live(cue, 'song'));
  },
  // Is a big photo held at full size? One screen, plus Preview and Live.
  async photos(cue, step) {
    await screen(cue, 1);
    for (const k of ['photo1080', 'photo4k', 'photo24mp', 'photo96mp']) await step(`${k} live`, () => live(cue, k));
    await step('back to photo1080', () => live(cue, 'photo1080'));
  },
  async ndi(cue, step) {
    await step('song live, no outputs', () => live(cue, 'song'));
    await step('NDI, nobody watching', () => ndi(cue));
    await step('NDI, watched', () => ndiViewer(cue, 'Cue - Bench'));
  },
  async ndiVideo(cue, step) {
    await step('video background, no outputs', () => live(cue, 'songVideo'));
    await step('NDI, nobody watching', () => ndi(cue));
    await step('NDI, watched', () => ndiViewer(cue, 'Cue - Bench'));
  },
  // Streams to an ffmpeg on this machine that throws the picture away.
  async stream(cue, step) {
    await step('song live, no outputs', () => live(cue, 'song'));
    await step('Stream tab open', async () => {
      await cue.do(`await window.cue.output.stream.setStudio({ layout: { feed: { visible: false }, program: { visible: true, x: 0, y: 0, w: 100, h: 100 }, front: 'program' } });`);
      await tab(cue, 'Stream');
    });
    await step('streaming', async () => {
      cue.extra.push(spawn('ffmpeg', ['-v', 'error', '-listen', '1', '-i', 'rtmp://127.0.0.1:19350/live/bench', '-c', 'copy', '-f', 'null', '-'], { stdio: 'ignore' }));
      await cue.do(`await wait(1000); await window.cue.output.stream.setConfig({ server: 'rtmp://127.0.0.1:19350/live', key: 'bench' }); const r = await window.cue.output.stream.start(); if (!r.ok) throw new Error(r.error);`);
    }, { settle: 8000 });
    await step('stopped, back on Operator', async () => { await cue.do(`await window.cue.output.stream.stop();`); await tab(cue, 'Operator'); });
  },
  async multiview(cue, step) {
    await live(cue, 'songVideo'); await screen(cue, 1);
    await step('two screens, video background', () => screen(cue, 2));
    await step('Multiview open', () => tab(cue, 'Multiview'));
    await step('back on Operator', () => tab(cue, 'Operator'));
  },
  // The operator screen stays loaded behind other tabs: what does its video still cost?
  async hidden(cue, step) {
    await step('video background live', () => live(cue, 'songVideo'));
    await step('behind Settings', () => tab(cue, 'Settings'));
    await step('behind Stage layout', () => tab(cue, 'Stage layout'));
    await step('back on Operator', () => tab(cue, 'Operator'));
  },
  // Slow to clear, or never cleared? Waits after switching away from the heaviest things.
  async release4k(cue, step) {
    await screen(cue, 1); await screen(cue, 2);
    await step('4K video, two screens', () => live(cue, 'songVideo4k'));
    await step('photo, 5 s later', () => live(cue, 'song'));
    await step('photo, 30 s later', null, { settle: 20000 });
    await step('photo, garbage collected', null, { gc: true });
  },
  async releasePhoto(cue, step) {
    await screen(cue, 1);
    await step('24 MP photo', () => live(cue, 'photo24mp'));
    await step('small photo, 5 s later', () => live(cue, 'photo1080'));
    await step('small photo, 30 s later', null, { settle: 20000 });
    await step('small photo, garbage collected', null, { gc: true });
  },
  async releaseHidden(cue, step) {
    await step('video background live', () => live(cue, 'songVideo'));
    await step('behind Settings, 5 s', () => tab(cue, 'Settings'));
    await step('behind Settings, 30 s', null, { settle: 22000 });
  },
  // What is left behind once an editor is closed? Garbage is collected first, so this is what is kept.
  async editors(cue, step) {
    await step('start', null, { gc: true });
    for (const [t, b] of [['Songs', /New Song/], ['Presentations', /New Presentation/], ['Graphics', /New Graphic/]]) {
      await step(`${t} editor open`, () => open(cue, t, b), { gc: true, settle: 2500 });
      await step(`${t} editor closed`, () => shut(cue), { gc: true, settle: 2500 });
    }
  },
  async tabs(cue, step) {
    await step('start', null, { gc: true });
    for (const t of ['Settings', 'Stage layout']) {
      await step(`${t} open`, () => tab(cue, t), { gc: true, settle: 2500 });
      await step(`${t} closed`, () => tab(cue, 'Operator'), { gc: true, settle: 2500 });
    }
    for (const t of ['Media', 'Themes', 'Scripture']) await step(`library: ${t}`, () => tab(cue, t), { gc: true, settle: 2500 });
    await step('library: back to Songs', () => tab(cue, 'Songs'), { gc: true, settle: 2500 });
  },
  // Speech detection on, hearing speech, then off. The first run downloads about 280 MB of models into
  // the benchmark's own library (delete whisper-model there afterwards). Speech is fed in: no microphone.
  async detection(cue, step) {
    const dir = path.join(process.env.CUE_BENCH, 'library/whisper-model'), wav = path.join(process.env.CUE_BENCH, 'speech.wav');
    if (!fs.existsSync(wav)) execFileSync('say', ['-o', wav, '--data-format=LEI16@16000', 'Turn with me to John chapter three verse sixteen. For God so loved the world, that he gave his only begotten Son. Then we go to Romans eight, verse twenty eight.']);
    await step('start', null, { gc: true });
    await step('detection on, models loaded', async () => {
      await cue.do(`await window.cue.scriptureDetect.start('cpu');`);
      for (let i = 0; !['small.en', 'tiny.en'].every((m) => fs.existsSync(path.join(dir, `.ready-${m}-q8`))); i++) {
        if (i > 240) throw new Error('models did not download');
        await new Promise((r) => setTimeout(r, 1000));
      }
    }, { settle: 12000 });
    const pcm = fs.readFileSync(wav).subarray(44).toString('base64');
    await step('hearing speech', () => cue.do(`const b = Uint8Array.from(atob('${pcm}'), (c) => c.charCodeAt(0)); const a = new Int16Array(b.buffer, 0, b.length >> 1);
      window.heard = []; window.cue.on('scripture:transcript', (t) => window.heard.push(t.committed));
      const all = new Int16Array(a.length + 24000); all.set(a); for (let i = 0; i < all.length; i += 1600) { window.cue.scriptureDetect.pushAudio(all.slice(i, i + 1600)); await wait(100); }`), { settle: 3000 });
    console.log('heard:', await cue.do(`await wait(3000); return JSON.stringify(window.heard)`));
    await step('quiet for 30 s', null, { settle: 30000 });
    if (process.env.CUE_VMMAP) fs.writeFileSync(process.env.CUE_VMMAP, execFileSync('footprint', ['-p', String(cue.child.pid)]).toString());
    await step('detection off', () => cue.do(`await window.cue.scriptureDetect.stop();`), { gc: true, settle: 6000 });
  },
  // The sheet music reader, on a real photo, then after its minute of idling. CUE_SHEET is the picture.
  async sheet(cue, step) {
    await step('start', null, { gc: true });
    await step('sheet music read', async () => {
      await cue.do(`document.querySelector('[title="Import songs"]').click(); await wait(400); [...document.querySelectorAll('button, [role=menuitem]')].find((b) => /Import Sheet Music/.test(b.textContent)).click(); await wait(800);`);
      const { result } = await cue.op.send('Runtime.evaluate', { expression: `document.querySelector('input[type=file][accept*="image"]')` });
      await cue.op.send('DOM.setFileInputFiles', { files: [process.env.CUE_SHEET], objectId: result.result.objectId });
    }, { settle: 15000 });
    await step('importer closed', () => shut(cue), { gc: true, settle: 2500 });
    await step('a minute later', null, { gc: true, settle: 62000 });
  },
  // A pretend service, twice as fast as anyone would run one. Memory should settle.
  async service(cue, step) {
    await screen(cue, 1); await screen(cue, 3, 'stage');
    await live(cue, 'song');
    await step('start', null, { gc: true });
    const looks = ['song', 'songVideo', 'photo1080', 'photo4k', 'video1080'];
    for (let lap = 1; lap <= 5; lap++) {
      await step(`${lap * 40} slides, ${lap * 5} backgrounds`, async () => {
        for (const k of looks) {
          await live(cue, k);
          if (k.startsWith('song')) await cue.do(`for (let i = 0; i < 20; i++) { document.dispatchEvent(new KeyboardEvent('keydown', { key: i % 6 < 3 ? 'ArrowDown' : 'ArrowUp', code: i % 6 < 3 ? 'ArrowDown' : 'ArrowUp', bubbles: true })); await wait(420); }`);
        }
        await cue.do(`const T = [...document.querySelectorAll('button.tab')]; T.find((x) => x.textContent.trim().startsWith('Themes')).click(); await wait(500);
          ${useTheme(lap)} await wait(500); T.find((x) => x.textContent.trim().startsWith('Songs')).click();`);
        await live(cue, 'song');
      }, { gc: true, settle: 3000 });
    }
  },
};
