import assert from 'node:assert';
import { TEXT_LAYOUTS, layoutOf, withLayout } from './text-layouts.js';
for (const l of TEXT_LAYOUTS) {
  const s = withLayout({ color: '#fff', treatment: { scrim: 'left', scrimStrength: 0.8, grain: 0.1 } }, l.id);
  assert.equal(layoutOf(s), l.id); assert.equal(s.color, '#fff');
  assert.deepEqual(s.treatment, { scrim: l.shade || 'left', scrimStrength: 0.8, grain: 0.1 });
}
assert.equal(layoutOf(null), 'centre'); assert.equal(layoutOf({ align: 'right' }), null);
assert.equal(withLayout({ treatment: { scrim: 'flat' } }, 'top').treatment.scrim, 'flat'); // an even shade has no side
const same = { align: 'left' }; assert.equal(withLayout(same, 'nonsense'), same);
console.log('text layouts: all passed');
