// Watches one NDI source on this machine and throws the picture away. Prints its size when it arrives, then how many frames a second.
const path = require('path');
const ndi = require(path.resolve(__dirname, `../../node_modules/@grandi/${process.platform}-${process.arch}`));
const HERE = require('os').hostname().toUpperCase(); // another computer may be running this too
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  ndi.initialize();
  const finder = await ndi.find({ showLocalSources: true });
  let source;
  while (!source) { source = finder.sources().find((s) => s.name.toUpperCase().startsWith(HERE) && s.name.includes(`(${process.argv[2]})`)); await wait(200); }
  const rx = await ndi.receive({ source: { name: source.name, urlAddress: source.urlAddress }, colorFormat: 2, bandwidth: 100, allowVideoFields: false, name: 'Bench viewer' });
  let said = false, n = 0, from = 0;
  setInterval(() => { if (said) console.log(`${(n / (Date.now() - from) * 1000).toFixed(1)} fps`); n = 0; from = Date.now(); }, 2000);
  for (;;) {
    try { const f = await rx.video(1000); if (f?.xres) { n++; if (!said) { said = true; console.log(f.xres, f.yres); } } } catch { await wait(50); }
  }
})();
