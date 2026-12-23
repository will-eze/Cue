import zlib from 'zlib';

// Minimal ZIP reader (.docx and .pptx are ZIPs) on Node's own zlib, so no new dependency.
// Returns read(name) → text of that entry, or null; `names` lists what is inside.
export function openZip(buf) {
  // The End Of Central Directory record sits at the end, before an almost always empty comment.
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 22 - 0x10000; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('This file is damaged or is not a real Office file.');
  const count = buf.readUInt16LE(eocd + 10);
  const entries = new Map();
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const fnLen = buf.readUInt16LE(p + 28);
    entries.set(buf.toString('utf8', p + 46, p + 46 + fnLen), {
      method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), at: buf.readUInt32LE(p + 42),
    });
    p += 46 + fnLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  const read = (name) => {
    const e = entries.get(name);
    if (!e) return null;
    if (buf.readUInt32LE(e.at) !== 0x04034b50) throw new Error('This file is damaged.');
    const start = e.at + 30 + buf.readUInt16LE(e.at + 26) + buf.readUInt16LE(e.at + 28);
    const raw = buf.subarray(start, start + e.size);
    return (e.method === 0 ? raw : zlib.inflateRawSync(raw)).toString('utf8');
  };
  return { read, names: [...entries.keys()] };
}
