import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ExtensionManager, WorkspaceEntry } from '../extensions/host';
import { useTranslation } from '../i18n/useTranslation';

/** Header switch: the plain viewer and every workspace a module registered. Owned by Kubiro, always visible. */
export const WorkspaceSwitch: React.FC<{ manager: ExtensionManager }> = ({ manager }) => {
  const { t } = useTranslation();
  const list = useSyncExternalStore((cb) => manager.subscribe(cb), () => manager.getWorkspaces());
  const active = useSyncExternalStore((cb) => manager.subscribe(cb), () => manager.getActiveWorkspace());
  if (list.length === 0) return null;
  const btn = (on: boolean) =>
    `px-2 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${on ? 'bg-sky-500 text-slate-950' : 'text-slate-300 hover:bg-white/[0.1]'}`;
  return (
    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.06] shrink-0" data-testid="workspace-switch" role="group" aria-label={t.workspace.switch}>
      <button className={btn(active === null)} aria-pressed={active === null} data-testid="workspace-viewer" onClick={() => manager.setWorkspace(null)}>
        {t.workspace.viewer}
      </button>
      {list.map((w) => (
        <button key={w.spec.id} className={btn(active === w.spec.id)} aria-pressed={active === w.spec.id} data-testid={`workspace-${w.spec.id}`} onClick={() => manager.setWorkspace(w.spec.id)}>
          {w.spec.title}
        </button>
      ))}
    </div>
  );
};

type Region = 'left' | 'right' | 'status';

const RegionBody: React.FC<{ entry: WorkspaceEntry; region: Region; className: string; testId: string }> = ({ entry, region, className, testId }) => {
  const ref = useRef<HTMLDivElement>(null);
  const build = entry.spec.regions?.[region];
  // the left region would cover the view compass: tell it how wide the region is (CSS variable --ws-left)
  useEffect(() => {
    const el = ref.current;
    if (region !== 'left' || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--ws-left', `${el.offsetWidth}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.documentElement.style.removeProperty('--ws-left');
    };
  }, [region, build]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !build) return;
    let cleanup: void | (() => void);
    try {
      cleanup = build(el);
    } catch (e) {
      console.error('[modules] workspace region failed', entry.spec.id, region, e);
      el.textContent = e instanceof Error ? e.message : String(e);
    }
    return () => {
      try {
        if (typeof cleanup === 'function') cleanup();
      } finally {
        el.replaceChildren();
      }
    };
  }, [entry, region, build]);
  if (!build) return null;
  return <div ref={ref} className={className} data-testid={testId} />;
};

/** The module's own regions around the viewport while its workspace is active. */
export const WorkspaceRegions: React.FC<{ entry: WorkspaceEntry | null }> = ({ entry }) => {
  if (!entry) return null;
  return (
    <>
      <RegionBody entry={entry} region="left" testId="workspace-left" className="absolute left-0 top-0 bottom-8 z-30 overflow-auto bg-[#141922]/95 border-r border-white/10 text-xs text-slate-200" />
      <RegionBody entry={entry} region="right" testId="workspace-right" className="absolute right-0 top-0 bottom-8 z-30 overflow-auto bg-[#141922]/95 border-l border-white/10 text-xs text-slate-200" />
      <RegionBody entry={entry} region="status" testId="workspace-status" className="absolute left-0 right-0 bottom-0 z-30 bg-[#141922]/95 border-t border-white/10 text-xs text-slate-200" />
    </>
  );
};
