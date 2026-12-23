// Unit tests for the operator transport-key safety rules (audit S2 / S4 / S5). Run with:
//   node src/renderer/utils/transportKeys.test.mjs
import { textSizeKey, stepTextSize, bareKeyAction, modKeyAction, ignoreAutoRepeat, escapeAction, previewFollowsLive,
  spaceStopsBefore, spaceBoundary, isHeaderItem, nextAirableIndex, previewMovesWithLive, stopKindWord, spaceHint } from './transportKeys.js';

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const ARMED = { go: 'g', logo: 'l', armBare: true };
const DISARMED = { go: 'g', logo: 'l', armBare: false };

// ── S2: no Outputs key ───────────────────────────────────────────────────────
ok('bare o does nothing (armed)', bareKeyAction('o', ARMED) === null);
ok('bare O does nothing (armed)', bareKeyAction('O', ARMED) === null);
ok('bare o does nothing (disarmed)', bareKeyAction('o', DISARMED) === null);
ok('legacy sc.live is ignored', bareKeyAction('o', { ...ARMED, live: 'o' }) === null);
ok('legacy sc.live on another key is ignored', bareKeyAction('x', { ...ARMED, live: 'x' }) === null);
for (const k of 'abcdefhijkmnopqrtuvwxyz') {
  const a = bareKeyAction(k, ARMED);
  ok(`bare ${k} is not an outputs action`, a === null || a === 'search');
}

// ── the bare transport keys that remain ──────────────────────────────────────
ok('space → next live', bareKeyAction(' ', ARMED) === 'nextLive');
ok('↓ → next preview', bareKeyAction('ArrowDown', ARMED) === 'nextPreview');
ok('↑ → prev preview', bareKeyAction('ArrowUp', ARMED) === 'prevPreview');
ok('Esc → escape (armed)', bareKeyAction('Escape', ARMED) === 'escape');
ok('Esc → escape (disarmed: escapeAction decides)', bareKeyAction('Escape', DISARMED) === 'escape');
ok('g → go when armed', bareKeyAction('g', ARMED) === 'go');
ok('G (shift) → go when armed', bareKeyAction('G', ARMED) === 'go');
ok('g → disarmed notice when disarmed', bareKeyAction('g', DISARMED) === 'disarmedGo');
ok('l → logo (never gated)', bareKeyAction('l', DISARMED) === 'logo');
ok('s → search', bareKeyAction('s', ARMED) === 'search' && bareKeyAction('S', ARMED) === 'search');
ok('custom GO key honoured', bareKeyAction('b', { ...ARMED, go: 'b' }) === 'go' && bareKeyAction('g', { ...ARMED, go: 'b' }) === null);
ok('unknown key → null', bareKeyAction('z', ARMED) === null);
ok('missing sc tolerated', bareKeyAction('g') === null && bareKeyAction(' ') === 'nextLive');

// ── held keys don't repeat the toggles ───────────────────────────────────────
ok('held Esc ignored', ignoreAutoRepeat('escape'));
ok('held GO ignored', ignoreAutoRepeat('go') && ignoreAutoRepeat('disarmedGo'));
ok('held Logo ignored', ignoreAutoRepeat('logo'));
ok('held Space still steps', !ignoreAutoRepeat('nextLive'));
ok('held arrows still step', !ignoreAutoRepeat('nextPreview') && !ignoreAutoRepeat('prevPreview'));

// ── S5: Esc with a selection clears first ────────────────────────────────────
const CLEAR = { clear: true, clearGraphics: false, deselect: false, flashDisarmed: false };
const DESELECT = { clear: false, clearGraphics: false, deselect: true, flashDisarmed: false };
const CLEAR_ALL = { clear: true, clearGraphics: true, deselect: false, flashDisarmed: false };
ok('selection + words on screen → clears (no hidden precondition)',
  same(escapeAction({ hasSelection: true, displayMode: 'content', armed: true }), CLEAR));
ok('selection + logo up → clears', same(escapeAction({ hasSelection: true, displayMode: 'logo', armed: true }), CLEAR));
ok('selection + already cleared → only deselects (no un-clear)',
  same(escapeAction({ hasSelection: true, displayMode: 'cleared', armed: true }), DESELECT));
