import React, { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/useTranslation';
import type { DriveStatus } from '../utils/driveBackup';
import { connectDrive, disconnectDrive, driveAvailable, driveBackup, driveEnabled, reconnectDrive } from '../utils/driveRuntime';

export function useDriveStatus(): { status: DriveStatus; enabled: boolean; refresh: () => void } {
  const [status, setStatus] = useState<DriveStatus>(driveBackup.getStatus());
  const [enabled, setEnabled] = useState(driveEnabled());
  useEffect(() => driveBackup.subscribe(setStatus), []);
  return { status, enabled, refresh: () => setEnabled(driveEnabled()) };
}

/** One line: is the Drive back-up healthy? Shown next to the markup tools. */
export const DriveChip: React.FC = () => {
  const { t } = useTranslation();
  const { status, enabled } = useDriveStatus();
  if (!driveAvailable() || !enabled) return null;
  const text = status.needsAuth
    ? t.drive.chipSignIn
    : status.failed > 0
      ? t.drive.chipFailed.replace('{n}', String(status.failed))
      : status.queued > 0
        ? t.drive.chipQueued.replace('{n}', String(status.queued))
        : t.drive.chipDone;
  const color = status.needsAuth || status.failed > 0 ? 'text-amber-300' : status.queued > 0 ? 'text-sky-300' : 'text-emerald-300';
  return (
    <span className={`text-[10px] ${color}`} data-testid="drive-chip">
      {text}
    </span>
  );
};

/** Settings block: connect Google Drive for the automatic back-up (hidden when the build has no client ID). */
export const DrivePanel: React.FC = () => {
  const { t } = useTranslation();
  const { status, enabled, refresh } = useDriveStatus();
  const [error, setError] = useState(false);
  if (!driveAvailable()) return null;
  const btn = 'px-2.5 py-1.5 rounded-md text-xs font-medium bg-white/[0.08] hover:bg-white/[0.16] text-slate-100';
  return (
    <div className="mt-3 rounded-md border border-white/10 bg-white/[0.03] p-2.5 space-y-2" data-testid="drive-panel">
      <div className="text-[11px] font-semibold text-slate-200">{t.drive.title}</div>
      <div className="text-[10px] text-slate-400 leading-snug">{t.drive.hint}</div>
      {!enabled ? (
        <button
          className={`${btn} !bg-sky-500 !text-slate-950`}
          data-testid="drive-connect"
          onClick={async () => {
            setError(!(await connectDrive()));
            refresh();
          }}
        >
          {t.drive.connect}
        </button>
      ) : (
        <div className="space-y-1.5">
          <div className="text-[11px] text-slate-300" data-testid="drive-status">
            {status.needsAuth
              ? t.drive.needsAuth
              : status.failed > 0
                ? t.drive.failed.replace('{n}', String(status.failed))
                : status.queued > 0
                  ? t.drive.queued.replace('{n}', String(status.queued))
                  : t.drive.allSaved}
            {status.last ? ` · ${t.drive.last}: ${status.last.name}` : ''}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {status.needsAuth && (
              <button
                className={`${btn} !bg-sky-500 !text-slate-950`}
                onClick={async () => {
                  setError(!(await reconnectDrive()));
                  refresh();
                }}
              >
                {t.drive.reconnect}
              </button>
            )}
            {status.failed > 0 && (
              <button
                className={btn}
                onClick={async () => {
                  await driveBackup.retryFailed();
                  void driveBackup.flush();
                }}
              >
                {t.drive.retry}
              </button>
            )}
            <button className={btn} onClick={() => void driveBackup.flush()}>
              {t.drive.now}
            </button>
            <button
              className={btn}
              onClick={() => {
                disconnectDrive();
                refresh();
              }}
            >
              {t.drive.disconnect}
            </button>
          </div>
        </div>
      )}
      {error && <div className="text-[10px] text-amber-300">{t.drive.connectFailed}</div>}
    </div>
  );
};
