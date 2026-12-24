// Bundles the Paper shaders Cue uses into one plain script for the output windows (they can't import packages).
//   node scripts/motion/build.mjs      after changing the list below or the version of @paper-design/shaders
import { build } from 'esbuild';
import fs from 'node:fs';
const ROOT = new URL('../../', import.meta.url).pathname, P = ROOT + 'node_modules/@paper-design/shaders/';
const USED = ['mesh-gradient', 'warp', 'grain-gradient', 'god-rays', 'smoke-ring', 'metaballs', 'neuro-noise', 'simplex-noise', 'voronoi', 'dot-orbit', 'spiral'];
const name = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase()) + 'FragmentShader';
const { version } = JSON.parse(fs.readFileSync(P + 'package.json'));
await build({
  stdin: { resolveDir: ROOT, contents: `import { vertexShaderSource as vertex } from '${P}dist/vertex-shader.js'; import { getShaderNoiseTexture as noise } from '${P}dist/get-shader-noise-texture.js';
${USED.map((s) => `import { ${name(s)} } from '${P}dist/shaders/${s}.js';`).join('\n')}
window.CuePaperShaders = { vertex, noise, fragment: { ${USED.map((s) => `'${s}': ${name(s)}`).join(', ')} } };` },
  bundle: true, format: 'iife', minifyWhitespace: true, legalComments: 'none', outfile: ROOT + 'src/output/motion-shaders.js',
  banner: { js: `/* Made by scripts/motion/build.mjs, don't edit. Paper Shaders ${version}, https://github.com/paper-design/shaders\n   ${fs.readFileSync(P + 'NOTICE', 'utf8').trim().split(/\n+/).join('. ')}\n   Licensed under the Apache License 2.0: https://www.apache.org/licenses/LICENSE-2.0 */` },
});
console.log('src/output/motion-shaders.js', Math.round(fs.statSync(ROOT + 'src/output/motion-shaders.js').size / 1024), 'KB');
