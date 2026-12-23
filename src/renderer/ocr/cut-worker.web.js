import { cutPage } from './cutPage.js';

self.onmessage = async ({ data: { bytes, mime } }) => {
  try {
    const lines = await cutPage(bytes, mime);
    self.postMessage({ lines }, lines.map((l) => l.pixels.buffer));
  } catch { self.postMessage({ error: 'Could not open that picture.' }); }
};
