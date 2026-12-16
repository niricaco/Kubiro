import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Layers, Droplets, Warehouse, Cloud, X, Upload, Trash2, Puzzle } from 'lucide-react';
import type { ExtensionManager, InstalledModule } from '../extensions/host';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';

interface Props {
  onClose: () => void;
  manager?: ExtensionManager;
}

/** Modules installed from a file: list, switch on/off, remove, and install a new one. */
const InstalledModules: React.FC<{ manager: ExtensionManager }> = ({ manager }) => {
  const { t } = useTranslation();
  const status = useSyncExternalStore((cb) => manager.subscribe(cb), () => manager.getStatus());
  const [list, setList] = useState<InstalledModule[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => void manager.installed().then(setList);
  useEffect(refresh, [manager, status]);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    // the file is program code: it runs as soon as it is read, so the user confirms by name first
    if (!window.confirm(t.modules.installConfirm.replace('{file}', f.name))) {
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await manager.install(await f.text());
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  return (
    <div className="space-y-2 pt-2 border-t border-white/[0.08]" data-testid="installed-modules">
      <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
        <Puzzle className="w-4 h-4 text-sky-400" />
        <span>{t.modules.installedTitle}</span>
      </div>
      {list.length === 0 && <div className="text-xs text-slate-500">{t.modules.noneInstalled}</div>}
      {list.map((m) => {
        const st = status.find((x) => x.id === m.id);
        return (
          <div key={m.id} className="flex items-center gap-2 text-xs">
            <div className="flex-1 min-w-0">
              <div className="text-slate-100 truncate">
                {m.name} <span className="text-slate-500">v{m.version}</span>
              </div>
              <div className={st?.state === 'error' ? 'text-red-400' : 'text-slate-500'}>
                {st?.state === 'error' ? `${t.modules.failed}: ${st.error ?? ''}` : st?.state === 'running' ? t.modules.running : t.modules.off}
              </div>
            </div>
            <label className="flex items-center gap-1 text-slate-300">
              <input type="checkbox" checked={m.enabled} onChange={(e) => void manager.setEnabled(m.id, e.target.checked).then(refresh)} />
              {t.modules.enabled}
            </label>
            <button className="p-1 rounded text-slate-400 hover:text-red-400" aria-label={t.modules.remove} title={t.modules.remove} onClick={() => void manager.remove(m.id).then(refresh)}>
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
      <input ref={fileRef} type="file" accept=".js,.mjs,text/javascript" className="hidden" data-testid="module-file-input" onChange={(e) => void onFile(e.target.files?.[0])} />
      <button
        disabled={busy}
        onClick={() => fileRef.current?.click()}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-xs text-slate-100 disabled:opacity-50"
      >
        <Upload className="w-3.5 h-3.5" />
        {t.modules.install}
      </button>
      <p className="text-[11px] text-amber-300/90">{t.modules.installWarning}</p>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
};

/** Upcoming modules built on top of the free viewer. Information only: no links, no prices. */
export const ModulesDialog: React.FC<Props> = ({ onClose, manager }) => {
  const { t } = useTranslation();
  const backdrop = useBackdropDismiss(onClose);
  const items = [
    { key: 'cloud', icon: Cloud, ...t.modules.cloud },
    { key: 'sprinkler', icon: Droplets, ...t.modules.sprinkler },
    { key: 'stock', icon: Warehouse, ...t.modules.stock },
  ];
  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" {...backdrop}>
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-auto rounded-xl bg-[#141922] border border-white/10 p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t.modules.title}
        data-testid="modules-dialog"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Layers className="w-4 h-4 text-sky-400" />
            <span>{t.modules.title}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-white" aria-label={t.modules.close}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-400">{t.modules.intro}</p>
        <div className="divide-y divide-white/[0.06]">
          {items.map((it) => {
            const Icon = it.icon;
            return (
              <div key={it.key} className="py-3 flex items-start gap-3">
                <Icon className="w-4 h-4 mt-0.5 text-sky-400 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-slate-100">{it.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded border border-white/15 text-slate-300">{t.modules.soon}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">{it.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
        {manager && <InstalledModules manager={manager} />}
      </div>
    </div>
  );
};
