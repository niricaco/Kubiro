import React from 'react';
import { Layers, Droplets, Warehouse, Cloud, X } from 'lucide-react';
import { useTranslation } from '../i18n/useTranslation';
import { useBackdropDismiss } from '../hooks/useBackdropDismiss';

interface Props {
  onClose: () => void;
}

/** Upcoming modules built on top of the free viewer. Information only: no links, no prices. */
export const ModulesDialog: React.FC<Props> = ({ onClose }) => {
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
        className="w-full max-w-lg rounded-xl bg-[#141922] border border-white/10 p-6 space-y-4 shadow-2xl"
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
      </div>
    </div>
  );
};