ok('selection + nothing aired yet → deselects', same(escapeAction({ hasSelection: true, displayMode: 'idle', armed: true }), DESELECT));
ok('no selection + content → clears', same(escapeAction({ hasSelection: false, displayMode: 'content', armed: true }), CLEAR));
ok('no selection + cleared → clear again (S1: idempotent, main force-clears)', same(escapeAction({ hasSelection: false, displayMode: 'cleared', armed: true }), CLEAR));
{
  // Panic double-press with a selection: press 1 clears, press 2 (screen now cleared) deselects.
  const p1 = escapeAction({ hasSelection: true, displayMode: 'content', armed: true });
  const p2 = escapeAction({ hasSelection: !p1.deselect, displayMode: p1.clear ? 'cleared' : 'content', armed: true });
  ok('double Esc with a selection = clear, then deselect (never un-clear)', p1.clear && !p2.clear && p2.deselect);
}
ok('disarmed + selection → deselect + notice, no clear',
  same(escapeAction({ hasSelection: true, displayMode: 'content', armed: false }), { clear: false, clearGraphics: false, deselect: true, flashDisarmed: true }));
ok('disarmed + no selection → notice only',
  same(escapeAction({ hasSelection: false, displayMode: 'content', armed: false }), { clear: false, clearGraphics: false, deselect: false, flashDisarmed: true }));
ok('defaults → clear', same(escapeAction(), CLEAR));

// ── S1: Shift+Esc clears everything; the Esc key never un-clears ─────────────
ok('Shift+Esc → escapeAll', bareKeyAction('Escape', ARMED, { shift: true }) === 'escapeAll');
ok('Shift+Esc → escapeAll even disarmed (escapeAction decides)', bareKeyAction('Escape', DISARMED, { shift: true }) === 'escapeAll');
ok('plain Esc with mods {} → escape', bareKeyAction('Escape', ARMED, {}) === 'escape');
ok('Shift does not change other keys', bareKeyAction('G', ARMED, { shift: true }) === 'go' && bareKeyAction(' ', ARMED, { shift: true }) === 'nextLive');
ok('held Shift+Esc ignored', ignoreAutoRepeat('escapeAll'));
ok('Shift+Esc clears words + graphics', same(escapeAction({ all: true, displayMode: 'content', armed: true }), CLEAR_ALL));
ok('Shift+Esc with a selection still clears all (no deselect stop)',
  same(escapeAction({ all: true, hasSelection: true, displayMode: 'cleared', armed: true }), CLEAR_ALL));
ok('Shift+Esc from idle still clears graphics', escapeAction({ all: true, displayMode: 'idle', armed: true }).clearGraphics);
ok('Shift+Esc disarmed → notice only, keeps the selection',
  same(escapeAction({ all: true, hasSelection: true, displayMode: 'content', armed: false }), { clear: false, clearGraphics: false, deselect: false, flashDisarmed: true }));
{
  // Panic mash with no selection: every press asks to clear, none restores.
  let mode = 'content';
  const presses = [];
  for (let i = 0; i < 4; i++) {
    const a = escapeAction({ displayMode: mode, armed: true });
    presses.push(a.clear);
    if (a.clear) mode = 'cleared'; // main force-clear: never back to content
  }
  ok('four Esc presses: all clear, screen stays cleared', presses.every(Boolean) && mode === 'cleared');
}

// ── S4: preview following live ───────────────────────────────────────────────
ok('same rundown item → following', previewFollowsLive(12, 12));
ok('different items → not following', !previewFollowsLive(12, 13));
ok('nothing live → not following', !previewFollowsLive(12, null));
ok('scripture preview + scripture live (both null) → not following', !previewFollowsLive(null, null));
ok('undefined ids → not following', !previewFollowsLive(undefined, undefined));


