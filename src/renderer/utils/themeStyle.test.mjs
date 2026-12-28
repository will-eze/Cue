import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_STYLE, mergeSlideStyle, resolveLtStyle, changeStyle, shownStyle, resetStyle, ownStyle, storedStyle, isCompleteLook, hasOwnStyle, contentOnly, refChanges, refLook, isSeparate, separate, match, hasOwnWords, shownWords, setOwnWords, changeWords } from './themeStyle.js';

const theme = { fontFamily: 'Lato', color: '#ffeecc', bgCss: 'linear-gradient(#123,#456)', align: 'left', bold: true, ltBar: { color: '#000000', opacity: 0.8 }, lt: { fontSize: 54, form: 'box' } };
const other = { fontFamily: 'Cinzel', color: '#112233', align: 'center' };
const runs = [{ start: 0, end: 4, bold: true }];
const lower = (stored, th = theme) => { const s = resolveLtStyle(mergeSlideStyle(stored, th)); const { lt, matched, ...text } = s; return { ...DEFAULT_STYLE, ...text, form: lt?.form }; };
const full = (stored, th = theme) => { const { lt, matched, ltBar, accent, ...s } = { ...DEFAULT_STYLE, ...mergeSlideStyle(stored, th) }; return s; };
// null is "the usual" to the lower third (lt-core.js), so it counts as the default here.
const LT_SAME = ['fontFamily', 'fontSize', 'color', 'bold', 'italic', 'underline', 'align', 'ltBar', 'accent', 'form'];
const ltText = (stored, th) => { const s = lower(stored, th); return Object.fromEntries(LT_SAME.map((k) => [k, s[k] ?? DEFAULT_STYLE[k] ?? null])); };
const edit = (own, patch, screen = 'fullscreen', th = theme) => { const s = shownStyle(own, th, screen); return changeStyle(own, th, { ...s, ...(typeof patch === 'function' ? patch(s) : patch) }, screen); };
let n = 0; const ok = (name, fn) => { fn(); n++; };

ok('an empty style is the theme', () => {
  for (const s of [null, undefined, {}]) assert.deepEqual(mergeSlideStyle(s, theme) || {}, theme);
  assert.equal(mergeSlideStyle(null, null), null);
  assert.equal(storedStyle({}, []), null);
});
ok('one bold word keeps the theme', () => {
  const stored = JSON.parse(storedStyle({}, runs));
  assert.deepEqual(stored, { runs }); // an older Cue follows the theme with this too
  assert.deepEqual(mergeSlideStyle(stored, theme), { ...theme, runs });
});
ok('so does one saved by an older Cue, with every empty field', () => {
  const old = { ...DEFAULT_STYLE, runs };
  assert.deepEqual(mergeSlideStyle(old, theme), { ...theme, runs });
  assert.equal(hasOwnStyle(old), false);
  assert.deepEqual(ownStyle(old), {});
});
ok('an old look comes out exactly as it was', () => {
  for (const old of [{ ...DEFAULT_STYLE, color: '#ff0000' }, { ...DEFAULT_STYLE, ltBar: { color: '#000000' }, runs }, { bold: true, runs }, { ...DEFAULT_STYLE, textBox: { x: 1, y: 2, w: 3, h: 4 } },
    { ...DEFAULT_STYLE, textShadow: { enabled: false } }, { ...DEFAULT_STYLE, lt: { form: 'pill' } }, { ...DEFAULT_STYLE, maxLines: 2 }]) {
    assert.equal(mergeSlideStyle(old, theme), old); assert.ok(isCompleteLook(old) && hasOwnStyle(old));
  }
});
ok('after "Reset to theme", words and box stay', () => assert.deepEqual(mergeSlideStyle({ runs, textBox: { x: 1 } }, theme), { ...theme, runs, textBox: { x: 1 } }));

