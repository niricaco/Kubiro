import React, { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react';
import type { IfcElementRecord, LoadedIfcModel } from '../types/bim';
import { useTranslation } from '../i18n/useTranslation';

interface TreePanelProps {
  models: LoadedIfcModel[];
  hiddenTypes: Set<string>;
  hiddenStoreys: Set<string>;
  selectedId: string | null;
  onSelect: (el: IfcElementRecord) => void;
  onToggleModel: (modelId: string) => void;
  onToggleStorey: (name: string) => void;
  onToggleType: (ifcType: string) => void;
  hiddenElementIds?: Set<string>;
  onToggleElement?: (id: string) => void;
  /** Expanded rows, owned by the parent so they survive switching sidebar tabs. */
  openKeys?: Set<string>;
  onOpenKeysChange?: Dispatch<SetStateAction<Set<string>>>;
}

const MAX_ROWS = 300;

interface LevelNode {
  name: string;
  count: number;
  /** Lowest height (world Y, the viewer is Y-up) of the level's elements; used when the model has no storey elevation. */
  minZ: number;
  categories: Map<string, IfcElementRecord[]>;
}

/** File > level (storey / top-level group / layer) > category > element, the same for every format. */
export function TreePanel({
  models,
  hiddenTypes,
  hiddenStoreys,
  selectedId,
  onSelect,
  onToggleModel,
  onToggleStorey,
  onToggleType,
  hiddenElementIds,
  onToggleElement,
  openKeys,
  onOpenKeysChange,
}: TreePanelProps) {
  const { t } = useTranslation();
  const [localOpen, setLocalOpen] = useState<Set<string>>(new Set());
  const open = openKeys ?? localOpen;
  const setOpen = onOpenKeysChange ?? setLocalOpen;
  const [shown, setShown] = useState<Record<string, number>>({});
  const toggle = (key: string) =>
    setOpen((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const trees = useMemo(
    () =>
      models.map((m) => {
        const levels = new Map<string, LevelNode>();
        for (const el of m.elements.values()) {
          let lv = levels.get(el.storeyName);
          if (!lv) {
            lv = { name: el.storeyName, count: 0, minZ: Infinity, categories: new Map() };
            levels.set(el.storeyName, lv);
          }
          lv.count += 1;
          if (!el.worldBox.isEmpty()) lv.minZ = Math.min(lv.minZ, el.worldBox.min.y); // viewer space is Y-up
          const arr = lv.categories.get(el.ifcType);
          if (arr) arr.push(el);
          else lv.categories.set(el.ifcType, [el]);
        }
        // Levels go bottom-up: IFC storey elevation first, otherwise the lowest element height.
        const elevByName = new Map((m.storeys ?? []).map((s) => [s.name, s.elevation]));
        const heightOf = (lv: LevelNode) => elevByName.get(lv.name) ?? (Number.isFinite(lv.minZ) ? lv.minZ : 0);
        const sorted = [...levels.values()].sort(
          (a, b) => heightOf(a) - heightOf(b) || a.name.localeCompare(b.name, undefined, { numeric: true }),
        );
        return { model: m, levels: sorted };
      }),
    [models],
  );

  if (models.length === 0) return <p className="text-xs text-slate-500">{t.tree.empty}</p>;

  const Chevron = ({ k }: { k: string }) => (open.has(k) ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />);
  const Eyebtn = ({ visible, onClick, label }: { visible: boolean; onClick: () => void; label: string }) => (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className="p-1 rounded text-slate-400 hover:text-slate-100 shrink-0"
    >
      {visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-600" />}
    </button>
  );

  const renderLevel = (lv: LevelNode, mk: string, extraPad = 'pl-3') => {
                const lk = `${mk}|l:${lv.name}`;
                return (
                  <div key={lk} className={extraPad}>
                    <div
                      onClick={() => toggle(lk)}
                      data-testid="tree-level"
                      className="flex items-center gap-1 py-1 px-1 rounded hover:bg-white/[0.05] cursor-pointer text-slate-200"
                    >
                      <Chevron k={lk} />
                      <span className="truncate flex-1">{lv.name || t.tree.noLevel}</span>
                      <span className="text-slate-500 tabular-nums">{lv.count}</span>
                      <Eyebtn visible={!hiddenStoreys.has(lv.name)} onClick={() => onToggleStorey(lv.name)} label={t.tree.toggleLevel} />
                    </div>
                    {open.has(lk) &&
                      [...lv.categories.entries()].map(([cat, els]) => {
                        const ck = `${lk}|c:${cat}`;
                        const limit = shown[ck] ?? MAX_ROWS;
                        return (
                          <div key={ck} className="pl-3">
                            <div
                              onClick={() => toggle(ck)}
                              data-testid="tree-category"
                              className="flex items-center gap-1 py-1 px-1 rounded hover:bg-white/[0.05] cursor-pointer text-slate-300"
                            >
                              <Chevron k={ck} />
                              <span className="truncate flex-1">{cat}</span>
                              <span className="text-slate-500 tabular-nums">{els.length}</span>
                              <Eyebtn visible={!hiddenTypes.has(cat)} onClick={() => onToggleType(cat)} label={t.tree.toggleCategory} />
                            </div>
                            {open.has(ck) && (
                              <div className="pl-5">
                                {els.slice(0, limit).map((el) => (
                                  <div
                                    key={el.id}
                                    data-testid="tree-element"
                                    onClick={() => onSelect(el)}
                                    className={`py-1 px-1.5 rounded cursor-pointer truncate ${
                                      selectedId === el.id ? 'bg-sky-500/20 text-sky-100' : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                                    }`}
                                  >
                                    <span className="flex items-center gap-1">
                                      <span className={`truncate flex-1 ${hiddenElementIds?.has(el.id) ? 'opacity-40 line-through' : ''}`}>{el.name || `#${el.expressID}`}</span>
                                      {onToggleElement && (
                                        <Eyebtn visible={!hiddenElementIds?.has(el.id)} onClick={() => onToggleElement(el.id)} label={t.tree.toggleElement} />
                                      )}
                                    </span>
                                  </div>
                                ))}
                                {els.length > limit && (
                                  <button
                                    onClick={() => setShown((p) => ({ ...p, [ck]: limit + MAX_ROWS }))}
                                    className="text-sky-400 hover:text-sky-300 px-1.5 py-1"
                                  >
                                    {t.tree.more.replace('{n}', String(els.length - limit))}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                );
                };

  // Project > Site > Building above the levels (IFC files that carry it); each group's eye hides / shows its levels.
  const renderGroup = (key: string, label: string, kind: string, lvls: LevelNode[], pad: string, children: React.ReactNode) => {
    const anyVisible = lvls.some((l) => !hiddenStoreys.has(l.name));
    return (
      <div key={key} className={pad}>
        <div
          onClick={() => toggle(key)}
          data-testid={`tree-${kind}`}
          className="flex items-center gap-1 py-1 px-1 rounded hover:bg-white/[0.05] cursor-pointer text-slate-200"
        >
          <Chevron k={key} />
          <span className="truncate flex-1">{label}</span>
          <span className="text-slate-500 tabular-nums">{lvls.reduce((n, l) => n + l.count, 0)}</span>
          <Eyebtn
            visible={anyVisible}
            onClick={() => {
              for (const l of lvls) if (anyVisible ? !hiddenStoreys.has(l.name) : hiddenStoreys.has(l.name)) onToggleStorey(l.name);
            }}
            label={t.tree.toggleLevel}
          />
        </div>
        {open.has(key) && children}
      </div>
    );
  };
  const renderSpatial = (model: LoadedIfcModel, levels: LevelNode[], mk: string) => {
    const sp = model.spatial!;
    const placed = levels.filter((l) => sp.levelPath[l.name]);
    const loose = levels.filter((l) => !sp.levelPath[l.name]);
    const sites = new Map<string, Map<string, LevelNode[]>>();
    for (const l of placed) {
      const [site, building] = sp.levelPath[l.name];
      if (!sites.has(site)) sites.set(site, new Map());
      const bm = sites.get(site)!;
      if (!bm.has(building)) bm.set(building, []);
      bm.get(building)!.push(l);
    }
    const pk = `${mk}|p`;
    return renderGroup(
      pk,
      sp.project || t.tree.project,
      'project',
      placed,
      'pl-3',
      <>
        {[...sites.entries()].map(([site, buildings]) => {
          const siteLevels = [...buildings.values()].flat();
          const inner = [...buildings.entries()].map(([building, lvls]) =>
            building
              ? renderGroup(`${mk}|b:${site}/${building}`, building, 'building', lvls, 'pl-3', lvls.map((l) => renderLevel(l, mk)))
              : lvls.map((l) => renderLevel(l, mk)),
          );
          return site ? renderGroup(`${mk}|s:${site}`, site, 'site', siteLevels, 'pl-3', inner) : inner;
        })}
        {loose.map((l) => renderLevel(l, mk))}
      </>,
    );
  };

  return (
    <div className="space-y-0.5 text-xs" data-testid="tree-panel">
      {trees.map(({ model, levels }) => {
        const mk = `m:${model.id}`;
        return (
          <div key={model.id}>
            <div
              onClick={() => toggle(mk)}
              data-testid="tree-model"
              className="flex items-center gap-1 py-1 px-1 rounded hover:bg-white/[0.05] cursor-pointer text-slate-100 font-semibold"
            >
              <Chevron k={mk} />
              <span className="truncate flex-1">{model.fileName}</span>
              <span className="text-slate-500 font-normal tabular-nums">{model.elementCount}</span>
              <Eyebtn visible={model.visible} onClick={() => onToggleModel(model.id)} label={t.tree.toggleFile} />
            </div>
            {open.has(mk) &&
              (model.spatial && Object.keys(model.spatial.levelPath).length > 0
                ? renderSpatial(model, levels, mk)
                : levels.map((lv) => renderLevel(lv, mk)))}
          </div>
        );
      })}
    </div>
  );
}
