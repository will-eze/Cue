import { cleanErrorMessage, orFull } from '../utils/errorMessage';
import React, { useState, useEffect } from 'react';
import { useToast } from '../components/Toast';

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

// Backup / restore of the whole installation as one portable .cuebackup file
// (cue.db + every media asset). Restore is destructive — it replaces the live
// database and media, then relaunches — so it sits behind a confirm step.
export default function DataSettings() {
  const toast = useToast();
  const [diskUsage, setDiskUsage] = useState(null);
  const [busy, setBusy] = useState(null);   // 'export' | 'restore'
  const [confirming, setConfirming] = useState(false);

  useEffect(() => { window.cue.settings.getDiskUsage().then(setDiskUsage); }, []);

  function showFeedback(msg, kind = 'ok') {
    if (kind === 'error') toast.error(msg); else toast.success(msg);
  }

  async function handleExport() {
    setBusy('export');
    try {
      const res = await window.cue.settings.exportBackup();
      if (res?.ok) showFeedback(`Backup saved (${formatBytes(res.size)})`);
      else if (!res?.canceled) showFeedback(orFull(res?.error, 'Export failed'), 'error');
    } catch (err) {
      showFeedback(orFull(err, 'Export failed'), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function handleRestore() {
    setConfirming(false);
    setBusy('restore');
    try {
      const res = await window.cue.settings.importBackup();
      if (res?.ok) showFeedback('Backup restored — relaunching…');
      else if (!res?.canceled) showFeedback(res?.error || 'Restore failed', 'error');
    } catch (err) {
      showFeedback(cleanErrorMessage(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-md">
      <div>
        <h2 className="text-headline-md font-semibold text-on-surface flex items-center gap-sm">
          <span className="material-symbols-outlined text-primary" style={{ fontVariationSettings: "'FILL' 1" }}>database</span>
          Data
        </h2>
      </div>

      <div className="bg-surface-container rounded-xl border border-outline-variant/30">
        {/* Export */}
        <div className="flex items-center gap-md px-lg py-md border-b border-outline-variant/20">
          <div className="flex-1 min-w-0">
            <p className="text-body-sm font-semibold text-on-surface">Export backup</p>
            <p className="text-body-sm text-on-surface-variant/70 mt-[2px]">Everything, including {formatBytes(diskUsage)} of media</p>
          </div>
          <button
            onClick={handleExport}
            disabled={busy != null}
            className="btn btn-sm btn-secondary"
          >
            {busy === 'export' ? 'Exporting…' : 'Export'}
          </button>
        </div>

        {/* Restore */}
        <div className="flex items-center gap-md px-lg py-md">
          <div className="flex-1 min-w-0">
            <p className="text-body-sm font-semibold text-on-surface">Restore backup</p>
            <p className="text-body-sm text-on-surface-variant/70 mt-[2px]">Replaces everything in Cue, then restarts. Can’t be undone.</p>
          </div>
          {confirming ? (
            <div className="flex items-center gap-sm flex-wrap">
              <span className="text-label-sm font-label-sm text-danger whitespace-nowrap">Overwrite all?</span>
              <button
                onClick={handleRestore}
                className="btn btn-sm btn-danger-solid"
              >
                Choose file
              </button>
              <button
                onClick={() => setConfirming(false)}
                className="btn btn-sm btn-secondary"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirming(true)}
              disabled={busy != null}
              className="btn btn-sm btn-danger"
            >
              {busy === 'restore' ? 'Restoring…' : 'Restore'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
