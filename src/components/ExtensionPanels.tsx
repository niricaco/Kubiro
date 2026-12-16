import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ActivePanel, ExtensionManager } from '../extensions/host';

/** One module panel: the module builds its own content into a plain element. */
const PanelBody: React.FC<{ panel: ActivePanel }> = ({ panel }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cleanup: void | (() => void);
    try {
      cleanup = panel.mount(el);
    } catch (e) {
      console.error('[modules] panel mount failed', panel.key, e);
      el.textContent = e instanceof Error ? e.message : String(e);
    }
    return () => {
      try {
        if (typeof cleanup === 'function') cleanup();
      } finally {
        el.replaceChildren();
      }
    };
  }, [panel]);
  return <div ref={ref} className="kubiro-module-panel text-xs text-slate-200" />;
};

/** Floating panels of run-time modules, stacked at the right edge of the viewport. */
export const ExtensionPanels: React.FC<{ manager: ExtensionManager; toast: string | null }> = ({ manager, toast }) => {
  const panels = useSyncExternalStore(
    (cb) => manager.subscribe(cb),
    () => manager.getPanels(),
  );
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  if (panels.length === 0 && !toast) return null;
  return (
    <div className="absolute right-3 top-14 z-30 flex flex-col gap-2 items-end pointer-events-none max-h-[calc(100%-5rem)]" data-testid="module-panels">
      {panels.map((p) => (
        <div
          key={p.key}
          className="pointer-events-auto w-72 max-w-[80vw] rounded-lg bg-[#141922]/95 border border-white/10 shadow-xl overflow-hidden flex flex-col min-h-0"
          data-testid={`module-panel-${p.id}`}
        >
          <button
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-100 bg-white/[0.04] hover:bg-white/[0.08] text-left"
            onClick={() => setFolded((f) => ({ ...f, [p.key]: !f[p.key] }))}
          >
            {folded[p.key] ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span className="truncate">{p.title}</span>
          </button>
          <div className={folded[p.key] ? 'hidden' : 'p-2.5 overflow-auto max-h-[60vh]'}>
            <PanelBody panel={p} />
          </div>
        </div>
      ))}
      {toast && (
        <div className="pointer-events-auto max-w-72 rounded-md bg-sky-900/90 border border-sky-500/30 px-2.5 py-1.5 text-xs text-sky-50" role="status">
          {toast}
        </div>
      )}
    </div>
  );
};