// ── S6: ⌘/Ctrl GO and Clear, the always-on safe path ─────────────────────────
ok('⌘G → go', modKeyAction({ key: 'g' }) === 'go');
ok('⌘G with caps lock (G) → go', modKeyAction({ key: 'G' }) === 'go');
ok('⌘⇧G is not GO (reserved)', modKeyAction({ key: 'G', shift: true }) === null);
ok('⌘. → clear', modKeyAction({ key: '.', code: 'Period' }) === 'clear');
ok('⌘⇧. (key ">") → clearAll', modKeyAction({ key: '>', code: 'Period', shift: true }) === 'clearAll');
ok('⌘⇧. by code alone → clearAll', modKeyAction({ key: 'Unidentified', code: 'Period', shift: true }) === 'clearAll');
ok('⌘C is NEVER clear (copy)', modKeyAction({ key: 'c', code: 'KeyC' }) === null);
ok('⌘X / ⌘V / ⌘Z untouched', [['x', 'KeyX'], ['v', 'KeyV'], ['z', 'KeyZ']].every(([key, code]) => modKeyAction({ key, code }) === null));
ok('⌘L is not Logo (bare L never gated)', modKeyAction({ key: 'l' }) === null);
ok('⌘O is not an outputs key', modKeyAction({ key: 'o' }) === null);
ok('empty event tolerated', modKeyAction() === null);
ok('held ⌘G / ⌘. ignored', ignoreAutoRepeat('go') && ignoreAutoRepeat('clear') && ignoreAutoRepeat('clearAll'));

// ── S3: Space at an item boundary ────────────────────────────────────────────
{
  const song = { id: 1, item_type: 'song' };
  const scrip = { id: 2, item_type: 'scripture' };
  const video = { id: 3, item_type: 'media', asset: { type: 'video', filename: 'Notices.mp4' } };
  const image = { id: 4, item_type: 'media', asset: { type: 'image' } };
  const yt = { id: 5, item_type: 'youtube' };
  const cam = { id: 6, item_type: 'live-input' };
  const deck = { id: 7, item_type: 'presentation' };
  const slide = { id: 8, item_type: 'slide' };
  for (const it of [video, image, yt, cam]) ok(`Space stops before ${it.item_type}/${it.asset?.type || ''}`, spaceStopsBefore(it));
  for (const it of [song, scrip, deck, slide]) ok(`Space crosses into ${it.item_type}`, !spaceStopsBefore(it));
  ok('null item never stops', !spaceStopsBefore(null));

  const items = [song, scrip, video, deck, yt, cam, slide];
  ok('song → scripture crosses', spaceBoundary(items, 1).action === 'cross' && spaceBoundary(items, 1).next === scrip);
  ok('scripture → video stops', spaceBoundary(items, 2).action === 'stop' && spaceBoundary(items, 2).next === video);
  ok('video → deck crosses (leaving media is fine)', spaceBoundary(items, 3).action === 'cross');
  ok('deck → YouTube stops', spaceBoundary(items, 7).action === 'stop');
  ok('YouTube → camera stops', spaceBoundary(items, 5).action === 'stop');
  ok('last item → end', same(spaceBoundary(items, 8), { action: 'end', next: null }));
  ok('scripture-live (null id) → none', spaceBoundary(items, null).action === 'none');
  ok('unknown id → none', spaceBoundary(items, 99).action === 'none');
  ok('no items → none', spaceBoundary(undefined, 1).action === 'none');

  ok('preview following live moves along', previewMovesWithLive(1, 1));
  ok('empty preview moves along', previewMovesWithLive(null, 1) && previewMovesWithLive(undefined, 1));
  ok('a different staged item is never clobbered', !previewMovesWithLive(4, 1));

  ok('kind: video', stopKindWord(video) === 'video');
  ok('kind: image', stopKindWord(image) === 'image');
  ok('kind: youtube', stopKindWord(yt) === 'YouTube clip');
  ok('kind: live input', stopKindWord(cam) === 'live input');
  ok('kind: media without asset', stopKindWord({ item_type: 'media' }) === 'media');

  ok('hint: cross', same(spaceHint({ action: 'cross', next: scrip }, 'John 3:16'), { tone: 'cross', text: 'Space → John 3:16' }));
  const h = spaceHint({ action: 'stop', next: video }, 'Notices.mp4');
  ok('hint: stop names the kind + GO', h.tone === 'stop' && /video Notices\.mp4/.test(h.text) && /GO/.test(h.text));
  ok('hint: end', spaceHint({ action: 'end', next: null }).tone === 'end');
  ok('hint: none → null', spaceHint({ action: 'none', next: null }) === null && spaceHint(null) === null);
  ok('hint: missing label falls back', /the next item/.test(spaceHint({ action: 'cross', next: song }, '').text));
}

