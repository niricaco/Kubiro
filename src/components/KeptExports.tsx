import React, { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/useTranslation';
import { deliverAgain, listExports, onExported, removeExport, type ExportedFile } from '../utils/exportFile';
import { formatBytes } from './StoragePanel';

/** The copies Kubiro keeps of everything exported (newest first): save one again, or remove it. */
export const KeptExports: React.FC = () => {
  const { t } = useTranslation();
  const [files, setFiles] = useState<ExportedFile[]>([]);
  const reload = () => void listExports().then(setFiles);
  useEffect(() => {
    reload();
    // a new export appears in the list at once (the listener runs after the copy is stored)
    return onExported(() => reload());
  }, []);
  return (
    <div className="mt-3 space-y-1.5" data-testid="kept-exports">
      <div className="text-[11px] font-semibold text-slate-200">{t.storage.keptTitle}</div>
      <div className="text-[10px] text-slate-400 leading-snug">{t.storage.keptHint}</div>
      {files.length === 0 ? (
        <div className="text-[10px] text-slate-500">{t.storage.keptNone}</div>
      ) : (
        <div className="max-h-48 overflow-auto space-y-1">
          {files.map((f) => (
            <div key={f.id} className="flex items-center gap-1.5 text-[11px]" data-testid="kept-export">
              <div className="min-w-0 flex-1">
                <div className="truncate text-slate-200" title={f.name}>
                  {f.name}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {new Date(f.t).toLocaleString()} · {formatBytes(f.blob.size)}
                </div>
              </div>
              <button className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 shrink-0" onClick={() => void deliverAgain(f)} data-testid="kept-export-save">
                {t.storage.keptSave}
              </button>
              <button
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 shrink-0"
                aria-label={`${t.storage.keptRemove}: ${f.name}`}
                title={t.storage.keptRemove}
                onClick={() => void removeExport(f.id).then(reload)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
