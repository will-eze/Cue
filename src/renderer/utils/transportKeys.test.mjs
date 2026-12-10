// Unit tests for the operator transport-key safety rules (audit S2 / S4 / S5). Run with:
//   node src/renderer/utils/transportKeys.test.mjs
import { bareKeyAction, ignoreAutoRepeat, escapeAction, previewFollowsLive } from './transportKeys.js';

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
}

console.log(`transportKeys: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
