// Unit tests for the transport-bar status chips. Run with:
//   node src/shared/operator-status.test.mjs
import {
  formatElapsed, formatTimer, streamChip, quietIn, stageTimerRemaining, stageChip, graphicsOnAir, graphicsOnAirSlots,
} from './operator-status.js';

let pass = 0, fail = 0;
const ok = (label, cond) => { if (cond) pass++; else { fail++; console.error(`✗ ${label}`); } };

const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const NOW = 1_800_000_000_000;

// ── formatElapsed / formatTimer ──────────────────────────────────────────────
ok('elapsed 0 → 0:00', formatElapsed(0) === '0:00');
ok('elapsed 65s → 1:05', formatElapsed(65 * SEC) === '1:05');
ok('elapsed 1h12m4s → 1:12:04', formatElapsed(HOUR + 12 * MIN + 4 * SEC) === '1:12:04');
ok('elapsed negative clamps', formatElapsed(-5000) === '0:00');
ok('timer 252 → 04:12', formatTimer(252) === '04:12');
ok('timer -5 → -00:05', formatTimer(-5) === '-00:05');

// ── streamChip ───────────────────────────────────────────────────────────────
ok('idle → null', streamChip({ active: false, state: 'idle' }, NOW) === null);
ok('no status → null', streamChip(null, NOW) === null);
{
  const c = streamChip({ active: true, state: 'live', startedAt: NOW - (HOUR + 12 * MIN + 4 * SEC) }, NOW);
  ok('live → red with elapsed', c.tone === 'live' && c.label === 'Streaming 1:12:04');
}
ok('live without anchor → plain label', streamChip({ active: true, state: 'live' }, NOW).label === 'Streaming');
ok('reconnecting → warn', streamChip({ active: true, state: 'reconnecting' }, NOW).tone === 'warn');
ok('reconnecting label', streamChip({ active: true, state: 'reconnecting' }, NOW).label === 'Reconnecting…');
ok('was live → how long it has been off', streamChip({ active: true, state: 'reconnecting', offSince: NOW - 45 * SEC }, NOW).label === 'Stream off for 0:45, reconnecting');
ok('and still while it tries again', streamChip({ active: true, state: 'starting', offSince: NOW - 65 * SEC }, NOW).label === 'Stream off for 1:05, reconnecting');
ok('nothing on yet → now', quietIn({ displayMode: 'idle', outputsEnabled: true }) === 0);
ok('during a service → not now', quietIn({ displayMode: 'content', outputsEnabled: true }) === null && quietIn({ displayMode: 'cleared', outputsEnabled: true }) === null);
ok('outputs off → after a minute', quietIn({ displayMode: 'content', outputsEnabled: false }) === 60000);
ok('streaming → not now', quietIn({ displayMode: 'idle', outputsEnabled: false, streaming: true }) === null);
ok('starting → warn', streamChip({ active: true, state: 'starting' }, NOW).tone === 'warn');
ok('error while active → error', streamChip({ active: true, state: 'error' }, NOW).tone === 'error');
ok('ended with error → Stream stopped', streamChip({ active: false, state: 'error' }, NOW, true).label === 'Stream stopped');
ok('inactive error not flagged → null', streamChip({ active: false, state: 'error' }, NOW, false) === null);

