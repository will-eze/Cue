## 2. Tech Stack — Exact Versions

| Package | Version | Notes |
|---|---|---|
| `electron` | **42.4.1** | Pinned. Bump requires `npm run rebuild` to recompile native addons. |
| `better-sqlite3` | 12.11.1 | Synchronous SQLite. Must rebuild on Electron bump. |
| `react` / `react-dom` | 18.3.1 | — |
| `vite` | 5.4.21 | — |
| `@electron-forge/cli` | 7.11.2 | Packaging. `npm start` = dev. `npm run make` = distributable. |
| `@base-ui/react` | 1.10.0 | Unstyled pop-up behaviour (focus, keyboard, ARIA) behind `src/renderer/ui/kit.jsx`. Only `dialog` is imported. Vite-bundled, no packaging impact. |
| `@dnd-kit/core` | 6.1.0 | Drag-to-reorder in rundown panel and song editor. |
| `@dnd-kit/sortable` | 8.0.0 | — |
| `react-window` | 1.8.11 | Virtualised song list. |
| `@dnd-kit/utilities` | 3.2.2 | `CSS.Transform` helper for the sortable slide/section lists. |
| `pdfjs-dist` | **4.10.38** | PowerPoint import: rasterises the LibreOffice-converted PDF to per-slide images in the **renderer** (needs a DOM canvas). **Pinned to v4** — v5/v6 call `Promise.try` natively (Chromium 134+); on an older Chromium the worker throws and the import hangs forever. The current Electron has it, but v5/v6 are untested in Cue. Also supplies sheet-music text with its place on the page (`extractPdfPieces`). Worker loaded via Vite `?worker` + `GlobalWorkerOptions.workerPort` (a `?url` workerSrc silently falls back to a slow main-thread "fake worker"). Bundled into the renderer (not externalized) → no `forge.config.js` change. |
| `qrcode` | 1.5.4 | Renders the Remote Output / control pairing QR codes locally to a data-URL in `RemoteSettings.jsx`. Vite-bundled into the renderer — no native/packaging/CSP impact. |
| `tailwindcss` | 3.4.19 | Operator UI styling. |
| `tar` | 6.2.1 | node-tar. Reads/writes the gzipped-tar `.cuebackup` bundle (backup/restore). Externalized in `vite.main.config.js`. |
| `grandi` | installed | NDI output. ESM-only; loaded at runtime via `createRequire` to bypass Vite's CJS bundler. Platform binaries: `@grandi/darwin-arm64`, `@grandi/darwin-x64`, `@grandi/win32-x64`, etc. Listed in `forge.config.js` `rebuildConfig.extraModules` and `vite.main.config.js` `external`. |
| `onnxruntime-node` | 1.24.3 | Native ONNX runtime in main: Whisper (via `@huggingface/transformers` 4.2.0) and the sheet-music line reader. In the `packageAfterPrune` closure, pruned to the build's platform. |

---
