import React, { useState, useEffect, useRef, useCallback } from 'react';
import { warmStills } from './utils/motionStills';
import cueLogo from '../../logo/cue-logo.svg';
import OperatorView from './views/OperatorView';
import MultiviewView from './views/MultiviewView';
import StreamView from './views/StreamView';
import StageView from './views/StageView';
import SettingsView from './views/SettingsView';
import TopBarTabs from './components/TopBarTabs';
import ErrorBoundary from './components/ErrorBoundary';
import UpdateAvailableModal from './components/UpdateAvailableModal';
import WhatsNewModal from './components/WhatsNewModal';
import { SEEN_KEY, RELEASES, newsSince } from '../shared/whats-new.js';
import { StreamStatusChip, GraphicsOnAirChip, useStageStatus } from './components/OnAirStatus';
import { useToast } from './components/Toast';
import { injectUserFontFaces } from './utils/fonts';
import { hasOpenModal } from './utils/modalGuard';
import { quietIn } from '../shared/operator-status.js';
import { resolveAnchors, collides, overlapIds } from '../shared/stage-schedule.js';

const platform = window.cue.platform; // 'darwin' | 'win32' | 'linux'
const isMac    = platform === 'darwin';
const isWin    = platform === 'win32';

export default function App() {
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [view, setView] = useState('operator');
  // Deep-link into a Settings subsection (set when a pinned subsection tab is used);
  // the nonce re-fires the scroll even when the same tab is re-clicked.
  const [settingsSection, setSettingsSection] = useState(null);
  const [settingsNonce, setSettingsNonce] = useState(0);
  // Operator-customised extra top-bar tabs (pinned Settings subsections, ordered).
  // Persisted in settings under `topbar_tabs`. Base Operator/Multiview/Settings tabs
  // are always shown and live outside this list.
  const [extraTabs, setExtraTabs] = useState([]);
  const [bgRefreshTick, setBgRefreshTick] = useState(0);
  const [activeServiceId, setActiveServiceId] = useState(null);
  const [ndiWarning, setNdiWarning] = useState(false);
  const [news, setNews] = useState(null); // { releases, asked }: after an update, or asked for in Help or Settings
  const [updateInfo, setUpdateInfo] = useState(null); // launch-time auto-check result, see index.js
  const [headerState, setHeaderState] = useState({ isLive: false, canGo: false, micActive: false });
  const [outputWindows, setOutputWindows] = useState(0);
  const [outputsEnabled, setOutputsEnabled] = useState(true);
  const [displayMode, setDisplayMode] = useState('idle');
  // Shared start time for live foreground media — lets the operator preview seek
  // its video to match the audience output. null when no media is live.
  const [liveMediaStartAt, setLiveMediaStartAt] = useState(null);
  const [clock, setClock] = useState(() => formatTime());
  const transportRef = useRef({ go: () => {}, clear: () => {}, clearAll: () => {}, logo: () => {} });

  // Stage controls panel
  const [stageOpen, setStageOpen] = useState(false);
  const stagePanelRef = useRef(null);
  // Stage timer / message state for the Stage button (audit V2) — visible while closed.
  const stageStatus = useStageStatus();

  // Register user-installed @font-face rules once so editor previews and the
  // live/preview monitors render custom families (refreshed after a font import).
  useEffect(() => { injectUserFontFaces(); }, [bgRefreshTick]);

  // The computer is short of memory. Lighter mode is only ever suggested, never turned on by itself.
  useEffect(() => window.cue.on('memory:low', () => toastRef.current.show({
    message: 'This computer is low on memory. Lighter mode can help.', duration: 0, dismissLabel: 'Not now',
    action: { label: 'Switch to Lighter mode', onClick: () => window.cue.scriptureDetect.setConfig({ lighter: true }) },
  })), []);

  // Stage panel keyboard shortcut (backtick)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '`' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      setStageOpen((v) => !v);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Close stage panel on outside click
  useEffect(() => {
    if (!stageOpen) return;
    const handler = (e) => {
      if (stagePanelRef.current && !stagePanelRef.current.contains(e.target)) setStageOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [stageOpen]);

  useEffect(() => {
    const offNdi   = window.cue.on('output:ndi-unavailable', () => setNdiWarning(true));
    const offUpdate = window.cue.on('update:available', (res) => setUpdateInfo(res));
    const applyState = (s) => {
      setOutputWindows(s.activeWindows ?? 0);
      setOutputsEnabled(s.outputsEnabled ?? true);
      setDisplayMode(s.displayMode ?? 'idle');
      setLiveMediaStartAt(s.livePayload?.media ? (s.livePayload.mediaStartAt ?? null) : null);
    };
    const offState = window.cue.on('output:state-changed', applyState);
    window.cue.output.getState().then(applyState);
    return () => { offNdi(); offUpdate(); offState(); };
  }, []);

  // A new version is offered before a service or after it, never during one.
  const [streaming, setStreaming] = useState(false);
  useEffect(() => {
    window.cue.output.stream.status().then((st) => setStreaming(!!st?.active)).catch(() => {});
    return window.cue.on('stream:status', (st) => setStreaming(!!st?.active));
  }, []);
  const quiet = quietIn({ displayMode, outputsEnabled, streaming });
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    if (quiet == null) return undefined;
    const t = setTimeout(() => setOffer(true), quiet);
    return () => { clearTimeout(t); setOffer(false); };
  }, [quiet]);

  // Pictures of the motion backgrounds, a while after the start so it doesn't slow it down.
  useEffect(() => { const t = setTimeout(() => warmStills().catch(() => {}), 4000); return () => clearTimeout(t); }, []);

  // Recovery, screen, file and disk notices from main. One subscription each; the
  // dedupe maps keep a flapping output from stacking identical toasts.
  useEffect(() => {
    const recent = new Map(); // `${key}` -> last toast time
    const throttle = (key, ms) => {
      const now = Date.now();
      if (now - (recent.get(key) || 0) < ms) return false;
      recent.set(key, now);
      return true;
    };
    // What is wrong right now (shared/troubles.js): a notice each, until it is put right or closed. Closed, it stays closed
    // unless what the room sees changes.
    const shown = new Map(); // trouble id -> { message, toast }
    const missing = new Map(); // monitor id -> output name, for the "back" notice
    const tell = (all) => {
      if (!Array.isArray(all)) return;
      for (const [id, was] of [...shown]) {
        if (all.some((t) => t.id === id && t.message === was.message)) continue;
        toastRef.current.dismiss(was.toast); shown.delete(id);
      }
      for (const t of all) {
        if (t.screen != null) missing.set(t.screen, t.name);
        if (!shown.has(t.id)) shown.set(t.id, { message: t.message, toast: toastRef.current.show({ kind: t.kind, duration: 0, message: t.message }) });
      }
    };
    const offRec = window.cue.on('output:window-recovered', (info) => {
      const name = (info && info.channelName) || 'Output';
      if (!throttle(`rec:${name}:${info && info.gaveUp ? 'x' : 'r'}`, 10000)) return;
      if (info && info.gaveUp) {
        toastRef.current.show({ kind: 'error', duration: 30000, message: `${name} output keeps failing and has been stopped. Turn Outputs off and on, or restart Cue.` });
      } else {
        toastRef.current.show({ kind: 'info', message: `${name} output restarted after a problem.` });
      }
    });
    const offTold = window.cue.on('output:troubles', tell);
    window.cue.output.getTroubles().then(tell).catch(() => {});
    const offBack = window.cue.on('output:state-changed', (st) => {
      if (!missing.size || !st || !Array.isArray(st.activeChannels)) return;
      for (const [id, name] of [...missing]) {
        if (st.activeChannels.includes(id)) {
          missing.delete(id);
          toastRef.current.show({ kind: 'success', message: `${name} is back on its screen.` });
        }
      }
    });
    // Without this an NDI feed that never started only showed in Settings.
    const offNdiErr = window.cue.on('output:ndi-sender-error', (p) => {
      const name = (p && p.name) || 'NDI output';
      if (!throttle(`ndi:${name}`, 30000)) return;
      toastRef.current.show({ kind: 'error', duration: 15000, message: `${name} isn't being sent over NDI. Turn Outputs off and on. If it stays off, check its name in Settings › Output Channels.` });
    });
    return () => { offRec(); offTold(); offBack(); offNdiErr(); };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setClock(formatTime()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load the persisted custom top-bar tabs once.
  useEffect(() => {
    window.cue.settings.get('topbar_tabs').then((list) => {
      if (Array.isArray(list)) setExtraTabs(list.filter((t) => typeof t === 'string'));
    });
  }, []);

  function persistTabs(next) {
    setExtraTabs(next);
    window.cue.settings.set('topbar_tabs', next);
  }

  // Single entry point for top-bar navigation. Routes base views and `settings:<id>`
  // deep-links, and preserves the existing "refresh operator state when leaving
  // Settings" behaviour (so background/shortcut edits take effect on return).
  function navigateTo(tabId) {
    const leavingSettings = view === 'settings';
    if (tabId === 'operator' || tabId === 'multiview' || tabId === 'stream' || tabId === 'stage') {
      if (leavingSettings) setBgRefreshTick((t) => t + 1);
      setView(tabId);
      return;
    }
    const section = tabId.startsWith('settings:') ? tabId.slice('settings:'.length) : null;
    setSettingsSection(section);
    setSettingsNonce((n) => n + 1);
    setView('settings');
  }

  // ⌘, / Ctrl+, — the universal "Preferences" accelerator: jump to Settings, or
  // back to Operator if already there. Stands down while a modal/editor owns the
  // screen so it can't yank the view out from under an open dialog. A ref keeps
  // the always-mounted listener reading the current view + navigateTo.
  const settingsShortcutRef = useRef(null);
  settingsShortcutRef.current = () => navigateTo(view === 'settings' ? 'operator' : 'settings');
  const navigateRef = useRef(null);
  navigateRef.current = navigateTo;
  useEffect(() => {
    const onKey = (e) => {
      const mod = window.cue.platform === 'darwin' ? e.metaKey : e.ctrlKey;
      if (!mod || e.altKey || e.shiftKey || e.key !== ',') return;
      if (hasOpenModal()) return;
      e.preventDefault();
      settingsShortcutRef.current?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    window.cue.settings.get(SEEN_KEY).then((seen) => { const releases = newsSince(seen); if (releases.length) setNews({ releases }); });
    const ask = () => setNews({ releases: RELEASES.slice(0, 1), asked: true });
    window.addEventListener('cue:whats-new', ask);
    return () => window.removeEventListener('cue:whats-new', ask);
  }, []);
  const closeNews = useCallback(() => { setNews(null); window.cue.settings.set(SEEN_KEY, __APP_VERSION__); }, []);

  // App menu (main/app-menu.js) → navigation / operator overlays. Palette and the
  // shortcut list live in OperatorView, so switch there first, then hand off via a
  // window event. Stands down under an open modal, like the keyboard shortcuts.
  useEffect(() => window.cue.on('menu:command', (cmd) => {
    if (!cmd || hasOpenModal()) return;
    if (cmd.type === 'whats-new') { window.dispatchEvent(new CustomEvent('cue:whats-new')); return; }
    if (cmd.type === 'navigate' && cmd.view) { navigateRef.current?.(cmd.view); return; }
    if (cmd.type === 'palette' || cmd.type === 'shortcuts') {
      navigateRef.current?.('operator');
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('cue:menu', { detail: cmd.type })));
    }
  }), []);

  // The currently-active tab id, so exactly one tab highlights (a pinned subsection
  // wins over the base Settings tab when its section is the deep-link target).
  const activeTabId = view === 'settings'
    ? (settingsSection ? `settings:${settingsSection}` : 'settings')
    : view;

  return (
    <div className="h-screen flex flex-col select-none overflow-hidden bg-background text-on-surface">

      {/* Row 1 — Titlebar (draggable) */}
      <div
        className="titlebar-drag bg-background shrink-0 flex items-center"
        style={{ height: 38 }}
      >
        {/*
          macOS: 80px left inset clears the traffic lights (close/min/max).
          Windows: no left inset needed; custom controls sit on the right.
        */}
        {/* min-w-0 + horizontal scroll: on a narrow window the tab strip scrolls
            instead of shoving the Windows min/max/close buttons off the edge (the
            shell is overflow-hidden, so pushed-off controls are unreachable). */}
        <div
          className="titlebar-nodrag flex items-center gap-lg h-full px-md min-w-0"
          style={{ paddingLeft: isMac ? 80 : undefined }}
        >
          <img src={cueLogo} alt="Cue" draggable={false} className="h-6 w-6 shrink-0" />
          <nav className="flex gap-xs h-full items-center min-w-0 overflow-x-auto overflow-y-hidden" style={{ scrollbarWidth: 'none' }}>
            <NavTab label="Operator" active={activeTabId === 'operator'} onClick={() => navigateTo('operator')} />
            <NavTab label="Multiview" active={activeTabId === 'multiview'} onClick={() => navigateTo('multiview')} />
            <NavTab label="Stream" active={activeTabId === 'stream'} onClick={() => navigateTo('stream')} />
            {/* "Stage layout", not "Stage": the transport bar's Stage button is the timer +
                messages; this tab is the confidence-monitor layout designer (audit V4). */}
            <NavTab label="Stage layout" active={activeTabId === 'stage'} onClick={() => navigateTo('stage')} />
            <NavTab label="Settings" active={activeTabId === 'settings'} onClick={() => navigateTo('settings')} />
            <TopBarTabs
              extraTabs={extraTabs}
              activeTabId={activeTabId}
              onNavigate={navigateTo}
              onReorder={persistTabs}
              onRemove={(id) => persistTabs(extraTabs.filter((t) => t !== id))}
              onAdd={(id) => { if (!extraTabs.includes(id)) persistTabs([...extraTabs, id]); }}
              onReset={() => persistTabs([])}
            />
          </nav>
        </div>

        {/* Windows-only: app menu + custom minimize / maximize / close. The native
            menu bar is hidden by the custom titlebar, so this pops the same menu. */}
        {isWin && (
          <div className="titlebar-nodrag flex items-center h-full ml-auto shrink-0">
            <WinControl
              icon="menu"
              title="Menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                window.cue.window.popupMenu(r.left, r.bottom);
              }}
            />
            <WinControl icon="remove" title="Minimize" onClick={() => window.cue.window.minimize()} />
            <WinControl icon="crop_square" title="Maximize" onClick={() => window.cue.window.maximize()} />
            <WinControl icon="close" title="Close" onClick={() => window.cue.window.close()} danger />
          </div>
        )}
      </div>

      {/* Row 2 — Transport toolbar (never draggable) */}
      <div className="bg-surface-container shrink-0 flex items-center px-md gap-md" style={{ height: 40 }}>

        {/* Live indicator */}
        {/* Truthful on-air state: red "Live" only when content is actually on the bus
            AND outputs are on AND neither Logo nor Clear is up. */}
        {(() => {
          const onAir = headerState.isLive && outputsEnabled && displayMode === 'content';
          const status = onAir ? 'Live'
            : !outputsEnabled ? 'Outputs off'
            : displayMode === 'logo' ? 'Logo'
            : displayMode === 'cleared' ? 'Cleared'
            : 'Idle';
          const tone = onAir ? 'text-secondary'
            : status === 'Logo' ? 'text-primary'
            : 'text-on-surface-variant';
          return (
            <div className="flex items-center gap-sm" aria-live="polite">
              <span aria-hidden="true" className={`w-[6px] h-[6px] rounded-full shrink-0 ${onAir ? 'bg-secondary' : status === 'Logo' ? 'bg-primary' : 'bg-outline-variant'}`} />
              <span className={`text-label-sm font-label-sm ${tone}`}>{status}</span>
            </div>
          );
        })()}

        <span className="text-label-sm font-timecode-lg text-on-surface tabular-nums">{clock}</span>
        {headerState.micActive && (
          <div className="flex items-center gap-xs px-sm py-[2px] bg-tertiary/10 border border-tertiary/30 rounded text-tertiary text-label-sm font-label-sm" title="Scripture detection listening">
            <span className="material-symbols-outlined text-[13px]" style={{ fontVariationSettings: "'FILL' 1" }}>mic</span>
            <span className="w-[5px] h-[5px] rounded-full bg-tertiary" />
          </div>
        )}

        {ndiWarning && (
          <div className="flex items-center gap-xs px-sm py-1 bg-error-container/30 border border-error/30 rounded text-label-sm font-label-sm text-error ml-sm">
            <span className="material-symbols-outlined text-[13px]">warning</span>
            NDI SDK missing
            <button
              onClick={() => setNdiWarning(false)}
              title="Dismiss"
              aria-label="Dismiss NDI warning"
              className="ml-xs opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
            >
              <span className="material-symbols-outlined text-[13px]">close</span>
            </button>
          </div>
        )}

        {/* On air, but not on the Operator screen (audit V1/V3): the stream and the
            broadcast graphics. The flexible middle (min-w-0, clipped) — on a laptop the
            chips truncate and the transport buttons keep their space. self-stretch +
            padding leaves room for the chips' focus ring. */}
        <div className="flex-1 min-w-0 self-stretch flex items-center gap-sm overflow-hidden px-xs">
          <StreamStatusChip onOpen={() => navigateTo('stream')} />
          <GraphicsOnAirChip />
        </div>

        <div className="flex items-center gap-sm shrink-0">
        {/* GO */}
        <button
          onClick={() => transportRef.current.go()}
          disabled={!headerState.canGo}
          title={
            !headerState.canGo
              ? 'Nothing in preview'
              : outputWindows === 0
              ? 'No screens on (G)'
              : 'Send preview to live (G)'
          }
          className="key key-go"
        >
          GO
        </button>

        {/* CLEAR — active when text is cleared, background stays */}
        <button
          onClick={(e) => (e.shiftKey ? transportRef.current.clearAll() : transportRef.current.clear())}
          title="Clear the words (Esc). Shift for graphics too"
          aria-pressed={displayMode === 'cleared'}
          className={`key key-clear ${displayMode === 'cleared' ? 'key-lit' : ''}`}
        >
          Clear
        </button>

        {/* LOGO — active when logo is showing */}
        <button
          onClick={() => transportRef.current.logo()}
          title="Show logo (L)"
          aria-pressed={displayMode === 'logo'}
          className={`key key-logo ${displayMode === 'logo' ? 'key-lit' : ''}`}
        >
          Logo
        </button>

        {/* OUTPUTS — opens / closes the output windows. A button (not a switch) whose
            three states must be readable at a glance from across a dark booth:
            ON = solid red + count, OFF = grey outline + crossed screen, and
            ON-but-nothing-open = amber (enabled, yet the audience sees nothing). */}
        {(() => {
          const noScreens = outputsEnabled && outputWindows === 0;
          const tone = !outputsEnabled
            ? ''
            : noScreens
              ? 'key-warn'
              : 'key-air';
          return (
            <button
              onClick={() => window.cue.output.setLive(!outputsEnabled)}
              aria-pressed={outputsEnabled}
              title={!outputsEnabled
                ? 'Turn outputs on'
                : noScreens
                  ? 'No screen found. See Settings › Output Channels'
                  : 'Turn outputs off'}
              className={`key ${tone}`}
            >
              {!outputsEnabled ? 'Outputs off' : noScreens ? 'No screens' : 'Outputs on'}
              {outputsEnabled && !noScreens && (
                <span className="ml-[2px] min-w-[18px] h-[18px] px-[5px] rounded-full bg-black/25 text-label-sm font-semibold tabular-nums flex items-center justify-center">
                  {outputWindows}
                </span>
              )}
            </button>
          );
        })()}

        {/* STAGE — opens confidence monitor controls */}
        <div className="relative shrink-0" ref={stagePanelRef}>
          {/* Shows the running presenter timer and a red dot while a message is on the
              stage display, so neither sits on the pastor's monitor unnoticed (V2). */}
          <button
            onClick={() => setStageOpen((v) => !v)}
            title={[
              'Stage display controls (`)',
              stageStatus.timerText && (stageStatus.overrun ? `Timer over by ${stageStatus.timerText.slice(1)}` : `Timer running: ${stageStatus.timerText} left`),
              stageStatus.messageUp && 'A message is showing on the stage display',
            ].filter(Boolean).join('. ')}
            aria-expanded={stageOpen}
            className={`key key-stage ${stageOpen ? 'key-lit' : ''}`}
          >
            Stage
            {stageStatus.timerText && (
              <span className={`tabular-nums ${stageStatus.overrun && !stageOpen ? 'text-error' : ''}`}>{stageStatus.timerText}</span>
            )}
            {stageStatus.messageUp && (
              <span aria-label="Stage message showing" className="w-[6px] h-[6px] rounded-full bg-secondary shrink-0" />
            )}
          </button>

          {stageOpen && <StagePanel />}
        </div>
        </div>
      </div>

      {/* Main content */}
      <div className="flex-1 overflow-hidden">
        {/* OperatorView always mounted — CSS-hidden when inactive so preview/live state survives tab switches */}
        <div style={{ display: view === 'operator' ? 'flex' : 'none', height: '100%', flexDirection: 'column' }}>
          <ErrorBoundary label="Operator">
            <OperatorView
              transportRef={transportRef}
              onStateChange={setHeaderState}
              displayMode={displayMode}
              liveMediaStartAt={liveMediaStartAt}
              bgRefreshTick={bgRefreshTick}
              activeServiceId={activeServiceId}
              onServiceChange={setActiveServiceId}
              outputsEnabled={outputsEnabled}
              outputWindows={outputWindows}
              onToggleLive={() => window.cue.output.setLive(!outputsEnabled)}
              viewActive={view === 'operator'}
            />
          </ErrorBoundary>
        </div>
        {view === 'multiview' && <ErrorBoundary label="Multiview"><MultiviewView /></ErrorBoundary>}
        {view === 'stream' && <ErrorBoundary label="Stream"><StreamView /></ErrorBoundary>}
        {view === 'stage' && <ErrorBoundary label="Stage"><StageView /></ErrorBoundary>}
        {view === 'settings' && <ErrorBoundary label="Settings"><SettingsView
          activeServiceId={activeServiceId}
          initialSection={settingsSection}
          sectionNonce={settingsNonce}
          onRundownCleared={() => setBgRefreshTick((t) => t + 1)}
          onRundownDeleted={(deletedId) => {
            if (activeServiceId === deletedId) setActiveServiceId(null);
            setBgRefreshTick((t) => t + 1);
          }}
          onRundownRestored={(newId) => { setActiveServiceId(newId); setBgRefreshTick((t) => t + 1); }}
          onLibraryCleared={() => setBgRefreshTick((t) => t + 1)}
          onBackgroundDefaultChanged={() => setBgRefreshTick((t) => t + 1)}
        /></ErrorBoundary>}
      </div>

      {news && (news.asked || (offer && quiet != null)) && <WhatsNewModal releases={news.releases} onClose={closeNews} />}
      {updateInfo && !news && offer && quiet != null && ( // never over a service: Space and Esc wait while it is open
        <UpdateAvailableModal info={updateInfo} onClose={() => setUpdateInfo(null)} />
      )}
    </div>
  );
}

