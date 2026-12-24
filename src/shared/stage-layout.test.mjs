// Every setting the Stage layout editor offers must survive being saved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeStageLayout, DEFAULT_STAGE_LAYOUT } from './stage-layout.js';

const save = (e) => normalizeStageLayout({ elements: [{ id: 'a', x: 1, y: 2, w: 30, h: 12, ...e }] }).elements[0];
const editor = fs.readFileSync(new URL('../renderer/components/StageLayoutEditor.jsx', import.meta.url), 'utf8');
const types = JSON.parse(editor.match(/const TYPE_ORDER = (\[.*?\])/)[1].replaceAll("'", '"'));
assert.equal(types.length, 8);
for (const type of types) {
  const cases = editor.slice(editor.indexOf(`case '${type}':`)); // its controls, down to the first `default`
  const controls = cases.slice(0, cases.indexOf(');\n'));
  const set = { align: 'right' };
  if (/fitToggle/.test(controls)) Object.assign(set, { fit: 'fixed', fontPx: 77 });
  for (const [, k] of controls.matchAll(/numInput\('(\w+)'\)/g)) set[k] = 77;
  for (const [, k] of controls.matchAll(/textInput\('(\w+)'/g)) set[k] = 'kept';
  for (const [, k] of controls.matchAll(/colorInput\('(\w+)'\)/g)) set[k] = '#123456';
  for (const [, k] of controls.matchAll(/toggle\('(\w+)'/g)) set[k] = false;
  if (/labelField/.test(controls)) set.label = 'kept';
  assert.ok(Object.keys(set).length > 1, `${type}: found no controls to check`);
  const got = save({ type, ...set });
  for (const [k, v] of Object.entries(set)) assert.equal(got[k], v, `${type}.${k} is lost when saved`);
}
assert.equal(save({ type: 'message' }).fontPx, 28);
assert.equal(save({ type: 'clock', fontPx: 'x', fit: 'odd', label: 5 }).fontPx, 48);
assert.equal(save({ type: 'nonsense' }).type, 'clock'); // nothing usable: the default layout
assert.equal(normalizeStageLayout(null).elements.length, DEFAULT_STAGE_LAYOUT.elements.length);
console.log(`stage layout: every setting of ${types.length} elements survives a save`);
