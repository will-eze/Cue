import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalGuard } from '../utils/modalGuard';
import { useFocusTrap } from '../utils/useFocusTrap';
import { rasterizePdf } from '../utils/pdfRaster';
import { extractPdfPieces } from '../utils/pdfText';
import { structureSheets, keepWords } from '../ocr/sheetParse';
import CutWorker from '../ocr/cut-worker.web.js?worker';

// Sheet Music → Song. Drop, paste or choose a picture, photo or PDF. A PDF's own words are used
// when it has them. Otherwise a worker cuts the page into lines, main reads them (read-lines.js)
// and sheetParse.js puts the verses in order. Opens in the Song Editor: nothing is saved here.
//
// All decoding stays in the renderer: File objects (drop/paste/<input>) expose
// arrayBuffer(); PDFs rasterise via pdfRaster.js.
const IMG_RE = /^image\/(png|jpe?g|webp|gif|bmp|tiff?)$/i;
const NAME_RE = /\.(png|jpe?g|webp|gif|bmp|tiff?|pdf)$/i;
const MAX_PAGES = 8; // guard a huge multi-page PDF from spinning forever

function isAccepted(file) {
  return !!file && (file.type === 'application/pdf' || IMG_RE.test(file.type) || NAME_RE.test(file.name || ''));
}

