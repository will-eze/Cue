// How long the operator window takes to answer common clicks, and what each leaves in memory, with a motion background live.
// Starts cold (no saved shaders). Run it at the operator's own scale: CUE_BENCH=~/cue-check node lag-check.mjs --dsf 2
import fs from 'node:fs';
import { start, wait, measure } from './run.mjs';
import { live } from './situations.mjs';
for (const d of ['GPUCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'GrShaderCache', 'ShaderCache', 'GraphiteDawnCache']) fs.rmSync(`${process.env.CUE_BENCH}/library/${d}`, { recursive: true, force: true });
const cue = await start(); let bad = 0;
try {
  await cue.do(`const l = window.CueMotion.LOOKS[0], a = await window.cue.media.saveMotion({ name: l.name, settings: l.settings }), [s] = await window.cue.services.list(), f = await window.cue.services.get(s.id); await window.cue.services.setItemBackground(f.items[0].id, a.id);`);
  await cue.op.eval('location.reload()'); await wait(4000);
  await cue.do(`window.timed = async (find) => { const e = find(); if (!e) return null; const t = performance.now(), at = []; let on = true; const beat = (n) => { at.push(n); if (on) requestAnimationFrame(beat); }; requestAnimationFrame(beat);
      e.click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); const first = performance.now() - t; await wait(1500); on = false;
      return [Math.round(first), Math.round(Math.max(...at.map((x, i) => x - (at[i - 1] ?? t)))), Math.round(at.length / ((at.at(-1) - t) / 1000))]; };
    window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
    window.has = (re, css = 'button') => [...document.querySelectorAll(css)].filter((b) => b.offsetWidth && re.test(b.textContent.trim())).at(-1);`);
  const mem = async (n) => { const m = await measure(cue); console.log(`${n.padEnd(34)} ${m.total} MB  ${m.cpu}%  ${m.procs.filter((p) => p.mb > 30).map((p) => `${p.name} ${p.mb}`).join(', ')}`); };
  const click = async (n, find) => { const r = await cue.op.eval(`timed(() => ${find})`); if (!r) { bad++; console.log('FAILED', n, 'not found'); return; } if (r[1] > 150) bad++; console.log(`${n.padEnd(34)} answers in ${String(r[0]).padStart(4)} ms, longest freeze ${String(r[1]).padStart(4)} ms, then ${r[2]} frames a second`); };
  const shut = () => cue.do(`for (let i = 0; i < 3 && document.querySelector('.kit-window, [role=dialog], .fixed.inset-0'); i++) { document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await wait(400); }`);
  await mem('idle'); await live(cue, 'song'); await wait(1500); await mem('song live');
  for (const round of [1, 2]) for (const t of ['Media', 'Themes', 'Scripture', 'Songs']) await click(`${t} tab, time ${round}`, `has(/^${t}/, 'button.tab')`);
  await click('Themes tab again', `has(/^Themes/, 'button.tab')`); await cue.do(`const s = document.querySelector('[data-theme-id]').closest('.overflow-y-auto'); for (let y = 0; y < s.scrollHeight; y += 300) { s.scrollTop = y; await wait(120); }`); await mem('themes scrolled through');
  await click('back to Songs', `has(/^Songs/, 'button.tab')`); await wait(1500); await mem('back on Songs');
  await click('a rundown row', `document.querySelectorAll('[data-item-id]')[1]`); await click('another row', `document.querySelectorAll('[data-item-id]')[3]`);
  await click('Media tab', `has(/^Media/, 'button.tab')`); await click('motion chooser', `has(/Motion$/)`); await mem('motion chooser open');
  await click('a background', `document.querySelector('[data-motion-look="heavens-open"]')`); await mem('motion editor open'); await shut(); await wait(2500); await mem('editor closed');
  await click('Settings', `has(/^Settings/)`); await click('Settings › Themes', `has(/^(style)?\\s*Themes?/, 'button, a')`); await mem('Settings › Themes');
} finally { await cue.stop(); }
console.log(bad ? `${bad} slow or missing` : 'the operator window answers quickly'); process.exit(bad ? 1 : 0);