ok('a lower third change leaves the full screen identical, and follows the theme elsewhere', () => {
  let own = {};
  for (const patch of [{ fontSize: 40 }, { color: '#00ff00' }, { align: 'right' }, { bold: false }, { ltBar: null }, { accent: { enabled: true, color: '#fff' } }, { listStyle: 'disc' }, { underline: true }, (s) => ({ lt: { ...s.lt, form: undefined, anim: 'fade' } })]) {
    own = edit(own, patch, 'lowerthird'); assert.deepEqual(full(own), full(null)); assert.deepEqual(full(own, other), full(null, other));
  }
  assert.deepEqual(Object.keys(own).sort(), ['follow', 'lt']);
  const s = lower(own);
  assert.equal(s.fontSize, 40); assert.equal(s.bold, false); assert.equal(s.ltBar, null); assert.equal(s.listStyle, 'disc'); assert.equal(s.form, null); assert.equal(s.fontFamily, 'Lato');
  assert.equal(lower(own, other).fontFamily, 'Cinzel');
});
ok('a full-screen change leaves a separate lower third identical', () => {
  for (const start of [separate({}, theme), edit({}, { color: '#00ff00', fontSize: 40 }, 'lowerthird')]) {
    let own = start; const before = [ltText(own), ltText(own, other), ltText(own, null)];
    for (const patch of [{ color: '#ff0000' }, { fontFamily: 'Oswald' }, { bold: false }, { align: 'center' }, { underline: true }, { textBox: { x: 5, y: 5, w: 50, h: 50 } }, { listStyle: 'disc' }]) own = edit(own, patch);
    assert.deepEqual([ltText(own), ltText(own, other), ltText(own, null)], before);
    assert.equal(full(own).color, '#ff0000'); assert.equal(full(own).bold, false); assert.equal(full(own, other).fontFamily, 'Oswald');
  }
});
ok('until then the lower third matches: the words change on both, over the theme’s own lower third', () => {
  const th = { ...theme, lt: { ...theme.lt, color: '#ffff00' } }, own = edit(edit({}, { color: '#ff0000', listStyle: 'disc', bold: false }, 'fullscreen', th), { textBox: { x: 5, y: 5, w: 50, h: 50 } }, 'fullscreen', th), s = lower(own, th);
  assert.equal(isSeparate(own), false); assert.equal(own.lt, undefined);
  assert.equal(s.color, '#ff0000'); assert.equal(s.listStyle, 'disc'); assert.equal(s.bold, false); assert.equal(s.fontSize, 54); assert.equal(s.form, 'box');
});
ok('Match full screen off keeps what is there, on goes back to matching', () => {
  for (const start of [{}, edit({}, { color: '#ff0000', align: 'right' }), { ...DEFAULT_STYLE, color: '#ff0000', lt: { fontSize: 50, form: 'pill' } }]) {
    const off = separate(start, theme); assert.equal(isSeparate(off), true); assert.deepEqual(lower(off), lower(start)); assert.deepEqual(full(off), full(start));
    assert.deepEqual(match(off), start); assert.deepEqual(lower(JSON.parse(storedStyle(off))), lower(start)); assert.equal(separate(off, theme), off);
    const both = edit(off, { color: '#0000ff' }); assert.equal(lower(both).color, lower(start).color); assert.equal(lower(match(both)).color, '#0000ff'); assert.equal(lower(match(both)).form, lower(start).form);
    const lt = edit(off, { fontSize: 20 }, 'lowerthird'); assert.equal(lower(lt).fontSize, 20); assert.deepEqual(match(lt), start);
  }
});
ok('changing the lower third makes it separate from what it looked like', () => {
  const own = edit(edit({}, { color: '#ff0000' }), { align: 'right' }, 'lowerthird'), next = edit(own, { color: '#0000ff' });
  assert.equal(isSeparate(own), true); assert.equal(lower(own).color, '#ff0000'); assert.equal(lower(next).color, '#ff0000'); assert.equal(full(next).color, '#0000ff');
  assert.equal(edit(own, {}, 'lowerthird'), own); assert.deepEqual(edit({}, {}, 'lowerthird'), {});
});
ok('the same for an old look, which keeps everything else it had', () => {
  const old = { ...DEFAULT_STYLE, color: '#ff0000', fontFamily: 'Oswald' };
  const a = edit(old, { color: '#0000ff' }); assert.equal(lower(a).color, '#0000ff'); assert.equal(full(a).fontFamily, 'Oswald'); assert.equal(a.follow, undefined);
  const b = edit(a, { fontFamily: 'Inter' }, 'lowerthird'); assert.deepEqual(full(b), full(a)); assert.equal(lower(b).fontFamily, 'Inter');
  const c = edit(b, { color: '#00ff00' }); assert.equal(lower(c).color, '#0000ff'); assert.equal(full(c).color, '#00ff00');
  const loaded = { ...DEFAULT_STYLE, color: '#ff0000', lt: { color: '#ffff00', form: 'box' } }, d = edit(loaded, { color: '#0000ff', listStyle: 'disc' }); assert.equal(lower(d).color, '#0000ff'); assert.equal(lower(d).form, 'box'); assert.equal(lower(d).listStyle, 'disc');
});
ok('back to the theme’s value is no change', () => {
  assert.deepEqual(edit(edit({}, { italic: true }), { italic: false }), {});
  assert.deepEqual(edit(edit({}, { fontSize: 40 }, 'lowerthird'), { fontSize: 54 }, 'lowerthird'), separate({}, theme));
  assert.deepEqual(edit({}, {}), {});
});
ok('a dragged box is the only change that needs no mark; no box at all is a change', () => {
  assert.deepEqual(edit({}, { textBox: { x: 1, y: 1, w: 9, h: 9 } }), { textBox: { x: 1, y: 1, w: 9, h: 9 } });
  const boxed = { ...theme, textBox: { x: 9, y: 9, w: 9, h: 9 } }, own = edit({}, { textBox: null }, 'fullscreen', boxed);
  assert.deepEqual(own, { follow: true, textBox: null }); assert.equal(mergeSlideStyle(own, boxed).textBox, null);
});
ok('reset is per screen', () => {
  const own = edit(edit({}, { color: '#ff0000' }), { color: '#00ff00' }, 'lowerthird');
  assert.deepEqual(resetStyle(own), { follow: true, lt: { color: '#00ff00' } }); assert.deepEqual(resetStyle(own, 'lowerthird'), { follow: true, color: '#ff0000', lt: {} });
  const both = edit({}, { color: '#ff0000' }); assert.deepEqual(resetStyle(both), {}); assert.deepEqual(resetStyle(both, 'lowerthird'), { follow: true, color: '#ff0000', lt: {} }); assert.deepEqual(resetStyle(edit({}, { fontSize: 20 }, 'lowerthird'), 'lowerthird'), {});
  assert.equal(hasOwnStyle(separate({}, theme)), false); assert.equal(resetStyle(separate({}, theme)), null); assert.equal(resetStyle(separate({}, theme), 'lowerthird'), null);
  assert.equal(resetStyle({ textBox: { x: 1 } }, 'lowerthird'), null);
  assert.equal(resetStyle({}), null); assert.equal(resetStyle({}, 'lowerthird'), null);
  const old = { ...DEFAULT_STYLE, color: '#ff0000', ltBar: { color: '#123456' } }; assert.deepEqual(resetStyle(old), {});
  const half = resetStyle(old, 'lowerthird'); assert.equal(isCompleteLook(half), false); assert.deepEqual(ltText(half), ltText(null)); for (const th of [theme, other]) { const s = full(half, th); assert.equal(s.color, '#ff0000'); assert.equal(s.fontFamily, null); assert.equal(s.bgCss, null); assert.equal(s.bold, false); }
  const apart = resetStyle(separate(old, theme)); assert.deepEqual(ltText(apart), ltText(old)); assert.deepEqual(full(apart), full(null));
});
ok('an older Cue shows the words, and what it saves again is taken as it showed it', () => {
  const own = edit({}, { color: '#ff0000' }), back = { ...DEFAULT_STYLE, ...own, italic: true };
  assert.equal(mergeSlideStyle(back, theme), back);
  assert.deepEqual(mergeSlideStyle({ ...DEFAULT_STYLE, follow: true, runs }, theme), { ...theme, runs });
});
ok('an item’s own theme beats changes in the song', () => assert.deepEqual(mergeSlideStyle(contentOnly({ ...edit({}, { color: '#ff0000' }), runs }), theme), { ...theme, runs }));
ok('a full-screen list stays off the lower third', () => assert.equal(resolveLtStyle({ listStyle: 'disc', paragraphSpacing: 1 }).listStyle, undefined));

