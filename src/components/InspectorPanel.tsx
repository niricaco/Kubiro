import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  GripVertical,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  Focus,
  Layers,
  Palette,
  Pencil,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import { defaultCategoryHex } from '../utils/categoryColors';
import { StoragePanel } from './StoragePanel';
import { visibleRange } from '../utils/virtualList';
import { DiagnosticsButton } from './DiagnosticsButton';
import { ScaleControl } from './ScaleControl';
import { ClashGroupsEditor } from './ClashGroupsEditor';
import type { ClashGroupConfig } from '../utils/clashGroups';
import {
  ClashRecord,
  ClashStatus,
  InspectorTab,
  LoadedIfcModel,
  MeasurementRecord,
  PointColorMode,
  SavedViewpoint,
  UnitSystem,
} from '../types/bim';
import { ClashTargetFilter } from '../engine/clashDetection';
import { getIfcCategoryLabel } from '../utils/ifcCategories';
import { formatDistance } from './BimViewport';
import { formatAngle, formatArea, polygonPerimeter } from '../utils/measureMath';
import { IMPERIAL_UNITS, METRIC_UNITS, isImperial } from '../utils/units';
import { groupPairText } from '../utils/clashGroups';
import { useTranslation, type Language } from '../i18n/useTranslation';
import { LangChoice } from './LangChoice';
import { CopyButton } from './CopyButton';
import { ReopenPrompt } from './ReopenPrompt';
import { MiddleEllipsis } from './MiddleEllipsis';

interface InspectorPanelProps {
  open: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onClose: () => void;

  // Models
  models: LoadedIfcModel[];
  alignToSharedOrigin: boolean;
  onToggleAlignSharedOrigin: () => void;
  onOpenFilePicker: () => void;
  onLoadDemoModels: () => void;
  /** Opens the comparison of two drawing versions. */
  onCompareDrawings?: () => void;
  /** Models remembered from the last visit that need the browser's permission to reopen. */
  pendingReopenCount?: number;
  onReopenPending?: () => void;
  /** A PDF whose scale was never set, to open with the measured length ready (n changes on each measurement). */
  scaleFocus?: { modelId: string; n: number } | null;
  /** Scales read off the page picture by text recognition, per model id (shown for confirmation). */
  scaleHints?: Record<string, { scanning: boolean; found?: { ratio: number; labelled: boolean; count: number }[] }>;
  /** Order of the file cards; saved with the workspace state. */
  fileOrder?: string[];
  onFileOrderChange?: (order: string[]) => void;
  onToggleModelVisibility: (modelId: string) => void;
  onSoloModel: (modelId: string) => void;
  onModelOpacityChange: (modelId: string, opacity: number) => void;
  onModelFlatChange?: (modelId: string, flat: boolean) => void;
  onToggleModelTint: (modelId: string) => void;
  onChangeModelTintColor: (modelId: string, color: string) => void;
  /** Removes these files with one click (one undo brings all of them back). */
  onRemoveModels: (modelIds: string[]) => void;
  onChangePointCloud?: (modelId: string, patch: { mode?: PointColorMode; size?: number }) => void;
  onDownloadModel: (model: LoadedIfcModel) => void;
  onFocusModel: (model: LoadedIfcModel) => void;
  onFocusBox: (box: import('three').Box3) => void;

  // Layers & Storeys
  hiddenTypes: Set<string>;
  hiddenStoreys: Set<string>;
  explode: number;
  onChangeExplode: (v: number) => void;
  onToggleTypeVisibility: (ifcType: string) => void;
  onIsolateType: (ifcType: string, additive?: boolean) => void;
  colorByCategory: boolean;
  colorOverrideAll: boolean;
  categoryColors: Record<string, string>;
  onToggleColorByCategory: () => void;
  onToggleColorOverrideAll: () => void;
  onChangeCategoryColor: (ifcType: string, hex: string) => void;
  onResetCategoryColors: () => void;
  onCommitCategoryColors: () => void;

  /** BCF issues tab (built by the app) and its count. */
  issuesContent?: React.ReactNode;
  searchContent?: React.ReactNode;
  treeContent?: React.ReactNode;
  tourContent?: React.ReactNode;
  issuesCount?: number;

  // Saved viewpoints
  viewpoints: SavedViewpoint[];
  onSaveViewpoint: (name: string) => void;
  onRestoreViewpoint: (id: string) => void;
  onCopyViewLink?: (includeFileNames: boolean, linkLang: Language) => Promise<boolean>;
  onRenameViewpoint: (id: string, name: string) => void;
  onDeleteViewpoint: (id: string) => void;
  onExportViewpoints: () => void;
  onImportViewpoints: (file: File) => void;
  onShowAllTypes: () => void;
  onHideAllTypes: () => void;
  onToggleStoreyVisibility: (storeyName: string) => void;
  onShowAllStoreys: () => void;

  // Clash detection
  clashMode: 'pair' | 'groups';
  onChangeClashMode: (m: 'pair' | 'groups') => void;
  clashGroupConfig: ClashGroupConfig;
  onChangeClashGroupConfig: (c: ClashGroupConfig) => void;
  onClashGroupError: (message: string) => void;
  clashTargetA: ClashTargetFilter;
  clashTargetB: ClashTargetFilter;
  clashToleranceMm: number;
  clashClearanceMm: number;
  clashVisibleOnly: boolean;
  isolateClashes: boolean;
  clashes: ClashRecord[];
  activeClashId: string | null;
  clashHasRun: boolean;
  onChangeClashTargetA: (t: ClashTargetFilter) => void;
  onChangeClashTargetB: (t: ClashTargetFilter) => void;
  onChangeClashToleranceMm: (mm: number) => void;
  onChangeClashClearanceMm: (mm: number) => void;
  onToggleClashVisibleOnly: () => void;
  onToggleIsolateClashes: () => void;
  clashProgress: number | null;
  onCancelClash: () => void;
  onRunClashDetection: () => void;
  onClearClashes: () => void;
  onSelectClash: (clash: ClashRecord) => void;
  onChangeClashStatus: (clashId: string, status: ClashStatus) => void;
  onExportClashesCsv: () => void;
  onExportClashesBcf: () => void;

  // Measurements
  measurements: MeasurementRecord[];
  /** Item to reveal and flash (from a link in the properties card). */
  flashNav?: { key: string; n: number } | null;
  onRescaleModel?: (modelId: string, ratio: number) => void;
  /** PDF drawings only: move the PDF to the document panel instead. */
  onOpenModelAsDocument?: (modelId: string) => void;
  showMeasureLabels: boolean;
  measureLabelSize: number;
  onChangeMeasureLabelSize: (px: number) => void;
  flashMeasureId?: { id: string; n: number } | null;
  activeSheets?: Record<string, string | null>;
  onSelectSheet?: (modelId: string, sheetId: string | null) => void;
  onToggleMeasureLabels: () => void;
  unitSystem: UnitSystem;
  onChangeUnitSystem: (u: UnitSystem) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearMeasurements: () => void;
  onFocusMeasurement: (m: MeasurementRecord) => void;

  // Selected Element
  width: number;
  onWidthChange: (w: number) => void;
  onWidthCommit: (w: number) => void;
}

