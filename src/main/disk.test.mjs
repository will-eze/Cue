// node --experimental-detect-module src/main/disk.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import http from 'node:http'; import os from 'node:os'; import path from 'node:path';
import { orNothing, writeWhole, downloadTo, keepSpare, giveSpare, room, diskState, inWords, fullError } from './disk.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cue-disk-')), at = (f) => path.join(dir, f);
const real = { statfs: fs.statfsSync, write: fs.promises.writeFile, stream: fs.createWriteStream };
const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
const sent = Buffer.alloc(3e6, 7), server = http.createServer((q, r) => { r.setHeader('content-length', sent.length); r.end(sent); }).listen(0, '127.0.0.1');
await new Promise((r) => { server.once('listening', r); }); const url = `http://127.0.0.1:${server.address().port}/x`;
try {
  await writeWhole(at('thumbs/a.jpg'), Buffer.from('picture')); assert.equal(fs.readFileSync(at('thumbs/a.jpg'), 'utf8'), 'picture');
  fs.promises.writeFile = async (f) => { fs.writeFileSync(f, 'pic'); throw full; }; // what a full disk does: some of it, then an error
  await assert.rejects(writeWhole(at('thumbs/b.jpg'), Buffer.from('picture')), /ENOSPC/); fs.promises.writeFile = real.write;
  assert.deepEqual(fs.readdirSync(at('thumbs')), ['a.jpg'], 'nothing half written is left, under either name');

  fs.writeFileSync(at('one'), '1'); fs.writeFileSync(at('two'), '2');
  await assert.rejects(orNothing([at('one'), at('two'), at('never')], async () => { throw full; }), /ENOSPC/); assert.ok(!fs.existsSync(at('one')) && !fs.existsSync(at('two')));

  const seen = []; await downloadTo(url, at('got'), (p) => seen.push(p)); assert.equal(fs.statSync(at('got')).size, sent.length); assert.equal(seen.at(-1), 1);
  fs.createWriteStream = (f) => { const s = real.stream(f); s._write = s._writev = undefined; s._write = (_c, _e, done) => done(full); return s; };
  await assert.rejects(Promise.race([downloadTo(url, at('no-room')), new Promise((_ok, no) => { setTimeout(no, 4000, new Error('still waiting')); })]), /ENOSPC/, 'a full disk ends a download');
  fs.createWriteStream = real.stream; assert.ok(!fs.existsSync(at('no-room')) && !fs.existsSync(at('no-room.part')));

  fs.statfsSync = () => ({ bavail: 100, bsize: 1e6 }); await keepSpare(dir); assert.ok(!fs.existsSync(at('spare-room')), 'a disk already short of room is left alone');
  fs.statfsSync = () => ({ bavail: 5000, bsize: 1e6 }); await keepSpare(dir); assert.ok(fs.statSync(at('spare-room')).size > 3e7);
  assert.equal(giveSpare(dir), false, 'not given up for some other fault'); assert.ok(fs.existsSync(at('spare-room')));
  fs.statfsSync = () => ({ bavail: 0, bsize: 1e6 }); assert.equal(giveSpare(dir), true); assert.equal(giveSpare(dir), false, 'only once');
  fs.statfsSync = () => ({ bavail: 60, bsize: 1e6 }); assert.equal(diskState(dir), 'spare', 'open on the room kept back'); fs.statfsSync = () => ({ bavail: 500, bsize: 1e6 }); assert.equal(diskState(dir), 'low');
  fs.statfsSync = () => ({ bavail: 60, bsize: 1e6 }); assert.equal(diskState(dir), 'low', 'and not again later'); fs.statfsSync = () => ({ bavail: 1, bsize: 1e6 }); assert.equal(diskState(dir), 'full'); fs.statfsSync = () => ({ bavail: 9000, bsize: 1e6 }); assert.equal(diskState(dir), null);
  fs.statfsSync = () => { throw new Error('odd disk'); }; assert.equal(room(dir), Infinity, 'a disk that can’t say is not called full');

  const say = (channel, e) => inWords(channel, async () => { if (e.ok === false) return e; throw e; })();
  await assert.rejects(say('songs:update', full), /^Error: The disk is full, so the song wasn’t saved\. Free up some space, then try again\.$/); await assert.rejects(say('songs:delete', new Error('database or disk is full')), /the change wasn’t saved/);
  assert.equal((await say('fonts:download', { ok: false, error: 'ENOSPC: no space left on device, write' })).error, 'The disk is full, so the font wasn’t downloaded. Free up some space, then try again.');
  assert.equal((await say('fonts:download', { ok: false, error: 'offline' })).error, 'offline'); await assert.rejects(say('songs:update', new Error('odd')), /^Error: odd$/); assert.equal(fullError(new Error('odd')), false);
} finally { server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
console.log('disk: all passed');