// ── stage timer / message ────────────────────────────────────────────────────
{
  const t = { totalSeconds: 600, remainingSeconds: 300, running: true, startedAt: NOW - 48 * SEC };
  ok('running remaining recomputed', Math.round(stageTimerRemaining(t, NOW)) === 252);
  const c = stageChip(t, '', [], NOW);
  ok('running → timer text', c.timerText === '04:12' && !c.overrun && !c.messageUp);
}
{
  const t = { totalSeconds: 60, remainingSeconds: 10, running: true, startedAt: NOW - 15 * SEC };
  const c = stageChip(t, '', [], NOW);
  ok('overrun flagged', c.overrun && c.timerText === '-00:05');
}
{
  const t = { totalSeconds: 600, remainingSeconds: 300, running: false, startedAt: null };
  ok('paused → no timer text', stageChip(t, '', [], NOW).timerText === null);
  ok('never set → no timer text', stageChip({ totalSeconds: 0, running: true, startedAt: NOW }, '', [], NOW).timerText === null);
}
ok('typed message → dot', stageChip(null, 'Wrap up', [], NOW).messageUp === true);
ok('whitespace message → no dot', stageChip(null, '   ', [], NOW).messageUp === false);
ok('active scheduled → dot', stageChip(null, '', [{ id: 1, text: 'x', showAt: NOW - SEC, clearAt: null }], NOW).messageUp === true);
ok('future scheduled → no dot', stageChip(null, '', [{ id: 1, text: 'x', showAt: NOW + MIN, clearAt: null }], NOW).messageUp === false);
ok('expired scheduled → no dot', stageChip(null, '', [{ id: 1, text: 'x', showAt: NOW - 2 * MIN, clearAt: NOW - MIN }], NOW).messageUp === false);

// ── graphicsOnAir ────────────────────────────────────────────────────────────
const empty = { screen: null, ndi: null, stream: null };
ok('nothing → 0', graphicsOnAir({ nameTitle: empty, ticker: empty, custom: empty, countdown: empty }) === 0);
ok('null overlay → 0', graphicsOnAir(null) === 0);
{
  const o = {
    nameTitle: { screen: { id: 4, name: 'Pastor' }, ndi: { id: 4, name: 'Pastor' }, stream: null },
    ticker: { screen: null, ndi: { text: 'quick' }, stream: { text: 'quick' } },
    custom: empty,
    countdown: { screen: null, ndi: null, stream: { id: 9 } },
  };
  ok('same id on two kinds counts once; ad-hoc once per slot', graphicsOnAir(o) === 3);
}
{
  // Two different graphics sharing a body are still two graphics (id match, not text).
  const o = { nameTitle: { screen: { id: 1, name: 'Same' }, ndi: { id: 2, name: 'Same' }, stream: null } };
  ok('different ids, same text → 2', graphicsOnAir(o) === 2);
}

// ── graphicsOnAirSlots ───────────────────────────────────────────────────────
ok('slots: null overlay → []', graphicsOnAirSlots(null).length === 0);
ok('slots: empty → []', graphicsOnAirSlots({ nameTitle: empty, ticker: empty, custom: empty, countdown: empty }).length === 0);
{
  const o = {
    nameTitle: empty,
    ticker: { screen: null, ndi: null, stream: { text: 'x' } },
    custom: empty,
    countdown: { screen: { id: 1 }, ndi: { id: 1 }, stream: null },
  };
  const got = graphicsOnAirSlots(o);
  ok('slots: fixed order, one label per slot', got.join(',') === 'ticker,countdown');
}
ok('slots: lower third label', graphicsOnAirSlots({ nameTitle: { screen: { id: 3 } } })[0] === 'lower third');

// ── stream status as main now emits it (startedAt from the first 'live') ─────
{
  const st = { active: true, state: 'live', startedAt: NOW - 65 * SEC, droppedFrames: 0, sentFrames: 100 };
  ok('health tick payload → Streaming 1:05', streamChip(st, NOW).label === 'Streaming 1:05');
  ok('reconnect keeps the original anchor', streamChip({ ...st, state: 'reconnecting' }, NOW).label === 'Reconnecting…');
  ok('retries exhausted (active, error) → error chip', streamChip({ ...st, state: 'error' }, NOW).tone === 'error');
  ok('compositor gave up → Stream stopped', streamChip({ active: false, state: 'error', startedAt: null, stoppedOnError: true }, NOW, true).tone === 'error');
  ok('normal stop → no chip', streamChip({ active: false, state: 'idle', startedAt: null }, NOW, false) === null);
}

console.log(`operator-status: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