export default function SheetMusicImportModal({ onClose, onDone }) {
  useModalGuard();
  const trapRef = useRef(null);
  useFocusTrap(trapRef);
  const [status, setStatus]           = useState('idle'); // idle|rendering|ocr|done|error
  const [progress, setProgress]       = useState(null);   // { i, n }
  const [fileName, setFileName]       = useState('');
  const [songs, setSongs]             = useState([]);     // a page can hold more than one hymn
  const [picked, setPicked]           = useState(0);
  const result = songs[picked];                           // { title, author, copyright, sections }
  const [rawText, setRawText]         = useState('');
  const [showRaw, setShowRaw]         = useState(false);
  const [error, setError]             = useState('');
  const [dragOver, setDragOver]       = useState(false);
  const workerRef = useRef(null);
  const inputRef  = useRef(null);

  useEffect(() => {
    return () => { try { workerRef.current?.terminate(); } catch {} };
  }, []);

  const busy = status === 'rendering' || status === 'ocr';

  // ── One picture → lines of text with their place on the page ───────────────
  const readPicture = useCallback(async (bytes, mime) => {
    const w = workerRef.current ||= new CutWorker();
    const cut = await new Promise((resolve, reject) => {
      w.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.lines));
      w.onerror = () => { w.terminate(); workerRef.current = null; reject(new Error('Could not read that picture.')); };
      w.postMessage({ bytes, mime }, [bytes]);
    });
    const read = await window.cue.songs.readLines(cut.map((l) => ({ w: l.w, h: l.height, pixels: l.pixels })));
    return keepWords(cut.map(({ pixels, ...l }, i) => ({ ...l, ...read[i] })));
  }, []);

  // ── Full pipeline for a chosen file ────────────────────────────────────────
  const process = useCallback(async (file) => {
    if (!isAccepted(file)) { setError('Please choose an image (PNG/JPG…) or a PDF.'); return; }
    setError(''); setSongs([]); setPicked(0); setRawText(''); setFileName(file.name || 'pasted image');
    try {
      // 1. Rasterise to one PNG/JPEG buffer per page.
      let pages; // [{ bytes:ArrayBuffer, mime }]
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
      const buf = isPdf ? new Uint8Array(await file.arrayBuffer()) : null;
      if (isPdf) { // most PDFs carry their words: exact, at once, and no model
        setStatus('rendering'); setProgress(null);
        const pieces = await extractPdfPieces(buf, MAX_PAGES);
        const found = structureSheets(pieces).filter((s) => s.sections.length);
        if (found.flatMap((s) => s.sections).reduce((n, s) => n + s.content.length, 0) > 60) {
          setRawText(pieces.map((l) => l.text).join(' '));
          setSongs(found); setStatus('done');
          return;
        }
      }
      if (isPdf) {
        const imgs = await rasterizePdf(buf, 1600, (i, n) => setProgress({ i, n }));
        pages = imgs.slice(0, MAX_PAGES).map((u8) => ({ bytes: u8.buffer, mime: 'image/png' }));
      } else {
        pages = [{ bytes: await file.arrayBuffer(), mime: file.type || 'image/png' }];
      }
      if (!pages.length) { setError('Nothing to read in that file.'); setStatus('error'); return; }

      // 2. OCR each page; concatenate lines in page order.
      setStatus('ocr');
      const allLines = [];
      for (let p = 0; p < pages.length; p++) {
        setProgress({ i: p + 1, n: pages.length });
        const lines = await readPicture(pages[p].bytes, pages[p].mime), from = (allLines.at(-1)?.page ?? -1) + 1;
        allLines.push(...lines.map((l) => ({ ...l, page: from + l.page }))); // a photo can show two facing pages
      }
      if (!allLines.length) { setError('No text was detected on the page.'); setStatus('error'); return; }

      // 3. Structure into a song.
      const found = structureSheets(allLines).filter((s) => s.sections.length);
      setRawText(allLines.map((l) => l.text).join('\n'));
      if (!found.length) { setError('No lyrics found. Try a closer, sharper picture.'); setStatus('error'); return; }
      setSongs(found);
      setStatus('done');
    } catch (e) {
      setError(e?.message || 'Something went wrong reading the sheet.'); setStatus('error');
    }
  }, [readPicture]);

  // ── Input sources: drop, paste, file picker ────────────────────────────────
  const onDrop = useCallback((e) => {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) process(f);
  }, [process]);

  useEffect(() => {
    const onPaste = (e) => {
      if (busy) return;
      for (const item of e.clipboardData?.items || []) {
        if (item.kind === 'file') { const f = item.getAsFile(); if (f && isAccepted(f)) { process(f); return; } }
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [process, busy]);

  const openEditor = useCallback(() => {
    if (!result) return;
    onDone?.({
      title: result.title,
      author: result.author,
      copyright: result.copyright,
      sections: result.sections,
    });
  }, [result, onDone]);

  const reset = () => { setSongs([]); setPicked(0); setRawText(''); setError(''); setFileName(''); setStatus('idle'); };

  // Own the keyboard while open (operator transport keys stand down), trap Tab,
  // and let Esc close — except mid-operation, where closing would lose work.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || busy) return;
      e.preventDefault(); e.stopPropagation();
      onCloseRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [busy]);

  return createPortal(
    <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-center justify-center p-lg"
      onClick={busy ? undefined : onClose}>
      <div ref={trapRef} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        className="w-[560px] max-w-full bg-surface-container-low rounded-xl border border-outline-variant/30 shadow-2xl ring-1 ring-white/5 overflow-hidden">
        <div className="flex items-center gap-sm px-lg h-12 bg-surface-container-high border-b border-outline-variant/30">
          <span className="material-symbols-outlined text-primary">music_note</span>
          <span className="text-label-sm font-label-sm text-on-surface">Sheet Music to Song</span>
          {!busy && (
            <button onClick={onClose} title="Close" aria-label="Close" className="btn-icon ml-auto">
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>

        <div className="p-lg flex flex-col gap-md">
          {/* Drop zone (idle) */}
          {status === 'idle' && (
            <>
              <div
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                onClick={() => inputRef.current?.click()}
                className={`flex flex-col items-center justify-center gap-sm w-full px-md py-xl rounded-lg border-2 border-dashed transition-all cursor-pointer text-center
                  ${dragOver ? 'border-primary bg-primary/10' : 'border-outline-variant/50 bg-surface-container/60 hover:border-primary/60 hover:bg-surface-container'}`}>
                <span className="material-symbols-outlined text-[34px] text-primary">upload_file</span>
                <span className="text-body-md text-on-surface">Drop, paste, or click to choose sheet music</span>
                <span className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case">Image (PNG / JPG / WEBP) or PDF · up to {MAX_PAGES} pages</span>
              </div>
              <input ref={inputRef} type="file" accept="image/*,application/pdf,.pdf" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) process(f); }} />
              <p className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case leading-snug">Check the words before saving</p>
              {error && <p className="text-label-sm font-label-sm text-error">{error}</p>}
            </>
          )}

          {status === 'rendering' && <Centered icon="picture_as_pdf" spin>Rendering page{progress?.n ? ` · ${progress.i}/${progress.n}` : '…'}</Centered>}
          {status === 'ocr' && <Centered icon="document_scanner" spin>Reading sheet music{progress?.n ? ` · page ${progress.i}/${progress.n}` : '…'}</Centered>}

          {status === 'error' && (
            <div className="flex flex-col gap-md">
              <p className="text-label-sm font-label-sm text-error">{error}</p>
              <button onClick={reset}
                className="btn btn-secondary">
                Try another file
              </button>
            </div>
          )}

          {/* Result preview */}
          {status === 'done' && result && (
            <div className="flex flex-col gap-md">
              {songs.length > 1 && (
                <div role="group" aria-label="Songs on this page" className="flex gap-xs">
                  {songs.map((s, i) => (
                    <button key={i} onClick={() => setPicked(i)} aria-pressed={i === picked} title={s.title}
                      className={`btn btn-toggle btn-toggle-outline min-w-0 flex-1 ${i === picked ? 'is-on' : ''}`}>
                      <span className="truncate">{s.title || `Song ${i + 1}`}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-[2px]">
                <span className="text-label-sm font-label-sm text-on-surface-variant">Detected</span>
                <span className="text-body-lg text-on-surface font-medium truncate">{result.title || '(no title found)'}</span>
                {result.author && <span className="text-label-sm font-label-sm text-on-surface-variant tracking-normal normal-case truncate">{result.author.replace(/\n/g, ' · ')}</span>}
              </div>

              <div className="flex flex-wrap gap-xs">
                {result.sections.map((s, i) => (
                  <span key={i} className="px-sm py-[2px] rounded bg-surface-container-high text-label-sm font-label-sm text-on-surface-variant capitalize">
                    {s.type}
                  </span>
                ))}
                {!result.sections.length && <span className="text-label-sm font-label-sm text-error">No sections detected</span>}
              </div>

              <div className="max-h-40 overflow-y-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-sm flex flex-col gap-sm">
                {result.sections.map((s, i) => (
                  <div key={i}>
                    <div className="text-label-sm font-label-sm text-primary capitalize mb-[2px]">{s.type}</div>
                    <div className="text-body-md text-on-surface whitespace-pre-wrap leading-snug">{s.content}</div>
                  </div>
                ))}
              </div>

              <button onClick={() => setShowRaw((v) => !v)}
                className="btn btn-xs btn-ghost self-start">
                {showRaw ? 'Hide' : 'Show'} the text as read
              </button>
              {showRaw && (
                <pre className="max-h-32 overflow-y-auto rounded-lg border border-outline-variant/30 bg-surface-container-lowest p-sm text-label-sm text-on-surface-variant whitespace-pre-wrap">{rawText}</pre>
              )}

              <div className="flex gap-sm">
                <button onClick={reset}
                  className="btn btn-secondary flex-1">
                  Start over
                </button>
                <button onClick={openEditor}
                  className="btn btn-primary flex-[2]">
                  <span className="material-symbols-outlined text-[16px]">edit_note</span> Open in Song Editor
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

function Centered({ icon, spin, children }) {
  return (
    <div className="flex flex-col items-center justify-center gap-sm py-lg text-on-surface-variant">
      <span className={`material-symbols-outlined text-[32px] text-primary ${spin ? 'animate-spin' : ''}`}>{icon}</span>
      <p className="text-label-sm font-label-sm">{children}</p>
    </div>
  );
}
