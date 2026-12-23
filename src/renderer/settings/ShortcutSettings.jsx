import React, { useState, useEffect } from 'react';
import ShortcutsOverlay from '../components/ShortcutsOverlay';
import { shortcutGroups } from '../utils/shortcuts';

const isMac = window.cue.platform === 'darwin';
const MOD = isMac ? '⌘' : 'Ctrl';

// Transport lives on BARE keys (no modifier), gated by the Hotkeys arm, plus a fixed,
// always-on ⌘/Ctrl path (⌘G GO, ⌘. Clear, ⌘⇧. Clear everything — audit S6). ⌘C stays
// copy. These two bare keys are configurable; Clear is fixed to Esc. Turning outputs on or
// off has no key on purpose: it closes every output window and NDI sender, so a stray
// press would blank the room and the online feed. Use the Outputs button.
const ACTIONS = [
  { key: 'keyboard_go',   label: 'GO' },
  { key: 'keyboard_logo', label: 'Logo' },
];

const DEFAULTS = { go: 'g', logo: 'l' };

export default function ShortcutSettings() {
  const [keys, setKeys] = useState(DEFAULTS);
  const [armBare, setArmBare] = useState(true);
  const [armJump, setArmJump] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    Promise.all([
      window.cue.settings.get('shortcut_arm_bare'),
      window.cue.settings.get('shortcut_arm_jump'),
      ...ACTIONS.map((a) => window.cue.settings.get(a.key)),
    ]).then(([arm, armJ, ...vals]) => {
      setArmBare(arm !== false); // default armed when unset
      setArmJump(armJ === true); // default disarmed when unset
      const loaded = {};
      ACTIONS.forEach((a, i) => { loaded[a.key] = vals[i] ?? DEFAULTS[a.key.replace('keyboard_', '')]; });
      setKeys(loaded);
    });
  }, []);

  async function handleSave() {
    await window.cue.settings.set('shortcut_arm_bare', armBare);
    await window.cue.settings.set('shortcut_arm_jump', armJump);
    await Promise.all(ACTIONS.map((a) => window.cue.settings.set(a.key, keys[a.key])));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function handleKeyInput(settingKey, e) {
    const raw = e.target.value;
    const char = raw.slice(-1).toLowerCase();
    if (char && /^[a-z0-9,./;'[\]]$/.test(char)) {
      setKeys((prev) => ({ ...prev, [settingKey]: char }));
    }
  }

  return (
    <section className="space-y-md">
      {showAll && <ShortcutsOverlay onClose={() => setShowAll(false)} />}
      <div className="flex items-start justify-between gap-md">
        <div>
        <h2 className="text-headline-md font-semibold text-on-surface flex items-center gap-sm">
          <span className="material-symbols-outlined text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>keyboard</span>
          Keyboard Shortcuts
        </h2>
        </div>
        <button
          onClick={() => setShowAll(true)}
          className="btn btn-sm btn-secondary shrink-0 mt-xs"
        >
          <span className="material-symbols-outlined text-[16px]">visibility</span>
          View All
        </button>
      </div>

      {/* Configurable bare transport keys */}
      <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl overflow-hidden">
        <div className="px-md py-sm border-b border-outline-variant/20">
          <span className="text-label-sm font-label-sm text-on-surface-variant">Transport keys</span>
        </div>
        {ACTIONS.map((action, i) => (
          <div
            key={action.key}
            className={`px-md py-sm flex items-center gap-lg ${i < ACTIONS.length - 1 ? 'border-b border-outline-variant/20' : ''}`}
          >
            <div className="w-40 shrink-0">
              <p className="text-label-sm font-label-sm text-on-surface">{action.label}</p>
            </div>
            <input
              value={(keys[action.key] ?? '').toUpperCase()}
              onChange={(e) => handleKeyInput(action.key, e)}
              maxLength={2}
              className="w-10 h-8 text-center text-label-sm font-mono text-on-surface bg-surface-container-lowest border border-outline-variant/50 rounded-lg outline-none focus:border-primary focus:ring-1 focus:ring-primary/30"
            />
          </div>
        ))}
      </div>

      {/* Full reference — the same shared list the ? overlay shows */}
      {shortcutGroups({ go: keys.keyboard_go || 'g', logo: keys.keyboard_logo || 'l' }).map((g) => (
        <ReferenceCard key={g.title} title={g.title} rows={g.rows} />
      ))}

      {/* Safety: arm the bare GO / Clear keys (a stray press can't go to air). */}
      <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl px-md py-sm flex items-center gap-lg">
        <button
          onClick={() => setArmBare((v) => !v)}
          role="switch"
          aria-checked={armBare}
          className={`relative w-10 h-6 rounded-full shrink-0 transition-colors cursor-pointer ${armBare ? 'bg-tertiary-container' : 'bg-surface-container-highest'}`}
        >
          <span className={`absolute top-[3px] w-[18px] h-[18px] rounded-full bg-on-surface transition-all ${armBare ? 'left-[19px]' : 'left-[3px]'}`} />
        </button>
        <div className="flex-1">
          <p className="text-label-sm font-label-sm text-on-surface">Hotkeys</p>
          <p className="text-[11px] text-on-surface-variant mt-[2px]">Off: use {MOD}G and {MOD}. instead</p>
        </div>
      </div>

      {/* Arm the positional verse-jump keys (Q W E …). Off by default. */}
      <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl px-md py-sm flex items-center gap-lg">
        <button
          onClick={() => setArmJump((v) => !v)}
          role="switch"
          aria-checked={armJump}
          className={`relative w-10 h-6 rounded-full shrink-0 transition-colors cursor-pointer ${armJump ? 'bg-tertiary-container' : 'bg-surface-container-highest'}`}
        >
          <span className={`absolute top-[3px] w-[18px] h-[18px] rounded-full bg-on-surface transition-all ${armJump ? 'left-[19px]' : 'left-[3px]'}`} />
        </button>
        <div className="flex-1">
          <p className="text-label-sm font-label-sm text-on-surface">Jump</p>
          <p className="text-[11px] text-on-surface-variant mt-[2px]">Q W E R go live with slide 1, 2, 3, 4</p>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          onClick={handleSave}
          className={`btn ${saved ? 'btn-go' : 'btn-primary'}`}
        >
          {saved ? 'Saved' : 'Save Shortcuts'}
        </button>
      </div>
    </section>
  );
}

function ReferenceCard({ title, rows }) {
  return (
    <div className="bg-surface-container-low border border-outline-variant/30 rounded-xl overflow-hidden">
      <div className="px-md py-sm border-b border-outline-variant/20">
        <span className="text-[13px] font-semibold text-on-surface">{title}</span>
      </div>
      {rows.map((row, i) => (
        <div
          key={i}
          className={`px-md py-sm flex items-center gap-lg ${i < rows.length - 1 ? 'border-b border-outline-variant/20' : ''}`}
        >
          <div className="flex items-center gap-xs w-44 shrink-0 flex-wrap">
            {row.keys.map((k) => (
              <span
                key={k}
                className="text-[13px] tabular-nums whitespace-nowrap text-on-surface bg-surface-container-high border border-outline-variant/30 px-sm py-[3px] rounded-md shrink-0"
              >
                {k}
              </span>
            ))}
          </div>
          <span className="text-body-md text-on-surface-variant">{row.desc}</span>
        </div>
      ))}
    </div>
  );
}