function formatTime() {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function NavTab({ label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`titlebar-nodrag tab tab-nav px-sm ${active ? 'tab-on' : ''}`}
    >
      {label}
    </button>
  );
}

// ── Stage controls popover ────────────────────────────────────────────────────
function fmtSecs(s) {
  s = Math.round(s);
  const neg = s < 0;
  s = Math.abs(s);
  return `${neg ? '-' : ''}${String(Math.floor(s / 60)).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}`;
}

// Parse a typed timer duration into seconds. A bare number is MINUTES ("10" =>
// 10:00) because that's overwhelmingly what a presenter timer is set to; anything
// with a colon is explicit MM:SS ("0:45", "10:30"). Returns null when unparseable
// so the caller can revert the field instead of committing a garbage duration.
const MAX_TIMER_SEC = 99 * 60 + 59;
function parseDuration(text) {
  const t = String(text).trim();
  if (!t) return null;
  if (t.includes(':')) {
    const [m, s] = t.split(':');
    const mi = parseInt(m || '0', 10);
    const se = parseInt(s || '0', 10);
    if (Number.isNaN(mi) || Number.isNaN(se)) return null;
    return Math.max(0, Math.min(MAX_TIMER_SEC, mi * 60 + se));
  }
  const n = parseInt(t, 10);
  if (Number.isNaN(n)) return null;
  return Math.max(0, Math.min(MAX_TIMER_SEC, n * 60));
}

