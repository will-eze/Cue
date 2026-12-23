// Extract plain text from a PDF in the renderer (pdfjs needs a DOM). Mirrors
// pdfRaster.js's worker setup — a fresh worker per call, loaded via Vite `?worker`
// + GlobalWorkerOptions.workerPort (the only reliable off-main-thread path in
// Electron). Returns the whole document's text; lines are reconstructed from the
// text items' end-of-line flags / y positions so the sermon parser sees real lines.
import * as pdfjsLib from 'pdfjs-dist';
import PdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

async function readPages(bytes, read, maxPages = Infinity) {
  const worker = new PdfjsWorker();
  pdfjsLib.GlobalWorkerOptions.workerPort = worker;
  const data = bytes instanceof Uint8Array ? bytes.slice() : new Uint8Array(bytes);
  const doc = await pdfjsLib.getDocument({ data, disableAutoFetch: true, disableStream: true }).promise;
  const n = Math.min(doc.numPages, maxPages);
  try {
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      read(await page.getTextContent(), page, i, n);
      page.cleanup();
    }
  } finally {
    try { await doc.destroy(); } catch {}
    try { worker.terminate(); } catch {}
    if (pdfjsLib.GlobalWorkerOptions.workerPort === worker) pdfjsLib.GlobalWorkerOptions.workerPort = null;
  }
}

export async function extractPdfText(bytes, onProgress) {
  const pages = [];
  await readPages(bytes, (content, _page, i, n) => {
    const lines = [];
    let line = '';
    let lastY = null;
    for (const it of content.items) {
      const y = it.transform ? it.transform[5] : null;
      // New visual row → flush (pdfjs items are emitted left-to-right, row by row).
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2 && line) { lines.push(line); line = ''; }
      line += it.str || '';
      if (it.hasEOL) { lines.push(line); line = ''; }
      lastY = y;
    }
    if (line) lines.push(line);
    pages.push(lines.join('\n'));
    onProgress?.(i, n);
  });
  return pages.join('\n\n');
}

// Every piece of text with its place on the page (0–1, y = top), for sheet music, where the
// place says which verse a line belongs to. Empty for a scan: that PDF is only pictures.
export async function extractPdfPieces(bytes, maxPages) {
  const out = [];
  await readPages(bytes, (content, page, i) => {
    const [x0, y0, x1, y1] = page.view;
    for (const it of content.items) {
      const h = Math.hypot(it.transform[2], it.transform[3]);
      if (it.str.trim() && h) out.push({ text: it.str, x: (it.transform[4] - x0) / (x1 - x0), y: 1 - (it.transform[5] - y0 + h * 0.8) / (y1 - y0), h: h / (y1 - y0), page: i - 1 });
    }
  }, maxPages);
  return out;
}
