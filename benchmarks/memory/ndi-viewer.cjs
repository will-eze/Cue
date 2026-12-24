// Watches one NDI source on this machine and throws the picture away. Prints once when it arrives.
const path = require('path');
const ndi = require(path.resolve(__dirname, `../../node_modules/@grandi/${process.platform}-${process.arch}`));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  ndi.initialize();
  const finder = await ndi.find({ showLocalSources: true });
  let source;
  while (!source) { source = finder.sources().find((s) => s.name.includes(`(${process.argv[2]})`)); await wait(200); }
  const rx = await ndi.receive({ source: { name: source.name, urlAddress: source.urlAddress }, colorFormat: 2, bandwidth: 100, allowVideoFields: false, name: 'Bench viewer' });
  for (let said = false; ;) {
    try { const f = await rx.video(1000); if (f?.xres && !said) { said = true; console.log(f.xres, f.yres); } } catch { await wait(50); }
  }
})();
