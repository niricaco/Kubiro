import React, { useCallback, useEffect, useState } from 'react';
import {
  clearStoredData,
  deleteClosedSession,
  deleteCloudStored,
  getStorageInfo,
  listCloudStored,
  listDiskModels,
  restoreClosedSession,
  STORAGE_CHANGED_EVENT,
  type CloudStoredItem,
  type StorageInfo,
} from '../utils/modelStorage';
import { canPickFiles, keepModelsInBrowser, setKeepModelsInBrowser } from '../utils/fileHandles';
import { useTranslation } from '../i18n/useTranslation';
import { DrivePanel } from './DrivePanel';
import { KeptExports } from './KeptExports';

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Shows how much browser storage the app uses and lets the user delete saved data. */
export const StoragePanel: React.FC = () => {
  const { t } = useTranslation();
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [cloud, setCloud] = useState<CloudStoredItem[]>([]);
  const [disk, setDisk] = useState<string[]>([]);
  const [keep, setKeep] = useState(keepModelsInBrowser());
  const [confirming, setConfirming] = useState(false);

  const refresh = useCallback(() => {
    void getStorageInfo().then(setInfo);
    void listCloudStored().then(setCloud);
    void listDiskModels().then(setDisk);
  }, []);
  useEffect(refresh, [refresh]);
  // figures follow every store/remove, not only opening the panel
  useEffect(() => {
    let timer: number | undefined;
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 300);
    };
    window.addEventListener(STORAGE_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(STORAGE_CHANGED_EVENT, onChange);
      window.clearTimeout(timer);
    };
  }, [refresh]);

  const clear = async () => {
    await clearStoredData();
    setConfirming(false);
    refresh();
  };

  return (
    <details className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300" onToggle={refresh}>
      <summary className="cursor-pointer font-medium text-slate-200">{t.storage.title}</summary>
      <div className="mt-2 space-y-1.5" data-testid="storage-panel">
        {info ? (
          <>
            {info.appCacheBytes !== null && (
              <div data-testid="app-cache-size">
                {t.storage.appCache}: {formatBytes(info.appCacheBytes)}
              </div>
            )}
            <div data-testid="data-size">
              {t.storage.dataTotal}: {formatBytes(info.dataBytes)}
            </div>
            {info.appCacheBytes !== null && <p className="text-slate-500">{t.storage.appCacheNote}</p>}
            <div>
              {t.storage.thisTab}: {info.ownModels} × {formatBytes(info.ownBytes)}
            </div>
            <div>
              {t.storage.otherTabs}: {info.otherLive} · {t.storage.viewpoints}: {info.viewpoints}
            </div>
            <div className="space-y-1" data-testid="disk-models">
              <div className="text-slate-400">{t.storage.diskTitle}</div>
              {disk.length === 0 ? (
                <div className="text-slate-500">{t.storage.diskNone}</div>
              ) : (
                disk.map((n) => (
                  <div key={n} className="rounded bg-white/[0.04] px-2 py-1 truncate" title={n} data-testid="disk-model-item">
                    {n}
                  </div>
                ))
              )}
              <label className="flex items-start gap-2 pt-1 cursor-pointer">
                <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  type="checkbox"
                  className="accent-sky-500 mt-0.5"
                  checked={keep}
                  data-testid="keep-models"
                  onChange={(e) => {
                    setKeepModelsInBrowser(e.target.checked);
                    setKeep(e.target.checked);
                  }}
                />
                <span>
                  {t.storage.keep}
                  <span className="block text-slate-500">{t.storage.keepHint}</span>
                </span>
              </label>
              {!canPickFiles() && !keep && <p className="text-amber-400/90">{t.storage.noFsa}</p>}
            </div>
            <div className="space-y-1" data-testid="cloud-stored">
              <div className="text-slate-400">{t.storage.cloudTitle}</div>
              {cloud.length === 0 ? (
                <div className="text-slate-500">{t.storage.cloudNone}</div>
              ) : (
                cloud.map((c) => (
                  <div key={c.fileName} className="flex items-center justify-between gap-2 rounded bg-white/[0.04] px-2 py-1" data-testid="cloud-stored-item">
                    <span className="truncate" title={c.fileName}>
                      {c.fileName} · {formatBytes(c.bytes)} · {t.storage.cloudExpires.replace('{date}', new Date(c.expiresAt).toLocaleString())}
                    </span>
                    <button
                      onClick={async () => {
                        await deleteCloudStored(c.fileName);
                        refresh();
                      }}
                      data-testid="cloud-stored-delete"
                      aria-label={`${t.storage.delete}: ${c.fileName}`}
                      className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 shrink-0"
                    >
                      {t.storage.delete}
                    </button>
                  </div>
                ))
              )}
              <p className="text-slate-500">{t.storage.cloudNote}</p>
            </div>
            {info.closed.length > 0 && (
              <div className="space-y-1" data-testid="closed-sessions">
                <div className="text-slate-400">{t.storage.closedTabs}</div>
                {info.closed.map((c) => (
                  <div key={c.sessionId} className="flex items-center justify-between gap-2 rounded bg-white/[0.04] px-2 py-1">
                    <span className="truncate">
                      {new Date(c.lastSeen).toLocaleString()} · {c.models} × {formatBytes(c.bytes)}
                    </span>
                    <span className="flex gap-1 shrink-0">
                      {c.models > 0 && (
                        <button onClick={() => void restoreClosedSession(c.sessionId)} className="px-1.5 py-0.5 rounded bg-sky-500/80 hover:bg-sky-500 text-slate-950 font-medium">
                          {t.storage.restore}
                        </button>
                      )}
                      <button
                        onClick={async () => {
                          await deleteClosedSession(c.sessionId);
                          refresh();
                        }}
                        className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20"
                      >
                        {t.storage.delete}
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div>…</div>
        )}
        <p className="text-slate-500">{t.storage.note}</p>
        {confirming ? (
          <div className="flex gap-2">
            <button onClick={clear} className="px-2 py-1 rounded bg-red-500/80 hover:bg-red-500 text-white font-medium">
              {t.storage.confirm}
            </button>
            <button onClick={() => setConfirming(false)} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20">
              {t.storage.cancel}
            </button>
          </div>
        ) : (
          <button onClick={() => setConfirming(true)} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 font-medium">
            {t.storage.clear}
          </button>
        )}
      </div>
      <KeptExports />
      <DrivePanel />
    </details>
  );
};