function encodeFilterValue(f: ClashTargetFilter): string {
  if (f.kind === 'all') return 'all';
  if (f.kind === 'model') return `model:${f.modelId}`;
  return `layer:${f.ifcType}`;
}

function decodeFilterValue(val: string): ClashTargetFilter {
  if (val === 'all') return { kind: 'all' };
  if (val.startsWith('model:')) return { kind: 'model', modelId: val.slice(6) };
  if (val.startsWith('layer:')) return { kind: 'layer', ifcType: val.slice(6) };
  return { kind: 'all' };
}


/** Colour swatch that throttles live updates to one per animation frame; persists on commit. */
const ThrottledColorInput: React.FC<{
  value: string;
  title: string;
  onLive: (hex: string) => void;
  onCommit: () => void;
}> = ({ value, title, onLive, onCommit }) => {
  const [draft, setDraft] = React.useState<string | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const pendingRef = React.useRef<string>(value);
  return (
    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
      type="color"
      title={title}
      value={draft ?? value}
      onChange={(e) => {
        pendingRef.current = e.target.value;
        setDraft(e.target.value);
        if (rafRef.current === null) {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            onLive(pendingRef.current);
          });
        }
      }}
      onBlur={() => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        if (draft !== null) onLive(pendingRef.current);
        setDraft(null);
        setTimeout(onCommit, 0);
      }}
      className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
    />
  );
};

export const SIDEBAR_DEFAULT_WIDTH = 340;
export const SIDEBAR_MIN_WIDTH = 280;
export const clampSidebarWidth = (w: number) =>
  Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(w, 720, window.innerWidth * 0.6)));

const CLASH_ROW_H = 158;

type ClashHandlers = { current: { select: (c: ClashRecord) => void; status: (id: string, s: ClashStatus) => void } };

/**
 * The clash list. Memoised on its data only: the app re-renders on every mouse move (cursor coordinates), and
 * re-rendering hundreds of rows each time made the viewport nearly unusable after a big clash run.
 */
