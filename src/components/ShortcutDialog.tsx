import React, { useState } from 'react';
import { FolderOpen, Link2, MonitorDown, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { InstallDialog } from './InstallDialog';

export interface ShortcutEntry {
  /** The shortcut file's name. */
  name: string;
  /** Where it points, when known. */
  target: string | null;
  /** Desktop app: why it could not be opened. */
  reason?: 'unreadable' | 'missing' | 'unsupported' | 'network';
}

interface Props {
  /** browser: shortcuts cannot be followed here; desktop: these shortcuts could not be opened. */
  mode: 'browser' | 'desktop';
  entries: ShortcutEntry[];
  /** Opens the file chooser so the user can pick the target files by hand. */
  onPick: () => void;
  onClose: () => void;
}

/** Tells the user about Windows shortcuts in a dropped folder and offers the ways to open what they point to. */
export function ShortcutDialog({ mode, entries, onPick, onClose }: Props) {
  const { t } = useTranslation();
  const backdrop = useBackdropDismiss(onClose);
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [installOpen, setInstallOpen] = useState(false);
  const s = t.shortcuts;

  if (installOpen) {
    return (
      <InstallDialog
        onClose={() => setInstallOpen(false)}
        canPrompt={isInstallable}
        isInstalled={isInstalled}
        onPrompt={async () => {
          if (await install()) setInstallOpen(false);
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" {...backdrop}>
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-[#141922] border border-white/10 p-6 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={s.title}
        data-testid="shortcut-dialog"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Link2 className="w-4 h-4 text-sky-400" />
            <span>{s.title}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-slate-400 hover:text-white" aria-label={s.close}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-300">
          {(mode === 'browser' ? s.browserText : s.desktopUnresolved).replace('{n}', String(entries.length))}
        </p>
        {mode === 'browser' && <p className="text-xs text-slate-400">{s.targets}</p>}
        <ul className="space-y-1 text-xs max-h-56 overflow-y-auto" data-testid="shortcut-list">
          {entries.map((e, i) => (
            <li key={`${e.name}-${i}`} className="rounded bg-white/[0.04] px-2 py-1.5">
              <div className="text-slate-200 truncate" title={e.name}>
                {e.name}
              </div>
              <div className="text-slate-400 font-mono break-all select-text">{e.target ?? s.unknownTarget}</div>
              {e.reason && <div className="text-amber-300">{s.reasons[e.reason]}</div>}
            </li>
          ))}
        </ul>
        <div className="space-y-2">
          <button
            onClick={onPick}
            className="w-full px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5"
            data-testid="shortcut-pick"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            {s.pickTargets}
          </button>
          <p className="text-[11px] text-slate-500">{s.pickHint}</p>
        </div>
        {mode === 'browser' && (
          <div className="space-y-2">
            <button
              onClick={() => setInstallOpen(true)}
              className="w-full px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5"
              data-testid="shortcut-desktop"
            >
              <MonitorDown className="w-3.5 h-3.5 text-sky-400" />
              {s.desktop}
            </button>
            <p className="text-[11px] text-slate-500">{s.desktopHint}</p>
          </div>
        )}
      </div>
    </div>
  );
}