const refBase = { ...DEFAULT_STYLE, align: 'right' }, refEdit = (own, patch, screen) => changeStyle(own, null, { ...shownStyle(own, null, screen, refBase), ...patch }, screen, refBase);
ok('the reference line: an old one is unchanged, each screen edits alone', () => {
  const old = { ...DEFAULT_STYLE, align: 'center' }, big = { ...refBase, fontSize: 30, color: '#ff0000' };
  assert.equal(refLook(old, false), old); assert.equal(refLook(null, false), null);
  const own = refChanges(big, refBase); assert.deepEqual(own, { follow: true, fontSize: 30, color: '#ff0000' }); assert.equal(resolveLtStyle(refLook(own, false)).fontSize, 30);
  assert.equal(refLook(refChanges(old, refBase), false).align, 'center'); assert.equal(resolveLtStyle(refLook(refChanges(old, refBase), false)).align, 'center');
  const next = refEdit(own, { fontSize: 44 }, 'lowerthird'), look = refLook(next, false); assert.equal(look.fontSize, 30); assert.equal(resolveLtStyle(look).fontSize, 44);
  const both = refLook(refEdit({}, { fontSize: 60 }), false); assert.equal(both.fontSize, 60); assert.equal(resolveLtStyle(both).fontSize, 60);
  const fs1 = refLook(refEdit(separate({}, null), { fontSize: 60 }), false); assert.equal(fs1.fontSize, 60); assert.equal(resolveLtStyle(fs1).fontSize, null);
});
ok('in a rundown’s theme it takes the theme’s font and colour on both screens', () => {
  const own = refEdit(refEdit({}, { fontSize: 60, color: '#ff0000' }), { fontSize: 24, color: '#00ff00' }, 'lowerthird'), look = refLook(own, true, theme), l = resolveLtStyle(look);
  assert.equal(look.color, undefined); assert.equal(look.fontFamily, 'Lato'); assert.equal(look.fontSize, 60); assert.equal(l.fontSize, 24); assert.equal(l.color, undefined); assert.equal(l.fontFamily, 'Lato');
  assert.deepEqual(refLook(null, true, theme), { fontFamily: 'Lato' });
  assert.equal(resolveLtStyle(refLook(own, true, { ...theme, refStyle: { fontSize: 33 } })).fontSize, 33);
});
ok('a theme’s lower third has words of its own, and the full screen’s stay as they are', () => {
  const red = { ...DEFAULT_STYLE, bgCss: 'linear-gradient(#700,#a00)', fontFamily: 'Lato', color: '#ffffff', bold: true, ltBar: null, lt: { form: 'box' } };
  assert.equal(hasOwnWords(red), false); assert.equal(changeWords(red, shownWords(red)), red);
  const own = changeWords(red, { ...shownWords(red), color: '#ffcc00', align: 'left', fontSize: 44, textStroke: { enabled: true, color: '#000000', width: 3 } }), l = resolveLtStyle(own);
  assert.equal(hasOwnWords(own), true); assert.deepEqual([l.color, l.align, l.fontSize, l.textStroke.width, l.fontFamily, l.bold], ['#ffcc00', 'left', 44, 3, 'Lato', true]);
  assert.deepEqual([own.color, own.align, own.fontSize, own.bgCss, own.lt.form], ['#ffffff', 'center', null, red.bgCss, 'box']);
  assert.equal(resolveLtStyle({ ...own, bold: false, fontFamily: 'Cinzel' }).fontFamily, 'Lato'); // the full screen no longer moves it
  assert.deepEqual(setOwnWords(own, false).lt, { form: 'box' }); assert.equal(setOwnWords(setOwnWords({ ...red, lt: null }, true), false).lt, null);
  const old = { ...red, lt: { color: '#00ff00' } }, next = changeWords(old, { ...shownWords(old), bold: false }); // an older theme that only had a colour
  assert.deepEqual(next.lt, { color: '#00ff00', bold: false }); assert.equal(resolveLtStyle({ ...next, fontFamily: 'Cinzel' }).fontFamily, 'Cinzel');
});
ok('the output’s copy of the resolver is the same, word for word', () => {
  const block = (f) => { const t = fs.readFileSync(new URL(f, import.meta.url), 'utf8'), m = /const LT_OVERRIDE_KEYS[\s\S]*?\n( *)\/\/ ── end of the shared block/.exec(t); return m && m[0].split('\n').map((l) => l.slice(m[1].length && l.startsWith(m[1]) ? m[1].length : 0)).join('\n'); };
  assert.ok(block('./themeStyle.js')); assert.equal(block('../../output/lt-core.js'), block('./themeStyle.js'));
});
console.log(`themeStyle: ${n} passed`);
