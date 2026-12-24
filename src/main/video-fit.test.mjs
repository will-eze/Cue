// node src/main/video-fit.test.mjs
import assert from 'node:assert/strict';
import { readInfo } from './video-fit.js'; import { watchMemory } from './memory-watch.js';
const says = (v, d = '00:00:30.00', a = 'aac') => readInfo(`  Duration: ${d}, start: 0\n  Stream #0:0: Video: ${v}, 3840x2160\n  Stream #0:1: Audio: ${a} (LC)`);
assert.deepEqual(says('h264 (High), yuv420p(tv, bt709)'), { secs: 30, audio: 'aac', ok: true });
assert.equal(says('hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/arib-std-b67)').ok, false, 'HDR keeps its original');
assert.equal(says('prores, yuva444p12le').ok, false, 'see-through keeps its original');
assert.equal(says('h264, yuv420p', '00:10:01.00').ok, false, 'long clips keep their original');
assert.equal(readInfo('no such file').ok, false);
// The suggestion: only when it would help, only after two low readings running, only once.
const seen = async (lows, helps = true) => { let told = 0, i = 0; watchMemory({ every: 5, canHelp: () => helps, low: async () => lows[Math.min(i++, lows.length - 1)], tell: () => { told++; } }); await new Promise((r) => { setTimeout(r, 150); }); return told; };
assert.deepEqual(await Promise.all([seen([true]), seen([true, false, true, false]), seen([true], false)]), [1, 0, 0]);
console.log('video-fit: passed');
