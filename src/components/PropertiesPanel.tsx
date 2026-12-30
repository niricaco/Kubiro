import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Crosshair, X } from 'lucide-react';
import { IfcElementRecord, UnitSystem } from '../types/bim';
import { getIfcCategoryLabel } from '../utils/ifcCategories';
import { queryFor } from '../utils/elementSearch';
import { formatDistance } from '../utils/units';
import { useTranslation } from '../i18n/useTranslation';

interface PropertiesPanelProps {
  element: IfcElementRecord;
  unitSystem: UnitSystem;
  onFocus: () => void;
  onClose: () => void;
  modelName?: string;
  /** Open and flash the matching entry of the left sidebar. key: `type:<ifcType>`, `model:<id>`, `storey:<name>`. */
  onNavigate?: (key: string, tab: 'models' | 'layers') => void;
  /** Open the search with this query. */
  onSearch?: (query: string) => void;
}

/** Floating, collapsible properties panel for the selected element (docked on the right of the viewport). */
export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({ element, unitSystem, onFocus, onClose, modelName, onNavigate, onSearch }) => {
  const go = (kind: 'type' | 'model' | 'storey') => {
    if (!onNavigate) return;
    if (kind === 'model') onNavigate(`model:${element.modelId}`, 'models');
    else if (kind === 'storey') onNavigate(`storey:${element.storeyName}`, 'layers');
    else onNavigate(`type:${element.ifcType}`, 'layers');
  };
  const linkCls = 'text-sky-400 hover:text-sky-300 hover:underline cursor-pointer text-right';
  const { lang, t } = useTranslation();
  const [collapsed, setCollapsed] = useState(false);

  const searchLink = (key: 'type' | 'material', name: string) =>
    onSearch ? (
      <button type="button" onClick={() => onSearch(queryFor(key, name))} title={t.inspector.findSame} className={`${linkCls} break-words min-w-0`}>{name}</button>
    ) : (
      <span className="text-slate-200 text-right break-words min-w-0">{name}</span>
    );
  const typeSets = element.typeInfo?.propertySets ?? [];

  const dims = useMemo(() => {
    if (element.worldBox.isEmpty()) return null;
    const { min, max } = element.worldBox;
    return { x: Math.abs(max.x - min.x), y: Math.abs(max.y - min.y), z: Math.abs(max.z - min.z) };
  }, [element]);

  return (
    <div
      data-testid="properties-panel"
      className="absolute right-3 top-14 z-20 w-[300px] max-w-[calc(100%-1.5rem)] max-h-[calc(100%-8rem)] flex flex-col rounded-lg bg-[#141922]/95 border border-white/10 shadow-xl backdrop-blur-sm"
    >
      <div className="flex items-start gap-2 px-3 py-2.5 border-b border-white/[0.08]">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white break-words">{element.name}</div>
          <button type="button" onClick={() => go('type')} className="text-xs text-sky-400 hover:text-sky-300 hover:underline mt-0.5 text-left" data-testid="link-type">
            {getIfcCategoryLabel(element.ifcType, lang)}
          </button>
        </div>
        <button
          onClick={onFocus}
          title={t.inspector.focus}
          className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] shrink-0"
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] shrink-0"
        >
          {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        <button
          onClick={onClose}
          className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/[0.08] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!collapsed && (
        <div className="overflow-y-auto p-3 space-y-3">
          <div className="space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">{t.inspector.storey}</span>
              <button type="button" onClick={() => go('storey')} className={linkCls}>{element.storeyName}</button>
            </div>
            {modelName && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{t.inspector.modelLabel}</span>
                <button type="button" onClick={() => go('model')} className={`${linkCls} truncate max-w-[190px]`} data-testid="link-model">{modelName}</button>
              </div>
            )}
            {element.typeInfo?.name && (
              <div className="flex justify-between gap-2" data-testid="prop-type">
                <span className="text-slate-400 shrink-0">{t.inspector.typeName}</span>
                {searchLink('type', element.typeInfo.name)}
              </div>
            )}
            {!!element.materials?.length && (
              <div className="flex justify-between gap-2" data-testid="prop-materials">
                <span className="text-slate-400 shrink-0">{t.inspector.materials}</span>
                <span className="text-right min-w-0">
                  {element.materials.map((m, i) => <span key={i} className="block">{searchLink('material', m)}</span>)}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-slate-400">ExpressID</span>
              <span className="font-mono tabular-nums text-slate-200">#{element.expressID}</span>
            </div>
            {element.globalId && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{t.inspector.guid}</span>
                <span className="font-mono text-[11px] text-slate-300 truncate max-w-[170px]">
                  {element.globalId}
                </span>
              </div>
            )}
            {dims && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">{t.inspector.dimensions}</span>
                <span className="font-mono tabular-nums text-slate-200 text-right">
                  {formatDistance(dims.x, unitSystem, Math.max(dims.x, dims.y, dims.z))} × {formatDistance(dims.z, unitSystem, Math.max(dims.x, dims.y, dims.z))} ×{' '}
                  {formatDistance(dims.y, unitSystem, Math.max(dims.x, dims.y, dims.z))}
                </span>
              </div>
            )}
          </div>

          {[...element.propertySets, ...typeSets].map((pset, i) => (
            <div key={i} className="pt-3 border-t border-white/[0.08] space-y-2" data-testid={i < element.propertySets.length ? 'prop-set' : 'prop-type-set'}>
              <div className="text-xs font-semibold text-slate-200">
                {pset.name}
                {i >= element.propertySets.length && <span className="font-normal text-slate-400"> ({t.inspector.ofType})</span>}
              </div>
              <div className="space-y-1.5">
                {pset.properties.map((p, j) => (
                  <div key={j} className="flex justify-between gap-2 text-xs">
                    <span className="text-slate-400 truncate">{p.name}</span>
                    {p.link && onNavigate ? (
                      <button type="button" onClick={() => go(p.link!)} className={`${linkCls} font-mono tabular-nums break-all`}>{p.value}</button>
                    ) : (
                      <span className="text-slate-200 font-mono tabular-nums text-right break-all">{p.value}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