// ── W2: section headers are stepped over ─────────────────────────────────────
{
  const H1 = { id: 10, item_type: 'header', content: 'Worship' };
  const A = { id: 11, item_type: 'song' };
  const H2 = { id: 12, item_type: 'header', content: 'Word' };
  const H3 = { id: 13, item_type: 'header', content: 'Notices' };
  const V = { id: 14, item_type: 'media', asset: { type: 'video' } };
  const B = { id: 15, item_type: 'scripture' };
  const H4 = { id: 16, item_type: 'header', content: 'End' };
  const items = [H1, A, H2, H3, V, B, H4];
  ok('isHeaderItem', isHeaderItem(H1) && !isHeaderItem(A) && !isHeaderItem(null));
  ok('first airable skips a leading header', nextAirableIndex(items, -1, 1) === 1);
  ok('next airable skips two headers', nextAirableIndex(items, 1, 1) === 4);
  ok('prev airable skips two headers', nextAirableIndex(items, 4, -1) === 1);
  ok('prev from the first airable → none (only a header above)', nextAirableIndex(items, 1, -1) === -1);
  ok('next past a trailing header → none', nextAirableIndex(items, 5, 1) === -1);
  ok('all headers → none', nextAirableIndex([H1, H2], -1, 1) === -1);
  ok('bad list → none', nextAirableIndex(null, -1, 1) === -1);
  ok('Space from a song over headers stops before the video', same(spaceBoundary(items, 11), { action: 'stop', next: V }));
  ok('Space from the video crosses into scripture', spaceBoundary(items, 14).next === B && spaceBoundary(items, 14).action === 'cross');
  ok('only a header left → end of rundown', same(spaceBoundary(items, 15), { action: 'end', next: null }));
  ok('a header is never a Space target', ![10, 11, 12, 13, 14, 15, 16].some((id) => isHeaderItem(spaceBoundary(items, id).next)));
}

// ── text size on screen: ⌥+ / ⌥− / ⌥0 ──
{
  ok('mac ⌥+ arrives as ≠', textSizeKey({ key: '≠', code: 'Equal' }) === 1);
  ok('mac ⌥− arrives as an en dash', textSizeKey({ key: '–', code: 'Minus' }) === -1);
  ok('German − key', textSizeKey({ key: '-', code: 'Slash' }) === -1);
  ok('⌥0 is back to 100%', textSizeKey({ key: 'º', code: 'Digit0' }) === 0);
  ok('other Alt keys do nothing', textSizeKey({ key: '©', code: 'KeyG' }) === null);
  ok('steps land on tens', stepTextSize(83, 1, 50, 200) === 90 && stepTextSize(83, -1, 50, 200) === 80 && stepTextSize(90, 1, 50, 200) === 100);
  ok('steps stop at the limits', stepTextSize(50, -1, 50, 200) === 50 && stepTextSize(200, 1, 50, 200) === 200);
  ok('reset', stepTextSize(140, 0, 50, 200) === 100);
}

// ── the shared shortcut list (? overlay + Settings) no longer offers an Outputs key ──
globalThis.window = { cue: { platform: 'darwin' } };
const { shortcutGroups } = await import('./shortcuts.js');
{
  const rows = shortcutGroups({ go: 'g', logo: 'l', live: 'o' }).flatMap((g) => g.rows);
  ok('no row mentions turning outputs on/off', !rows.some((r) => /outputs? on or off|output toggle/i.test(r.desc)));
  ok('no row binds a bare O', !rows.some((r) => r.keys.length === 1 && r.keys[0] === 'O'));
  const esc = rows.find((r) => r.keys[0] === 'Esc');
  ok('Esc copy says graphics stay up (no "Clear all outputs")', esc && /graphics stay/.test(esc.desc) && !/all outputs/i.test(esc.desc));
  ok('arrow copy warns about following live', rows.some((r) => r.keys[0] === '↓' && /following live/i.test(r.desc)));
  ok('list offers ⌘G as GO with Hotkeys off', rows.some((r) => r.keys[0] === '⌘G' && /GO/.test(r.desc) && /Hotkeys off/.test(r.desc)));
  ok('list offers ⌘. as Clear', rows.some((r) => r.keys[0] === '⌘.' && /Clear/.test(r.desc)));
  ok('list offers ⇧Esc clear everything', rows.some((r) => r.keys[0] === '⇧Esc' && /everything/i.test(r.desc)));
  ok('no row binds ⌘C to Clear', !rows.some((r) => r.keys.includes('⌘C') && /clear/i.test(r.desc)));
}

console.log(`transportKeys: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
