import { mediaUrl } from './mediaUrl';
import { pictureColours } from './motionMix';

// A shared motion background is its settings file with its name added.
export async function exportMotion(asset) {
  const settings = await window.CueMotion.load(mediaUrl(asset.path));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ name: asset.filename, ...settings })], { type: 'application/json' }));
  a.download = `${asset.filename.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Motion background'}.motion`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// {name, settings} from a file someone sent, or null if it isn't one this Cue can draw.
export async function readMotion(file) {
  if (file.size > 10000) return null;
  try {
    const raw = JSON.parse(await file.text()), settings = window.CueMotion.normalize(raw);
    return raw.design === settings.design ? { name: String(raw.name || file.name.replace(/\.[^.]+$/, '')).slice(0, 80), settings } : null;
  } catch { return null; }
}

export async function coloursOf(file, count) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url; await img.decode();
    const c = document.createElement('canvas'), pen = c.getContext('2d'); c.width = c.height = 120; // the shape doesn't matter, only how much of each colour
    pen.drawImage(img, 0, 0, 120, 120);
    return pictureColours(pen.getImageData(0, 0, 120, 120).data, count);
  } finally { URL.revokeObjectURL(url); }
}