// Wall-clock HH:MM for an epoch-ms scheduled anchor.
function fmtClockShort(epoch) {
  const d = new Date(epoch);
  const h = d.getHours(), m = String(d.getMinutes()).padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  return `${String(h % 12 || 12)}:${m} ${ampm}`;
}

// Compact "in 4m 32s" / "in 45s" relative label for a future epoch.
function fmtCountdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s >= 60) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${s}s`;
}

function StagePanel() {
  // The duration field is free text (MM:SS) rather than spin dials — it is only
  // parsed on commit, so a half-typed "1" never momentarily means one minute.
  const [draft, setDraft]     = useState('10:00');
  const [remaining, setRemaining] = useState(600); // displayed countdown
  const [running, setRunning] = useState(false);
  // Main's authoritative totalSeconds. 0 = never Set, so the dials below are just
  // an uncommitted proposal — main would count from 0 if we sent a bare 'start'.
  const [totalSec, setTotalSec] = useState(0);
  const [stageMsg, setStageMsg] = useState('');
  const [msgPresets, setMsgPresets] = useState([]);

  // Load + persist stage message presets (stored as JSON in settings).
  useEffect(() => {
    window.cue.settings.get('stage_message_presets').then((v) => {
      if (Array.isArray(v)) setMsgPresets(v);
    });
  }, []);

  function savePreset(text) {
    if (!text.trim() || msgPresets.includes(text)) return;
    const next = [...msgPresets, text];
    setMsgPresets(next);
    window.cue.settings.set('stage_message_presets', next);
  }

  function deletePreset(text) {
    const next = msgPresets.filter((p) => p !== text);
    setMsgPresets(next);
    window.cue.settings.set('stage_message_presets', next);
  }

  // Scheduled messages — list lives in main (absolute epoch anchors); we mirror it.
  const [schedule, setSchedule]   = useState([]);
  const [schedMode, setSchedMode] = useState('in'); // 'in' (countdown) | 'at' (wall-clock)
  const [schedMins, setSchedMins] = useState(0);    // 'in' mode minutes
  const [schedSecs, setSchedSecs] = useState(30);   // 'in' mode seconds
  const [schedTime, setSchedTime] = useState('');   // 'HH:MM' for 'at' mode
  const [clearMins, setClearMins] = useState(0);     // auto-clear after N min (0 = never)
  const [nowTick, setNowTick]     = useState(Date.now()); // re-render pending list ticks

  const tickRef      = useRef(null);
  const startedAtRef = useRef(null);
  const remAtStartRef = useRef(0);

  useEffect(() => () => { if (tickRef.current) clearInterval(tickRef.current); }, []);

  // Load the pending schedule and stay synced with main's broadcasts.
  useEffect(() => {
    let alive = true;
    window.cue.output.stage.getSchedule().then((s) => { if (alive) setSchedule(s || []); });
    const off = window.cue.on('stage:schedule', ({ scheduled }) => setSchedule(scheduled || []));
    const id  = setInterval(() => setNowTick(Date.now()), 1000);
    return () => { alive = false; off && off(); clearInterval(id); };
  }, []);

  // ── Seed timer + message from main on mount; stay in sync with push events ──
  // applyTimerState: given the canonical timer object from main, rehydrate local UI
  // without touching the IPC command flow (Set/Start/Pause/Reset still send the
  // same commands as before; this only seeds state when the popover first opens or
  // when main pushes an update from another source).
  function applyTimerState(t) {
    if (!t || t.totalSeconds <= 0) return; // no timer configured yet — leave defaults
    const total = t.totalSeconds;
    setTotalSec(total);
    // The field mirrors the COMMITTED total, never the live remaining — otherwise
    // it would scroll as the clock runs and there'd be no record of what to reset to.
    setDraft(fmtSecs(total));
    if (t.running && t.startedAt) {
      const rem = t.remainingSeconds - (Date.now() - t.startedAt) / 1000;
      setRemaining(rem);
      setRunning(true);
      startTick(rem);
    } else {
      const rem = t.remainingSeconds ?? total;
      setRemaining(rem);
      setRunning(false);
      stopTick();
    }
  }

  useEffect(() => {
    let alive = true;
    // Fetch initial state
    window.cue.output.stage.getTimer().then((t) => { if (alive) applyTimerState(t); });
    window.cue.output.stage.getMessage().then((m) => { if (alive && m?.text) setStageMsg(m.text); });
    // Stay in sync with changes from any source (including our own commands echoed back)
    const offTimer = window.cue.on('stage:timer', (t) => { if (alive) applyTimerState(t); });
    const offMsg   = window.cue.on('stage:message', ({ text }) => { if (alive) setStageMsg(text ?? ''); });
    return () => { alive = false; offTimer(); offMsg(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopTick() {
    if (tickRef.current) { clearInterval(tickRef.current); tickRef.current = null; }
  }

  function startTick(fromRemaining) {
    stopTick();
    startedAtRef.current  = Date.now();
    remAtStartRef.current = fromRemaining;
    tickRef.current = setInterval(() => {
      const elapsed = (Date.now() - startedAtRef.current) / 1000;
      const rem     = remAtStartRef.current - elapsed;
      setRemaining(rem);
    }, 100);
  }

  // Commit whatever is typed in the duration field as the new total, stopped and
  // ready to run. Unparseable or empty input reverts the field rather than wiping
  // a perfectly good committed timer.
  function commitDraft() {
    const total = parseDuration(draft);
    if (total == null || total <= 0) {
      setDraft(fmtSecs(totalSec > 0 ? totalSec : 0));
      return null;
    }
    setDraft(fmtSecs(total));
    if (total === totalSec) return total; // no change — don't disturb a running clock
    stopTick();
    setTotalSec(total);
    setRemaining(total);
    setRunning(false);
    window.cue.output.stage.timer('set', total);
    return total;
  }

  // Quick-set chip: commit N seconds immediately, stopped.
  function applyQuick(total) {
    stopTick();
    setDraft(fmtSecs(total));
    setTotalSec(total);
    setRemaining(total);
    setRunning(false);
    window.cue.output.stage.timer('set', total);
  }

  function handleToggle() {
    if (running) {
      stopTick();
      const elapsed = startedAtRef.current ? (Date.now() - startedAtRef.current) / 1000 : 0;
      const rem = remAtStartRef.current - elapsed;
      setRemaining(rem);
      setRunning(false);
      window.cue.output.stage.timer('pause');
      return;
    }
    // There is no separate "Set" step any more: Start commits whatever is currently
    // typed. That's the fix for "I pick a time, press Start, and nothing happens" —
    // previously an uncommitted duration meant main started from a total of 0.
    const typed = parseDuration(draft);
    let from = remaining;
    if (typed != null && typed > 0 && typed !== totalSec) {
      // A newly-typed duration always wins and restarts from the top.
      setTotalSec(typed);
      setDraft(fmtSecs(typed));
      setRemaining(typed);
      window.cue.output.stage.timer('set', typed);
      from = typed;
    } else if (totalSec <= 0) {
      return; // nothing typed and nothing committed — nothing to run
    }
    // Otherwise resume from OUR remaining, mirroring main's stored value, so
    // resuming mid-overrun continues at -00:05 instead of jumping back to 10:00.
    setRemaining(from);
    startTick(from);
    setRunning(true);
    window.cue.output.stage.timer('start');
  }

  function handleReset() {
    stopTick();
    // Reset restores main's committed total, not a half-typed field value.
    const total = totalSec > 0 ? totalSec : (parseDuration(draft) ?? 0);
    setDraft(fmtSecs(total));
    setRemaining(total);
    setRunning(false);
    window.cue.output.stage.timer('reset');
  }

  function sendMsg() { window.cue.output.stage.message(stageMsg); }
  function clearMsg() { setStageMsg(''); window.cue.output.stage.message(''); }

  async function scheduleMsg() {
    const text = stageMsg.trim();
    const s = buildSpec();
    if (!text || !s) return;
    const next = await window.cue.output.stage.schedule({ text, ...s });
    if (next) setSchedule(next);
    setStageMsg('');
  }

  async function unschedule(id) {
    const next = await window.cue.output.stage.unschedule(id);
    if (next) setSchedule(next);
  }

  const canSchedule = stageMsg.trim() &&
    (schedMode === 'in' ? (schedMins * 60 + schedSecs) > 0 : !!schedTime);

  // Build the timing spec from the current inputs (shared with the actual schedule
  // call so the preview can't drift from what main resolves). Returns null when the
  // inputs aren't a valid schedule yet.
  function buildSpec() {
    const clearAfter = clearMins > 0 ? clearMins * 60 : null;
    if (schedMode === 'in') {
      const after = schedMins * 60 + schedSecs;
      if (after <= 0) return null;
      return { afterSeconds: after, clearAfter };
    }
    if (!schedTime) return null;
    const [h, m] = schedTime.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return { atHour: h, atMinute: m, clearAfter };
  }

  // Live preview of the exact appear/clear instants (resolved the same way main
  // will, via the shared module) so the operator sees them before committing.
  const spec = canSchedule ? buildSpec() : null;
  const preview = spec ? resolveAnchors(spec, nowTick) : null;

  // Collision flags from the shared logic — the stage bar shows one message at a
  // time, so genuinely-overlapping windows are surfaced to the operator.
  const overlaps = overlapIds(schedule);
  const previewOverlaps = preview && schedule.some((m) => collides(preview, m));

  // Overrun reads yellow even when paused — a frozen negative is still "over time".
  const dispColor = remaining < 0 ? 'text-error'
    : (running || remaining > 0) ? 'text-on-surface' : 'text-outline-variant';

  return (
    <div className="absolute right-0 top-[calc(100%+6px)] w-76 bg-surface-container-low border border-outline-variant/30 rounded-xl shadow-2xl ring-1 ring-white/5 z-50 overflow-hidden" style={{ width: 296 }}>
      <div className="px-md pt-md pb-md flex flex-col gap-md max-h-[calc(100vh-80px)] overflow-y-auto custom-scrollbar">

        {/* ── Timer ── */}
        <div>
          <p className="text-[11px] font-mono text-outline mb-sm">Time Remaining</p>

          {/* Live countdown display */}
          <div className={`text-center font-mono font-bold tabular-nums mb-sm transition-colors ${dispColor}`} style={{ fontSize: 36 }}>
            {fmtSecs(remaining)}
          </div>

          {/* Duration field + transport. Typing commits on Enter/blur, and Start
              commits too — there is no separate "Set" step to forget. */}
          <div className="flex items-center gap-xs mb-xs">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                if (e.key === 'Escape') { e.preventDefault(); setDraft(fmtSecs(totalSec)); e.currentTarget.blur(); }
              }}
              onBlur={commitDraft}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="MM:SS"
              aria-label="Timer duration in minutes and seconds"
              className="w-[68px] h-7 px-xs bg-surface-container-lowest border border-outline-variant/50 rounded text-center text-[14px] font-bold tabular-nums text-on-surface focus:border-primary focus:ring-1 focus:ring-primary/30 outline-none"
            />
            <button onClick={handleToggle}
              title={running ? 'Pause the timer' : 'Start (commits the duration shown)'}
              className={`btn btn-sm flex-1 ${running ? 'btn-secondary' : 'btn-go'}`}>
              {running ? 'Pause' : (totalSec > 0 && remaining !== totalSec ? 'Resume' : 'Start')}
            </button>
            <button onClick={handleReset} title="Reset to the set duration"
              className="btn btn-sm btn-secondary">
              ↺
            </button>
          </div>

          {/* Quick durations — replaces the one-minute-per-click spin buttons. */}
          <div className="flex gap-[4px] mb-xs">
            {[5, 10, 15, 20, 30].map((m) => (
              <button key={m} onClick={() => applyQuick(m * 60)}
                className={`btn btn-xs btn-toggle btn-toggle-outline flex-1 tabular-nums ${totalSec === m * 60 ? 'is-on' : ''}`}>
                {m}m
              </button>
            ))}
          </div>

          <p className="text-[11px] text-outline leading-tight">{remaining < 0 ? 'Over time' : 'Minutes, or 10:30'}</p>
        </div>

        <div className="h-px bg-outline-variant/20" />

        {/* ── Message ── */}
        <div>
          <p className="text-[11px] font-mono text-outline mb-sm">Stage Message</p>
          {/* Presets */}
          {msgPresets.length > 0 && (
            <div className="flex flex-wrap gap-[4px] mb-sm">
              {msgPresets.map((preset) => (
                <div key={preset} className="group flex items-center gap-[2px] bg-surface-container-high border border-outline-variant/40 rounded px-[6px] py-[2px]">
                  <button
                    onClick={() => { window.cue.output.stage.message(preset); }}
                    className="text-[11px] font-mono text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer max-w-[140px] truncate"
                    title={preset}
                  >
                    {preset}
                  </button>
                  <button
                    onClick={() => deletePreset(preset)}
                    title="Remove preset"
                    aria-label={`Remove preset ${preset}`}
                    className="opacity-0 group-hover:opacity-70 group-focus-within:opacity-70 focus-visible:!opacity-100 hover:!opacity-100 text-danger cursor-pointer transition-all ml-[2px]"
                  >
                    <span className="material-symbols-outlined text-[11px]">close</span>
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            value={stageMsg}
            onChange={(e) => setStageMsg(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) sendMsg(); }}
            placeholder="Type a message for the presenter…"
            rows={2}
            className="w-full px-sm py-xs bg-surface-container-lowest border border-outline-variant/50 rounded-lg text-[12px] text-on-surface focus:border-primary focus:ring-1 focus:ring-primary/30 outline-none resize-none custom-scrollbar"
          />
          <div className="flex gap-xs mt-xs">
            <button onClick={sendMsg} disabled={!stageMsg.trim()}
              className="btn btn-sm btn-primary flex-1">
              Send
            </button>
            <button
              onClick={() => savePreset(stageMsg.trim())}
              disabled={!stageMsg.trim() || msgPresets.includes(stageMsg.trim())}
              title="Save as preset"
              className="btn btn-sm btn-secondary"
            >
              + Preset
            </button>
            <button onClick={clearMsg}
              className="btn btn-sm btn-secondary">
              Clear
            </button>
          </div>

          {/* ── Schedule ── */}
          <div className="mt-md pt-md border-t border-outline-variant/20">
            <div className="flex items-center justify-between mb-sm">
              <p className="text-[11px] font-mono text-outline">Schedule</p>
              <div className="flex bg-surface-container-lowest border border-outline-variant/40 rounded overflow-hidden">
                {[['in','In'],['at','At']].map(([m, lbl]) => (
                  <button key={m} onClick={() => setSchedMode(m)}
                    className={`btn btn-xs btn-toggle ${schedMode === m ? 'is-on' : ''}`}>
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {schedMode === 'in' ? (
              <div className="flex items-center gap-xs mb-sm">
                <div className="flex flex-col items-center">
                  <input type="number" min={0} max={99} value={schedMins}
                    onChange={(e) => setSchedMins(Math.max(0, Math.min(99, Math.floor(+e.target.value) || 0)))}
                    className="w-14 h-7 px-xs bg-surface-container-lowest border border-outline-variant/50 rounded text-[12px] text-on-surface text-center tabular-nums focus:border-primary outline-none" />
                  <span className="text-[11px] font-mono text-outline mt-[2px]">min</span>
                </div>
                <span className="text-[16px] font-bold text-on-surface-variant/70 pb-4">:</span>
                <div className="flex flex-col items-center">
                  <input type="number" min={0} max={59} value={schedSecs}
                    onChange={(e) => setSchedSecs(Math.max(0, Math.min(59, Math.floor(+e.target.value) || 0)))}
                    className="w-14 h-7 px-xs bg-surface-container-lowest border border-outline-variant/50 rounded text-[12px] text-on-surface text-center tabular-nums focus:border-primary outline-none" />
                  <span className="text-[11px] font-mono text-outline mt-[2px]">sec</span>
                </div>
                <span className="text-[11px] font-mono text-outline ml-xs self-start mt-2">from now</span>
              </div>
            ) : (
              <input type="time" value={schedTime}
                onChange={(e) => setSchedTime(e.target.value)}
                className="w-full h-7 px-sm mb-sm bg-surface-container-lowest border border-outline-variant/50 rounded text-[12px] text-on-surface tabular-nums focus:border-primary outline-none" />
            )}

            <div className="flex items-center gap-xs mb-sm">
              <span className="text-[11px] font-mono text-outline">Auto-clear after</span>
              <input type="number" min={0} max={999} value={clearMins}
                onChange={(e) => setClearMins(Math.max(0, Math.min(999, +e.target.value || 0)))}
                className="w-12 h-6 px-xs bg-surface-container-lowest border border-outline-variant/50 rounded text-[12px] text-on-surface text-center tabular-nums focus:border-primary outline-none" />
              <span className="text-[11px] font-mono text-outline">min{clearMins === 0 ? ' (never)' : ''}</span>
            </div>

            <button onClick={scheduleMsg} disabled={!canSchedule}
              className="btn btn-sm btn-secondary w-full">
              + Schedule message
            </button>

            {/* Live preview of what the current inputs will schedule */}
            {preview && (
              <p className="mt-xs text-[11px] font-mono text-on-surface-variant leading-snug">
                Appears <span className="text-primary">{fmtClockShort(preview.showAt)}</span>
                <span className="text-outline"> · in {fmtCountdown(preview.showAt - nowTick)}</span>
                {preview.clearAt && <span className="text-outline"> · clears {fmtClockShort(preview.clearAt)}</span>}
                {previewOverlaps && <span className="text-error"> · overlaps an existing message</span>}
              </p>
            )}

            {/* Pending list */}
            {schedule.length > 0 && (
              <div className="mt-md">
                <p className="text-[11px] font-mono text-outline mb-xs">
                  Queued · {schedule.length}
                </p>
                <ul className="flex flex-col gap-xs">
                  {schedule.map((m) => {
                    const live = nowTick >= m.showAt && (m.clearAt == null || nowTick < m.clearAt);
                    return (
                      <li key={m.id}
                        className={`flex items-start gap-sm px-sm py-xs rounded border ${
                          live ? 'bg-secondary-container/30 border-secondary/50' : 'bg-surface-container-lowest border-outline-variant/30'
                        }`}>
                        <span className="flex flex-col items-center gap-[2px] shrink-0 pt-[1px]">
                          {live ? (
                            <span className="px-[5px] py-[1px] rounded-full text-[11px] font-mono font-bold bg-secondary-container text-secondary leading-none flex items-center gap-[3px]">
                              <span className="w-[5px] h-[5px] rounded-full bg-secondary" />ON
                            </span>
                          ) : (
                            <span className="px-[5px] py-[1px] rounded-full text-[11px] font-mono bg-primary-container/40 text-primary leading-none">
                              in {fmtCountdown(m.showAt - nowTick)}
                            </span>
                          )}
                          {overlaps.has(m.id) && (
                            <span title="Overlaps another message"
                              className="px-[4px] py-[1px] rounded-full text-[7px] font-mono border border-outline-variant/50 text-on-surface-variant leading-none">
                              overlap
                            </span>
                          )}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-[12px] text-on-surface truncate" title={m.text}>{m.text}</p>
                          <p className="text-[11px] font-mono tabular-nums text-outline mt-[1px]">
                            {fmtClockShort(m.showAt)}
                            {m.clearAt && <> → {fmtClockShort(m.clearAt)}</>}
                            {live && m.clearAt && <span> · {fmtCountdown(m.clearAt - nowTick)} left</span>}
                          </p>
                        </div>
                        <button onClick={() => unschedule(m.id)}
                          className="shrink-0 w-4 h-4 flex items-center justify-center text-[13px] leading-none text-danger cursor-pointer"
                          title="Remove" aria-label="Remove scheduled message">×</button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}

// Windows-only close/min/max buttons
function WinControl({ icon, onClick, danger, title }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`titlebar-nodrag h-full w-[46px] flex items-center justify-center transition-colors cursor-pointer ${
        danger
          ? 'text-on-surface-variant hover:bg-danger hover:text-white'
          : 'text-on-surface-variant hover:bg-surface-container-highest hover:text-on-surface'
      }`}
    >
      <span className="material-symbols-outlined text-[16px]">{icon}</span>
    </button>
  );
}