const ClashRows = React.memo(
  function ClashRows({ clashes, activeClashId, t, onSelectRef }: { clashes: ClashRecord[]; activeClashId: string | null; t: ReturnType<typeof useTranslation>['t']; onSelectRef: ClashHandlers }) {
    // Real list virtualisation: only the rows around the viewport are in the DOM, however many clashes there are.
    // Hundreds of rows made browser extensions (password managers) rescan the page for seconds on every change.
    const wrap = React.useRef<HTMLDivElement>(null);
    const [range, setRange] = React.useState({ start: 0, end: 20 });
    React.useEffect(() => {
      const el = wrap.current;
      if (!el) return;
      let scroller: HTMLElement | null = el.parentElement;
      while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
      const host = scroller ?? document.documentElement;
      let raf = 0;
      const update = () => {
        raf = 0;
        const offset = el.getBoundingClientRect().top - host.getBoundingClientRect().top + host.scrollTop;
        const next = visibleRange(host.scrollTop, host.clientHeight || 600, offset, CLASH_ROW_H, clashes.length);
        setRange((r) => (r.start === next.start && r.end === next.end ? r : next));
      };
      const onScroll = () => {
        if (!raf) raf = requestAnimationFrame(update);
      };
      update();
      host.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      return () => {
        host.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
        if (raf) cancelAnimationFrame(raf);
      };
    }, [clashes]);
    return (
      <div ref={wrap} style={{ paddingTop: range.start * CLASH_ROW_H, paddingBottom: Math.max(0, clashes.length - range.end) * CLASH_ROW_H }}>
    {clashes.slice(range.start, range.end).map((c) => {
                  const active = c.id === activeClashId;
                  return (
                    <div
                      key={c.id}
                      data-active-clash={active ? 'true' : undefined}
                      onClick={() => onSelectRef.current.select(c)}
                      style={{ height: CLASH_ROW_H }}
                      className={`py-2.5 px-2 -mx-2 rounded-lg cursor-pointer transition-colors space-y-1.5 overflow-hidden border-b border-white/[0.06] ${
                        active ? 'bg-red-500/12' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100 font-mono tabular-nums">
                          #{c.index} ·{' '}
                          {c.severity === 'hard'
                            ? `${t.clashSeverity.hard} ${c.penetrationMm} mm`
                            : `${t.clashSeverity.clearance} ${Math.abs(c.penetrationMm)} mm`}
                          {c.partial && <span className="font-normal text-amber-300"> · {t.clashCsv.partial}</span>}
                        </span>
                        <button
                          type="button"
                          data-testid="clash-status"
                          title="Open → Fix → Approved"
                          onClick={(e) => {
                            e.stopPropagation();
                            const next: ClashStatus = c.status === 'open' ? 'fix' : c.status === 'fix' ? 'approved' : 'open';
                            onSelectRef.current.status(c.id, next);
                          }}
                          className={`border rounded px-1.5 py-0.5 text-[11px] ${
                            c.status === 'approved'
                              ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                              : c.status === 'fix'
                                ? 'border-amber-500/40 text-amber-300 bg-amber-500/10'
                                : 'border-white/10 text-slate-300 bg-[#0E1116]'
                          }`}
                        >
                          {c.status === 'approved' ? 'Approved' : c.status === 'fix' ? 'Fix' : 'Open'}
                        </button>
                      </div>
                      <div className="text-xs text-red-300 truncate">
                        A: {c.elementAName}
                      </div>
                      <div className="text-xs text-amber-300 truncate">
                        B: {c.elementBName}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        A: {c.modelAName}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate" title={c.modelBName}>
                        B: {c.modelBName} · {c.storeyName}
                      </div>
                      <div className="text-[11px] text-sky-300/80 truncate min-h-[14px]">
                        {groupPairText(c.groupAName, c.groupBName)}
                      </div>
                    </div>
                  );
                })}
      </div>
    );
  },
  (a, b) => a.clashes === b.clashes && a.activeClashId === b.activeClashId && a.t === b.t,
);

export const InspectorPanel: React.FC<InspectorPanelProps> = (props) => {
  const { lang, t } = useTranslation();
  const clashHandlers = React.useRef({ select: props.onSelectClash, status: props.onChangeClashStatus });
  clashHandlers.current = { select: props.onSelectClash, status: props.onChangeClashStatus };
  const [viewLinkNames, setViewLinkNames] = useState(false);
  const [viewLinkLang, setViewLinkLang] = useState<Language | null>(null);
  const {
    open,
    activeTab,
    onTabChange,
    onClose,
    models,
    alignToSharedOrigin,
    onToggleAlignSharedOrigin,
    onOpenFilePicker,
    onLoadDemoModels,
    onCompareDrawings,
    pendingReopenCount = 0,
    onReopenPending,
    scaleFocus,
    scaleHints,
    fileOrder = [],
    onFileOrderChange,
    onToggleModelVisibility,
    onSoloModel,
    onModelOpacityChange,
    onModelFlatChange,
    onToggleModelTint,
    onChangeModelTintColor,
    onRemoveModels,
    onChangePointCloud,
    onDownloadModel,
    onFocusModel,
    onFocusBox,
    hiddenTypes,
    hiddenStoreys,
    explode,
    onChangeExplode,
    onToggleTypeVisibility,
    onIsolateType,
    colorByCategory,
    colorOverrideAll,
    categoryColors,
    onToggleColorByCategory,
    onToggleColorOverrideAll,
    onChangeCategoryColor,
    onResetCategoryColors,
    onCommitCategoryColors,
    viewpoints,
    issuesContent,
    searchContent,
    treeContent,
    tourContent,
    issuesCount = 0,
    onSaveViewpoint,
    onRestoreViewpoint,
    onCopyViewLink,
    onRenameViewpoint,
    onDeleteViewpoint,
    onExportViewpoints,
    onImportViewpoints,
    onShowAllTypes,
    onHideAllTypes,
    onToggleStoreyVisibility,
    onShowAllStoreys,
    clashMode,
    onChangeClashMode,
    clashGroupConfig,
    onChangeClashGroupConfig,
    onClashGroupError,
    clashTargetA,
    clashTargetB,
    clashToleranceMm,
    clashClearanceMm,
    clashVisibleOnly,
    isolateClashes,
    clashes,
    activeClashId,
    clashHasRun,
    onChangeClashTargetA,
    onChangeClashTargetB,
    onChangeClashToleranceMm,
    onChangeClashClearanceMm,
    onToggleClashVisibleOnly,
    onToggleIsolateClashes,
    clashProgress,
    onCancelClash,
    onRunClashDetection,
    onClearClashes,
    onSelectClash,
    onChangeClashStatus,
    onExportClashesCsv,
    onExportClashesBcf,
    measurements,
    showMeasureLabels,
    onToggleMeasureLabels,
    flashNav,
    onRescaleModel,
    onOpenModelAsDocument,
    measureLabelSize,
    onChangeMeasureLabelSize,
    flashMeasureId,
    activeSheets,
    onSelectSheet,
    unitSystem,
    onChangeUnitSystem,
    onDeleteMeasurement,
    onClearMeasurements,
    onFocusMeasurement,
    width,
    onWidthChange,
    onWidthCommit,
  } = props;

  const [viewpointDraft, setViewpointDraft] = React.useState('');
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameDraft, setRenameDraft] = React.useState('');

  // Aggregate layers across all loaded models
  const aggregatedTypes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of models) {
      for (const el of m.elements.values()) {
        counts.set(el.ifcType, (counts.get(el.ifcType) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([ifcType, count]) => ({
        ifcType,
        label: getIfcCategoryLabel(ifcType, lang),
        count,
        visible: !hiddenTypes.has(ifcType),
      }))
      .sort((a, b) => b.count - a.count);
  }, [models, hiddenTypes, lang]);

  const aggregatedStoreys = useMemo(() => {
    const map = new Map<string, { name: string; elevation: number; count: number }>();
    for (const m of models) {
      for (const el of m.elements.values()) {
        const stMeta = m.storeys.find((s) => s.name === el.storeyName);
        const existing = map.get(el.storeyName);
        if (existing) {
          existing.count += 1;
        } else {
          map.set(el.storeyName, {
            name: el.storeyName,
            elevation: stMeta?.elevation ?? 999,
            count: 1,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => a.elevation - b.elevation);
  }, [models]);


  /** Marks a row as a navigation target; the flashed one scrolls into view. */
  const navAttrs = (key: string) => ({
    'data-nav': key,
    ref: flashNav?.key === key ? (el: HTMLElement | null) => el?.scrollIntoView({ block: 'center' }) : undefined,
  });

  const tabs: { id: InspectorTab; label: string; count?: number }[] = [
    { id: 'models', label: t.inspector.modelsTab, count: models.length },
    { id: 'layers', label: t.inspector.layersTab, count: aggregatedTypes.length },
    { id: 'search', label: t.search.tab },
    { id: 'tree', label: t.tree.tab },
    { id: 'views', label: t.inspector.viewsTab, count: viewpoints.length },
    { id: 'issues', label: t.issues.tab, count: issuesCount },
    { id: 'clash', label: t.inspector.clashTab, count: clashes.length },
    { id: 'measure', label: t.inspector.measureTab, count: measurements.length },
  ];


  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  // file names shown in full (click to toggle); long names are cut with the full name in the tooltip
  const [fullNames, setFullNames] = useState<Set<string>>(new Set());
  const toggleFullName = (id: string) =>
    setFullNames((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
  useEffect(() => {
    if (!scaleFocus) return;
    const target = models.find((x) => x.id === scaleFocus.modelId);
    const base = target?.fileName.match(/^(.*) · p\.\d+$/)?.[1];
    if (base) setOpenGroups((prev) => (prev.has(base) ? prev : new Set(prev).add(base)));
  }, [scaleFocus]);
  const toggleGroupOpen = (base: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(base)) next.delete(base);
      else next.add(base);
      return next;
    });
  // pages of one multi-page PDF ("name · p.3") are shown as one collapsible entry
  const fileEntries = useMemo(() => {
    const out: ({ kind: 'single'; model: LoadedIfcModel } | { kind: 'pdf'; base: string; pages: LoadedIfcModel[] })[] = [];
    const groups = new Map<string, LoadedIfcModel[]>();
    for (const m of models) {
      const mm = /^(.*) · p\.\d+$/.exec(m.fileName);
      if (m.schema === 'PDF' && mm) {
        const list = groups.get(mm[1]);
        if (list) list.push(m);
        else groups.set(mm[1], [m]);
      }
    }
    const done = new Set<string>();
    for (const m of models) {
      const mm = /^(.*) · p\.\d+$/.exec(m.fileName);
      if (m.schema === 'PDF' && mm && (groups.get(mm[1])?.length ?? 0) > 1) {
        if (!done.has(mm[1])) {
          done.add(mm[1]);
          out.push({ kind: 'pdf', base: mm[1], pages: groups.get(mm[1])! });
        }
      } else out.push({ kind: 'single', model: m });
    }
    return out;
  }, [models]);
  // card order of the Files panel: dragged by the grip, saved with the workspace
  const entryOrder = fileOrder;
  const setEntryOrder = (next: string[]) => onFileOrderChange?.(next);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const moveDragged = (key: string, clientY: number) => {
    const list = listRef.current;
    if (!list) return;
    const cards = Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-entry-key]'));
    const keys = cards.map((c) => c.dataset.entryKey ?? '');
    const from = keys.indexOf(key);
    if (from < 0) return;
    let to = cards.length - 1;
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) {
        to = i;
        break;
      }
    }
    if (to === from) return;
    const next = [...keys];
    next.splice(from, 1);
    next.splice(to, 0, key);
    setEntryOrder(next);
  };
  const moveByOne = (key: string, delta: number) => {
    const keys = orderedEntries.map(entryKeyOf);
    const from = keys.indexOf(key);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= keys.length) return;
    keys.splice(from, 1);
    keys.splice(to, 0, key);
    setEntryOrder(keys);
    // the handle is re-created in its new place: keep the keyboard focus on it
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`:scope > [data-entry-key="${CSS.escape(key)}"] [data-testid="file-drag-handle"]`)?.focus(),
    );
  };
  const dragHandle = (key: string) => (
    <button
      type="button"
      aria-label={t.inspector.dragToReorder}
      title={t.inspector.dragToReorder}
      data-testid="file-drag-handle"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKey(key);
      }}
      onPointerMove={(e) => {
        if (dragKey === key) moveDragged(key, e.clientY);
      }}
      onPointerUp={() => setDragKey(null)}
      onPointerCancel={() => setDragKey(null)}
      onKeyDown={(e) => {
        // keyboard: arrow up / down moves the card one place
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        moveByOne(key, e.key === 'ArrowUp' ? -1 : 1);
      }}
      className={`shrink-0 touch-none p-0.5 -ml-1 text-slate-500 hover:text-slate-200 ${dragKey === key ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      <GripVertical className="w-3.5 h-3.5" />
    </button>
  );
  const entryKeyOf = (e: { kind: 'single'; model: LoadedIfcModel } | { kind: 'pdf'; base: string; pages: LoadedIfcModel[] }) =>
    e.kind === 'single' ? e.model.fileName : `pdf:${e.base}`;
  const orderedEntries = useMemo(() => {
    const rank = new Map(entryOrder.map((k, i) => [k, i] as const));
    const r = (e: (typeof fileEntries)[number]) => rank.get(entryKeyOf(e)) ?? Number.MAX_SAFE_INTEGER;
    return [...fileEntries].sort((a, b) => r(a) - r(b));
  }, [fileEntries, entryOrder]);

  const renderModelCard = (m: LoadedIfcModel, handle?: React.ReactNode) => (
                  <div key={m.id + (flashNav?.key === `model:${m.id}` ? `:${flashNav.n}` : '')} {...navAttrs(`model:${m.id}`)} className={`rounded-lg border border-l-2 border-white/20 border-l-sky-500/60 bg-white/[0.06] shadow-sm p-2.5 space-y-2 transition-opacity ${m.visible ? '' : 'opacity-60'} ${flashNav?.key === `model:${m.id}` ? 'kubiro-flash' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      {handle}
                      {/* flex-1: the name column takes the free width, so the middle cut follows the panel width (also when it grows) */}
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => toggleFullName(m.id)}
                          title={m.shortName ? `${m.fileName}\n(${t.inspector.shortNameHint}: ${m.shortName})` : m.fileName}
                          aria-expanded={fullNames.has(m.id)}
                          data-testid="file-name"
                          className={`block w-full text-left text-xs font-semibold text-slate-100 ${fullNames.has(m.id) ? 'whitespace-normal break-all' : 'truncate'}`}
                        >
                          {fullNames.has(m.id) ? m.fileName : <MiddleEllipsis text={m.fileName} title={m.shortName ? `${m.fileName}\n(${t.inspector.shortNameHint}: ${m.shortName})` : undefined} />}
                        </button>
                        {m.georef && (
                          <div className="text-[10px] text-sky-300/90 font-mono tabular-nums mt-0.5" data-testid="georef-info">
                            {t.inspector.georef}: {m.georef.crs ? `${m.georef.crs} · ` : ''}E {m.georef.eastings.toFixed(2)} · N {m.georef.northings.toFixed(2)} · H {m.georef.height.toFixed(2)}
                            {m.georef.rotation ? ` · ${((m.georef.rotation * 180) / Math.PI).toFixed(2)}°` : ''}
                          </div>
                        )}
                        {/* each value is its own unit with no dot between: when the line wraps, no separator is left at the end of a line */}
                        <div className="flex flex-wrap items-baseline gap-x-2.5 text-[11px] text-slate-400 font-mono tabular-nums mt-0.5" data-testid="file-meta">
                          <span className="whitespace-nowrap">{m.schema}</span>
                          <span className="whitespace-nowrap">
                            {m.elementCount.toLocaleString()}{'\u00a0'}{m.pointCloud ? (lang === 'hu' ? 'pont' : 'points') : lang === 'hu' ? 'elem' : 'elems'}
                          </span>
                          <span className="whitespace-nowrap">{(m.fileSize / 1024).toFixed(0)}{'\u00a0'}KB</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => (e.ctrlKey || e.metaKey ? onSoloModel(m.id) : onToggleModelVisibility(m.id))}
                          title={t.inspector.visibilityHint}
                          aria-label={t.inspector.visibilityHint}
                          className={`p-1.5 rounded-md transition-colors ${
                            m.visible
                              ? 'text-sky-400 bg-sky-500/10 hover:bg-sky-500/20'
                              : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          {m.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          onClick={() => onSoloModel(m.id)}
                          title={t.inspector.showOnlyModel}
                          aria-label={t.inspector.showOnlyModel}
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors"
                        >
                          <Focus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => onFocusModel(m)}
                          title={t.inspector.zoomToModel}
                          aria-label={t.inspector.zoomToModel}
                          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                        {m.rawBuffer && (
                          <button
                            onClick={() => onDownloadModel(m)}
                            title={t.inspector.saveToComputer}
                            aria-label={t.inspector.saveToComputer}
                            data-testid="model-download"
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => onRemoveModels([m.id])}
                          title={t.inspector.removeModel}
                          aria-label={t.inspector.removeModel}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Opacity & Discipline Color Override */}
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => onToggleModelTint(m.id)}
                        className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 ${
                          m.useTintColor
                            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                            : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Palette className="w-3 h-3" />
                        <span>{t.inspector.tint}</span>
                      </button>
                      {m.useTintColor && (
                        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                          type="color"
                          value={m.tintColor}
                          onChange={(e) => onChangeModelTintColor(m.id, e.target.value)}
                          className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer shrink-0"
                        />
                      )}
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                          type="range"
                          aria-label={t.inspector.opacity.replace(/:$/, '')}
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={m.opacity}
                          onChange={(e) =>
                            onModelOpacityChange(m.id, parseFloat(e.target.value))
                          }
                          className="w-full accent-sky-500 cursor-pointer"
                        />
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 w-9 text-right shrink-0">
                          {Math.round(m.opacity * 100)}%
                        </span>
                      </div>
                    </div>
                    {onModelFlatChange && (
                      <button
                        data-testid="model-flat"
                        aria-pressed={!!m.flat}
                        title={t.inspector.flatHint}
                        onClick={() => onModelFlatChange(m.id, !m.flat)}
                        className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
                          m.flat
                            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                            : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Layers className="w-3 h-3" />
                        <span>{t.inspector.flat}</span>
                      </button>
                    )}
                    {m.diagnostics && <DiagnosticsButton model={m} />}
                    {m.pointCloud && onChangePointCloud && (
                      <div className="space-y-1.5" data-testid="point-cloud-controls">
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="shrink-0 w-14">{t.pointCloud.size}</span>
                          <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                            type="range"
                            min={1}
                            max={10}
                            step={0.5}
                            value={m.pointCloud.size}
                            data-testid="point-size"
                            onChange={(e) => onChangePointCloud(m.id, { size: parseFloat(e.target.value) })}
                            className="w-full accent-sky-500 cursor-pointer"
                          />
                          <span className="font-mono tabular-nums w-8 text-right">{m.pointCloud.size}px</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span className="shrink-0 w-14">{t.pointCloud.color}</span>
                          <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                            value={m.pointCloud.mode}
                            data-testid="point-color-mode"
                            onChange={(e) => onChangePointCloud(m.id, { mode: e.target.value as PointColorMode })}
                            className="flex-1 bg-white/[0.04] border border-white/10 rounded px-1.5 py-1 text-slate-200"
                          >
                            {m.pointCloud.has.rgb && <option value="rgb">RGB</option>}
                            {m.pointCloud.has.intensity && <option value="intensity">{t.pointCloud.intensity}</option>}
                            <option value="elevation">{t.pointCloud.elevation}</option>
                            {m.pointCloud.has.classification && <option value="class">{t.pointCloud.classification}</option>}
                          </select>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {m.pointCloud.count.toLocaleString()}
                          {m.pointCloud.total > m.pointCloud.count ? ` / ${m.pointCloud.total.toLocaleString()}` : ''} {t.pointCloud.points}
                        </div>
                      </div>
                    )}
                    {m.drawingScale && onRescaleModel && m.visible && (
                      <ScaleControl
                        ratio={m.drawingScale.ratio}
                        detected={m.drawingScale.detected ?? (scaleHints?.[m.id]?.found?.length ? scaleHints[m.id].found : undefined)}
                        autoApplied={m.drawingScale.autoApplied === true && !m.drawingScale.userSet}
                        scanning={!m.drawingScale.userSet && scaleHints?.[m.id]?.scanning === true}
                        lastMeasured={(() => { const d = measurements.filter((x) => !x.kind || x.kind === 'distance'); return d.length > 0 ? d[d.length - 1].distance : null; })()}
                        unit={unitSystem}
                        focusKey={scaleFocus?.modelId === m.id ? scaleFocus.n : undefined}
                        onApply={(r) => onRescaleModel(m.id, r)}
                        onOpenAsDocument={onOpenModelAsDocument ? () => onOpenModelAsDocument(m.id) : undefined}
                      />
                    )}
                    {m.strayGroups && m.strayGroups.length > 0 && (
                        <div className="mt-2 rounded-md border border-red-500/40 bg-red-500/[0.06] px-2.5 py-2 space-y-1.5" data-testid="stray-groups">
                          <div className="text-[11px] font-semibold text-red-300">
                            {t.stray.title} ({m.strayGroups.length})
                          </div>
                          <div className="text-[10px] text-slate-400 leading-snug">{t.stray.hint}</div>
                          {activeSheets?.[m.id] && (
                            <button
                              onClick={() => onSelectSheet?.(m.id, null)}
                              className="w-full text-left text-[11px] px-2 py-1 rounded bg-sky-500/20 hover:bg-sky-500/30 text-sky-200"
                            >
                              ← {t.stray.main}
                            </button>
                          )}
                        {m.strayGroups.map((g, i) => (
                            <button
                              key={g.id}
                              onClick={() => (onSelectSheet ? onSelectSheet(m.id, g.id) : onFocusBox(g.box))}
                              className={`w-full text-left text-[11px] px-2 py-1 rounded hover:bg-white/[0.1] text-slate-200 ${
                                activeSheets?.[m.id] === g.id ? 'bg-red-500/25' : 'bg-white/[0.05]'
                              }`}
                            >
                              {i + 1}. {g.layers.join(', ') || t.stray.layers} · {g.count}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
  );


  // after every hook: returning earlier changes the number of hooks between renders (React error #300)
  if (!open) return null;

  return (
    <aside
      style={{ ['--sbw' as string]: `${width}px` }}
      data-testid="inspector-aside"
      className="w-[var(--sbw)] max-sm:absolute max-sm:inset-y-0 max-sm:left-0 max-sm:w-full max-sm:z-[60] relative max-w-[90vw] max-sm:max-w-none h-full bg-[#141922] border-r border-white/[0.08] flex flex-col shrink-0 z-20"
    >
      {/* Drag handle to resize the sidebar (double-click resets). Width is previewed while dragging
          and saved once on release; touch-none keeps touch drags from scrolling the page. */}
      <div
        role="separator"
        aria-orientation="vertical"
        onDoubleClick={() => onWidthCommit(SIDEBAR_DEFAULT_WIDTH)}
        onPointerDown={(e) => {
          e.preventDefault();
          const handle = e.currentTarget;
          const pointerId = e.pointerId;
          const startX = e.clientX;
          const startW = width;
          let last = startW;
          const move = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            last = clampSidebarWidth(startW + ev.clientX - startX);
            onWidthChange(last);
          };
          const end = (ev: PointerEvent) => {
            if (ev.pointerId !== pointerId) return;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            document.body.style.cursor = '';
            try {
              handle.releasePointerCapture(pointerId);
            } catch {
              // capture already released
            }
            onWidthCommit(last);
          };
          try {
            handle.setPointerCapture(pointerId);
          } catch {
            // ignore browsers without pointer capture
          }
          document.body.style.cursor = 'col-resize';
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', end);
          window.addEventListener('pointercancel', end);
        }}
        className="max-sm:hidden absolute top-0 -right-1 w-2 h-full cursor-col-resize touch-none z-30 hover:bg-sky-500/30 active:bg-sky-500/50 transition-colors"
      />
      {/* Tab Bar */}
      <div className="flex items-center justify-between px-3 pt-2.5 pb-2 border-b border-white/[0.08] gap-1">
        <div className="flex items-center gap-0.5 flex-1 flex-wrap">
          {tabs.map((tItem) => {
            const active = activeTab === tItem.id;
            return (
              <button
                key={tItem.id}
                onClick={() => onTabChange(tItem.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 ${
                  active
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                <span>{tItem.label}</span>
                {tItem.count !== undefined && tItem.count > 0 && (
                  <span className="font-mono tabular-nums text-[10px] text-slate-400">
                    {tItem.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          onClick={onClose}
          aria-label={t.inspector.closePanel}
          title={t.inspector.closePanel}
          className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* 1. MODELS TAB */}
        {activeTab === 'models' && (
          <div className="space-y-4">
            {models.length === 0 && pendingReopenCount > 0 && onReopenPending && (
              <ReopenPrompt count={pendingReopenCount} onReopen={onReopenPending} />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                onClick={onOpenFilePicker}
                className="flex-1 min-w-[8rem] px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>{t.inspector.openMore}</span>
              </button>
              <button
                onClick={onLoadDemoModels}
                className="flex-1 min-w-[8rem] px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 font-medium text-xs transition-colors whitespace-nowrap"
              >
                {t.inspector.loadSample}
              </button>
            </div>
            {onCompareDrawings && models.length >= 2 && (
              <button
                onClick={onCompareDrawings}
                data-testid="compare-open"
                className="w-full px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 font-medium text-xs transition-colors"
              >
                {t.compare.open}
              </button>
            )}

            <label className="flex items-center justify-between gap-2 py-2 border-b border-white/[0.06] cursor-pointer">
              <div>
                <div className="text-xs font-medium text-slate-200">
                  {t.inspector.sharedCoordTitle}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t.inspector.sharedCoordDesc}
                </div>
              </div>
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                type="checkbox"
                checked={alignToSharedOrigin}
                onChange={onToggleAlignSharedOrigin}
                className="accent-sky-500 w-4 h-4 cursor-pointer"
              />
            </label>

            {models.length === 0 ? (
              <div className="py-10 text-center space-y-2 border border-dashed border-white/10 rounded-lg px-4">
                <Box className="w-8 h-8 text-slate-500 mx-auto" />
                <div className="text-sm font-medium text-slate-300">
                  {t.inspector.noModels}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {t.inspector.dragDropPrompt}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
              {models.length > 1 && (
                <div className="flex justify-end">
                  <button
                    onClick={() => {
                      if (confirmRemoveAll) {
                        setConfirmRemoveAll(false);
                        onRemoveModels(models.map((x) => x.id));
                      } else {
                        setConfirmRemoveAll(true);
                      }
                    }}
                    onBlur={() => setConfirmRemoveAll(false)}
                    data-testid="remove-all"
                    className={`text-[11px] px-2 py-1 rounded transition-colors ${confirmRemoveAll ? 'bg-red-500/20 text-red-300' : 'text-slate-400 hover:text-red-300 hover:bg-red-500/10'}`}
                  >
                    {confirmRemoveAll ? t.inspector.removeAllConfirm : t.inspector.removeAll}
                  </button>
                </div>
              )}
              <div className="space-y-2" ref={listRef}>
                {orderedEntries.map((entry) =>
                  entry.kind === 'single' ? (
                    <div key={entry.model.id} data-entry-key={entry.model.fileName}>
                      {renderModelCard(entry.model, dragHandle(entry.model.fileName))}
                    </div>
                  ) : (
                    <div key={`pdf:${entry.base}`} data-entry-key={`pdf:${entry.base}`} className="rounded-lg border border-l-2 border-white/20 border-l-sky-500/60 bg-white/[0.06] shadow-sm p-2.5 space-y-2" data-testid="pdf-group">
                      <div className="flex items-start justify-between gap-2">
                        {dragHandle(`pdf:${entry.base}`)}
                        <button
                          onClick={() => toggleGroupOpen(entry.base)}
                          className="min-w-0 flex items-start gap-1.5 text-left"
                          aria-expanded={openGroups.has(entry.base)}
                          data-testid="pdf-group-toggle"
                        >
                          {openGroups.has(entry.base) ? <ChevronDown className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />}
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-slate-100 truncate">{entry.base}</span>
                            <span className="block text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                              PDF · {t.inspector.pdfPages.replace('{n}', String(entry.pages.length))} · {entry.pages.filter((x) => x.visible).length} {t.inspector.pdfShown}
                            </span>
                          </span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => {
                              const shown = entry.pages.filter((x) => x.visible);
                              if (shown.length > 0) shown.forEach((x) => onToggleModelVisibility(x.id));
                              else onToggleModelVisibility(entry.pages[0].id);
                            }}
                            title={t.inspector.pdfVisibility}
                            aria-label={t.inspector.pdfVisibility}
                            className={`p-1.5 rounded-md transition-colors ${
                              entry.pages.some((x) => x.visible)
                                ? 'text-sky-400 bg-sky-500/10 hover:bg-sky-500/20'
                                : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.05]'
                            }`}
                          >
                            {entry.pages.some((x) => x.visible) ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            onClick={() => onRemoveModels(entry.pages.map((x) => x.id))}
                            title={t.inspector.pdfRemoveAll}
                            aria-label={t.inspector.pdfRemoveAll}
                            data-testid="pdf-group-remove"
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      {openGroups.has(entry.base) && (
                        <div className="pl-3 border-l border-white/10 space-y-2">
                          {entry.pages.map((pg) => renderModelCard(pg))}
                        </div>
                      )}
                    </div>
                  ),
                )}
              </div>
              </div>
            )}
            <StoragePanel />
          </div>
        )}

        {/* 2. LAYERS & STOREYS TAB */}
        {activeTab === 'layers' && (
          <div className="space-y-5">
            <div>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  <span>{t.inspector.layersTitle}</span>
                </h3>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    onClick={onShowAllTypes}
                    className="text-sky-400 hover:text-sky-300 font-medium"
                  >
                    {t.inspector.showAll}
                  </button>
                  <span className="text-slate-600">·</span>
                  <button
                    onClick={onHideAllTypes}
                    className="text-slate-400 hover:text-slate-200 font-medium"
                  >
                    {t.inspector.hideAll}
                  </button>
                </div>
              </div>

              <div className="mb-2 space-y-1.5 text-[11px] text-slate-300">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" type="checkbox" checked={colorByCategory} onChange={onToggleColorByCategory} />
                  <span>{t.inspector.colorByCategoryTitle}</span>
                </label>
                {colorByCategory && (
                  <div className="flex items-center justify-between gap-2 pl-5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other" type="checkbox" checked={colorOverrideAll} onChange={onToggleColorOverrideAll} />
                      <span>{t.inspector.colorOverrideAll}</span>
                    </label>
                    <button onClick={onResetCategoryColors} className="text-sky-400 hover:text-sky-300 font-medium shrink-0">
                      {t.inspector.resetColors}
                    </button>
                  </div>
                )}
              </div>

              {aggregatedTypes.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  {lang === 'hu' ? 'Nincs megjeleníthető IFC réteg.' : 'No layers available.'}
                </p>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {aggregatedTypes.map((layer) => (
                    <div
                      key={layer.ifcType + (flashNav?.key === `type:${layer.ifcType}` ? `:${flashNav.n}` : '')}
                      {...navAttrs(`type:${layer.ifcType}`)}
                      className={`py-2 flex items-center justify-between gap-2 ${flashNav?.key === `type:${layer.ifcType}` ? 'kubiro-flash' : ''}`}
                    >
                      <button
                        onClick={() => onToggleTypeVisibility(layer.ifcType)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
                      >
                        <span
                          className={`p-1 rounded transition-colors ${
                            layer.visible
                              ? 'text-sky-400 bg-sky-500/10'
                              : 'text-slate-500 bg-white/[0.03]'
                          }`}
                        >
                          {layer.visible ? (
                            <Eye className="w-3.5 h-3.5" />
                          ) : (
                            <EyeOff className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <span
                          className={`text-xs truncate ${
                            layer.visible
                              ? 'text-slate-200 group-hover:text-white'
                              : 'text-slate-500 line-through'
                          }`}
                        >
                          {layer.label}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <ThrottledColorInput
                          title={t.inspector.layerColor}
                          value={categoryColors[layer.ifcType] ?? defaultCategoryHex(layer.ifcType)}
                          onLive={(hex) => onChangeCategoryColor(layer.ifcType, hex)}
                          onCommit={onCommitCategoryColors}
                        />
                        <span className="text-[11px] font-mono tabular-nums text-slate-400">
                          {layer.count}
                        </span>
                        <button
                          title={t.inspector.isolateHint}
                          onClick={(e) => onIsolateType(layer.ifcType, e.ctrlKey || e.metaKey)}
                          className="p-1 rounded text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] transition-colors"
                        >
                          <Focus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {aggregatedStoreys.length > 0 && (
              <div className="pt-3 border-t border-white/[0.08]">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-200">
                    {t.inspector.storeys}
                  </h3>
                  <button
                    onClick={onShowAllStoreys}
                    className="text-[11px] text-sky-400 hover:text-sky-300 font-medium"
                  >
                    {t.inspector.showAll}
                  </button>
                </div>
                {aggregatedStoreys.length > 1 && (
                  <label className="flex items-center gap-2 mb-2 text-[11px] text-slate-300" title={t.inspector.explodeHint}>
                    <span className="shrink-0">{t.inspector.explode}</span>
                    <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={explode}
                      onChange={(e) => onChangeExplode(parseFloat(e.target.value))}
                      data-testid="explode-slider"
                      className="accent-sky-500 w-full"
                    />
                  </label>
                )}
                <div className="divide-y divide-white/[0.05]">
                  {aggregatedStoreys.map((st) => {
                    const visible = !hiddenStoreys.has(st.name);
                    return (
                      <button
                        key={st.name + (flashNav?.key === `storey:${st.name}` ? `:${flashNav.n}` : '')}
                        {...navAttrs(`storey:${st.name}`)}
                        onClick={() => onToggleStoreyVisibility(st.name)}
                        className={`w-full py-2 flex items-center justify-between gap-2 text-left group ${flashNav?.key === `storey:${st.name}` ? 'kubiro-flash' : ''}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`p-1 rounded ${
                              visible
                                ? 'text-sky-400 bg-sky-500/10'
                                : 'text-slate-500 bg-white/[0.03]'
                            }`}
                          >
                            {visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <span
                            className={`text-xs truncate ${
                              visible ? 'text-slate-200' : 'text-slate-500 line-through'
                            }`}
                          >
                            {st.name}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {st.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'issues' && issuesContent}
        {activeTab === 'search' && searchContent}
        {activeTab === 'tree' && treeContent}

        {/* 3. CLASH DETECTION TAB */}
        {activeTab === 'views' && (
          <div className="space-y-3">
            {tourContent}
            <h3 className="text-xs font-semibold text-slate-200">{t.inspector.viewsTitle}</h3>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                onSaveViewpoint(viewpointDraft.trim());
                setViewpointDraft('');
              }}
            >
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                value={viewpointDraft}
                onChange={(e) => setViewpointDraft(e.target.value)}
                placeholder={t.inspector.viewpointName}
                maxLength={80}
                className="min-w-0 flex-1 px-2 py-1.5 rounded-md bg-white/[0.05] border border-white/[0.1] text-xs text-slate-100 placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-md bg-sky-500 hover:bg-sky-400 text-white text-xs font-medium whitespace-nowrap"
              >
                {t.inspector.saveViewpoint}
              </button>
            </form>
            {onCopyViewLink && (
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer" title={t.inspector.viewLinkNamesHint}>
                  <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                    type="checkbox"
                    checked={viewLinkNames}
                    onChange={(e) => setViewLinkNames(e.target.checked)}
                    data-testid="view-link-names"
                    className="accent-sky-500 w-3.5 h-3.5"
                  />
                  <span>{t.inspector.viewLinkIncludeNames}</span>
                </label>
                <LangChoice value={viewLinkLang ?? lang} onChange={setViewLinkLang} label={t.inspector.viewLinkLanguage} testId="view-link-lang" />
                <CopyButton
                  testId="view-link-copy"
                  title={t.inspector.viewLinkHint}
                  label={t.inspector.viewLinkCopy}
                  className="w-full px-2.5 py-1.5 rounded-md bg-white/[0.06] hover:bg-white/[0.1] text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5"
                  copy={() => onCopyViewLink(viewLinkNames, viewLinkLang ?? lang)}
                />
              </div>
            )}
            <div className="flex items-center gap-3 text-[11px]">
              <button
                onClick={onExportViewpoints}
                disabled={viewpoints.length === 0}
                className="text-sky-400 hover:text-sky-300 font-medium disabled:opacity-40"
              >
                {t.inspector.exportViewpoints}
              </button>
              <label className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer">
                {t.inspector.importViewpoints}
                <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportViewpoints(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
            {viewpoints.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">{t.inspector.noViewpoints}</p>
            ) : (
              <div className="divide-y divide-white/[0.05]">
                {viewpoints.map((vp) => (
                  <div key={vp.id} className="py-2 flex items-center gap-2">
                    {renamingId === vp.id ? (
                      <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) onRenameViewpoint(vp.id, renameDraft.trim());
                          setRenamingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          if (e.key === 'Escape') {
                            setRenameDraft('');
                            setRenamingId(null);
                          }
                        }}
                        maxLength={80}
                        className="min-w-0 flex-1 px-2 py-1 rounded-md bg-white/[0.05] border border-white/[0.1] text-xs text-slate-100"
                      />
                    ) : (
                      <button
                        onClick={() => onRestoreViewpoint(vp.id)}
                        title={
                          vp.modelFiles?.some((f) => !models.some((m) => m.fileName === f))
                            ? t.inspector.viewpointMissingFiles
                            : undefined
                        }
                        className={`min-w-0 flex-1 text-left text-xs hover:text-white truncate ${
                          vp.modelFiles?.some((f) => !models.some((m) => m.fileName === f))
                            ? 'text-slate-500 italic'
                            : 'text-slate-200'
                        }`}
                      >
                        {vp.name}
                      </button>
                    )}
                    <button
                      title={t.inspector.renameViewpoint}
                      onClick={() => {
                        setRenameDraft(vp.name);
                        setRenamingId(vp.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-sky-300 hover:bg-white/[0.06]"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      title={t.inspector.deleteViewpoint}
                      onClick={() => onDeleteViewpoint(vp.id)}
                      className="p-1 rounded text-slate-400 hover:text-red-300 hover:bg-white/[0.06]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'clash' && (
          <div className="space-y-4">
            <div className="space-y-3 pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-1 p-0.5 bg-[#0E1116] rounded-lg border border-white/10" role="tablist">
                {(['pair', 'groups'] as const).map((m) => (
                  <button
                    key={m}
                    role="tab"
                    aria-selected={clashMode === m}
                    onClick={() => onChangeClashMode(m)}
                    className={`flex-1 px-2.5 py-1 text-xs rounded-md transition-colors ${
                      clashMode === m ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m === 'pair' ? t.clashGroups.modePair : t.clashGroups.modeGroups}
                  </button>
                ))}
              </div>

              {clashMode === 'groups' ? (
                <ClashGroupsEditor
                  config={clashGroupConfig}
                  onChange={onChangeClashGroupConfig}
                  modelFiles={models.map((m) => m.fileName)}
                  types={aggregatedTypes.map((x) => ({ ifcType: x.ifcType, label: x.label }))}
                  onError={onClashGroupError}
                />
              ) : (
                <>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  {t.inspector.targetA}
                </label>
                <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  value={encodeFilterValue(clashTargetA)}
                  onChange={(e) => onChangeClashTargetA(decodeFilterValue(e.target.value))}
                  className="w-full bg-[#0E1116] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">{t.inspector.allModelsLayers}</option>
                  {models.map((m) => (
                    <option key={m.id} value={`model:${m.id}`}>
                      Model: {m.fileName}
                    </option>
                  ))}
                  {aggregatedTypes.map((tItem) => (
                    <option key={tItem.ifcType} value={`layer:${tItem.ifcType}`}>
                      Layer: {tItem.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  {t.inspector.targetB}
                </label>
                <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  value={encodeFilterValue(clashTargetB)}
                  onChange={(e) => onChangeClashTargetB(decodeFilterValue(e.target.value))}
                  className="w-full bg-[#0E1116] border border-white/10 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">{t.inspector.allModelsLayers}</option>
                  {models.map((m) => (
                    <option key={m.id} value={`model:${m.id}`}>
                      Model: {m.fileName}
                    </option>
                  ))}
                  {aggregatedTypes.map((tItem) => (
                    <option key={tItem.ifcType} value={`layer:${tItem.ifcType}`}>
                      Layer: {tItem.label}
                    </option>
                  ))}
                </select>
              </div>
                </>
              )}

              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-slate-300">{t.inspector.tolerance}</label>
                <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  value={clashToleranceMm}
                  onChange={(e) => onChangeClashToleranceMm(Number(e.target.value))}
                  className="bg-[#0E1116] border border-white/10 rounded-md px-2 py-1 text-xs font-mono tabular-nums text-slate-100"
                >
                  <option value={0}>0 mm</option>
                  <option value={15}>15 mm</option>
                  <option value={30}>30 mm</option>
                  <option value={50}>50 mm</option>
                </select>
              </div>
              <p className="text-[11px] text-slate-500 -mt-1">{t.inspector.toleranceHint}</p>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-slate-300">{t.inspector.clearance}</label>
                <select autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  value={clashClearanceMm}
                  onChange={(e) => onChangeClashClearanceMm(Number(e.target.value))}
                  data-testid="clash-clearance"
                  className="bg-[#0E1116] border border-white/10 rounded-md px-2 py-1 text-xs font-mono tabular-nums text-slate-100"
                >
                  <option value={0}>{t.inspector.clearanceOff}</option>
                  <option value={10}>10 mm</option>
                  <option value={25}>25 mm</option>
                  <option value={50}>50 mm</option>
                  <option value={100}>100 mm</option>
                </select>
              </div>

              <label className="flex items-center justify-between gap-2 cursor-pointer text-xs text-slate-300">
                <span>{t.inspector.visibleOnly}</span>
                <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                  type="checkbox"
                  checked={clashVisibleOnly}
                  onChange={onToggleClashVisibleOnly}
                  className="accent-sky-500 w-4 h-4"
                />
              </label>

              <div className="flex items-center gap-2 pt-1">
                {clashProgress === null ? (
                  <button
                    onClick={onRunClashDetection}
                    disabled={models.length === 0}
                    className="flex-1 px-3 py-2 rounded-lg bg-red-500 hover:bg-red-400 disabled:opacity-40 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{t.inspector.runClash}</span>
                  </button>
                ) : (
                  <button
                    onClick={onCancelClash}
                    className="flex-1 px-3 py-2 rounded-lg bg-slate-600 hover:bg-slate-500 text-white font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      {t.inspector.clashRunning} {clashProgress}% · {t.inspector.cancelClash}
                    </span>
                  </button>
                )}
                {clashes.length > 0 && (
                  <button
                    onClick={onClearClashes}
                    className="px-2.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-slate-300 text-xs"
                  >
                    {t.inspector.clearClashes}
                  </button>
                )}
              </div>
            </div>

            {clashes.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-200">
                  <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                    type="checkbox"
                    checked={isolateClashes}
                    onChange={onToggleIsolateClashes}
                    className="accent-sky-500 w-3.5 h-3.5"
                  />
                  <span>{t.inspector.isolateClashes}</span>
                </label>
                <div className="flex items-center gap-3">
                  <button
                    onClick={onExportClashesBcf}
                    data-testid="clash-export-bcf"
                    title={t.inspector.exportClashesBcfTitle}
                    className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.inspector.exportBcf}</span>
                  </button>
                  <button
                    onClick={onExportClashesCsv}
                    className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.inspector.exportCsv}</span>
                  </button>
                </div>
              </div>
            )}

            {clashHasRun && clashes.length === 0 ? (
              <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs text-emerald-200 leading-relaxed">
                  {t.inspector.noClashesFound}
                </div>
              </div>
            ) : clashes.length === 0 ? (
              <div className="text-xs text-slate-400 py-6 text-center">
                {t.inspector.noClashesRun}
              </div>
            ) : (
              <div>
                <ClashRows clashes={clashes} activeClashId={activeClashId} t={t} onSelectRef={clashHandlers} />
              </div>
            )}
          </div>
        )}

        {/* 4. MEASUREMENTS TAB */}
        {activeTab === 'measure' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
              <span className="text-xs text-slate-300">{t.inspector.unitSystem}</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#0E1116] rounded-lg border border-white/10">
                {(isImperial(unitSystem) ? IMPERIAL_UNITS : METRIC_UNITS).map((u) => (
                  <button
                    key={u}
                    onClick={() => onChangeUnitSystem(u)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors ${
                      unitSystem === u
                        ? 'bg-sky-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input autoComplete="off" data-1p-ignore data-lpignore="true" data-form-type="other"
                type="checkbox"
                checked={showMeasureLabels}
                onChange={onToggleMeasureLabels}
                className="accent-sky-500"
              />
              {t.inspector.showMeasureLabels}
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-300">{t.inspector.measureLabelSize}</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#0E1116] rounded-lg border border-white/10">
                {[12, 14, 17, 21].map((px, i) => (
                  <button
                    key={px}
                    onClick={() => onChangeMeasureLabelSize(px)}
                    aria-pressed={measureLabelSize === px}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      measureLabelSize === px ? 'bg-sky-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                    style={{ fontSize: `${10 + i * 2}px` }}
                  >
                    A
                  </button>
                ))}
              </div>
            </div>

            {measurements.length === 0 ? (
              <div className="py-8 text-center space-y-2 border border-dashed border-white/10 rounded-lg px-4">
                <Ruler className="w-7 h-7 text-slate-500 mx-auto" />
                <div className="text-xs font-medium text-slate-300">
                  {lang === 'hu' ? 'Még nincs rögzített mérés' : 'No measurements recorded'}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {t.inspector.noMeasurements}
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <button
                    onClick={onClearMeasurements}
                    className="text-xs text-red-400 hover:text-red-300 font-medium"
                  >
                    {t.inspector.clearMeasurements}
                  </button>
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {measurements.map((m, i) => (
                    <div
                      key={m.id + (flashMeasureId?.id === m.id ? `:${flashMeasureId.n}` : '')}
                      data-measure-id={m.id}
                      ref={flashMeasureId?.id === m.id ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                      onClick={() => onFocusMeasurement(m)}
                      className={`py-2.5 px-2 -mx-2 rounded-lg hover:bg-white/[0.04] cursor-pointer flex items-center justify-between gap-2 ${
                        flashMeasureId?.id === m.id ? 'kubiro-flash' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-sky-300 font-mono tabular-nums">
                          M-{i + 1} ·{' '}
                          {m.kind === 'angle'
                            ? formatAngle(m.angleDeg ?? 0)
                            : m.kind === 'area'
                              ? formatArea(m.area ?? 0, unitSystem)
                              : formatDistance(m.distance, unitSystem, m.distance)}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                          {m.kind === 'angle' ? (
                            <>{t.viewport.measureAngle}</>
                          ) : m.kind === 'area' ? (
                            <>
                              {t.viewport.measureArea} · {t.viewport.measurePoints.replace('{n}', String(m.points?.length ?? 0))} · {t.viewport.measurePerimeter} {formatDistance(m.points ? polygonPerimeter(m.points) : 0, unitSystem)}
                            </>
                          ) : (
                            <>
                              ΔX {formatDistance(m.dx, unitSystem, m.distance)} · ΔY {formatDistance(m.dy, unitSystem, m.distance)} · ΔZ{' '}
                              {formatDistance(m.dz, unitSystem, m.distance)}
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteMeasurement(m.id);
                        }}
                        className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

      </div>
    </aside>
  );
};
