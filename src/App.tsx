import { readMeasureLabelSize, writeMeasureLabelSize } from './utils/measureLabelSetting';
import { setModelFlat } from './utils/flatten';
import { releaseGoneModels } from './utils/releaseModels';
import { putBack } from './utils/undoRemove';
import { recalledClashStatus, rememberClashStatus } from './utils/clashStatusMemory';
import { looksCutOff } from './utils/stepComplete';
import { CategoryColorMap, loadCategoryColors, saveCategoryColors } from './utils/categoryColors';
import { SearchPanel } from './components/SearchPanel';
import { TreePanel } from './components/TreePanel';
import { hiddenKeys, resolveHiddenKeys } from './utils/hiddenElements';
import { hiddenInViewpoint, hidesMoreThanFiles, idsHiddenInFile, withoutHiddenInFile } from './utils/hiddenInFile';
import { type HiddenState, matchElements, withElementsVisible } from './utils/elementVisibility';
import { TourControls, type TourSource } from './components/TourControls';
import { searchElementsAsync, type SearchOutcome } from './utils/elementSearch';
import { viewerToFile } from './utils/coords';
import { decodeSharedView, encodeSharedView, type SharedView } from './utils/viewLink';
import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { Blocks, Box, Camera, LayoutGrid, Maximize2, Minimize2, Cloud, Table2, MapPin, FilePlus2, Grid3x3, Keyboard, PanelLeftOpen, Square, WifiOff, X } from 'lucide-react';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ShortcutDialog, type ShortcutEntry } from './components/ShortcutDialog';
import { baseName, shortcutBridge, shortcutPathsFromDrop, shortcutTarget } from './utils/shortcuts';
import { BimViewport, CameraCommand, ClashShotView, PlanRequest, PlanPicture, formatDistance } from './components/BimViewport';
import { BottomDock } from './components/BottomDock';
import { supportUrl, googleApiKey, DEFAULT_SUPPORT_URL, GITHUB_SPONSORS_URL } from './config';
import { initialViewportBg, storeViewportBg } from './utils/viewportBackground';
import { useBackdropDismiss } from './hooks/useBackdropDismiss';
import { ModulesDialog } from './components/ModulesDialog';
import { isShortDosName, nameFromTitle } from './utils/shortName';
import { ReopenPrompt } from './components/ReopenPrompt';
import { UpdateNotice } from './components/UpdateNotice';
import { CloudLinkDialog } from './components/CloudLinkDialog';
import { CompareDrawingsDialog } from './components/CompareDrawingsDialog';
import { compareDrawings } from './utils/drawingCompareRun';
import { useScrollFade } from './utils/useScrollFade';
import { fetchCloudFile, listDriveFolder, CloudError, CONFIRM_BYTES, MAX_FOLDER_BYTES } from './engine/cloudFetch';
import { isOwnSiteLink, parseCloudLink, readOpenParams } from './utils/cloudLink';
import { type DroppedFiles, canPickFiles, keepModelsInBrowser, canSaveToDisk, collectDropped, MAX_FOLDER_FILES, fileHandleOf, pickFilesWithHandles, registerFileHandle, saveBytesWithPicker } from './utils/fileHandles';
import { clearCloudOrigin } from './utils/cloudOrigin';
import { appVersion, buildLabel } from './buildInfo';
import { readWorkspaceState, writeWorkspaceState, type WorkspaceState } from './utils/workspaceState';
import { readEdgesSetting, writeEdgesSetting } from './utils/edgesSetting';
import { InspectorPanel, SIDEBAR_DEFAULT_WIDTH, clampSidebarWidth } from './components/InspectorPanel';
import { emptyGroupConfig, parseGroupConfig, serializeGroupConfig, type ClashGroupConfig } from './utils/clashGroups';
import { PropertiesPanel } from './components/PropertiesPanel';
import { ClashRunOptions, ClashTargetFilter, MAX_CLASH_RESULTS, makePairTester, runClashDetectionAsync } from './engine/clashDetection';
import { parseIfcFile, ParseProgressInfo } from './engine/ifcParser';
import { parseMeshFile } from './engine/meshParser';
import { parseCadFile } from './engine/cadParser';
import { isImperial, readUnitSystem, writeUnitSystem } from './utils/units';
import { formatAngle, formatArea } from './utils/measureMath';
import { fromStoredMeasurement, loadStoredMeasurements, saveStoredMeasurements, toStoredMeasurement, type StoredMeasurement } from './utils/measurementStore';
import { buildQuantityRowsAsync, CSV_FORMAT_EN, CSV_FORMAT_HU, quantityCsv } from './utils/quantityExport';
import { clashCsvText } from './utils/csv';
import { openPdf, pdfTitle, parsePdfFile } from './engine/pdfParser';
import { IssuesPanel, type IssueForm } from './components/IssuesPanel';
import { deliverFile } from './utils/exportFile';
import { fileAccept } from './utils/platform';
import { AnnotationLayer, type MarkupBcf } from './components/AnnotationLayer';
import type { AnnotationApi } from './utils/annotations';
import { dialogOpen, isTextEntry } from './utils/keyTargets';
import { clashTopics } from './cli/queries';
import { buildBcfZip, newGuid, parseBcfZip, type BcfComponent, type BcfTopic, type BcfVersion, type BcfViewpointData, type V3 } from './engine/bcf';
import { createIssueSync, ISSUES_KEY, loadAuthor, mergeIssues, saveAuthor } from './utils/issueStorage';
import { DocItem, DocPatch, DOC_DEFAULT_WIDTH, clampDocWidth } from './utils/docItems';
import { cadSolidsToObject } from './engine/occtConverter';
import { fcstdToObject } from './engine/fcstdParser';
import { skpToGlb } from './engine/skpConverter';
import { parsePointCloudFile, plyHasFaces } from './engine/pointCloudParser';
import { rvtToIfc, RvtNoGeometryError, RvtUnreadableError, type RvtInfo } from './engine/rvtConverter';
import { PerfNotice, PerfOverlay } from './components/PerfWatch';
import { BugReportDialog } from './components/BugReportDialog';
import { buildSampleIfcModels } from './engine/sampleIfcModels';
import {
  ActiveTool,
  MeasureKind,
  CameraPreset,
  ClashRecord,
  ClashStatus,
  SavedViewpoint,
  IfcElementRecord,
  InspectorTab,
  LoadedIfcModel,
  MeasurementRecord,
  NavMode,
  SectionAxis,
  SectionBoxState,
  SectionPlanesState,
  UnitSystem,
} from './types/bim';
import {
  clearSavedWorkspaceModels,
  clearSavedWorkspaceModelsExcept,
  DOC_FILE_PREFIX,
  getWorkspaceMode,
  loadSavedWorkspaceModels,
  getPendingHandleModels,
  reopenPendingHandleModels,
  convertToDiskCopy,
  getStoredKind,
  getCloudCached,
  putCloudCached,
  removeSavedWorkspaceModel,
  takeSavedWorkspaceModels,
  putBackSavedWorkspaceModels,
  type TakenRecord,
  saveWorkspaceModels,
  setWorkspaceMode,
  flushSessionMeta,
  WorkspaceMode,
} from './utils/modelStorage';
import { deleteViewpoint, loadViewpoints, parseViewpointsJson, putViewpoints } from './utils/viewpointStorage';
import { useTranslation, type Language } from './i18n/useTranslation';
import { yieldForPaint } from './utils/yieldNow';
import { ExtensionManager, type HostViewport } from './extensions/host';
import { embedded } from './embed/mode';
import { parseBuiltinModules } from './utils/builtinModules';
import { createEmbedBridge } from './embed/bridge';
import { embedMayOpen, parentOriginAtLoad } from './embed/openPolicy';
import { AccountChip } from './components/AccountChip';
import { RecorderBar } from './components/RecorderBar';
import { ExtraView, SplitCanvas, SplitProvider, type SplitMode, type SplitSceneApi } from './components/SplitViews';
import { debugRecorder } from './utils/debugRecorder';
import { OPENABLE_NAME_RE, PICKER_EXTENSIONS } from './utils/openTypes';
import { WorkspaceRegions, WorkspaceSwitch } from './components/WorkspaceUi';
import { authUser, onAuthChange } from './utils/authRuntime';
import { ExtensionPanels } from './components/ExtensionPanels';

/** At most this many individually hidden elements travel in a view link (each adds ~30 characters). */
const LINK_MAX_HIDDEN = 200;

/** The files that were just removed with one click, and what went with them. */
interface RemovedModels {
  ids: Set<string>;
  models: LoadedIfcModel[];
  modelsLeft: LoadedIfcModel[];
  records: Promise<TakenRecord[]>;
  sharedOffset: THREE.Vector3 | null;
  mode: WorkspaceMode;
  categoryColors: CategoryColorMap;
  selected: IfcElementRecord | null;
  measurements: MeasurementRecord[];
  measurementsLeft: MeasurementRecord[];
  clashes: ClashRecord[];
  clashHasRun: boolean;
  clashRun: ClashRunInfo | null;
}

/** What the last clash check looked at. */
interface ClashRunInfo {
  at: string;
  modelIds: string[];
  toleranceMm: number;
  clearanceMm: number;
  truncated: boolean;
  tested: ReturnType<typeof makePairTester>;
}

interface LoadingProgressState {
  title: string;
  stage: string;
  detail?: string;
  percent: number;
}

const waitForPaint = yieldForPaint;
const BCF_NAME_RE = /\.bcf(zip)?$/i;

/** A message a person can act on, with the file name: engine errors ("reading 'arguments'", "not valid JSON") say nothing to them. */
function describeLoadFailure(err: unknown, fileName: string, e: { unreadableFile: string; needsNetwork: string; parseFailed: string }): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  let text = raw;
  if (!raw.trim()) text = `${e.parseFailed} ${fileName}`;
  else if (/NetworkError|failed to fetch|fake worker|load failed|Aborted\(/i.test(raw)) text = e.needsNetwork;
  else if (/undefined|null|typed array|JSON|DataView|outside the bounds|is not a function|Unexpected|Invalid (array|string)|RangeError|out of range/i.test(raw)) text = e.unreadableFile;
  return raw.includes(fileName) ? text : `${fileName}: ${text}`;
}

/** The browser cache is optional: a storage call that never answers must not keep the loading screen up. */
const STORAGE_PATIENCE_MS = 12000;
const withinPatience = <T,>(work: Promise<T>, fallback: T): Promise<T> =>
  Promise.race([work, new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), STORAGE_PATIENCE_MS))]);

/** PDF reading and editing: loaded when the first document opens, so that it costs nothing at start. */
const DocPanel = React.lazy(() => import('./components/DocPanel').then((m) => ({ default: m.DocPanel })));

export default function App() {
  const { lang, toggleLang, t } = useTranslation();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sharedOffsetRef = useRef<THREE.Vector3 | null>(null);
  const workspaceModeRef = useRef<WorkspaceMode>(getWorkspaceMode());
  // Working state of this tab (camera, sections, hidden layers, ...) from before a reload; applied once the models are back.
  const initialStateRef = useRef<WorkspaceState | null>(readWorkspaceState());
  const pendingRestoreRef = useRef<WorkspaceState | null>(initialStateRef.current);
  const pendingSelectionRef = useRef<WorkspaceState['selection']>(null);
  const stateSaveReadyRef = useRef(false);
  const flatDrawingRef = useRef(false);

  // opened through a ?open= link: the sample project would only mislead while the shared files download
  const openedByLinkRef = useRef(typeof window !== 'undefined' && readOpenParams(window.location.search).length > 0);
  const [models, setModels] = useState<LoadedIfcModel[]>([]);
  const [loadingState, setLoadingState] = useState<LoadingProgressState | null>({
    title: t.loading.starting,
    stage: t.loading.initEngine,
    percent: 12,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  // Windows shortcuts in a dropped folder: the browser cannot follow them; the desktop app lists the ones it could not open
  const [shortcutNotice, setShortcutNotice] = useState<{ mode: 'browser' | 'desktop'; entries: ShortcutEntry[] } | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragIdleTimer = useRef(0);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Inspector & Dock
  const [inspectorOpen, setInspectorOpen] = useState(initialStateRef.current?.inspectorOpen ?? true);
  const [sidebarWidth, setSidebarWidthState] = useState<number>(() => {
    try {
      const v = Number(localStorage.getItem('kubiro_sidebar_width'));
      return v > 0 ? clampSidebarWidth(v) : SIDEBAR_DEFAULT_WIDTH;
    } catch {
      return SIDEBAR_DEFAULT_WIDTH;
    }
  });
  const commitSidebarWidth = useCallback((w: number) => {
    setSidebarWidthState(w);
    try {
      localStorage.setItem('kubiro_sidebar_width', String(w));
    } catch {
      // ignore
    }
  }, []);
  const [activeTab, setActiveTab] = useState<InspectorTab>(initialStateRef.current?.activeTab ?? 'models');
  const [treeOpen, setTreeOpen] = useState<Set<string>>(() => new Set());
  const [dockCollapsed, setDockCollapsed] = useState(initialStateRef.current?.dockCollapsed ?? false);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpBackdrop = useBackdropDismiss(() => setHelpOpen(false), helpOpen);
  const [modulesOpen, setModulesOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [perfOverlay, setPerfOverlay] = useState(() => {
    try {
      return localStorage.getItem('kubiro_perf_overlay') === '1';
    } catch {
      return false;
    }
  });
  const [cloudOpen, setCloudOpen] = useState(false);
  // kept apart from errorMsg: the start-up load of the workspace clears errorMsg, which would swallow a fast failure
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [pendingFiles, setPendingFiles] = useState<string[]>([]);
  const [scaleFocus, setScaleFocus] = useState<{ modelId: string; n: number } | null>(null);
  // PDFs without scale text: the bottom strip of the page is read in the background (one sheet at a time)
  const [scaleHints, setScaleHints] = useState<Record<string, { scanning: boolean; found?: { ratio: number; labelled: boolean; count: number }[] }>>({});
  const ocrStartedRef = useRef<Set<string>>(new Set());
  const ocrChainRef = useRef<Promise<void>>(Promise.resolve());
  const modelIdsRef = useRef<Set<string>>(new Set());
  // latest rescale function, for the text recognition chain (which runs after the render that started it)
  const rescaleRef = useRef<(modelId: string, ratio: number, auto?: boolean) => Promise<void>>(async () => {});
  // per file: the latest rescale started (only its result is kept) and whether the user has chosen a scale
  const rescaleSeqRef = useRef<Map<string, number>>(new Map());
  const userScaledRef = useRef<Set<string>>(new Set());
  const [fileOrder, setFileOrder] = useState<string[]>(() => initialStateRef.current?.fileOrder ?? []);
  // the scale block is offered once per PDF page: its focused field turns the viewport shortcuts (WASD, Esc, M) off,
  // so doing it on every measurement would get in the way of someone who simply keeps measuring
  const scalePromptedRef = useRef<Set<string>>(new Set());
  const reopenPending = async () => {
    const items = await reopenPendingHandleModels();
    if (items.length > 0) await loadFilesBuffers(items.map((m) => ({ fileName: m.fileName, buffer: m.buffer, storageId: m.id, asDrawing: true })), false, 'none');
    setPendingFiles(getPendingHandleModels().map((p) => p.fileName));
  };
  const [cloudProgress, setCloudProgress] = useState<{ name: string; loaded: number; total: number | null } | null>(null);

  // Navigation & Viewport tools
  const [navMode, setNavMode] = useState<NavMode>(initialStateRef.current?.navMode ?? 'orbit');
  const [walkSpeed, setWalkSpeed] = useState(initialStateRef.current?.walkSpeed ?? 6);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [explode, setExplode] = useState(0);
  const [boxSel, setBoxSel] = useState<Set<string>>(() => new Set());
  const [boxIsolate, setBoxIsolate] = useState(false);
  const [hiddenElementIds, setHiddenElementIds] = useState<Set<string>>(() => new Set());
  // elements that the file itself keeps hidden start hidden, before the model is first drawn
  const startedModels = useRef(new WeakSet<LoadedIfcModel['elements']>());
  useLayoutEffect(() => {
    const fresh = models.filter((m) => !startedModels.current.has(m.elements));
    if (fresh.length === 0) return;
    for (const m of fresh) startedModels.current.add(m.elements);
    const ids = idsHiddenInFile(fresh);
    if (ids.size > 0) setHiddenElementIds((prev) => new Set([...prev, ...ids]));
  }, [models]);
  // and do not count anywhere until the user switches them on
  const countedModels = useMemo(() => withoutHiddenInFile(models, hiddenElementIds), [models, hiddenElementIds]);
  const userHidesElements = useMemo(() => hidesMoreThanFiles(models, hiddenElementIds), [models, hiddenElementIds]);
  // categories of the box-selected elements, looked up only when a button needs them (not on every render)
  const boxSelTypes = () => {
    const types = new Set<string>();
    for (const m of models) for (const e of m.elements.values()) if (boxSel.has(e.id)) types.add(e.ifcType);
    return types;
  };
  const [measureKind, setMeasureKind] = useState<MeasureKind>('distance');
  const [axisAligned, setAxisAligned] = useState(false);
  // Document panel (text PDFs next to the 3D view)
  const [docs, setDocs] = useState<DocItem[]>([]);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const [docsNotKept, setDocsNotKept] = useState(false);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [docOpen, setDocOpen] = useState(false);
  const [docNotice, setDocNotice] = useState(false);
  const [docWidth, setDocWidth] = useState<number>(() => {
    try {
      const v = parseInt(localStorage.getItem('kubiro_doc_width') ?? '', 10);
      return v > 0 ? clampDocWidth(v) : DOC_DEFAULT_WIDTH;
    } catch {
      return DOC_DEFAULT_WIDTH;
    }
  });
  const commitDocWidth = (w: number) => {
    const c = clampDocWidth(w);
    setDocWidth(c);
    try {
      localStorage.setItem('kubiro_doc_width', String(c));
    } catch {
      // not remembered
    }
  };
  // narrow window: the document panel gets the room, the sidebar folds away (it can be reopened)
  useEffect(() => {
    if (docOpen && window.innerWidth < 1000) setInspectorOpen(false);
  }, [docOpen]);
  // null: by itself (the document fills the window while no model of the user is open), otherwise what the user chose
  const [docWide, setDocWide] = useState<boolean | null>(null);
  const patchDoc = useCallback((id: string, patch: DocPatch | ((d: DocItem) => DocPatch)) => {
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...(typeof patch === 'function' ? patch(d) : patch) } : d)));
  }, []);
  const addDoc = (fileName: string, buffer: Uint8Array, state: Pick<DocItem, 'unsaved' | 'edited'> = {}) => {
    const id = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setDocs((prev) => [...prev, { id, fileName, buffer, ...state }]);
    setActiveDocId(id);
    setDocOpen(true);
    return id;
  };
  const closeDoc = (id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
    setActiveDocId((cur) => (cur === id ? null : cur));
    void removeSavedWorkspaceModel(id);
  };
  const [rotateLock, setRotateLock] = useState(false);
  // the lock belongs to the axis-aligned view it was set in: leaving that view (3D button, ...) releases it, so
  // rotating by hand into a top view later does not lock again
  useEffect(() => {
    if (!axisAligned && rotateLock) setRotateLock(false);
  }, [axisAligned, rotateLock]);
  const [unitSystem, setUnitSystemState] = useState<UnitSystem>(() => readUnitSystem());
  const setUnitSystem = (u: UnitSystem) => {
    setUnitSystemState(u);
    writeUnitSystem(u);
  };
  const [showGrid, setShowGrid] = useState(initialStateRef.current?.showGrid ?? true);
  const [edgeProgress, setEdgeProgress] = useState<number | null>(null);
  const [showEdges, setShowEdges] = useState<boolean>(() => readEdgesSetting());
  useEffect(() => {
    writeEdgesSetting(showEdges);
  }, [showEdges]);
  const [xrayMode, setXrayMode] = useState(initialStateRef.current?.xrayMode ?? false);
  const [colorByCategory, setColorByCategory] = useState(initialStateRef.current?.colorByCategory ?? true);
  const [colorOverrideAll, setColorOverrideAll] = useState(initialStateRef.current?.colorOverrideAll ?? false);
  const [categoryColors, setCategoryColors] = useState<CategoryColorMap>({});
  const categoryColorsRef = useRef<CategoryColorMap>({});
  categoryColorsRef.current = categoryColors;
  const [sectionEnabled, setSectionEnabled] = useState(false);
  const [showCoords, setShowCoords] = useState(false);
  const [orthoMode, setOrthoMode] = useState(false);
  const [cursorCoords, setCursorCoords] = useState<{ x: number; y: number; z: number; modelId: string | null } | null>(null);
  const [sectionBox, setSectionBox] = useState<SectionBoxState>({ enabled: false, min: [0, 0, 0], max: [0, 0, 0] });
  const [sectionPlanes, setSectionPlanes] = useState<SectionPlanesState>({
    y: { enabled: true, position: 4.2, flip: false },
    x: { enabled: false, position: 0, flip: false },
    z: { enabled: false, position: 0, flip: false },
  });
  const [alignToSharedOrigin, setAlignToSharedOrigin] = useState(true);
  // the viewport colour the user picked (saved). While a PDF sheet is visible the viewport shows white instead,
  // and a pick made then only lasts for that PDF view: the saved colour is what comes back when no PDF is shown.
  const [userBgColor, setUserBgColor] = useState<string>(initialViewportBg);
  const pdfShown = models.some((m) => m.visible && m.schema === 'PDF');
  const [pdfViewBg, setPdfViewBg] = useState<string | null>(null);
  useEffect(() => {
    setPdfViewBg(null);
  }, [pdfShown]);
  const bgColor = pdfShown ? (pdfViewBg ?? '#FFFFFF') : userBgColor;
  const [cameraCommand, setCameraCommand] = useState<CameraCommand | null>(null);

  const handleChangeBgColor = useCallback(
    (hex: string) => {
      if (pdfShown) {
        setPdfViewBg(hex);
        return;
      }
      setUserBgColor(hex);
      storeViewportBg(hex);
    },
    [pdfShown],
  );

  // Layers & Storeys visibility
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(() => new Set());
  const [hiddenStoreys, setHiddenStoreys] = useState<Set<string>>(() => new Set());

  // Selection & Measurements
  const [selectedElement, setSelectedElement] = useState<IfcElementRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIsolate, setSearchIsolate] = useState(false);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  // The search runs in short slices (a model of a million elements must not freeze the page at every key press);
  // the previous hits stay on the screen until the new ones are complete.
  const [searchRes, setSearchRes] = useState<SearchOutcome>(() => ({ results: [], total: 0, ids: new Set() }));
  useEffect(() => {
    const signal = { cancelled: false };
    void searchElementsAsync(countedModels, deferredSearchQuery, { signal }).then((r) => {
      if (r && !signal.cancelled) setSearchRes((prev) => (prev.total === 0 && r.total === 0 ? prev : r));
    });
    return () => {
      signal.cancelled = true;
    };
  }, [countedModels, deferredSearchQuery]);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [measureLabelSize, setMeasureLabelSize] = useState<number>(() => readMeasureLabelSize());
  const changeMeasureLabelSize = (px: number) => {
    setMeasureLabelSize(px);
    writeMeasureLabelSize(px);
  };
  const [flashMeasure, setFlashMeasure] = useState<{
    id: string;
    n: number;
  } | null>(null);
  // far-away clusters ("sheets") of CAD drawings: which one is active per model (missing = main drawing)
  const [activeSheets, setActiveSheets] = useState<Record<string, string | null>>({});
  const [showMeasureLabels, setShowMeasureLabels] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kubiro_measure_labels') !== '0';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('kubiro_measure_labels', showMeasureLabels ? '1' : '0');
    } catch {
      // ignore
    }
  }, [showMeasureLabels]);

  // Clash Detection state
  const [clashMode, setClashMode] = useState<'pair' | 'groups'>(() => {
    try {
      return localStorage.getItem('kubiro_clash_mode') === 'groups' ? 'groups' : 'pair';
    } catch {
      return 'pair';
    }
  });
  const [clashGroupConfig, setClashGroupConfig] = useState<ClashGroupConfig>(() => {
    try {
      const raw = localStorage.getItem('kubiro_clash_rules');
      return raw ? parseGroupConfig(raw) : emptyGroupConfig();
    } catch {
      return emptyGroupConfig();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('kubiro_clash_mode', clashMode);
      localStorage.setItem('kubiro_clash_rules', serializeGroupConfig(clashGroupConfig));
    } catch {
      // ignore
    }
  }, [clashMode, clashGroupConfig]);
  const [clashTargetA, setClashTargetA] = useState<ClashTargetFilter>({
    kind: 'all',
  });
  const [clashTargetB, setClashTargetB] = useState<ClashTargetFilter>({
    kind: 'all',
  });
  const [clashToleranceMm, setClashToleranceMm] = useState(0);
  const [clashClearanceMm, setClashClearanceMm] = useState(0);
  const [clashVisibleOnly, setClashVisibleOnly] = useState(true);
  const [isolateClashes, setIsolateClashes] = useState(false);
  const [clashes, setClashes] = useState<ClashRecord[]>([]);
  const [activeClashId, setActiveClashId] = useState<string | null>(null);
  const [clashHasRun, setClashHasRun] = useState(false);

  // Saved viewpoints (IndexedDB, same database as the workspace models)
  const [viewpoints, setViewpoints] = useState<SavedViewpoint[]>([]);
  const cameraStateGetterRef = useRef<
    | (() => {
        position: [number, number, number];
        target: [number, number, number];
      })
    | null
  >(null);

  useEffect(() => {
    void loadViewpoints().then(setViewpoints);
  }, []);

  const issueCameraCommand = useCallback((cmd: Omit<CameraCommand, 'seq'>) => {
    setCameraCommand({ ...cmd, seq: Date.now() + Math.random() });
  }, []);

  const docInputRef = useRef<HTMLInputElement | null>(null);
  const loadEpochRef = useRef(0);
  // bumped by Cancel: every file load that started before the bump stops at its next step
  const loadGenRef = useRef(0);
  /** A load makes a new workspace: the file removed before it can no longer be put back (and its memory is needed). */
  const dropUndoRef = useRef<() => void>(() => undefined);
  const [loadCancelling, setLoadCancelling] = useState(false);
  const cancelLoad = useCallback(() => {
    loadGenRef.current++;
    setLoadCancelling(true);
  }, []);
  // the loading screen as every load may set it; a load works through its own guarded copy (see loadFilesBuffers)
  const showLoadingState = setLoadingState;
  const loadFilesBuffers = useCallback(
    async (
      entries: {
        fileName: string;
        file?: File;
        buffer?: Uint8Array;
        storageId?: string;
        /** PDF only: skip the document/drawing detection and open as a drawing. */
        asDrawing?: boolean;
        /** PDF only: changed in the document panel, so the file on the disk is not the same. */
        edited?: boolean;
        /** These changes are in no file yet. */
        unsaved?: boolean;
        /** The stored record it is made from (see SavedWorkspaceModel). */
        madeFrom?: string;
      }[],
      resetExisting = false,
      persistAction: 'none' | 'replace' | 'append' = 'none',
      /** Start-up loads pass the epoch they began in; a later user load makes them stale and they are dropped. */
      epoch?: number,
      /** An open queued behind another one keeps the messages of the earlier one (which file failed) on the screen. */
      keepErrors = false,
    ) => {
      if (epoch === undefined) loadEpochRef.current++;
      const gen = loadGenRef.current;
      const nothing = { loaded: false, stored: false };
      dropUndoRef.current();
      setLoadCancelling(false);
      if (!keepErrors) setErrorMsg(null);
      // This call works with its own copy of the shared origin shift: a start-up load that the user's files replaced must not
      // write the sample project's shift into the workspace of the files that came after it (the models ended up far apart).
      let localShared: THREE.Vector3 | null = resetExisting ? null : sharedOffsetRef.current;
      const stillCurrent = () => loadGenRef.current === gen && (epoch === undefined || epoch === loadEpochRef.current);
      // A start-up load that the user's own files replaced keeps running until its current file is read (the engine works
      // in the background and reports late): it must not put its loading screen back over the user's work.
      const setLoadingState: typeof showLoadingState = (state) => {
        if (epoch !== undefined && epoch !== loadEpochRef.current) return;
        showLoadingState(state);
      };
      if (resetExisting && stillCurrent()) sharedOffsetRef.current = null;

      const loadStartedAt = performance.now();
      const newlyLoaded: LoadedIfcModel[] = [];
      const loadNotes: string[] = [];
      const loadFailures: string[] = [];
      const baseIndex = resetExisting ? 0 : models.length;
      let anyPersisted = false;

      for (let i = 0; i < entries.length; i++) {
        // a start-up load that the user's own file replaced stops here (no stale loading screen over the UI)
        if (epoch !== undefined && epoch !== loadEpochRef.current) break;
        if (loadGenRef.current !== gen) break;
        const entry = entries[i];
        const filePrefix = entries.length > 1 ? `(${i + 1}/${entries.length}) ` : '';
        const title = `${filePrefix}${entry.fileName}`;

        try {
          let buf = entry.buffer;
          if (!buf && entry.file) {
            setLoadingState({
              title,
              stage: t.loading.readingFile,
              detail: `${(entry.file.size / (1024 * 1024)).toFixed(1)} MB`,
              percent: 4,
            });
            await waitForPaint();
            const ab = await entry.file.arrayBuffer();
            buf = new Uint8Array(ab);
          } else {
            setLoadingState({
              title,
              stage: t.loading.preparing,
              percent: 5,
            });
            await waitForPaint();
          }

          if (!buf) continue;

          const lowerName = entry.fileName.toLowerCase();
          const isIfc = lowerName.endsWith('.ifc');
          let model, modelOffset;

          if (isIfc) {
            const res = await parseIfcFile(
              buf,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              (p: ParseProgressInfo) => {
                setLoadingState({
                  title,
                  stage: p.stage,
                  detail: p.detail,
                  percent: p.percent,
                });
              },
              lang,
            );
            model = res.model;
            modelOffset = res.modelOffset;
            // a STEP/IFC file ends with END-ISO-10303-21; a download that stopped half way does not, and its parts look whole
            if (looksCutOff(buf)) {
              loadNotes.push(t.error.ifcCutOff.replace('{name}', entry.fileName).replace('{n}', String(model.elements.size)));
            }
          } else if (lowerName.endsWith('.rvt')) {
            setLoadingState({ title, stage: t.loading.rvtDecoding, percent: 15 });
            await waitForPaint();
            let converted: { ifc: Uint8Array; info: RvtInfo };
            try {
              converted = await rvtToIfc(buf);
            } catch (e) {
              if (e instanceof RvtNoGeometryError) {
                const i = e.info;
                throw new Error(
                  t.error.rvtNoGeometry
                    .replace('{file}', entry.fileName)
                    .replace('{release}', i.release ? String(i.release) : '?')
                    .replace('{title}', i.title || '-'),
                );
              }
              if (e instanceof RvtUnreadableError && e.notRevit) {
                throw new Error(t.error.rvtNotRevit.replace('{file}', entry.fileName));
              }
              throw new Error(t.error.rvtFailed.replace('{file}', entry.fileName));
            }
            const res = await parseIfcFile(
              converted.ifc,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              (p: ParseProgressInfo) => {
                setLoadingState({ title, stage: p.stage, detail: p.detail, percent: p.percent });
              },
              lang,
            );
            model = res.model;
            model.schema = `${model.schema} · RVT beta`;
            model.fileSize = buf.byteLength;
            model.rawBuffer = buf.byteLength <= 64 * 1024 * 1024 ? buf : undefined;
            modelOffset = res.modelOffset;
          } else if (
            /\.(las|laz|xyz|pts|pcd|e57)$/.test(lowerName) ||
            (lowerName.endsWith('.ply') && !plyHasFaces(buf))
          ) {
            setLoadingState({ title, stage: t.loading.pointCloud, percent: 20 });
            await waitForPaint();
            const res = await parsePointCloudFile(
              buf,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
            );
            model = res.model;
            modelOffset = res.modelOffset;
            if (res.notice) setInfoMsg(res.notice);
          } else if (lowerName.endsWith('.dwg') || lowerName.endsWith('.dxf')) {
            setLoadingState({
              title,
              stage: t.loading.extractGeom,
              percent: 20,
            });
            await waitForPaint();
            const res = await parseCadFile(
              buf,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
              (p) =>
                setLoadingState({
                  title,
                  stage: t.loading.extractGeom,
                  percent: p.percent,
                }),
            );
            model = res.model;
            modelOffset = res.modelOffset;
            if (res.notice) setInfoMsg(res.notice);
          } else if (/\.(stp|step|igs|iges|brep|brp|fcstd)$/.test(lowerName)) {
            setLoadingState({
              title,
              stage: t.loading.extractGeom,
              percent: 20,
            });
            await waitForPaint();
            const solids = lowerName.endsWith('.fcstd') ? await fcstdToObject(buf) : await cadSolidsToObject(buf, lowerName.split('.').pop() ?? 'step');
            const res = await parseMeshFile(
              new Uint8Array(0),
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
              { object: solids },
            );
            model = res.model;
            if (res.notice) setInfoMsg(res.notice);
            model.fileSize = buf.byteLength; // the converter got an empty buffer
            model.rawBuffer = buf.byteLength <= 64 * 1024 * 1024 ? buf : undefined;
            modelOffset = res.modelOffset;
          } else if (lowerName.endsWith('.pdf')) {
            // a Windows short name (UNI-TI-2.PDF): the document's Title gives the readable name, the short one stays as a hint
            let pdfShort: string | undefined;
            let pdfName = entry.fileName;
            if (isShortDosName(entry.fileName)) {
              const titleText = await pdfTitle(buf).catch(() => null);
              if (titleText) {
                pdfShort = entry.fileName;
                pdfName = nameFromTitle(titleText, entry.fileName);
              }
            }
            setLoadingState({
              title,
              stage: t.loading.extractGeom,
              percent: 15,
            });
            await waitForPaint();
            // (nothing may stand between reading the file and going on with it: a cancelled load would leave it open)
            const opened = entry.asDrawing ? undefined : await openPdf(buf);
            if (opened?.kind === 'document') {
              // mostly text: it goes to the document panel, not into the 3D view
              addDoc(pdfName, buf);
              setDocNotice(true);
              continue;
            }
            const pages = await parsePdfFile(
              buf,
              pdfName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
              (percent) =>
                setLoadingState({
                  title,
                  stage: t.loading.extractGeom,
                  percent,
                }),
              opened,
            );
            if (pages[0].notice) setInfoMsg(pages[0].notice);
            if (pdfShort) for (const pg of pages) pg.model.shortName = pdfShort;
            for (const pg of pages) {
              pg.model.pdfEdited = entry.edited;
              pg.model.pdfUnsaved = entry.unsaved;
            }
            model = pages[0].model;
            modelOffset = pages[0].modelOffset;
            model.rawBuffer = buf.byteLength <= 64 * 1024 * 1024 ? buf : undefined;
            // further pages are separate models, hidden until switched on in the Files tab
            if (!localShared) localShared = modelOffset.clone();
            for (const extra of pages.slice(1)) {
              extra.model.originOffset = [extra.modelOffset.x, extra.modelOffset.y, extra.modelOffset.z];
              newlyLoaded.push(extra.model);
            }
          } else if (lowerName.endsWith('.skp')) {
            setLoadingState({
              title,
              stage: t.loading.extractGeom,
              percent: 20,
            });
            await waitForPaint();
            const glb = await skpToGlb(buf);
            const res = await parseMeshFile(
              glb,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
              {
                loaderExt: 'glb',
              },
            );
            model = res.model;
            if (res.notice) setInfoMsg(res.notice);
            model.fileSize = buf.byteLength;
            model.rawBuffer = buf.byteLength <= 64 * 1024 * 1024 ? buf : undefined;
            modelOffset = res.modelOffset;
          } else {
            setLoadingState({
              title,
              stage: t.loading.preparing,
              percent: 20,
            });
            await waitForPaint();
            const res = await parseMeshFile(
              buf,
              entry.fileName,
              baseIndex + i,
              localShared,
              alignToSharedOrigin,
              lang,
            );
            model = res.model;
            modelOffset = res.modelOffset;
            if (res.notice) setInfoMsg(res.notice);
          }

          const storageId =
            entry.storageId ||
            (persistAction !== 'none'
              ? `user_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`
              : undefined);
          if (storageId) {
            model.storageId = storageId;
          }
          if (persistAction !== 'none' && storageId) {
            setLoadingState({
              title,
              stage: t.loading.savingCache,
              detail: t.loading.cacheProtection,
              percent: 98,
            });
            await waitForPaint();
            // no time limit here: a big model can take long to write, and a browser that never answers is
            // already given up on when the database is opened (modelStorage OPEN_TIMEOUT_MS)
            const ok = await saveWorkspaceModels(
              [
                {
                  id: storageId,
                  fileName: entry.fileName,
                  buffer: buf,
                  addedAt: Date.now() + i,
                  edited: entry.edited,
                  unsaved: entry.unsaved,
                  madeFrom: entry.madeFrom,
                },
              ],
              false,
            );
            if (ok) anyPersisted = true;
            else if (entry.edited) loadNotes.push(t.docs.notKept);
          }

          if (!localShared) localShared = modelOffset.clone();
          if (stillCurrent()) sharedOffsetRef.current = localShared;
          model.originOffset = [modelOffset.x, modelOffset.y, modelOffset.z];
          newlyLoaded.push(model);
        } catch (err) {
          loadFailures.push(describeLoadFailure(err, entry.fileName, t.error));
        }
      }
      // every file that failed is named, not only the last one
      if (loadFailures.length > 0) setErrorMsg((prev) => [prev, ...loadFailures].filter(Boolean).join(' · '));

      if (persistAction === 'replace' && loadGenRef.current === gen && newlyLoaded.length > 0 && (epoch === undefined || epoch === loadEpochRef.current)) {
        // the old saved set is removed only now that the new files are in: a cancel or a failure keeps it
        await withinPatience(clearSavedWorkspaceModelsExcept(newlyLoaded.map((m) => m.storageId).filter((x): x is string => !!x)), undefined);
      }

      if (loadGenRef.current !== gen) {
        // cancelled: files that were parsed or saved by this load are dropped, the models already open stay
        for (const m of newlyLoaded) {
          for (const b of m.batches) {
            b.mesh.dispose();
            if (Array.isArray(b.mesh.material)) b.mesh.material.forEach((x) => x.dispose());
            else b.mesh.material.dispose();
          }
          m.group.traverse((o) => {
            if (o.userData.cadLayer !== undefined) {
              const ls = o as THREE.LineSegments;
              ls.geometry?.dispose();
              const mat = ls.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
              mat?.map?.dispose(); // the picture tiles of a PDF page
              mat?.dispose();
            }
          });
          if (persistAction !== 'none' && m.storageId) void removeSavedWorkspaceModel(m.storageId);
        }
        setLoadingState(null);
        setLoadCancelling(false);
        return nothing;
      }
      if (epoch !== undefined && epoch !== loadEpochRef.current) {
        // the user opened files while this start-up load was running: theirs wins
        return nothing;
      }
      setLoadingState(null);
      setLoadCancelling(false);
      if (loadNotes.length > 0) setInfoMsg(loadNotes.join(' '));
      if (newlyLoaded.length === 0) return nothing;

      if (persistAction !== 'none') {
        if (anyPersisted) {
          workspaceModeRef.current = 'custom';
          setWorkspaceMode('custom');
        } else if (persistAction === 'replace') {
          workspaceModeRef.current = 'empty';
          setWorkspaceMode('empty');
        }
      }

      setModels((prev) => {
        // the models this one replaces are released by the effect on `models` once they are off the screen

        const next = resetExisting ? newlyLoaded : [...prev, ...newlyLoaded];
        if (next.length >= 3) {
          setClashTargetA({ kind: 'model', modelId: next[1].id });
          setClashTargetB({ kind: 'model', modelId: next[2].id });
        } else if (next.length === 2) {
          setClashTargetA({ kind: 'model', modelId: next[0].id });
          setClashTargetB({ kind: 'model', modelId: next[1].id });
        }

        let totalElems = 0;
        let totalTris = 0;
        const combinedBox = new THREE.Box3();
        for (const m of next) {
          totalElems += m.elementCount;
          totalTris += m.triangleCount;
          if (!m.worldBox.isEmpty()) combinedBox.union(m.worldBox);
        }
        {
          const flat = new THREE.Vector3();
          combinedBox.getSize(flat);
          flatDrawingRef.current = !combinedBox.isEmpty() && flat.y < flat.length() * 0.01;
        }
        // Edges stay as the user left them, even on big models: the build is time-sliced and capped.
        if (!combinedBox.isEmpty()) {
          const sz = new THREE.Vector3();
          combinedBox.getSize(sz);
          const span = sz.length();
          if (span > 120) {
            setWalkSpeed(Math.min(80, Math.max(8, Math.round(span / 16))));
          }
          setSectionPlanes((curr) => ({
            y: {
              ...curr.y,
              position: Number(((combinedBox.min.y + combinedBox.max.y) * 0.5).toFixed(1)),
            },
            x: {
              ...curr.x,
              position: Number(((combinedBox.min.x + combinedBox.max.x) * 0.5).toFixed(1)),
            },
            z: {
              ...curr.z,
              position: Number(((combinedBox.min.z + combinedBox.max.z) * 0.5).toFixed(1)),
            },
          }));
        }

        return next;
      });

      if (resetExisting) {
        setClashes([]);
        setActiveClashId(null);
        setClashHasRun(false);
        clashRunRef.current = null;
        setSelectedElement(null);
        setMeasurements([]);
        setHiddenTypes(new Set());
        setHiddenStoreys(new Set());
      }

      // After a reload the saved camera is restored instead of framing everything again.
      if (!pendingRestoreRef.current?.camera) {
        setTimeout(() => {
          // A flat 2D drawing is framed from above, everything else in the isometric view
          issueCameraCommand({ type: flatDrawingRef.current ? 'top' : 'iso', refit: true, autoSince: loadStartedAt });
        }, 60);
      }
      return { loaded: true, stored: anyPersisted };
    },
    [alignToSharedOrigin, issueCameraCommand, models.length, t],
  );

  const handleLoadDemoModels = useCallback(async () => {
    workspaceModeRef.current = 'demo';
    setWorkspaceMode('demo');
    await clearSavedWorkspaceModels();
    const samples = buildSampleIfcModels();
    await loadFilesBuffers(samples, true, 'none');
  }, [loadFilesBuffers]);

  function applyRestoredState() {
    const s = pendingRestoreRef.current;
    pendingRestoreRef.current = null;
    if (s) {
      setNavMode(s.navMode);
      setWalkSpeed(s.walkSpeed);
      setSectionEnabled(s.sectionEnabled);
      if (s.sectionPlanes) setSectionPlanes(structuredClone(s.sectionPlanes));
      setHiddenTypes(new Set(s.hiddenTypes));
      setHiddenStoreys(new Set(s.hiddenStoreys));
      if (s.hiddenModels.length > 0) {
        setModels((prev) =>
          prev.map((m) => ({
            ...m,
            visible: !s.hiddenModels.includes(m.fileName),
          })),
        );
      }
      if (Object.keys(s.categoryColors).length > 0) setCategoryColors(s.categoryColors);
      pendingSelectionRef.current = s.selection;
      if (s.camera)
        issueCameraCommand({
          type: 'viewpoint',
          position: s.camera.position,
          target: s.camera.target,
        });
    }
    stateSaveReadyRef.current = true;
  }

  useEffect(() => {
    let active = true;
    const startEpoch = loadEpochRef.current;
    const started = (async () => {
      try {
        const mode = getWorkspaceMode();
        workspaceModeRef.current = mode;

        const savedAll = await loadSavedWorkspaceModels();
        if (active) setPendingFiles(getPendingHandleModels().map((p) => p.fileName));
        const savedDocs = savedAll.filter((s2) => s2.fileName.startsWith(DOC_FILE_PREFIX));
        if (savedDocs.length > 0 && active) {
          setDocs(
            savedDocs.map((d) => ({
              id: d.id,
              fileName: d.fileName.slice(DOC_FILE_PREFIX.length),
              buffer: d.buffer,
              unsaved: d.unsaved,
              edited: d.edited,
            })),
          );
          setActiveDocId(savedDocs[0].id);
          setDocOpen(true);
        }

        if (mode === 'custom') {
          setLoadingState({
            title: t.loading.restoring,
            stage: t.loading.loadingCache,
            percent: 10,
          });
          await waitForPaint();
          const saved = savedAll.filter((s2) => !s2.fileName.startsWith(DOC_FILE_PREFIX));
          if (!active) return;
          if (saved.length > 0) {
            await loadFilesBuffers(
              saved.map((s) => ({
                fileName: s.fileName,
                buffer: s.buffer,
                storageId: s.id,
                asDrawing: true, // it stood in the 3D view: not to be judged again
                edited: s.edited,
                unsaved: s.unsaved,
              })),
              true,
              'none',
              startEpoch,
            );
          } else {
            setLoadingState(null);
          }
          return;
        }

        if (mode === 'empty') {
          if (active) setLoadingState(null);
          return;
        }

        if (openedByLinkRef.current) {
          if (active) setLoadingState(null);
          return;
        }
        const samples = buildSampleIfcModels();
        if (active) {
          await loadFilesBuffers(samples, true, 'none', startEpoch);
        }
      } catch {
        if (active) setLoadingState(null);
      } finally {
        if (active) applyRestoredState();
      }
    })();
    // A file opened while the user's own files are still coming back joins them: it waits, instead of ending the restore
    // (which left those files out of the view, and the camera of the earlier session on the new one). The sample project
    // is different: a file of the user replaces it at once.
    if (getWorkspaceMode() === 'custom') openQueueRef.current = started.then(waitForPaint).catch(() => undefined);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Selection saved before a reload is re-selected once its model is back.
  useEffect(() => {
    const sel = pendingSelectionRef.current;
    if (!sel || models.length === 0) return;
    const el = models.find((m) => m.fileName === sel.fileName)?.elements.get(sel.expressID);
    pendingSelectionRef.current = null;
    if (el) setSelectedElement(el);
  }, [models]);

  // Persist the tab's working state (debounced) so a reload / Ctrl+F5 brings it back.
  const latestStateRef = useRef<() => WorkspaceState>(() => initialStateRef.current as WorkspaceState);
  latestStateRef.current = () => ({
    version: 1,
    camera: cameraStateGetterRef.current?.() ?? null,
    navMode,
    walkSpeed,
    sectionEnabled,
    sectionPlanes,
    hiddenTypes: Array.from(hiddenTypes),
    hiddenStoreys: Array.from(hiddenStoreys),
    hiddenModels: models.filter((m) => !m.visible).map((m) => m.fileName),
    xrayMode,
    colorByCategory,
    colorOverrideAll,
    categoryColors,
    showGrid,
    activeTab,
    inspectorOpen,
    dockCollapsed,
    selection: selectedElement
      ? {
          fileName: models.find((m) => m.id === selectedElement.modelId)?.fileName ?? '',
          expressID: selectedElement.expressID,
        }
      : null,
    fileOrder,
  });
  const saveTimerRef = useRef<number | null>(null);
  const saveStateNow = useCallback(() => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    if (stateSaveReadyRef.current) {
      writeWorkspaceState(latestStateRef.current());
      flushSessionMeta();
    }
  }, []);
  const scheduleStateSave = useCallback(() => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(saveStateNow, 500);
  }, [saveStateNow]);
  useEffect(() => {
    scheduleStateSave();
  }, [
    scheduleStateSave,
    navMode,
    walkSpeed,
    sectionEnabled,
    sectionPlanes,
    hiddenTypes,
    hiddenStoreys,
    models,
    xrayMode,
    colorByCategory,
    colorOverrideAll,
    categoryColors,
    showGrid,
    activeTab,
    inspectorOpen,
    dockCollapsed,
    selectedElement,
    fileOrder,
  ]);
  useEffect(() => {
    // camera moves do not change React state: save after the user stops moving it
    const onActivity = () => scheduleStateSave();
    const onHide = () => saveStateNow();
    window.addEventListener('pointerup', onActivity);
    window.addEventListener('wheel', onActivity, { passive: true });
    window.addEventListener('keyup', onActivity);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pointerup', onActivity);
      window.removeEventListener('wheel', onActivity);
      window.removeEventListener('keyup', onActivity);
      window.removeEventListener('pagehide', onHide);
    };
  }, [scheduleStateSave, saveStateNow]);

  // Open files from public cloud links (?open=<link> or the Cloud link dialog). The file is downloaded into this
  // browser and goes through the same loading as a local file; nothing is uploaded anywhere.
  const cloudCache = { get: getCloudCached, put: putCloudCached };
  const openCloudLinks = async (links: string[], noRedirect = false) => {
    setCloudProgress({ name: '', loaded: 0, total: null });
    const files: File[] = [];
    const folderNotes: string[] = [];
    const queue = [...links];
    while (queue.length > 0) {
      setCloudProgress({ name: '', loaded: 0, total: null });
      const link = queue.shift() as string;
      const src = parseCloudLink(link);
      if (!src) {
        setCloudError(t.cloud.invalid);
        continue;
      }
      if (src.provider === 'drivefolder') {
        try {
          const listing = await listDriveFolder(src.folderId ?? '', { googleApiKey });
          const skipped = listing.skipped.map((s) => ({
            name: s.name,
            why: { folder: t.cloud.reasonFolder, doc: t.cloud.reasonDoc, unsupported: t.cloud.reasonUnsupported, limit: t.cloud.reasonLimit }[s.reason],
          }));
          if (listing.files.length === 0) {
            setCloudError(t.cloud.folderEmpty);
            continue;
          }
          if (listing.totalBytes > MAX_FOLDER_BYTES) {
            setCloudError(t.cloud.tooBig);
            continue;
          }
          if (
            listing.totalBytes > CONFIRM_BYTES &&
            !window.confirm(t.cloud.folderConfirm.replace('{n}', String(listing.files.length)).replace('{size}', String(Math.round(listing.totalBytes / 1048576))))
          ) {
            setCloudError(t.cloud.cancelled);
            continue;
          }
          const got: File[] = [];
          for (const [i, e] of listing.files.entries()) {
            try {
              got.push(
                await fetchCloudFile(
                  { provider: 'drive', url: src.url, driveId: e.id },
                  {
                    googleApiKey,
                    known: { name: e.name, size: e.size, version: e.version },
                    cache: cloudCache,
                    confirmLarge: async () => true, // the folder total was confirmed above
                    onProgress: (name, loaded, total) => setCloudProgress({ name: `${name} (${i + 1}/${listing.files.length})`, loaded, total }),
                  },
                ),
              );
            } catch {
              skipped.push({ name: e.name, why: t.cloud.reasonFailed });
            }
          }
          files.push(...got);
          folderNotes.push(
            t.cloud.folderOpened.replace('{n}', String(got.length)) +
              (skipped.length > 0
                ? ' ' +
                  t.cloud.folderSkipped
                    .replace('{k}', String(skipped.length))
                    .replace('{list}', skipped.slice(0, 5).map((s) => `${s.name} (${s.why})`).join(', ') + (skipped.length > 5 ? ', …' : ''))
                : ''),
          );
        } catch (e) {
          const code = e instanceof CloudError ? e.code : 'network';
          setCloudError(t.cloud[code === 'badLink' ? 'invalid' : code] + (e instanceof CloudError && e.detail ? ` (${e.detail})` : ''));
        }
        continue;
      }
      try {
        const file = await fetchCloudFile(src, {
          googleApiKey,
          cache: cloudCache,
          noRedirect: (noRedirect && src.provider === 'direct') || isOwnSiteLink(link, window.location.origin, import.meta.env.BASE_URL),
          onProgress: (name, loaded, total) => setCloudProgress({ name, loaded, total }),
          confirmLarge: async (name, bytes) => window.confirm(t.cloud.confirmBig.replace('{name}', name).replace('{size}', String(Math.round(bytes / 1048576)))),
        });
        files.push(file);
      } catch (e) {
        if (e instanceof CloudError && e.code === 'isFolder' && e.detail) {
          // an open?id=… link of a folder: open it as a folder
          queue.unshift(`https://drive.google.com/drive/folders/${e.detail}`);
          continue;
        }
        const code = e instanceof CloudError ? e.code : 'network';
        setCloudError(t.cloud[code === 'badLink' ? 'invalid' : code] + (e instanceof CloudError && e.detail ? ` (${e.detail})` : ''));
      }
    }
    // the full-screen loader stays up between downloads; model loading then shows its own (and may ask about size first)
    setCloudProgress(null);
    if (files.length > 0) await handleFilesSelected(files);
    if (folderNotes.length > 0) setInfoMsg(folderNotes.join(' '));
  };
  // a running download wins over the start-up card: the link's files are what the user is waiting for
  // (model loading clears the download state before it shows its own progress)
  const overlayState: LoadingProgressState | null = cloudProgress
    ? {
        title: t.cloud.loadingTitle,
        stage: cloudProgress.name ? t.cloud.downloading.replace('{name}', cloudProgress.name) : t.cloud.preparing,
        percent: cloudProgress.total ? (cloudProgress.loaded / cloudProgress.total) * 100 : 6,
        detail: cloudProgress.name
          ? `${(cloudProgress.loaded / 1048576).toFixed(1)}${cloudProgress.total ? ` / ${(cloudProgress.total / 1048576).toFixed(1)}` : ''} MB`
          : undefined,
      }
    : loadingState;
  const openCloudLinksRef = useRef(openCloudLinks);
  openCloudLinksRef.current = openCloudLinks;
  useEffect(() => {
    const links = readOpenParams(window.location.search);
    if (links.length === 0) return;
    // drop ?open from the address so a reload restores the workspace instead of downloading again
    const url = new URL(window.location.href);
    url.searchParams.delete('open');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
    if (embedded) {
      // The page that shows Kubiro wrote the address, and a question cannot protect the visitor (browsers block dialogs in
      // a frame of another site): only what that page may have opened is opened, the rest is refused (embed/openPolicy.ts).
      const ctx = {
        parentOrigin: parentOriginAtLoad(window.location.search, window.location.ancestorOrigins),
        ownOrigin: window.location.origin,
        basePath: import.meta.env.BASE_URL,
      };
      const ok = links.filter((l) => embedMayOpen(l, ctx));
      const refused = links.filter((l) => !embedMayOpen(l, ctx));
      const tell = () => {
        if (refused.length > 0) setCloudError(t.cloud.embedRefused.replace('{hosts}', [...new Set(refused.map((l) => new URL(l).host))].join(', ')));
      };
      if (ok.length > 0) void openCloudLinksRef.current(ok, true).then(tell);
      else tell();
      return;
    }
    // Drive, Dropbox and OneDrive links open at once. Any other address comes from whoever wrote the link, so the
    // user sees the host first (a crafted link must not make this browser fetch from arbitrary or internal servers).
    // an address on the same site as Kubiro is a file the site itself serves: no question
    const sameSite = (l: string) => isOwnSiteLink(l, window.location.origin, import.meta.env.BASE_URL);
    const others = links.filter((l) => parseCloudLink(l)?.provider === 'direct' && !sameSite(l));
    const hosts = [...new Set(others.map((l) => new URL(l).host))];
    const allowed =
      others.length === 0 || window.confirm(t.cloud.confirmOpen.replace('{hosts}', hosts.join(', ')))
        ? links
        : links.filter((l) => parseCloudLink(l)?.provider !== 'direct' || sameSite(l));
    if (allowed.length > 0) void openCloudLinksRef.current(allowed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFilesSelectedRef = useRef<(f: FileList | File[] | null) => Promise<void>>(async () => undefined);
  // Files handed over one after the other (the desktop app, quick opens) are loaded one after the other: the second one must
  // see the workspace the first one made, not the demo it is replacing (that dropped all but one file).
  const openQueueRef = useRef<Promise<void>>(Promise.resolve());
  const opensInFlightRef = useRef(0);
  const handleFilesSelected = useCallback(
    (fileList: FileList | File[] | null): Promise<void> => {
      if (!fileList || fileList.length === 0) return Promise.resolve();
      const files = Array.from(fileList);
      // an open that waits for another one must not wipe that one's error (the user would never see which file failed)
      const follows = opensInFlightRef.current > 0;
      opensInFlightRef.current++;
      const run = openQueueRef.current
        .then(() => openFilesNow(files, follows))
        .finally(() => {
          opensInFlightRef.current--;
        });
      openQueueRef.current = run.catch(() => undefined);
      return run;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const openFilesNowRef = useRef<(f: File[], keepErrors?: boolean) => Promise<void>>(async () => undefined);
  const importIssuesRef = useRef<(f: File) => Promise<void>>(async () => undefined);
  const openFilesNow = (files: File[], keepErrors = false) => openFilesNowRef.current(files, keepErrors);
  openFilesNowRef.current = useCallback(
    async (filesArray: File[], keepErrors = false) => {

      const proprietaryExts = ['.nwd', '.nwc'];
      const hasProprietary = filesArray.some((f) => proprietaryExts.some((ext) => f.name.toLowerCase().endsWith(ext)));

      // issue files (BCF) dropped or chosen with the models go to the Issues tab instead of being refused
      const bcfFiles = filesArray.filter((f) => BCF_NAME_RE.test(f.name));
      if (bcfFiles.length > 0) {
        for (const f of bcfFiles) await importIssuesRef.current(f);
        setActiveTab('issues');
        setInspectorOpen(true);
        filesArray = filesArray.filter((f) => !bcfFiles.includes(f));
        if (filesArray.length === 0) return;
      }

      const supportedFiles = filesArray.filter((f) => OPENABLE_NAME_RE.test(f.name));

      if (supportedFiles.length === 0) {
        if (hasProprietary) {
          setErrorMsg(t.error.proprietaryFormat);
        } else {
          setErrorMsg(t.error.selectIfc);
        }
        return;
      }

      const replacingDemo = workspaceModeRef.current === 'demo';
      await loadFilesBuffers(
        supportedFiles.map((f) => ({ fileName: f.name, file: f })),
        replacingDemo,
        replacingDemo ? 'replace' : 'append',
        undefined,
        keepErrors,
      );
      const notOpened = filesArray.filter((f) => !supportedFiles.includes(f) && !proprietaryExts.some((x) => f.name.toLowerCase().endsWith(x)));
      const extra = [
        hasProprietary ? t.error.proprietaryFormat : '',
        notOpened.length > 0 ? t.error.notOpened.replace('{names}', notOpened.map((f) => f.name).join(', ')) : '',
      ].filter(Boolean);
      if (extra.length > 0) setErrorMsg((prev) => [prev, ...extra].filter(Boolean).join(' · '));
      setActiveTab('models');
      // on a phone the panel covers the whole screen: show the model that was just opened, not the panel
      setInspectorOpen(window.innerWidth >= 640);
    },
    [loadFilesBuffers, t],
  );
  handleFilesSelectedRef.current = handleFilesSelected;

  // Desktop app: files the operating system asks Kubiro to open ("Open with", a double-click, a drag onto the icon)
  useEffect(() => {
    const bridge = (window as unknown as { kubiroDesktop?: { onOpenFiles?: (cb: (f: { name: string; data: Uint8Array }[]) => void) => () => void } }).kubiroDesktop;
    if (!bridge?.onOpenFiles) return;
    return bridge.onOpenFiles((files) => {
      const list = files.map((f) => new File([f.data as BlobPart], f.name));
      if (list.length > 0) void handleFilesSelectedRef.current(list);
    });
  }, []);

  // id of the active module workspace: while one is active the module owns the single-letter shortcuts
  const activeWorkspaceRef = useRef<string | null>(null);
  // Full-screen / distraction-free: the browser goes full screen where allowed, the header and the left panel go away
  const [zen, setZen] = useState(false);
  // Split screen: extra Top / Front / Side views next to the main 3D view (see components/SplitViews.tsx)
  const splitApiRef = useRef<SplitSceneApi | null>(null);
  const [splitMode, setSplitMode] = useState<SplitMode>(() => {
    try {
      const v = localStorage.getItem('kubiro_split');
      return v === 'two' || v === 'four' ? v : 'none';
    } catch {
      return 'none';
    }
  });
  // dragged dividers of the split layout: share of the width taken by the left column, share of the height of the upper views
  const loadRatio = (key: string) => {
    try {
      const n = Number(localStorage.getItem(key));
      return n >= 0.15 && n <= 0.85 ? n : 0.5;
    } catch {
      return 0.5;
    }
  };
  const [splitCols, setSplitCols] = useState(() => loadRatio('kubiro_split_cols'));
  const [splitRows, setSplitRows] = useState(() => loadRatio('kubiro_split_rows'));
  const splitLayoutRef = useRef<HTMLDivElement>(null);
  // lower-resolution extra views (a quarter of the pixels) for weak devices
  const [splitLowRes, setSplitLowRes] = useState(() => {
    try {
      return localStorage.getItem('kubiro_split_lowres') === '1';
    } catch {
      return false;
    }
  });
  const toggleSplitLowRes = useCallback(() => {
    setSplitLowRes((v) => {
      try {
        localStorage.setItem('kubiro_split_lowres', v ? '0' : '1');
      } catch { /* private mode */ }
      return !v;
    });
  }, []);
  const dragDivider = (axis: 'x' | 'y') => (e: React.PointerEvent<HTMLDivElement>) => {
    const box = splitLayoutRef.current?.getBoundingClientRect();
    if (!box) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let latest = axis === 'x' ? splitColsRef.current : splitRowsRef.current;
    const move = (ev: PointerEvent) => {
      const r = axis === 'x' ? (ev.clientX - box.left) / box.width : (ev.clientY - box.top) / box.height;
      const v = Math.min(0.85, Math.max(0.15, r));
      latest = v; // saved on release from here: React may not have re-rendered with the last move yet
      // the layout follows through its CSS variable: no re-render of the whole app per pointer move
      splitLayoutRef.current?.style.setProperty(axis === 'x' ? '--sc' : '--sr', String(v));
    };
    const up = () => {
      if (axis === 'x') setSplitCols(latest);
      else setSplitRows(latest);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      try {
        localStorage.setItem(axis === 'x' ? 'kubiro_split_cols' : 'kubiro_split_rows', String(latest));
      } catch { /* private mode */ }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const splitColsRef = useRef(splitCols);
  splitColsRef.current = splitCols;
  const splitRowsRef = useRef(splitRows);
  splitRowsRef.current = splitRows;
  const [refitSeq, setRefitSeq] = useState(0);
  const headerFade = useScrollFade<HTMLDivElement>();
  // The browser reports a full screen change a moment after we asked for it. A report of an exit that we asked for says
  // nothing new, and must not undo a toggle that came after it (pressing Shift+F again quickly); any other exit is the
  // user's own (Esc), however soon it comes after the start.
  const ownFsExitsRef = useRef(0);
  const zenRef = useRef(zen);
  zenRef.current = zen;
  const leaveFullscreen = useCallback(() => {
    if (!document.fullscreenElement || !document.exitFullscreen) return;
    ownFsExitsRef.current++;
    document.exitFullscreen().catch(() => {
      ownFsExitsRef.current = 0; // it had ended already: no report of ours will come
    });
  }, []);
  const toggleZen = useCallback((on?: boolean) => {
    const next = on ?? !zenRef.current;
    zenRef.current = next;
    setZen(next);
    try {
      if (!next) leaveFullscreen();
      else if (!document.fullscreenElement) {
        void document.documentElement
          .requestFullscreen?.()
          .then(() => {
            if (!zenRef.current) leaveFullscreen(); // switched off again before the browser got there
          })
          .catch(() => undefined);
      }
    } catch {
      // the layout still goes distraction-free
    }
  }, [leaveFullscreen]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && zenRef.current) toggleZen(false);
      else if (e.code === 'KeyF' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !activeWorkspaceRef.current) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') toggleZen();
      }
    };
    // the browser's own Esc leaves full screen: follow it
    const onFs = () => {
      if (document.fullscreenElement) ownFsExitsRef.current = 0;
      else if (ownFsExitsRef.current > 0) ownFsExitsRef.current--;
      else setZen(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [zen, toggleZen]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeWorkspaceRef.current) return;
      const tag0 = (document.activeElement?.tagName || '').toLowerCase();
      // Ctrl/Cmd+O: open models (instead of the browser's own file dialog for the page)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyO' && tag0 !== 'input' && tag0 !== 'textarea') {
        e.preventDefault();
        void openFilePickerRef.current?.();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTextEntry(document.activeElement)) return;
      if (dialogOpen()) return; // the keys belong to the dialog in front
      if (document.activeElement?.closest('[data-testid="doc-panel"]')) return; // and here to the document being read or edited

      if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyM') {
        setActiveTool((prev) => (prev === 'measure' ? 'select' : 'measure'));
      } else if (e.code === 'Escape') {
        // leaving the measure tool (a pending measurement is cancelled by the viewport)
        setActiveTool((prev) => (prev === 'measure' ? 'select' : prev));
      } else if (e.code === 'KeyF' && !e.shiftKey) {
        issueCameraCommand({ type: 'fit' });
      } else if (e.code === 'KeyV') {
        setNavMode((prev) => (prev === 'orbit' ? 'walk' : 'orbit'));
      } else if (!e.shiftKey && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(e.code)) {
        // 1 3D, 2 Top, 3 Front, 4 Right: the same views as the buttons on the bottom toolbar
        issueCameraCommand({ type: (['iso', 'top', 'front', 'right'] as const)[Number(e.code.slice(5)) - 1] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [issueCameraCommand]);

  const toggleModelVisibility = (modelId: string) => {
    setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, visible: !m.visible } : m)));
  };

  const soloModel = (modelId: string) => {
    setModels((prev) => {
      const allOthersHidden = prev.every((m) => (m.id === modelId ? m.visible : !m.visible));
      return prev.map((m) => ({
        ...m,
        visible: allOthersHidden ? true : m.id === modelId,
      }));
    });
  };

  const changeModelOpacity = (modelId: string, opacity: number) => {
    setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, opacity } : m)));
  };

  const changeModelFlat = (modelId: string, flat: boolean) => {
    const target = models.find((m) => m.id === modelId);
    if (target) setModelFlat(target, flat);
    setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, flat } : m)));
  };

  const toggleModelTint = (modelId: string) => {
    setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, useTintColor: !m.useTintColor } : m)));
  };

  const changeModelTintColor = (modelId: string, tintColor: string) => {
    setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, tintColor, useTintColor: true } : m)));
  };

  const shownModelsRef = useRef<LoadedIfcModel[]>([]);
  // What was just removed stays recoverable for a few seconds, with what went with it.
  const [removed, setRemoved] = useState<RemovedModels | null>(null);
  const removedIdsRef = useRef<Set<string>>(new Set());
  dropUndoRef.current = () => setRemoved(null);
  useEffect(() => {
    removedIdsRef.current = removed?.ids ?? new Set();
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [removed]);
  useEffect(() => {
    // released only once the screen no longer shows them (never inside a state update, which React may run twice) and
    // the removal can no longer be undone
    const held = removed ? [...models, ...removed.models.filter((m) => removed.ids.has(m.id))] : models;
    releaseGoneModels(shownModelsRef.current, held);
    shownModelsRef.current = held;
  }, [models, removed]);

  // The GPU resources of a removed model are released AFTER the screen no longer shows it (the effect above): disposing
  // inside the state update left a disposed batch in the scene for a frame, and every frame after threw.
  const removeModels = (modelIds: string[], canUndo = true) => {
    // without those a second click hits, whose card is already going
    const ids = new Set(modelIds.filter((id) => !removedIdsRef.current.has(id) && models.some((m) => m.id === id)));
    if (ids.size === 0) return;
    const rest = models.filter((m) => !ids.has(m.id));
    const saved = models.flatMap((m) => (ids.has(m.id) && m.storageId ? [m.storageId] : []));
    const undo = canUndo
      ? {
          ids,
          models,
          modelsLeft: rest,
          records: takeSavedWorkspaceModels(rest.length === 0 ? 'all' : saved),
          sharedOffset: sharedOffsetRef.current,
          mode: workspaceModeRef.current,
          categoryColors,
          selected: selectedElement && ids.has(selectedElement.modelId) ? selectedElement : null,
          measurements,
          clashes,
          clashHasRun,
          clashRun: clashRunRef.current,
        }
      : null;
    if (!undo) for (const id of saved) void removeSavedWorkspaceModel(id);
    setModels((prev) => {
      const next = prev.filter((m) => !ids.has(m.id));
      if (next.length === 0) {
        sharedOffsetRef.current = null;
        workspaceModeRef.current = 'empty';
        setWorkspaceMode('empty');
        if (!undo || rest.length > 0) void clearSavedWorkspaceModels(); // with an undo its records were taken out above
        setCategoryColors({});
      }
      return next;
    });
    if (selectedElement && ids.has(selectedElement.modelId)) setSelectedElement(null);
    // Measurements belong to what was measured: drop those whose points no longer lie on any remaining model.
    {
      const boxes = rest.map((m) => {
        const b = new THREE.Box3().setFromObject(m.group);
        const pad = Math.max(0.5, b.getSize(new THREE.Vector3()).length() * 0.01);
        return b.expandByScalar(pad);
      });
      const onRest = (p: [number, number, number]) => boxes.some((b) => b.containsPoint(new THREE.Vector3(...p)));
      const left = (list: MeasurementRecord[]) =>
        rest.length === 0
          ? []
          : list.filter((m) =>
              m.modelIds && m.modelIds.length > 0
                ? m.modelIds.some((id) => !ids.has(id)) // stays while another file it was taken on is loaded
                : onRest(m.p1) && onRest(m.p2),
            );
      setMeasurements(left);
      if (undo) {
        removedIdsRef.current = ids;
        setRemoved({ ...undo, measurementsLeft: left(measurements) });
      }
    }
    const leftClashes = clashes.filter((c) => !ids.has(c.modelAId) && !ids.has(c.modelBId));
    setClashes(leftClashes);
    // nothing is left to show, and nothing was checked without that model: say "not run", not "no clashes found"
    if (leftClashes.length === 0) {
      setClashHasRun(false);
      clashRunRef.current = null;
    }
  };

  const undoRemoveModels = () => {
    const r = removed;
    if (!r) return;
    setRemoved(null);
    void putBackSavedWorkspaceModels(r.records).then((saved) => {
      if (!saved) setInfoMsg(t.inspector.undoNotSaved);
    });
    if (models.length === 0) {
      // the workspace was emptied with it
      sharedOffsetRef.current = r.sharedOffset;
      workspaceModeRef.current = r.mode;
      setWorkspaceMode(r.mode);
      setCategoryColors(r.categoryColors);
    }
    setModels((now) => putBack(r.models, r.modelsLeft, now));
    setMeasurements((now) => putBack(r.measurements, r.measurementsLeft, now));
    // a clash check that ran without these files is the newer result: it stays
    if (clashRunRef.current === null || clashRunRef.current === r.clashRun) {
      const left = r.clashes.filter((c) => !r.ids.has(c.modelAId) && !r.ids.has(c.modelBId));
      setClashes((now) => putBack(r.clashes, left, now));
      setClashHasRun(r.clashHasRun);
      clashRunRef.current = r.clashRun;
    }
    if (r.selected && !selectedElement) setSelectedElement(r.selected);
  };

  const FOLDER_CONFIRM_FILES = 20;
  const FOLDER_FILE_RE = OPENABLE_NAME_RE;
  const FILE_EXTENSIONS = PICKER_EXTENSIONS;
  /** Opens files with the system picker where it gives file handles (the app then references the files instead of copying them). */
  const openFilePickerRef = useRef<(() => Promise<void>) | null>(null);
  const openFilePicker = async () => {
    if (canPickFiles()) {
      const files = await pickFilesWithHandles(FILE_EXTENSIONS);
      if (files.length > 0) void handleFilesSelectedRef.current(files);
      return;
    }
    fileInputRef.current?.click();
  };

  openFilePickerRef.current = openFilePicker;

  /** Opens what was dropped. Windows shortcuts (.lnk/.url) are followed by the desktop app; the browser explains. */
  const openDropped = async ({ files: direct, hadFolder, capped, shortcuts, roots }: DroppedFiles) => {
    let files = direct;
    const bridge = shortcutBridge();
    let notice = false;
    if (bridge?.resolveShortcuts && bridge.pathForFile && (hadFolder || shortcuts.length > 0)) {
      // desktop app: it reads the dropped folders itself (browsers hide shortcut files from the page) and opens the targets
      const sep = bridge.platform === 'win32' ? '\\' : '/';
      const pathOf = bridge.pathForFile;
      const paths = [...new Set([...roots.map((r) => pathOf(r)).filter(Boolean), ...shortcutPathsFromDrop(shortcuts, roots, pathOf, sep)])];
      try {
        const res = await bridge.resolveShortcuts(paths);
        const fromShortcuts = res.files.filter((f) => !files.some((d) => d.name === f.name)).map((f) => new File([f.data as BlobPart], f.name));
        files = [...files, ...fromShortcuts];
        const entries: ShortcutEntry[] = res.unresolved.map((u) => ({ name: baseName(u.shortcut || u.target || ''), target: u.target, reason: u.reason }));
        if (entries.length > 0) {
          setShortcutNotice({ mode: 'desktop', entries });
          notice = true;
        }
        if (res.files.length > 0) notice = true;
      } catch {
        if (shortcuts.length > 0) {
          setShortcutNotice({ mode: 'desktop', entries: shortcuts.map((sc) => ({ name: sc.file.name, target: null, reason: 'unreadable' })) });
          notice = true;
        }
      }
    } else if (shortcuts.length > 0) {
      const entries = (
        await Promise.all(
          shortcuts.map(async (sc): Promise<ShortcutEntry> => {
            try {
              return { name: sc.file.name, target: shortcutTarget(sc.file.name, new Uint8Array(await sc.file.arrayBuffer())) };
            } catch {
              return { name: sc.file.name, target: null };
            }
          }),
        )
      ).filter((e) => !(/\.url$/i.test(e.name) && !e.target)); // web bookmarks are not model shortcuts
      if (entries.length > 0) {
        setShortcutNotice({ mode: 'browser', entries });
        notice = true;
      }
    }
    if (files.length === 0) {
      if (hadFolder && !notice) setErrorMsg(t.error.folderEmpty);
      return;
    }
    // a whole project folder can hold hundreds of models: ask before loading them all at once
    if ((hadFolder || shortcuts.length > 0) && files.length > FOLDER_CONFIRM_FILES) {
      const mb = Math.round(files.reduce((s, f) => s + f.size, 0) / 1048576);
      if (!window.confirm(t.error.folderMany.replace('{n}', String(files.length)).replace('{size}', String(mb)))) return;
    }
    if (capped) setInfoMsg(t.error.folderCapped.replace('{n}', String(MAX_FOLDER_FILES)));
    void handleFilesSelected(files);
  };

  const downloadModel = async (model: LoadedIfcModel) => {
    let bufferToSave = model.rawBuffer;
    if (!bufferToSave && model.storageId) {
      const saved = await loadSavedWorkspaceModels();
      bufferToSave = saved.find((s) => s.id === model.storageId)?.buffer;
    }
    if (!bufferToSave) {
      setErrorMsg(t.error.largeModel);
      return;
    }
    const kind = model.storageId ? await getStoredKind(model.storageId) : 'none';
    let handle: Awaited<ReturnType<typeof saveBytesWithPicker>> = null;
    if (kind === 'cloud' && canSaveToDisk()) {
      handle = await saveBytesWithPicker(model.fileName, bufferToSave);
      if (!handle) return; // cancelled: nothing changes
      registerFileHandle(model.fileName, handle);
    } else {
      const copy = new Uint8Array(bufferToSave);
      const blob = new Blob([copy.buffer], { type: 'application/x-step' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = model.fileName;
      a.click();
      URL.revokeObjectURL(url);
    }
    if (kind === 'cloud') {
      // the model is on the computer now: the browser keeps no copy of its bytes
      clearCloudOrigin(model.fileName);
      await convertToDiskCopy(model.fileName, model.storageId, handle);
      setInfoMsg(handle ? t.storage.savedToDisk : t.storage.savedDownload);
    }
  };

  const focusModel = (model: LoadedIfcModel) => {
    if (!model.worldBox.isEmpty()) {
      issueCameraCommand({ type: 'focus-box', box: model.worldBox });
    }
  };

  const toggleTypeVisibility = (ifcType: string) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev);
      if (next.has(ifcType)) next.delete(ifcType);
      else next.add(ifcType);
      return next;
    });
  };

  const isolateType = (ifcType: string, additive = false) => {
    const allTypes = new Set<string>();
    for (const m of models) {
      for (const t of m.types) allTypes.add(t);
    }
    if (additive && hiddenTypes.size > 0) {
      // Ctrl/Cmd+click: add this layer to the currently isolated (visible) set.
      setHiddenTypes((prev) => {
        const next = new Set(prev);
        next.delete(ifcType);
        return next;
      });
      return;
    }
    const currentlyIsolated =
      !hiddenTypes.has(ifcType) && Array.from(allTypes).every((t) => t === ifcType || hiddenTypes.has(t));

    if (currentlyIsolated) {
      setHiddenTypes(new Set());
    } else {
      const next = new Set<string>();
      for (const t of allTypes) {
        if (t !== ifcType) next.add(t);
      }
      setHiddenTypes(next);
    }
  };

  // Remember per-file layer colours (localStorage, keyed by model file name)
  const loadedFileNames = models.map((m) => m.fileName);
  const loadedFilesKey = loadedFileNames.join('|');
  useEffect(() => {
    if (loadedFileNames.length === 0) return;
    const stored = loadCategoryColors(loadedFileNames);
    if (Object.keys(stored).length > 0) {
      setCategoryColors((prev) => ({ ...stored, ...prev }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedFilesKey]);

  const persistCategoryColors = (colors: CategoryColorMap) => {
    for (const m of models) {
      const own: CategoryColorMap = {};
      for (const t of m.types) if (colors[t]) own[t] = colors[t];
      saveCategoryColors([m.fileName], own);
    }
  };

  const changeCategoryColor = (ifcType: string, hex: string) => {
    setCategoryColors((prev) => ({ ...prev, [ifcType]: hex }));
    setColorByCategory(true);
  };

  const commitCategoryColors = () => persistCategoryColors(categoryColorsRef.current);

  const resetCategoryColors = () => {
    setCategoryColors({});
    persistCategoryColors({});
  };

  // BCF issues (any format): camera, section planes and the selected object, plus a snapshot
  const snapshotGetterRef = useRef<(() => string | null) | null>(null);
  const pngGetterRef = useRef<(() => string | null) | null>(null);
  const planRenderRef = useRef<((req: PlanRequest) => PlanPicture | null) | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const clashShotRef = useRef<((shot: ClashShotView) => HTMLCanvasElement | null) | null>(null);
  const clashSnapshotRef = useRef<((id: string, opts?: { width?: number; height?: number }) => Promise<Blob | null>) | null>(null);
  const annotationApiRef = useRef<AnnotationApi | null>(null);
  // Run-time modules (Modules dialog): generic hooks only, see src/extensions/api.ts.
  const extensionViewportRef = useRef<HostViewport | null>(null);
  const modelsRef = useRef<LoadedIfcModel[]>([]);
  modelsRef.current = models;
  const hiddenRef = useRef<HiddenState>({ types: hiddenTypes, ids: hiddenElementIds });
  hiddenRef.current = { types: hiddenTypes, ids: hiddenElementIds };
  const clashesRef = useRef<ClashRecord[]>([]);
  clashesRef.current = clashes;
  const clashTruncatedRef = useRef(false);
  const clashRunRef = useRef<ClashRunInfo | null>(null);
  const langRef = useRef<string>(lang);
  langRef.current = lang;
  const setWsViewRef = useRef<((v: { projection?: 'ortho' | 'perspective'; direction?: 'top' | 'free'; cutAbove?: number | null; split?: SplitMode }) => void) | null>(null);
  const [moduleToast, setModuleToast] = useState<string | null>(null);
  const moduleToastTimer = useRef<number | undefined>(undefined);
  const [extensions] = useState(
    () =>
      new ExtensionManager({
        viewport: () => extensionViewportRef.current,
        models: () => withoutHiddenInFile(modelsRef.current, hiddenRef.current.ids),
        clashes: () => ({ list: clashesRef.current, truncated: clashTruncatedRef.current }),
        clashRun: () => clashRunRef.current,
        clashSnapshot: (id, opts) => clashSnapshotRef.current?.(id, opts) ?? Promise.resolve(null),
        language: () => langRef.current,
        // (what a page of another site may ask for was checked by the bridge; its server may not send the request elsewhere)
        openUrls: (urls) => openCloudLinksRef.current(urls, embedded),
        openFile: (file) => handleFilesSelectedRef.current([file]),
        setVisibility: (target, visible) => {
          const matched = matchElements(modelsRef.current, target);
          const { modelId, type, names, path } = target;
          const part = type !== undefined || names !== undefined || path !== undefined;
          if (modelId !== undefined && !part) {
            // a whole model: its switch in the file list
            setModels((prev) => prev.map((m) => (m.id === modelId ? { ...m, visible } : m)));
            return matched.length;
          }
          if (matched.length === 0) return 0;
          let next = hiddenRef.current;
          if (!visible && type !== undefined && modelId === undefined && names === undefined && path === undefined) {
            next = { types: new Set(next.types).add(type), ids: next.ids }; // a whole type: its switch in the layer list
          } else {
            next = withElementsVisible(next, modelsRef.current, matched, visible);
          }
          hiddenRef.current = next; // the next command may come before the app is drawn again
          setHiddenTypes(next.types);
          setHiddenElementIds(next.ids);
          return matched.length;
        },
        auth: { user: authUser, onChange: onAuthChange },
        setView: (v) => setWsViewRef.current?.(v),
        appVersion,
        notify: (message, kind) => {
          if (kind === 'error') {
            setErrorMsg(message);
            return;
          }
          setModuleToast(message);
          window.clearTimeout(moduleToastTimer.current);
          moduleToastTimer.current = window.setTimeout(() => setModuleToast(null), 4000);
        },
      }),
  );
  useEffect(() => {
    // scripts, browser automation and AI agents: window.kubiro.commands() / window.kubiro.run(name, args)
    (window as unknown as { kubiro?: unknown }).kubiro = extensions.scripting();
  }, [extensions]);
  useEffect(() => {
    // a Kubiro shown in a page of another site talks to that page by messages (docs/embedding.md)
    if (!embedded) return;
    const k = extensions.scripting();
    const bridge = createEmbedBridge({
      run: (name, args) => k.run(name, args),
      isParent: (source) => source === window.parent,
      post: (m, origin) => window.parent.postMessage(m, origin),
      parentParam: new URLSearchParams(window.location.search).get('parent'),
      version: appVersion,
      ownOrigin: window.location.origin,
      basePath: import.meta.env.BASE_URL,
    });
    const onMessage = (e: MessageEvent) => void bridge.onMessage(e);
    window.addEventListener('message', onMessage);
    const offSel = extensions.onSelectionChanged((s) => bridge.emit('select', { selection: s }));
    const offModels = extensions.onModelsChanged(() => void k.run('kubiro.models', {}).then((models) => bridge.emit('models', { models })).catch(() => undefined));
    bridge.emit('ready', { version: appVersion });
    return () => {
      window.removeEventListener('message', onMessage);
      offSel();
      offModels();
    };
  }, [extensions]);
  useEffect(() => {
    // the viewport fills its hooks in its first effect; start the modules right after
    // ?safe in the address starts Kubiro without any installed module (a module that breaks the app can then be removed)
    if (embedded || new URLSearchParams(window.location.search).has('safe')) return; // an embedded Kubiro starts no installed module
    const builtin = parseBuiltinModules(import.meta.env.VITE_BUILTIN_MODULES, window.location.origin, import.meta.env.BASE_URL);
    const id = window.setTimeout(() => void extensions.startAll().then(() => extensions.startBuiltin(builtin)), 0);
    return () => window.clearTimeout(id);
  }, [extensions]);
  useEffect(() => {
    extensions.modelsChanged();
    if (debugRecorder.active) debugRecorder.setModels(models);
  }, [models, extensions]);
  useEffect(() => {
    // modules and the page that embeds Kubiro (window event "kubiro:select") hear which element is selected
    const el = selectedElement;
    const model = el ? models.find((m) => m.id === el.modelId) : undefined;
    extensions.selectionChanged(
      el ? { elementId: el.id, modelId: el.modelId, modelName: model?.fileName ?? '', type: el.ifcType, name: el.name, ...(el.globalId ? { guid: el.globalId } : {}) } : null,
    );
  }, [selectedElement, models, extensions]);
  useEffect(() => {
    extensions.clashesChanged(); // a finished run, a changed status, a cleared list
  }, [clashes, extensions]);
  useEffect(() => {
    debugRecorder.setCapture({ screenshot: () => snapshotGetterRef.current?.() ?? null });
    return () => debugRecorder.setCapture(null);
  }, []);
  // Module workspaces (see src/extensions/api.ts): the viewer's own state is never changed, only overridden below
  const wsList = useSyncExternalStore((cb) => extensions.subscribe(cb), () => extensions.getWorkspaces());
  const wsActiveId = useSyncExternalStore((cb) => extensions.subscribe(cb), () => extensions.getActiveWorkspace());
  const wsEntry = wsList.find((w) => w.spec.id === wsActiveId) ?? null;
  activeWorkspaceRef.current = wsEntry ? wsEntry.spec.id : null;
  const [wsView, setWsView] = useState<{ projection?: 'ortho' | 'perspective'; cutAbove?: number | null; split?: SplitMode }>({});
  setWsViewRef.current = (v) => {
    if (!activeWorkspaceRef.current) return;
    setWsView((prev) => ({
      ...prev,
      ...(v.projection !== undefined ? { projection: v.projection } : {}),
      ...(v.cutAbove !== undefined ? { cutAbove: v.cutAbove } : {}),
      ...(v.split !== undefined ? { split: v.split } : {}),
    }));
    if (v.direction === 'top') issueCameraCommand({ type: 'top' });
  };
  useEffect(() => {
    setWsView({});
    if (wsActiveId && wsEntry?.spec.view?.direction === 'top') issueCameraCommand({ type: 'top' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsActiveId]);
  const wsHide = new Set(wsEntry?.spec.hide ?? []);
  const wsProjection = wsView.projection ?? wsEntry?.spec.view?.projection;
  const wsCut = wsView.cutAbove !== undefined ? wsView.cutAbove : wsEntry?.spec.view?.cutAbove;
  const effOrtho = wsEntry && wsProjection ? wsProjection === 'ortho' : orthoMode;
  const effSectionEnabled = wsEntry && wsCut !== undefined ? wsCut !== null : sectionEnabled;
  const effSectionPlanes: SectionPlanesState =
    wsEntry && typeof wsCut === 'number'
      ? { x: { ...sectionPlanes.x, enabled: false }, z: { ...sectionPlanes.z, enabled: false }, y: { enabled: true, position: wsCut, flip: false } }
      : sectionPlanes;
  const wsSplit = wsView.split ?? wsEntry?.spec.view?.split;
  const effSplit: SplitMode = wsEntry && wsSplit ? wsSplit : splitMode;
  const splitBox = useCallback(() => {
    const box = new THREE.Box3();
    for (const m of modelsRef.current) if (m.visible && !m.worldBox.isEmpty()) box.union(m.worldBox);
    return box;
  }, []);
  const splitFitKey = models.map((m) => `${m.id}:${m.visible ? 1 : 0}:${m.flat ? 1 : 0}`).join('|');
  const effShowGrid = showGrid && !wsHide.has('grid');
  const effNavMode: NavMode = wsEntry ? 'orbit' : navMode;
  // On a phone the panel covers the whole screen: once the first model is in, show the model instead.
  const hadModelsRef = useRef(models.length > 0);
  useEffect(() => {
    if (models.length > 0 && !hadModelsRef.current && window.innerWidth < 640) setInspectorOpen(false);
    hadModelsRef.current = models.length > 0;
  }, [models.length]);
  // the sample project does not count: someone who opens a document came to read it
  const docIsWide = docs.length > 0 && (docWide ?? (models.length === 0 || workspaceModeRef.current === 'demo'));
  const effInspectorOpen = inspectorOpen && !wsHide.has('files') && !wsHide.has('tree') && !zen;
  const [displayMode, setDisplayMode] = useState<'shaded' | 'wireframe' | 'edges'>('shaded');
  const nextDisplayMode = () =>
    setDisplayMode((m) => (m === 'shaded' ? 'wireframe' : m === 'wireframe' ? 'edges' : 'shaded'));
  const exportViewPng = () => {
    const url = pngGetterRef.current?.();
    if (!url) return;
    const bytes = Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0));
    void deliverFile(new Blob([bytes], { type: 'image/png' }), `kubiro-view-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`, models.find((m) => m.visible)?.fileName);
  };
  const [issueSync] = useState(createIssueSync);
  const [issues, setIssues] = useState<BcfTopic[]>(issueSync.initial);
  const [issueStoreTick, setIssueStoreTick] = useState(0);
  // The issue that was just deleted stays recoverable for a few seconds (a click on the wrong button must not lose the whole thread).
  const [deletedIssue, setDeletedIssue] = useState<{ topic: BcfTopic; index: number } | null>(null);
  useEffect(() => {
    if (!deletedIssue) return;
    const timer = window.setTimeout(() => setDeletedIssue(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [deletedIssue]);
  const deleteIssue = (guid: string) => {
    const index = issues.findIndex((x) => x.guid === guid);
    if (index < 0) return;
    setDeletedIssue({ topic: issues[index], index });
    setIssues((prev) => prev.filter((x) => x.guid !== guid));
  };
  const undoDeleteIssue = () => {
    if (!deletedIssue) return;
    const { topic, index } = deletedIssue;
    setIssues((prev) => (prev.some((x) => x.guid === topic.guid) ? prev : [...prev.slice(0, index), topic, ...prev.slice(index)]));
    setDeletedIssue(null);
  };
  const [issueAuthor, setIssueAuthorState] = useState<string>(() => loadAuthor());
  useEffect(() => {
    const { issues: merged, saved } = issueSync.sync(issues);
    if (!saved) setErrorMsg(t.issues.storageFull);
    if (merged !== issues) setIssues((now) => (now === issues ? merged : mergeIssues(issues, now, merged)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issues, issueStoreTick]);
  // another tab stored issues: take them in
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === ISSUES_KEY || e.key === null) setIssueStoreTick((n) => n + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  const setIssueAuthor = (a: string) => {
    setIssueAuthorState(a);
    saveAuthor(a);
  };

  const elementComponent = (el: IfcElementRecord): BcfComponent => {
    const model = models.find((m) => m.id === el.modelId);
    if (model && /^IFC/i.test(model.schema) && el.globalId) return { ifcGuid: el.globalId, originatingSystem: 'Kubiro' };
    return { authoringToolId: `${model?.fileName ?? ''}|${el.expressID}`, originatingSystem: 'Kubiro' };
  };

  const hiddenElementsAsComponents = (): BcfComponent[] | undefined => {
    // an empty list says that also what the files hide was switched on
    if (hiddenElementIds.size === 0) return idsHiddenInFile(models).size > 0 ? [] : undefined;
    const out: BcfComponent[] = [];
    for (const id of hiddenElementIds) {
      const cut = id.lastIndexOf(':');
      const el = models.find((m) => m.id === id.slice(0, cut))?.elements.get(Number(id.slice(cut + 1)));
      if (el) out.push(elementComponent(el));
      if (out.length >= 5000) break;
    }
    return out.length > 0 ? out : undefined;
  };

  const captureIssueViewpoint = (): BcfViewpointData | null => {
    const cam = cameraStateGetterRef.current?.();
    if (!cam) return null;
    const axes = ['x', 'y', 'z'] as const;
    // BCF holds the model's own coordinates: undo the shift the viewer applied to bring the model near the origin
    const o = sharedOffsetRef.current;
    const off: V3 = o ? [o.x, o.y, o.z] : [0, 0, 0];
    const unshift = (v: V3): V3 => [v[0] - off[0], v[1] - off[1], v[2] - off[2]];
    const canvas = document.querySelector('main canvas');
    const aspect = canvas && canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : undefined;
    return {
      guid: newGuid(),
      camera: { position: unshift(cam.position as V3), target: unshift(cam.target as V3) },
      fov: 50,
      aspect,
      clips: sectionEnabled
        ? axes
            .filter((a) => sectionPlanes[a].enabled)
            .map((a) => ({ axis: a, position: sectionPlanes[a].position - off[a === 'x' ? 0 : a === 'y' ? 1 : 2], flip: sectionPlanes[a].flip }))
        : [],
      components: selectedElement ? [elementComponent(selectedElement)] : [],
      hidden: hiddenElementsAsComponents(),
      snapshot: snapshotGetterRef.current?.() ?? undefined,
    };
  };

  const createIssue = (form: IssueForm) => {
    const vp = captureIssueViewpoint();
    const now = new Date().toISOString();
    const topic: BcfTopic = {
      guid: newGuid(),
      title: form.title,
      description: form.description,
      status: form.status,
      priority: form.priority,
      author: issueAuthor || 'Kubiro',
      createdAt: now,
      modifiedAt: now,
      comments: [],
      viewpoints: vp ? [vp] : [],
    };
    setIssues((prev) => [topic, ...prev]);
  };

  // Markup drawn on a drawing becomes one BCF issue (snapshot with the markup, notes as comments) and is downloaded at once.
  const exportMarkupBcf = (m: MarkupBcf) => {
    const vp = captureIssueViewpoint();
    const now = new Date().toISOString();
    const author = issueAuthor || 'Kubiro';
    if (vp) vp.snapshot = m.snapshot;
    const topic: BcfTopic = {
      guid: newGuid(),
      title: t.markup.bcfTitle.replace('{file}', m.fileName || 'Kubiro'),
      description: t.markup.bcfDescription.replace('{n}', String(m.count)).replace('{file}', m.fileName),
      status: 'Open',
      priority: 'Normal',
      author,
      createdAt: now,
      modifiedAt: now,
      comments: m.notes.slice(0, 200).map((text) => ({ guid: newGuid(), author, date: now, text })),
      viewpoints: vp ? [vp] : [],
    };
    setIssues((prev) => [topic, ...prev]);
    const bytes = buildBcfZip([topic], '2.1');
    void deliverFile(new Blob([bytes as BlobPart], { type: 'application/zip' }), `kubiro-markup-${now.slice(0, 19).replace(/[:T]/g, '-')}.bcfzip`, m.fileName || undefined);
  };

  const touchIssue = (guid: string, fn: (t: BcfTopic) => BcfTopic) =>
    setIssues((prev) => prev.map((t0) => (t0.guid === guid ? { ...fn(t0), modifiedAt: new Date().toISOString() } : t0)));

  const jumpToIssueViewpoint = (vp: BcfViewpointData) => {
    if (window.innerWidth < 640) setInspectorOpen(false);
    const axes = ['x', 'y', 'z'] as const;
    const o = sharedOffsetRef.current;
    const off: V3 = o ? [o.x, o.y, o.z] : [0, 0, 0];
    const shift = (v: V3): V3 => [v[0] + off[0], v[1] + off[1], v[2] + off[2]];
    setSectionEnabled(vp.clips.length > 0);
    setSectionPlanes((prev) => {
      const next = structuredClone(prev);
      for (const a of axes) next[a] = { ...next[a], enabled: false };
      for (const c of vp.clips) next[c.axis] = { enabled: true, position: c.position + off[c.axis === 'x' ? 0 : c.axis === 'y' ? 1 : 2], flip: c.flip };
      return next;
    });
    issueCameraCommand({ type: 'viewpoint', position: shift(vp.camera.position), target: shift(vp.camera.target) });
    // the selected object, found by IFC GlobalId or by "file|id" (other formats)
    let found: IfcElementRecord | null = null;
    for (const c of vp.components) {
      for (const m of models) {
        if (c.ifcGuid) {
          for (const el of m.elements.values()) {
            if (el.globalId === c.ifcGuid) {
              found = el;
              break;
            }
          }
        } else if (c.authoringToolId) {
          const [file, id] = c.authoringToolId.split('|');
          const n = Number(id);
          if (m.fileName === file && Number.isFinite(n)) found = m.elements.get(n) ?? (n >= 1_000_000 ? m.pickEntity?.(n - 1_000_000) : null) ?? null; // drawing entities are 1,000,000 + index
        }
        if (found) break;
      }
      if (found) break;
    }
    setSelectedElement(found);
    // the object of the issue is not in the open files: say which file to open when the viewpoint names it
    if (!found && vp.components.length > 0) {
      const files = [...new Set(vp.components.map((c) => (c.authoringToolId ? c.authoringToolId.split('|')[0] : '')).filter(Boolean))];
      setInfoMsg(files.length > 0 ? t.issues.objectFileMissing.replace('{files}', files.join(', ')) : t.issues.objectNotOpen);
    }
    setHiddenElementIds(hiddenInViewpoint(models, vp));
  };

  const exportIssues = (version: BcfVersion) => {
    const bytes = buildBcfZip(issues, version);
    void deliverFile(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' }), `kubiro-issues-${version.replace('.', '')}.bcfzip`);
  };

  const importIssues = async (file: File) => {
    try {
      const cam = cameraStateGetterRef.current?.();
      const dist = cam ? Math.hypot(...cam.position.map((p, i) => p - cam.target[i])) : 10;
      const imported = parseBcfZip(new Uint8Array(await file.arrayBuffer()), Number.isFinite(dist) && dist > 0.5 ? dist : 10);
      if (imported.length === 0) {
        setErrorMsg(t.issues.importFailed);
        return;
      }
      setIssues((prev) => {
        const importedIds = new Set(imported.map((x) => x.guid));
        return [...imported, ...prev.filter((x) => !importedIds.has(x.guid))];
      });
    } catch {
      setErrorMsg(t.issues.importFailed);
    }
  };

  importIssuesRef.current = importIssues;

  // Shared view link (#v=...): camera, section and visibility travel in the URL, the files stay on each computer.
  const pendingSharedViewRef = useRef<SharedView | null>(
    typeof window !== 'undefined' ? decodeSharedView(window.location.hash) : null,
  );
  const applySharedView = (sv: SharedView) => {
    setSectionEnabled(sv.sec.on);
    setSectionPlanes(structuredClone(sv.sec.planes));
    setSectionBox(sv.sec.box ? structuredClone(sv.sec.box) : (prev) => ({ ...prev, enabled: false }));
    setHiddenTypes(new Set(sv.ht));
    setHiddenStoreys(new Set(sv.hs));
    setHiddenElementIds(sv.he ? resolveHiddenKeys(models, sv.he) : idsHiddenInFile(models));
    if (typeof sv.xray === 'boolean') setXrayMode(sv.xray);
    setModels((prev) => prev.map((m) => ({ ...m, visible: !sv.hm.includes(m.fileName) })));
    issueCameraCommand({ type: 'viewpoint', position: sv.cam.p, target: sv.cam.t });
  };
  const pendingLinkMessage = (sv: SharedView): string =>
    sv.files.length > 0
      ? t.inspector.viewLinkPending.replace('{files}', sv.files.join(', '))
      : t.inspector.viewLinkPendingNoNames;
  const copyViewLink = async (includeFileNames = false, linkLang?: Language): Promise<boolean> => {
    const cam = cameraStateGetterRef.current?.();
    if (!cam) return false;
    const sv: SharedView = {
      v: 1,
      cam: { p: cam.position as [number, number, number], t: cam.target as [number, number, number] },
      sec: { on: sectionEnabled, planes: structuredClone(sectionPlanes), box: sectionBox.enabled ? structuredClone(sectionBox) : undefined },
      ht: Array.from(hiddenTypes),
      hs: Array.from(hiddenStoreys),
      // a link must stay short enough for chat and email: many hidden elements belong in a saved view or BCF instead
      he: (hiddenElementIds.size > 0 || idsHiddenInFile(models).size > 0) && hiddenElementIds.size <= LINK_MAX_HIDDEN ? hiddenKeys(models, hiddenElementIds, includeFileNames ? 'file' : 'index') : undefined,
      // File names are optional: they can reveal client or project names. Without them the link still
      // restores the camera, sections, and type/storey visibility; the receiver loads the same files.
      hm: includeFileNames ? models.filter((m) => !m.visible).map((m) => m.fileName) : [],
      files: includeFileNames ? models.map((m) => m.fileName) : [],
      xray: xrayMode,
    };
    const langQuery = linkLang ? `?lang=${linkLang}` : '';
    const url = `${window.location.origin}${window.location.pathname}${langQuery}#${encodeSharedView(sv)}`;
    try {
      await navigator.clipboard.writeText(url);
      setInfoMsg(
        hiddenElementIds.size > LINK_MAX_HIDDEN
          ? t.inspector.viewLinkTooManyHidden.replace('{n}', String(hiddenElementIds.size)).replace('{max}', String(LINK_MAX_HIDDEN))
          : t.inspector.viewLinkCopied,
      );
      return true;
    } catch {
      // blocked clipboard: the link stays visible in the banner so it can be selected and copied by hand
      setErrorMsg(url);
      return false;
    }
  };
  useEffect(() => {
    const sv = pendingSharedViewRef.current;
    if (sv) setInfoMsg(pendingLinkMessage(sv));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const sv = pendingSharedViewRef.current;
    if (!sv) return;
    if (models.length === 0) return;
    pendingSharedViewRef.current = null;
    // let the load finish framing the model first, then jump to the shared view
    const timer = window.setTimeout(() => {
      applySharedView(sv);
      setInfoMsg(t.inspector.viewLinkApplied);
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }, 1500);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models.length]);
  useEffect(() => {
    // a link pasted into an already open app
    const onHash = () => {
      const sv = decodeSharedView(window.location.hash);
      if (!sv) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      if (models.length > 0) {
        applySharedView(sv);
        setInfoMsg(t.inspector.viewLinkApplied);
      } else {
        pendingSharedViewRef.current = sv;
        setInfoMsg(pendingLinkMessage(sv));
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models.length]);

  const saveViewpoint = (name: string) => {
    const cam = cameraStateGetterRef.current?.();
    if (!cam) return;
    const vp: SavedViewpoint = {
      id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: name || `${t.inspector.defaultViewpointName} ${viewpoints.length + 1}`,
      createdAt: Date.now(),
      camera: cam,
      section: {
        enabled: sectionEnabled,
        planes: structuredClone(sectionPlanes),
        box: sectionBox.enabled ? structuredClone(sectionBox) : undefined,
      },
      hiddenTypes: Array.from(hiddenTypes),
      hiddenStoreys: Array.from(hiddenStoreys),
      hiddenElements: hiddenKeys(models, hiddenElementIds, 'file'),
      hiddenModels: models.filter((m) => !m.visible).map((m) => m.fileName),
      modelFiles: models.map((m) => m.fileName),
    };
    setViewpoints((prev) => [...prev, vp]);
    void putViewpoints([vp]);
  };

  const restoreViewpoint = (id: string) => {
    closePanelOnPhone();
    const vp = viewpoints.find((v) => v.id === id);
    if (!vp) return;
    setSectionEnabled(vp.section.enabled);
    setSectionPlanes(structuredClone(vp.section.planes));
    setSectionBox(vp.section.box ? structuredClone(vp.section.box) : (prev) => ({ ...prev, enabled: false }));
    setHiddenTypes(new Set(vp.hiddenTypes));
    setHiddenStoreys(new Set(vp.hiddenStoreys));
    setHiddenElementIds(vp.hiddenElements ? resolveHiddenKeys(models, vp.hiddenElements) : idsHiddenInFile(models));
    setModels((prev) =>
      prev.map((m) => ({
        ...m,
        visible: !vp.hiddenModels.includes(m.fileName),
      })),
    );
    issueCameraCommand({
      type: 'viewpoint',
      position: vp.camera.position,
      target: vp.camera.target,
    });
  };

  // Fly-through: steps through the saved viewpoints or the BCF issue viewpoints, one stop every few seconds.
  const [tourSource, setTourSource] = useState<TourSource>('views');
  const [tourIndex, setTourIndex] = useState(0);
  const [tourPlaying, setTourPlaying] = useState(false);
  const [tourSeconds, setTourSeconds] = useState(4);
  const tourStops = useMemo(
    () =>
      tourSource === 'views'
        ? viewpoints.map((v) => ({ label: v.name, go: () => restoreViewpoint(v.id) }))
        : issues
            .filter((i) => i.viewpoints[0])
            .map((i) => ({ label: i.title, go: () => jumpToIssueViewpoint(i.viewpoints[0]) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tourSource, viewpoints, issues],
  );
  const tourGo = (i: number) => {
    if (tourStops.length === 0) return;
    const n = ((i % tourStops.length) + tourStops.length) % tourStops.length;
    setTourIndex(n);
    tourStops[n].go();
  };
  const tourGoRef = useRef(tourGo);
  tourGoRef.current = tourGo;
  useEffect(() => {
    if (!tourPlaying || tourStops.length === 0) return;
    const id = window.setTimeout(() => tourGoRef.current(tourIndex + 1), tourSeconds * 1000);
    return () => window.clearTimeout(id);
  }, [tourPlaying, tourIndex, tourSeconds, tourStops.length]);

  // Touching the 3D view (drag, wheel, touch) or pressing a key outside the side panel ends the fly-through.
  useEffect(() => {
    if (!tourPlaying) return;
    const stop = () => setTourPlaying(false);
    const canvas = document.querySelector('main canvas');
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tgt.tagName)) return;
      stop();
    };
    canvas?.addEventListener('pointerdown', stop);
    canvas?.addEventListener('wheel', stop, { passive: true });
    canvas?.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      canvas?.removeEventListener('pointerdown', stop);
      canvas?.removeEventListener('wheel', stop);
      canvas?.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', onKey);
    };
  }, [tourPlaying]);

  const renameViewpoint = (id: string, name: string) => {
    setViewpoints((prev) => prev.map((v) => (v.id === id ? { ...v, name } : v)));
    const vp = viewpoints.find((v) => v.id === id);
    if (vp) void putViewpoints([{ ...vp, name }]);
  };

  const removeViewpoint = (id: string) => {
    setViewpoints((prev) => prev.filter((v) => v.id !== id));
    void deleteViewpoint(id);
  };

  const exportViewpoints = () => {
    const json = JSON.stringify({ app: 'Kubiro', version: 1, viewpoints }, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kubiro-viewpoints.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  const importViewpoints = async (file: File) => {
    try {
      const imported = parseViewpointsJson(await file.text());
      if (imported.length === 0) return;
      setViewpoints((prev) => [...prev, ...imported]);
      void putViewpoints(imported);
    } catch {
      setErrorMsg(t.error.openIfcFailed + ' ' + file.name);
    }
  };

  const showAllTypes = () => setHiddenTypes(new Set());
  const hideAllTypes = () => {
    const next = new Set<string>();
    for (const m of models) {
      for (const t of m.types) next.add(t);
    }
    setHiddenTypes(next);
  };

  const toggleStoreyVisibility = (storeyName: string) => {
    setHiddenStoreys((prev) => {
      const next = new Set(prev);
      if (next.has(storeyName)) next.delete(storeyName);
      else next.add(storeyName);
      return next;
    });
  };

  // A clash target that names a file that is no longer open (or a type no open file has) would match nothing, while the
  // select shows "All models" for it: such a target goes back to all.
  useEffect(() => {
    const gone = (f: ClashTargetFilter) =>
      (f.kind === 'model' && !models.some((m) => m.id === f.modelId)) ||
      (f.kind === 'layer' && !countedModels.some((m) => { for (const el of m.elements.values()) if (el.ifcType === f.ifcType) return true; return false; }));
    if (gone(clashTargetA)) setClashTargetA({ kind: 'all' });
    if (gone(clashTargetB)) setClashTargetB({ kind: 'all' });
  }, [models, countedModels, clashTargetA, clashTargetB]);

  const [clashProgress, setClashProgress] = useState<number | null>(null);
  const clashCancelRef = useRef<{ cancelled: boolean } | null>(null);

  const handleRunClashDetection = async () => {
    if (clashCancelRef.current) return;
    const signal = { cancelled: false };
    clashCancelRef.current = signal;
    setClashProgress(0);
    try {
      const runOptions: ClashRunOptions = {
          models: countedModels,
          targetA: clashTargetA,
          targetB: clashTargetB,
          groups: clashMode === 'groups' ? clashGroupConfig : undefined,
          toleranceMm: clashToleranceMm,
          clearanceMm: clashClearanceMm,
          hiddenTypes,
          hiddenStoreys,
          visibleOnly: clashVisibleOnly,
      };
      const startedAt = new Date().toISOString();
      const tester = makePairTester(runOptions);
      const res = await runClashDetectionAsync(runOptions, { onProgress: (f) => setClashProgress(Math.round(f * 100)), signal });
      if (!res) return; // cancelled
      // a file closed while the check was running takes its clashes with it, as it does when it is closed afterwards
      const open = modelIdsRef.current;
      const found = res.clashes.filter((c) => open.has(c.modelAId) && open.has(c.modelBId));
      if (found.length === 0 && models.some((m) => !open.has(m.id))) {
        setClashes([]);
        setActiveClashId(null);
        setClashHasRun(false);
        clashRunRef.current = null;
        return;
      }
      clashRunRef.current = { at: startedAt, modelIds: models.map((m) => m.id), toleranceMm: clashToleranceMm, clearanceMm: clashClearanceMm, truncated: !!res.truncated, tested: tester };
      // a clash keeps the status the user gave it (Approved, Resolved ...) when the check runs again, also after a reload
      setClashes(found.map((c) => ({ ...c, status: recalledClashStatus(c) ?? c.status })));
      setClashHasRun(true);
      setActiveClashId(found[0]?.id ?? null);
      clashTruncatedRef.current = !!res.truncated;
      if (res.truncated) setErrorMsg(t.error.clashTruncated.replace('{n}', String(MAX_CLASH_RESULTS)));
      else if (res.partialPairs > 0) setErrorMsg(t.error.clashPartial.replace('{n}', String(res.partialPairs)));
      // the camera stays where the user put it (e.g. to see whether a clash disappears at a higher tolerance);
      // it only flies to a clash when that clash is clicked in the list
    } finally {
      clashCancelRef.current = null;
      setClashProgress(null);
    }
  };

  // on a phone the panel covers the whole screen: when the camera is sent somewhere, show where it went
  const closePanelOnPhone = () => {
    if (window.innerWidth < 640) setInspectorOpen(false);
  };

  // A picture of one clash for modules (host.clash.snapshot): the clash is made the active one so both elements are
  // highlighted, the camera looks at the overlap for the length of one drawing, and everything is put back afterwards.
  // One picture at a time; the waits for the page to draw also let the rest of the page breathe between pictures.
  const activeClashIdRef = useRef<string | null>(null);
  activeClashIdRef.current = activeClashId;
  const clashPictureQueue = useRef<Promise<unknown>>(Promise.resolve());
  clashSnapshotRef.current = (id, opts) => {
    const run = async (): Promise<Blob | null> => {
      const c = clashesRef.current.find((x) => x.id === id);
      if (!c || !clashShotRef.current) return null;
      const el = (modelId: string, expressID: number) => modelsRef.current.find((m) => m.id === modelId)?.elements.get(expressID)?.worldBox;
      const near = new THREE.Box3(new THREE.Vector3(...c.intersectionMin), new THREE.Vector3(...c.intersectionMax));
      const both = new THREE.Box3();
      for (const b of [el(c.modelAId, c.elementAExpressID), el(c.modelBId, c.elementBExpressID)]) if (b && !b.isEmpty()) both.union(b);
      const overlapR = near.getSize(new THREE.Vector3()).length() / 2;
      const bothR = both.isEmpty() ? Infinity : both.getSize(new THREE.Vector3()).length() / 2;
      // the overlap with some surroundings, but never more than the two elements themselves
      const radius = Math.min(Math.max(overlapR * 1.5, 0.6), Math.max(bothR * 1.1, 0.6));
      const before = activeClashIdRef.current;
      // the ref is set along with the state: the next picture may start before React has drawn, and must not take this
      // clash for the user's choice
      const activate = (v: string | null) => {
        activeClashIdRef.current = v;
        setActiveClashId(v);
      };
      if (before !== id) activate(id);
      await new Promise<void>((done) => {
        const fin = () => done();
        requestAnimationFrame(() => requestAnimationFrame(fin));
        window.setTimeout(fin, 150); // a hidden tab draws no frames
      });
      let canvas: HTMLCanvasElement | null = null;
      try {
        canvas = clashShotRef.current?.({ center: [...c.intersectionCenter] as [number, number, number], radius, width: opts?.width, height: opts?.height, cut: Math.max(overlapR * 1.2, 0.15) }) ?? null;
      } finally {
        if (before !== id && activeClashIdRef.current === id) activate(before);
      }
      if (!canvas) return null;
      const shot = canvas;
      return new Promise<Blob | null>((res) => shot.toBlob((b) => res(b), 'image/png'));
    };
    const next = clashPictureQueue.current.then(run, run);
    clashPictureQueue.current = next.catch(() => null);
    return next;
  };

  const handleSelectClash = (clash: ClashRecord) => {
    setActiveClashId(clash.id);
    closePanelOnPhone();
    issueCameraCommand({
      type: 'focus-point',
      point: clash.intersectionCenter,
    });
  };

  const handleChangeClashStatus = (clashId: string, status: ClashStatus) => {
    const changed = clashes.find((c) => c.id === clashId);
    if (changed) rememberClashStatus(changed, status);
    setClashes((prev) => prev.map((c) => (c.id === clashId ? { ...c, status } : c)));
  };

  const handleExportQuantities = async () => {
    const csv = quantityCsv(
      await buildQuantityRowsAsync(countedModels),
      [...t.viewport.quantitiesHeaders],
      lang === 'hu' ? CSV_FORMAT_HU : CSV_FORMAT_EN,
      t.viewport.quantityNotes,
    );
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `quantities_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // every clash as one BCF topic (camera on the clash, both elements selected): opens in other BCF tools and, imported
  // here, in the Issues list
  const handleExportClashesBcf = () => {
    const bytes = buildBcfZip(clashTopics(models, clashes, 'Kubiro', lang), '2.1');
    void deliverFile(new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' }), `kubiro-clashes-${new Date().toISOString().slice(0, 10)}.bcfzip`);
  };

  const handleExportClashesCsv = () => {
    const csv = clashCsvText(clashes, t, lang === 'hu' ? CSV_FORMAT_HU : CSV_FORMAT_EN);
    const blob = new Blob([csv], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clash_report_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  modelIdsRef.current = new Set(models.map((m) => m.id));
  useEffect(() => {
    for (const m of models) {
      const ocr = m.drawingScale?.ocr;
      if (!ocr || !m.visible || m.drawingScale?.userSet || m.drawingScale?.detected || ocrStartedRef.current.has(m.id)) continue;
      ocrStartedRef.current.add(m.id);
      const id = m.id;
      setScaleHints((h) => ({ ...h, [id]: { scanning: true } }));
      ocrChainRef.current = ocrChainRef.current.then(async () => {
        let found: { ratio: number; labelled: boolean; count: number }[] = [];
        try {
          if (modelIdsRef.current.has(id)) found = await ocr(() => !modelIdsRef.current.has(id));
        } catch {
          found = []; // recognition files not reachable (offline first use): the scale stays manual
        }
        setScaleHints((h) => ({ ...h, [id]: { scanning: false, found } }));
        // the best scale read from the sheet is applied at once, unless the user has set one meanwhile
        if (found.length > 0 && modelIdsRef.current.has(id)) await rescaleRef.current(id, found[0].ratio, true);
      });
    }
  }, [models]);

  // Measurements belong to the files they were made on: they follow those files' visibility and leave with them.
  const visibleMeasurements = useMemo(
    () =>
      measurements.filter((m) => {
        if (!m.modelIds || m.modelIds.length === 0) return true;
        return m.modelIds.some((id) => models.find((mm) => mm.id === id)?.visible);
      }),
    [measurements, models],
  );
  useEffect(() => {
    // safety net for any way a model can disappear (removal, workspace swap, reload)
    setMeasurements((prev) => {
      const alive = new Set(models.map((mm) => mm.id));
      const next = prev.filter((m) => !m.modelIds || m.modelIds.length === 0 || m.modelIds.some((id) => alive.has(id)));
      return next.length === prev.length ? prev : next;
    });
  }, [models]);

  // Measurements come back with the file they were made on, also after a reload: they are kept next to the file's name and size.
  const measureLoadedRef = useRef<Set<string>>(new Set());
  const measurePendingRef = useRef<Map<string, Set<string>>>(new Map());
  const measureSavedRef = useRef<Map<string, string>>(new Map());
  /** The file key of every model seen, and the other files of each stored measurement, so a closed file does not drop them. */
  const measureKeysRef = useRef<Map<string, string>>(new Map());
  const measureOthersRef = useRef<Map<string, string[]>>(new Map());
  const measureLabel = useCallback(
    (m: Omit<MeasurementRecord, 'label'>) =>
      m.kind === 'angle' ? formatAngle(m.angleDeg ?? 0) : m.kind === 'area' ? formatArea(m.area ?? 0, unitSystem) : formatDistance(m.distance, unitSystem, m.distance),
    [unitSystem],
  );
  const placementOf = (m: LoadedIfcModel) => ({ origin: m.originOffset, ratio: m.drawingScale?.ratio ?? 1 });
  useEffect(() => {
    const back: MeasurementRecord[] = [];
    for (const m of models) measureKeysRef.current.set(m.id, `${m.fileName}|${m.fileSize}`);
    for (const m of models) {
      if (measureLoadedRef.current.has(m.id)) continue;
      measureLoadedRef.current.add(m.id);
      const key = `${m.fileName}|${m.fileSize}`;
      const stored = loadStoredMeasurements(key);
      if (stored.length === 0) continue;
      for (const s of stored) {
        if (s.others?.length) measureOthersRef.current.set(s.id, s.others);
        const rec = fromStoredMeasurement(s, placementOf(m));
        const ids = [m.id, ...(s.others ?? []).map((k) => models.find((x) => `${x.fileName}|${x.fileSize}` === k)?.id).filter((x): x is string => !!x)];
        back.push({ ...rec, modelIds: ids, label: measureLabel(rec) });
      }
      measurePendingRef.current.set(key, new Set(stored.map((x) => x.id)));
    }
    if (back.length > 0) setMeasurements((prev) => [...prev, ...back.filter((b) => !prev.some((x) => x.id === b.id))]);
  }, [models, measureLabel]);
  useEffect(() => {
    const groups = new Map<string, StoredMeasurement[]>();
    for (const m of measurements) {
      const primary = models.find((x) => x.id === m.modelIds?.[0]);
      if (!primary) continue;
      const key = `${primary.fileName}|${primary.fileSize}`;
      const others = [...new Set([...(m.modelIds ?? []).slice(1).map((id) => measureKeysRef.current.get(id)).filter((x): x is string => !!x), ...(measureOthersRef.current.get(m.id) ?? [])])].filter((k) => k !== key);
      const list = groups.get(key) ?? [];
      list.push(toStoredMeasurement(m, placementOf(primary), others));
      groups.set(key, list);
    }
    for (const m of models) {
      if (!measureLoadedRef.current.has(m.id)) continue;
      const key = `${m.fileName}|${m.fileSize}`;
      const pending = measurePendingRef.current.get(key);
      if (pending) {
        // the stored ones are on their way into the list: do not store the list before they are in
        if (![...pending].every((id) => measurements.some((x) => x.id === id))) continue;
        measurePendingRef.current.delete(key);
      }
      const list = groups.get(key) ?? [];
      const text = JSON.stringify(list);
      if (measureSavedRef.current.get(key) === text) continue;
      if (measureSavedRef.current.has(key) || list.length > 0) saveStoredMeasurements(key, list);
      measureSavedRef.current.set(key, text);
    }
  }, [measurements, models]);

  const handleAddMeasurement = useCallback(
    (m: Omit<MeasurementRecord, 'id' | 'label'>) => {
      const id = `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      // which loaded files the points lie on: the picked elements' models when the viewport knows them (exact, also
      // where discipline models overlap), otherwise a tight box around each visible model's geometry
      const pts = (m.points && m.points.length > 0 ? m.points : [m.p1, m.p2]).map((q) => new THREE.Vector3(q[0], q[1], q[2]));
      const modelIds = m.modelIds && m.modelIds.length > 0 ? m.modelIds : models
        .filter((mm) => {
          if (!mm.visible) return false;
          const b = new THREE.Box3().setFromObject(mm.group);
          b.expandByScalar(Math.max(0.05, b.getSize(new THREE.Vector3()).length() * 0.002));
          return pts.some((p) => b.containsPoint(p));
        })
        .map((mm) => mm.id);
      // a PDF whose scale the user has never set: open its scale block with the measured length ready to confirm
      if (!m.kind || m.kind === 'distance') {
        const target = modelIds
          .map((mid) => models.find((x) => x.id === mid))
          .find((x) => x?.drawingScale && !x.drawingScale.userSet && !scalePromptedRef.current.has(x.id));
        if (target) {
          scalePromptedRef.current.add(target.id);
          setInspectorOpen(true);
          setActiveTab('models');
          setScaleFocus({ modelId: target.id, n: Date.now() });
        }
      }
      setMeasurements((prev) => [
        ...prev,
        {
          ...m,
          modelIds,
          id,
          label:
            m.kind === 'angle'
              ? formatAngle(m.angleDeg ?? 0)
              : m.kind === 'area'
                ? formatArea(m.area ?? 0, unitSystem)
                : formatDistance(m.distance, unitSystem, m.distance),
        },
      ]);
      // one measurement per activation: back to selection (M starts the next one)
      setActiveTool('select');
    },
    [unitSystem, models],
  );

  const handleFocusMeasurement = (m: MeasurementRecord) => {
    // fly to the measurement without turning the camera, and flash it in the viewport
    const box = new THREE.Box3().setFromPoints(
      (m.points && m.points.length >= 3 ? m.points : [m.p1, m.p2]).map((q) => new THREE.Vector3(q[0], q[1], q[2])),
    );
    issueCameraCommand({ type: 'focus-measurement', box });
    setFlashMeasure({ id: m.id, n: Date.now() });
    window.setTimeout(() => setFlashMeasure((f) => (f && f.id === m.id ? null : f)), 2200);
  };

  const handleSelectElement = useCallback((elem: IfcElementRecord | null) => {
    setSelectedElement(elem);
  }, []);

  /** Rebuilds a PDF page at another real-world scale (1:N); measurements and selection are cleared. */
  // documents survive a reload like models do (the same per-tab store, marked by a file name prefix)
  useEffect(() => {
    if (docs.length === 0) return setDocsNotKept(false);
    const changed = docs.some((d) => d.unsaved);
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    if (changed) window.addEventListener('beforeunload', ask); // until the changes are stored
    void saveWorkspaceModels(
      docs.map((d, i) => ({
        id: d.id,
        fileName: DOC_FILE_PREFIX + d.fileName,
        buffer: d.buffer,
        addedAt: i,
        unsaved: d.unsaved,
        edited: d.edited,
      })),
      false,
    ).then((ok) => {
      if (ok) window.removeEventListener('beforeunload', ask);
      if (docsRef.current === docs) setDocsNotKept(!ok && changed);
    });
    return () => window.removeEventListener('beforeunload', ask);
  }, [docs]);

  const openDocAsDrawing = async (id: string, edited?: Uint8Array) => {
    const d = docs.find((x) => x.id === id);
    if (!d) return;
    const data = edited ?? d.buffer;
    const changed = d.edited || data !== d.buffer;
    // the document goes only when the drawing is there, and stored: it may be the only copy of the changes
    const { loaded, stored } = await loadFilesBuffers([{ fileName: d.fileName, buffer: data, asDrawing: true, edited: changed, unsaved: d.unsaved || data !== d.buffer, madeFrom: id }], false, 'append');
    if (!loaded) return;
    const goes = stored || !changed;
    if (goes) closeDoc(id);
    setDocWide(goes ? null : false); // the drawing must not end up behind the panel
    setActiveTab('models');
    setInspectorOpen(true);
  };

  const openModelAsDocument = (modelId: string) => {
    const m = models.find((x) => x.id === modelId);
    if (!m?.rawBuffer) return;
    const base = m.fileName.replace(/ · p\.\d+$/, '');
    const same = models.filter((x) => x.fileName.replace(/ · p\.\d+$/, '') === base).map((x) => x.id);
    addDoc(base, m.rawBuffer, { unsaved: m.pdfUnsaved, edited: m.pdfEdited });
    removeModels(same, false); // it is still open, as a document
  };

  const rescaleModel = async (modelId: string, ratio: number, auto = false) => {
    const m = models.find((x) => x.id === modelId);
    if (!m?.drawingScale || !(ratio > 0)) return;
    // a scale the user has set or calibrated is never replaced by a detected one
    // (also while the user's own choice is still being built, before it reaches the models list)
    if (auto && (m.drawingScale.userSet || userScaledRef.current.has(modelId))) return;
    if (!auto) userScaledRef.current.add(modelId);
    const seq = (rescaleSeqRef.current.get(modelId) ?? 0) + 1;
    rescaleSeqRef.current.set(modelId, seq);
    try {
      const r = await m.drawingScale.rescale(ratio, !auto);
      if (rescaleSeqRef.current.get(modelId) !== seq || !modelIdsRef.current.has(modelId)) {
        // a newer scale was started meanwhile (or the file was closed): this result is dropped
        r.model.group.traverse((o) => {
          const mesh = o as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
          for (const mat of mats as (THREE.Material & { map?: THREE.Texture | null })[]) {
            mat.map?.dispose();
            mat.dispose();
          }
        });
        return;
      }
      const next = r.model;
      next.visible = m.visible;
      if (next.drawingScale) next.drawingScale = { ...next.drawingScale, ratio, userSet: !auto, autoApplied: auto, detected: m.drawingScale.detected };
      next.opacity = m.opacity;
      next.tintColor = m.tintColor;
      next.storageId = m.storageId;
      next.rawBuffer = m.rawBuffer;
      next.pdfEdited = m.pdfEdited;
      next.pdfUnsaved = m.pdfUnsaved;
      setModels((prev) => prev.map((x) => (x.id === modelId ? next : x)));
      m.group.traverse((o) => {
        if (o.userData.cadLayer !== undefined) {
          const ls = o as THREE.LineSegments;
          ls.geometry?.dispose();
          const mat = ls.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined;
          mat?.map?.dispose(); // the picture tiles of a PDF page
          mat?.dispose();
        }
      });
      // only this file's measurements are affected: one on this file alone follows the new scale, one that also touches
      // another file cannot; the measurements of the other open files stay
      const oldRatio = m.drawingScale.ratio;
      setMeasurements((prev) =>
        prev.flatMap((x) => {
          if (!x.modelIds?.includes(modelId)) return [x];
          if (x.modelIds.length !== 1 || !(oldRatio > 0)) return [];
          const moved = fromStoredMeasurement(toStoredMeasurement(x, { origin: m.originOffset, ratio: oldRatio }), { origin: m.originOffset, ratio });
          return [{ ...x, ...moved, label: measureLabel(moved) }];
        }),
      );
      if (!auto) {
        setSelectedElement(null);
        window.setTimeout(() => issueCameraCommand({ type: 'fit' }), 50);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };
  rescaleRef.current = rescaleModel;

  const selectSheet = (modelId: string, sheetId: string | null) => {
    setActiveSheets((prev) => ({ ...prev, [modelId]: sheetId }));
    const m = models.find((x) => x.id === modelId);
    const box = sheetId ? m?.strayGroups?.find((g) => g.id === sheetId)?.box : m?.worldBox;
    if (box) issueCameraCommand({ type: 'focus-box', box, keepView: true });
  };

  const [flashNav, setFlashNav] = useState<{ key: string; n: number } | null>(null);
  const navigateToSidebar = (key: string, tab: 'models' | 'layers') => {
    setActiveTab(tab);
    setInspectorOpen(true);
    setFlashNav({ key, n: Date.now() });
    window.setTimeout(() => setFlashNav((f) => (f && f.key === key ? null : f)), 2400);
  };

  const pickMeasurement = (id: string) => {
    setActiveTab('measure');
    setInspectorOpen(true);
    setFlashMeasure({ id, n: Date.now() });
    window.setTimeout(() => setFlashMeasure((f) => (f && f.id === id ? null : f)), 2200);
  };

  const openInspectorTab = (tab: InspectorTab) => {
    setActiveTab(tab);
    setInspectorOpen(true);
  };

  return (
    <div
      className="w-full h-dvh pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] flex flex-col bg-[#0E1116] text-slate-100 overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        // only a drag of files shows the overlay (not text, or a card dragged inside the app)
        if (!Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
        setIsDraggingFiles(true);
        // dragover keeps firing while the files are over the window; when it stops (drag cancelled with Esc, left the
        // window, dropped on a dialog) the overlay goes away by itself instead of staying over the app
        window.clearTimeout(dragIdleTimer.current);
        dragIdleTimer.current = window.setTimeout(() => setIsDraggingFiles(false), 1200);
      }}
      onDragLeave={(e) => {
        // left the window: Safari gives no relatedTarget even between elements inside the page, so the pointer
        // position decides (otherwise the overlay would flicker off and on over every child element)
        const out = e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight;
        if (e.currentTarget === e.target || (e.relatedTarget === null && out)) setIsDraggingFiles(false);
      }}
      onDragEnd={() => setIsDraggingFiles(false)}
      onDrop={(e) => {
        e.preventDefault();
        window.clearTimeout(dragIdleTimer.current);
        setIsDraggingFiles(false);
        void collectDropped(e.dataTransfer, (name) => FOLDER_FILE_RE.test(name)).then(openDropped);
      }}
    >
      {/* Hidden input of the document panel: PDFs opened here always become documents */}
      {docOpen && (
        <input
          ref={docInputRef}
          type="file"
          accept={fileAccept(".pdf,application/pdf")}
          multiple
          className="hidden"
          data-testid="doc-file-input"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            for (const f of files) addDoc(f.name, new Uint8Array(await f.arrayBuffer()));
          }}
        />
      )}
      {/* Hidden Multi-File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={fileAccept(PICKER_EXTENSIONS.join(","))}
        multiple
        className="hidden"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Top Bar (3-zone contract) */}
      {!zen && <header className="h-12 px-5 bg-[#11151D] border-b border-white/[0.08] flex items-center gap-4 lg:gap-8 shrink-0 z-30 max-sm:px-3 max-sm:gap-2">
        {/* Zone 1: Brand Title */}
        <a
          href="#viewport"
          aria-label={t.appName}
          onClick={(e) => {
            e.preventDefault();
            issueCameraCommand({ type: 'iso' });
          }}
          className="flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" aria-hidden="true" className="w-7 h-7 shrink-0" />
          <span className="max-sm:hidden flex flex-col items-start leading-tight text-base font-bold tracking-tight text-white">
            {t.appName}
            <span className="text-[10px] font-normal tracking-normal text-slate-500" title={buildLabel}>
              {/* the commit and the date only where there is room for them: their width changes with every build */}
              <span className="min-[1600px]:hidden">v{appVersion}</span>
              <span className="max-[1599px]:hidden">{buildLabel}</span>
            </span>
          </span>
        </a>

        <UpdateNotice />

        {/* Zone 2: Clean Single-Line Nav Links */}
        {/* the side panel's own tabs, repeated here on wide screens only (below 1280 px they would push the buttons on the
            right off screen); it shrinks and scrolls sideways rather than overflow */}
        <nav className="hidden min-[1440px]:flex mx-auto min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center gap-3 lg:gap-4 min-[1600px]:gap-6 text-xs font-medium text-slate-300">
          <button
            onClick={() => openInspectorTab('models')}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              inspectorOpen && activeTab === 'models' ? 'text-sky-400' : ''
            }`}
          >
            {t.nav.files} ({models.length})
          </button>
          <button
            onClick={() => openInspectorTab('layers')}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              inspectorOpen && activeTab === 'layers' ? 'text-sky-400' : ''
            }`}
          >
            {t.nav.layers}
          </button>
          <button
            onClick={() => openInspectorTab('clash')}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              inspectorOpen && activeTab === 'clash' ? 'text-sky-400' : ''
            }`}
          >
            {t.nav.clash}
          </button>
          <button
            onClick={() => openInspectorTab('views')}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              inspectorOpen && activeTab === 'views' ? 'text-sky-400' : ''
            }`}
          >
            {t.nav.views}
          </button>
          <button
            onClick={() => openInspectorTab('measure')}
            className={`hover:text-white transition-colors whitespace-nowrap shrink-0 ${
              inspectorOpen && activeTab === 'measure' ? 'text-sky-400' : ''
            }`}
          >
            {t.nav.measure}
          </button>
        </nav>

        {/* Zone 3: Language Toggle, Primary Action & PWA Install (scrolls sideways on a phone instead of running off screen) */}
        <div ref={headerFade.ref} style={headerFade.style} data-testid="header-actions" data-scrollable={headerFade.scrollable ? "true" : "false"} className="ml-auto flex items-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            onClick={toggleLang}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors uppercase tracking-wider shrink-0"
            title={lang === 'en' ? t.nav.switchHu : t.nav.switchEn}
          >
            {lang === 'en' ? 'HU' : 'EN'}
          </button>
          <button
            onClick={() => setUnitSystem(isImperial(unitSystem) ? 'm' : 'ft')}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors tracking-wider shrink-0"
            title={t.nav.switchUnits}
            aria-label={t.nav.switchUnits}
            data-testid="unit-switch"
          >
            {isImperial(unitSystem) ? 'ft·in' : 'm'}
          </button>
          <button
            onClick={nextDisplayMode}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
            title={`${t.viewport.displayMode}: ${t.viewport[`display_${displayMode}`]}`}
            aria-label={`${t.viewport.displayMode}: ${t.viewport[`display_${displayMode}`]}`}
            data-testid="display-mode"
          >
            {displayMode === 'shaded' ? <Box className="w-3.5 h-3.5" /> : displayMode === 'wireframe' ? <Grid3x3 className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
          </button>
          <button
            onClick={() => {
              setOrthoMode((v) => !v);
              setNavMode('orbit');
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors shrink-0 ${
              orthoMode ? 'bg-sky-500/25 text-sky-200' : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
            }`}
            title={orthoMode ? t.viewport.projectionToPersp : t.viewport.projectionToOrtho}
            aria-label={orthoMode ? t.viewport.projectionToPersp : t.viewport.projectionToOrtho}
            aria-pressed={orthoMode}
            data-testid="projection-toggle"
          >
            {orthoMode ? t.viewport.projectionOrtho : t.viewport.projectionPersp}
          </button>
          <button
            onClick={() => {
              setShowCoords((v) => !v);
              setCursorCoords(null);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 flex items-center gap-1.5 ${
              showCoords ? 'bg-sky-500/25 text-sky-200' : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
            }`}
            title={t.viewport.coords}
            aria-label={t.viewport.coords}
            aria-pressed={showCoords}
            data-testid="coords-toggle"
          >
            <MapPin className="w-3.5 h-3.5" />
          </button>
          {models.length > 0 && (
            <button
              onClick={handleExportQuantities}
              className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
              title={t.viewport.exportQuantities}
              aria-label={t.viewport.exportQuantities}
              data-testid="export-quantities"
            >
              <Table2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setCloudOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
            title={t.cloud.title}
            aria-label={t.cloud.title}
            data-testid="cloud-button"
          >
            <Cloud className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={exportViewPng}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
            title={t.viewport.exportPng}
            aria-label={t.viewport.exportPng}
            data-testid="export-png"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setDocOpen((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
              docOpen ? 'bg-sky-500/25 text-sky-200' : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
            }`}
            title={t.docs.toggle}
            aria-label={t.docs.toggle}
            aria-pressed={docOpen}
            data-testid="docs-toggle"
          >
            {t.docs.headerButton}
            {docs.length > 0 ? ` ${docs.length}` : ''}
          </button>
          <button
            onClick={() => setHelpOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
            title={t.nav.help}
            aria-label={t.nav.help}
            data-testid="nav-help"
          >
            <Keyboard className="w-3.5 h-3.5" />
          </button>
          {!embedded && (
          <button
            onClick={() => setModulesOpen(true)}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0 flex items-center gap-1.5"
            title={t.nav.modules}
            aria-label={t.nav.modules}
            data-testid="nav-modules"
          >
            <Blocks className="w-3.5 h-3.5" />
          </button>
          )}
        </div>
        {/* never scrolled away: the main action, and the account menu (its drop-down would be clipped inside a scrolling row) */}
        <div className="flex items-center gap-2 shrink-0 -ml-2 lg:-ml-6 max-sm:ml-0">
          <button
            onClick={() => toggleZen()}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-slate-200 transition-colors shrink-0"
            title={t.nav.fullscreen}
            aria-label={t.nav.fullscreen}
            data-testid="zen-toggle"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() =>
              setSplitMode((m) => {
                const next: SplitMode = m === 'none' ? 'two' : m === 'two' ? 'four' : 'none';
                try {
                  localStorage.setItem('kubiro_split', next);
                } catch {
                  // not remembered
                }
                return next;
              })
            }
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${effSplit !== 'none' ? 'bg-sky-500/20 text-sky-300' : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'}`}
            title={t.split.button}
            aria-label={t.split.button}
            aria-pressed={effSplit !== 'none'}
            data-testid="split-toggle"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
          <WorkspaceSwitch manager={extensions} />
          <AccountChip />
          <PWAInstallButton />
          <button
            onClick={() => void openFilePicker()}
            title={t.nav.openIfc}
            aria-label={t.nav.openIfc}
            className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">{t.nav.openIfc}</span>
          </button>
        </div>
      </header>}

      {/* Main Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        <InspectorPanel
          open={effInspectorOpen}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onClose={() => setInspectorOpen(false)}
          models={models}
          countedModels={countedModels}
          alignToSharedOrigin={alignToSharedOrigin}
          onToggleAlignSharedOrigin={() => setAlignToSharedOrigin((v) => !v)}
          onOpenFilePicker={() => void openFilePicker()}
          onLoadDemoModels={handleLoadDemoModels}
          onCompareDrawings={() => setCompareOpen(true)}
          pendingReopenCount={pendingFiles.length}
          fileOrder={fileOrder}
          onFileOrderChange={setFileOrder}
          scaleFocus={scaleFocus}
          scaleHints={scaleHints}
          onReopenPending={() => void reopenPending()}
          onToggleModelVisibility={toggleModelVisibility}
          onSoloModel={soloModel}
          onModelOpacityChange={changeModelOpacity}
          onModelFlatChange={changeModelFlat}
          onToggleModelTint={toggleModelTint}
          onChangeModelTintColor={changeModelTintColor}
          onRemoveModels={(ids) => removeModels(ids)}
          onChangePointCloud={(modelId, patch) => {
            setModels((prev) =>
              prev.map((m) => {
                if (m.id !== modelId || !m.pointCloud) return m;
                m.pointCloud.setStyle(patch);
                return { ...m };
              }),
            );
          }}
          onDownloadModel={downloadModel}
          onFocusModel={focusModel}
          onFocusBox={(box) => issueCameraCommand({ type: 'focus-box', box })}
          hiddenTypes={hiddenTypes}
          hiddenStoreys={hiddenStoreys}
          explode={explode}
          onChangeExplode={setExplode}
          onToggleTypeVisibility={toggleTypeVisibility}
          onIsolateType={isolateType}
          colorByCategory={colorByCategory}
          colorOverrideAll={colorOverrideAll}
          categoryColors={categoryColors}
          onToggleColorByCategory={() => setColorByCategory((v) => !v)}
          onToggleColorOverrideAll={() => setColorOverrideAll((v) => !v)}
          onChangeCategoryColor={changeCategoryColor}
          onCommitCategoryColors={commitCategoryColors}
          issuesCount={issues.length}
          tourContent={
            <TourControls
              source={tourSource}
              onSource={(s) => {
                setTourSource(s);
                setTourIndex(0);
                setTourPlaying(false);
              }}
              count={tourStops.length}
              index={tourIndex}
              label={tourStops[Math.min(tourIndex, Math.max(0, tourStops.length - 1))]?.label ?? ''}
              playing={tourPlaying}
              seconds={tourSeconds}
              onSeconds={setTourSeconds}
              onPlay={() => {
                setTourPlaying(true);
                tourGo(tourIndex);
              }}
              onPause={() => setTourPlaying(false)}
              onPrev={() => tourGo(tourIndex - 1)}
              onNext={() => tourGo(tourIndex + 1)}
            />
          }
          treeContent={
            <TreePanel
              models={models}
              hiddenTypes={hiddenTypes}
              hiddenStoreys={hiddenStoreys}
              selectedId={selectedElement?.id ?? null}
              onSelect={(el) => {
                handleSelectElement(el);
                if (!el.worldBox.isEmpty()) issueCameraCommand({ type: 'focus-box', box: el.worldBox });
              }}
              onToggleModel={toggleModelVisibility}
              onToggleStorey={toggleStoreyVisibility}
              onToggleType={toggleTypeVisibility}
              hiddenElementIds={hiddenElementIds}
              onToggleElement={(id) =>
                setHiddenElementIds((prev) => {
                  const n = new Set(prev);
                  if (n.has(id)) n.delete(id);
                  else n.add(id);
                  return n;
                })
              }
              openKeys={treeOpen}
              onOpenKeysChange={setTreeOpen}
            />
          }
          searchContent={
            <SearchPanel
              query={searchQuery}
              onQueryChange={setSearchQuery}
              isolate={searchIsolate}
              onIsolateChange={setSearchIsolate}
              results={searchRes.results}
              total={searchRes.total}
              selectedId={selectedElement?.id ?? null}
              onSelect={handleSelectElement}
              onFocusBox={(box) => issueCameraCommand({ type: 'focus-box', box })}
            />
          }
          issuesContent={
            <IssuesPanel
              issues={issues}
              author={issueAuthor}
              onAuthorChange={setIssueAuthor}
              onCreate={createIssue}
              onJump={jumpToIssueViewpoint}
              onUpdate={(guid, patch) => touchIssue(guid, (x) => ({ ...x, ...patch }))}
              onAddComment={(guid, text) =>
                touchIssue(guid, (x) => ({
                  ...x,
                  comments: [...x.comments, { guid: newGuid(), author: issueAuthor || 'Kubiro', date: new Date().toISOString(), text }],
                }))
              }
              onRecapture={(guid) => {
                const vp = captureIssueViewpoint();
                if (vp) touchIssue(guid, (x) => ({ ...x, viewpoints: [vp] }));
              }}
              onDelete={deleteIssue}
              onExport={exportIssues}
              onImport={importIssues}
            />
          }
          viewpoints={viewpoints}
          onSaveViewpoint={saveViewpoint}
          onCopyViewLink={copyViewLink}
          onRestoreViewpoint={restoreViewpoint}
          onRenameViewpoint={renameViewpoint}
          onDeleteViewpoint={removeViewpoint}
          onExportViewpoints={exportViewpoints}
          onImportViewpoints={importViewpoints}
          onResetCategoryColors={resetCategoryColors}
          onShowAllTypes={showAllTypes}
          onHideAllTypes={hideAllTypes}
          onToggleStoreyVisibility={toggleStoreyVisibility}
          onShowAllStoreys={() => setHiddenStoreys(new Set())}
          clashMode={clashMode}
          onChangeClashMode={setClashMode}
          clashGroupConfig={clashGroupConfig}
          onChangeClashGroupConfig={setClashGroupConfig}
          onClashGroupError={setErrorMsg}
          clashTargetA={clashTargetA}
          clashTargetB={clashTargetB}
          clashToleranceMm={clashToleranceMm}
          clashClearanceMm={clashClearanceMm}
          clashVisibleOnly={clashVisibleOnly}
          isolateClashes={isolateClashes}
          clashes={clashes}
          activeClashId={activeClashId}
          clashHasRun={clashHasRun}
          onChangeClashTargetA={setClashTargetA}
          onChangeClashTargetB={setClashTargetB}
          onChangeClashToleranceMm={setClashToleranceMm}
          onChangeClashClearanceMm={setClashClearanceMm}
          onToggleClashVisibleOnly={() => setClashVisibleOnly((v) => !v)}
          onToggleIsolateClashes={() => setIsolateClashes((v) => !v)}
          clashProgress={clashProgress}
          onCancelClash={() => {
            if (clashCancelRef.current) clashCancelRef.current.cancelled = true;
          }}
          onRunClashDetection={handleRunClashDetection}
          onClearClashes={() => {
            setClashes([]);
            setActiveClashId(null);
            setClashHasRun(false);
            clashRunRef.current = null;
          }}
          onSelectClash={handleSelectClash}
          onChangeClashStatus={handleChangeClashStatus}
          onExportClashesCsv={handleExportClashesCsv}
          onExportClashesBcf={handleExportClashesBcf}
          measurements={measurements}
          measureLabelSize={measureLabelSize}
          onChangeMeasureLabelSize={changeMeasureLabelSize}
          flashMeasureId={flashMeasure}
          flashNav={flashNav}
          onRescaleModel={rescaleModel}
          onOpenModelAsDocument={openModelAsDocument}
          activeSheets={activeSheets}
          onSelectSheet={selectSheet}
          showMeasureLabels={showMeasureLabels}
          onToggleMeasureLabels={() => setShowMeasureLabels((v) => !v)}
          unitSystem={unitSystem}
          onChangeUnitSystem={setUnitSystem}
          onDeleteMeasurement={(id) => setMeasurements((prev) => prev.filter((m) => m.id !== id))}
          onClearMeasurements={() => setMeasurements([])}
          onFocusMeasurement={handleFocusMeasurement}
          width={sidebarWidth}
          onWidthChange={setSidebarWidthState}
          onWidthCommit={commitSidebarWidth}
        />

        {/* 3D Viewport Area */}
        <main className="flex-1 relative min-w-0 h-full">
          {showCoords && cursorCoords && (() => {
            const cm = models.find((m) => m.id === cursorCoords.modelId) ?? models.find((m) => m.visible) ?? models[0];
            const fc = viewerToFile(cursorCoords, cm?.originOffset, cm?.georef);
            const f = (v: number) => v.toFixed(3);
            return (
              <div
                className="absolute left-3 top-14 z-20 pointer-events-none px-2.5 py-1.5 rounded-lg bg-[#141922]/92 border border-white/10 text-[11px] font-mono tabular-nums text-slate-200 leading-snug"
                data-testid="coords-readout"
              >
                <div>
                  X {f(fc.x)} · Y {f(fc.y)} · Z {f(fc.z)} m
                </div>
                {fc.map && (
                  <div className="text-sky-300">
                    E {f(fc.map.e)} · N {f(fc.map.n)} · H {f(fc.map.h)}
                    {cm?.georef?.crs ? ` · ${cm.georef.crs}` : ''}
                  </div>
                )}
              </div>
            );
          })()}
          <SplitProvider api={splitApiRef} lowRes={splitLowRes}>
          <div ref={splitLayoutRef} className="relative flex w-full h-full" data-testid="split-layout" data-split={effSplit} style={{ '--sc': splitCols, '--sr': splitRows } as React.CSSProperties}>
          {effSplit !== 'none' && (
            <div className="flex flex-col min-w-0 min-h-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: 'var(--sc)' as unknown as number }} data-testid="split-left">
              <div className="flex min-h-0 min-w-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: (effSplit === 'four' ? 'var(--sr)' : 1) as unknown as number }}>
                <ExtraView kind="top" getBox={splitBox} fitKey={splitFitKey} refitSeq={refitSeq} lowRes={splitLowRes} onToggleLowRes={toggleSplitLowRes} />
              </div>
              {effSplit === 'four' && (
                <>
                  <div className="h-1.5 shrink-0 cursor-row-resize bg-white/10 hover:bg-sky-500/60 touch-none" onPointerDown={dragDivider('y')} data-testid="split-divider-y" />
                  <div className="flex min-h-0 min-w-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: 'calc(1 - var(--sr))' as unknown as number }}>
                    <ExtraView kind="front" getBox={splitBox} fitKey={splitFitKey} refitSeq={refitSeq} lowRes={splitLowRes} onToggleLowRes={toggleSplitLowRes} />
                  </div>
                </>
              )}
            </div>
          )}
          {effSplit !== 'none' && (
            <div className="w-1.5 shrink-0 cursor-col-resize bg-white/10 hover:bg-sky-500/60 touch-none" onPointerDown={dragDivider('x')} data-testid="split-divider-x" />
          )}
          <div className="flex flex-col min-w-0 min-h-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: (effSplit === 'none' ? 1 : 'calc(1 - var(--sc))') as unknown as number }}>
          {effSplit === 'four' && (
            <>
              <div className="flex min-h-0 min-w-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: 'var(--sr)' as unknown as number }}>
                <ExtraView kind="side" getBox={splitBox} fitKey={splitFitKey} refitSeq={refitSeq} lowRes={splitLowRes} onToggleLowRes={toggleSplitLowRes} />
              </div>
              <div className="h-1.5 shrink-0 cursor-row-resize bg-white/10 hover:bg-sky-500/60 touch-none" onPointerDown={dragDivider('y')} />
            </>
          )}
          <div className="relative min-h-0 min-w-0" style={{ flexShrink: 1, flexBasis: '0%', flexGrow: (effSplit === 'four' ? 'calc(1 - var(--sr))' : 1) as unknown as number }}>
          <BimViewport
            splitApiRef={splitApiRef}
            northVec={models.find((m) => m.visible && m.north)?.north ?? null}
            annotationApiRef={annotationApiRef}
            extensionViewportRef={extensionViewportRef}
            snapshotGetterRef={snapshotGetterRef}
            pngGetterRef={pngGetterRef}
            clashShotRef={clashShotRef}
            planRenderRef={planRenderRef}
            models={models}
            rotateLock={rotateLock}
            onAxisAlignedChange={setAxisAligned}
            onFocusBox={(box) => issueCameraCommand({ type: 'focus-box', box })}
            hiddenTypes={hiddenTypes}
            hiddenStoreys={hiddenStoreys}
            explode={explode}
            navMode={effNavMode}
            activeTool={activeTool}
            measureKind={measureKind}
            walkSpeed={walkSpeed}
            unitSystem={unitSystem}
            bgColor={bgColor}
            showGrid={effShowGrid}
            showEdges={showEdges || displayMode === 'edges'}
            onEdgeProgress={setEdgeProgress}
            compassLowered={!effInspectorOpen}
            xrayMode={xrayMode}
            displayMode={displayMode}
            colorByCategory={colorByCategory}
            colorOverrideAll={colorOverrideAll}
            categoryColors={categoryColors}
            sectionEnabled={effSectionEnabled}
            sectionPlanes={effSectionPlanes}
            sectionBox={sectionBox}
            onChangeSectionBox={setSectionBox}
            showCoords={showCoords}
            orthoMode={effOrtho && effNavMode !== 'walk'}
            onCursorCoords={setCursorCoords}
            selectedElementId={selectedElement?.id ?? null}
            selectedElement={selectedElement}
            clashes={clashes}
            activeClashId={activeClashId}
            isolateClashes={isolateClashes}
            focusIds={boxSel.size > 0 ? boxSel : searchRes.total > 0 ? searchRes.ids : null}
            focusIsolate={boxSel.size > 0 ? boxIsolate : searchIsolate}
            hiddenElementIds={hiddenElementIds}
            onBoxSelect={(ids, additive) => {
              setBoxSel((prev) => (additive ? new Set([...prev, ...ids]) : new Set(ids)));
              if (!additive) setBoxIsolate(false);
            }}
            cameraCommand={cameraCommand}
            cameraStateGetterRef={cameraStateGetterRef}
            onToggleMeasure={() => setActiveTool((tool) => (tool === 'measure' ? 'select' : 'measure'))}
            measurements={visibleMeasurements}
            showMeasureLabels={showMeasureLabels}
            measureLabelSize={measureLabelSize}
            flashMeasureId={flashMeasure}
            activeSheets={activeSheets}
            onSelectSheet={selectSheet}
            onPickMeasurement={pickMeasurement}
            onSelectElement={handleSelectElement}
            onAddMeasurement={handleAddMeasurement}
            onPointerLockChange={setPointerLocked}
            onWalkSpeedChange={setWalkSpeed}
          />
          {/* inside the main 3D view: markup is drawn on that view, not over the extra split views */}
          <AnnotationLayer apiRef={annotationApiRef} models={models} ready={models.length > 0} onExportBcf={exportMarkupBcf} />
          </div>
          </div>
          {effSplit !== 'none' && <SplitCanvas />}
          </div>
          </SplitProvider>



          <ExtensionPanels manager={extensions} toast={moduleToast} />
          <WorkspaceRegions entry={wsEntry} />
          {zen && (
            <button
              onClick={() => toggleZen(false)}
              data-testid="zen-exit"
              title={t.nav.exitFullscreen}
              aria-label={t.nav.exitFullscreen}
              className="absolute top-2 left-2 z-40 p-1.5 rounded-md bg-[#11151c]/80 hover:bg-[#11151c] border border-white/10 text-slate-300 opacity-40 hover:opacity-100 transition-opacity"
            >
              <Minimize2 className="w-4 h-4" />
            </button>
          )}

          {(boxSel.size > 0 || userHidesElements) && (() => {
            const btn = 'px-2 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.16] text-[11px] font-medium text-slate-100 whitespace-nowrap';
            return (
              <div
                data-testid="box-select-bar"
                className="absolute top-14 left-1/2 -translate-x-1/2 z-40 flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#11151c]/95 border border-white/10 shadow-lg max-w-[92%]"
              >
                {boxSel.size > 0 && (
                  <>
                    <span className="text-[11px] text-sky-300 font-semibold tabular-nums">
                      {t.boxSel.selected.replace('{n}', String(boxSel.size))}
                    </span>
                    <button
                      className={btn}
                      data-testid="box-hide"
                      onClick={() => {
                        setHiddenElementIds((prev) => new Set([...prev, ...boxSel]));
                        setBoxSel(new Set());
                        setBoxIsolate(false);
                      }}
                    >
                      {t.boxSel.hide}
                    </button>
                    <button
                      className={`${btn} ${boxIsolate ? '!bg-sky-500/30' : ''}`}
                      data-testid="box-isolate"
                      onClick={() => setBoxIsolate((v) => !v)}
                    >
                      {t.boxSel.isolate}
                    </button>
                    <button
                      className={btn}
                      onClick={() => {
                        const types = boxSelTypes();
                        setHiddenTypes((prev) => new Set([...prev, ...types]));
                        setBoxSel(new Set());
                      }}
                    >
                      {t.boxSel.hideLayers}
                    </button>
                    <button
                      className={btn}
                      onClick={() => {
                        const keep = boxSelTypes();
                        const all = new Set<string>();
                        for (const m of models) for (const e of m.elements.values()) if (!keep.has(e.ifcType)) all.add(e.ifcType);
                        setHiddenTypes(all);
                        setBoxSel(new Set());
                      }}
                    >
                      {t.boxSel.isolateLayers}
                    </button>
                    <button className={btn} onClick={() => { setBoxSel(new Set()); setBoxIsolate(false); }}>
                      {t.boxSel.clear}
                    </button>
                  </>
                )}
                {(userHidesElements || hiddenTypes.size > 0 || hiddenStoreys.size > 0 || boxIsolate) && (
                  <button
                    className={btn}
                    data-testid="box-show-all"
                    onClick={() => {
                      setHiddenElementIds(idsHiddenInFile(models));
                      setHiddenTypes(new Set());
                      setHiddenStoreys(new Set());
                      setBoxSel(new Set());
                      setBoxIsolate(false);
                    }}
                  >
                    {t.boxSel.showAll}
                  </button>
                )}
              </div>
            );
          })()}

          {selectedElement && !wsHide.has('properties') && (
            <PropertiesPanel
              element={selectedElement}
              modelName={models.find((m) => m.id === selectedElement.modelId)?.fileName}
              onNavigate={navigateToSidebar}
              onSearch={(query) => {
                setSearchQuery(query);
                openInspectorTab('search');
              }}
              unitSystem={unitSystem}
              onFocus={() => {
                if (!selectedElement.worldBox.isEmpty()) {
                  issueCameraCommand({
                    type: 'focus-box',
                    box: selectedElement.worldBox,
                  });
                }
              }}
              onClose={() => setSelectedElement(null)}
            />
          )}

          {/* Reopen Inspector Button when collapsed */}
          {!effInspectorOpen && !wsEntry && !zen && (
            <button
              data-testid="sidebar-reopen"
              onClick={() => setInspectorOpen(true)}
              className="absolute top-4 left-4 z-20 px-3 py-2 rounded-lg bg-[#141922]/95 border border-white/10 text-xs font-medium text-slate-200 hover:text-white flex items-center gap-2 shadow-lg"
            >
              <PanelLeftOpen className="w-4 h-4 text-sky-400" />
              <span>{t.inspector.modelsTab}</span>
            </button>
          )}

          {/* Subtle WASD Walk hint when in Walk mode */}
          {navMode === 'walk' && (
            <div className="pointer-events-none absolute top-4 right-4 z-10 px-3 py-1.5 rounded-lg bg-[#141922]/95 border border-white/10 text-xs text-slate-300">
              {pointerLocked ? t.viewport.walkHintLocked : t.viewport.walkHint}
            </div>
          )}

          {/* Empty workspace prompt */}
          {models.length === 0 && !loadingState && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none p-6">
              <div className="pointer-events-auto rounded-xl bg-[#141922]/92 border border-white/10 p-5 max-w-sm w-full text-center space-y-3 shadow-2xl">
                <p className="text-sm font-semibold text-white">{t.viewport.emptyTitle}</p>
                <p className="text-xs text-slate-400">{t.viewport.emptyDesc}</p>
                {pendingFiles.length > 0 && (
                  <ReopenPrompt count={pendingFiles.length} onReopen={() => void reopenPending()} />
                )}
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    onClick={() => void openFilePicker()}
                    className="px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors"
                  >
                    {t.nav.openIfc}
                  </button>
                  <button
                    onClick={handleLoadDemoModels}
                    className="px-3.5 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 text-xs font-medium transition-colors"
                  >
                    {t.viewport.demoProject}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Bottom Control Dock */}
          {!wsHide.has('dock') && (() => {
            const getAxisBounds = (axis: SectionAxis): [number, number] => {
              let minV = Infinity;
              let maxV = -Infinity;
              for (const m of models) {
                if (m.visible && !m.worldBox.isEmpty()) {
                  const aMin = m.worldBox.min[axis];
                  const aMax = m.worldBox.max[axis];
                  if (aMin < minV) minV = aMin;
                  if (aMax > maxV) maxV = aMax;
                }
              }
              if (!Number.isFinite(minV) || !Number.isFinite(maxV)) return [-10, 20];
              return [Math.floor(minV - 1), Math.ceil(maxV + 1)];
            };
            const sectionBoundsByAxis: Record<SectionAxis, [number, number]> = {
              y: getAxisBounds('y'),
              x: getAxisBounds('x'),
              z: getAxisBounds('z'),
            };
            return (
              <BottomDock
                axisAligned={axisAligned}
                rotateLock={rotateLock}
                onToggleRotateLock={() => setRotateLock((v) => !v)}
                collapsed={dockCollapsed}
                onToggleCollapse={() => setDockCollapsed((v) => !v)}
                navMode={navMode}
                onChangeNavMode={setNavMode}
                walkSpeed={walkSpeed}
                onChangeWalkSpeed={setWalkSpeed}
                activeTool={activeTool}
                onChangeTool={setActiveTool}
                measureKind={measureKind}
                onChangeMeasureKind={setMeasureKind}
                bgColor={bgColor}
                onChangeBgColor={handleChangeBgColor}
                showEdges={showEdges}
                onToggleEdges={() => setShowEdges((v) => !v)}
                edgeProgress={edgeProgress}
                xrayMode={xrayMode}
                onToggleXray={() => setXrayMode((v) => !v)}
                colorByCategory={colorByCategory}
                onToggleColorByCategory={() => setColorByCategory((v) => !v)}
                showGrid={showGrid}
                onToggleGrid={() => setShowGrid((v) => !v)}
                sectionEnabled={sectionEnabled}
                onToggleSection={() => {
                  setSectionEnabled((prev) => {
                    const next = !prev;
                    if (next && !sectionPlanes.y.enabled && !sectionPlanes.x.enabled && !sectionPlanes.z.enabled) {
                      setSectionPlanes((sp) => ({
                        ...sp,
                        y: { ...sp.y, enabled: true },
                      }));
                    }
                    return next;
                  });
                }}
                sectionPlanes={sectionPlanes}
                sectionBoundsByAxis={sectionBoundsByAxis}
                unitSystem={unitSystem}
                onToggleSectionAxis={(axis) => {
                  setSectionPlanes((prev) => {
                    const nextEnabled = !prev[axis].enabled;
                    const [minB, maxB] = sectionBoundsByAxis[axis];
                    const posInBounds =
                      prev[axis].position >= minB && prev[axis].position <= maxB
                        ? prev[axis].position
                        : Number(((minB + maxB) * 0.5).toFixed(1));
                    return {
                      ...prev,
                      [axis]: {
                        ...prev[axis],
                        enabled: nextEnabled,
                        position: posInBounds,
                      },
                    };
                  });
                }}
                onChangeSectionPosition={(axis, position) => {
                  setSectionPlanes((prev) => ({
                    ...prev,
                    [axis]: { ...prev[axis], position },
                  }));
                }}
                onToggleSectionFlip={(axis) => {
                  setSectionPlanes((prev) => ({
                    ...prev,
                    [axis]: { ...prev[axis], flip: !prev[axis].flip },
                  }));
                }}
                sectionBox={sectionBox}
                onChangeSectionBox={setSectionBox}
                onToggleSectionBox={() =>
                  setSectionBox((prev) =>
                    prev.enabled
                      ? { ...prev, enabled: false }
                      : {
                          enabled: true,
                          min: [sectionBoundsByAxis.x[0], sectionBoundsByAxis.y[0], sectionBoundsByAxis.z[0]],
                          max: [sectionBoundsByAxis.x[1], sectionBoundsByAxis.y[1], sectionBoundsByAxis.z[1]],
                        },
                  )
                }
                onResetSections={() => {
                  setSectionBox((prev) => ({ ...prev, enabled: false }));
                  setSectionPlanes({
                    y: {
                      enabled: true,
                      position: Number(((sectionBoundsByAxis.y[0] + sectionBoundsByAxis.y[1]) * 0.5).toFixed(1)),
                      flip: false,
                    },
                    x: {
                      enabled: false,
                      position: Number(((sectionBoundsByAxis.x[0] + sectionBoundsByAxis.x[1]) * 0.5).toFixed(1)),
                      flip: false,
                    },
                    z: {
                      enabled: false,
                      position: Number(((sectionBoundsByAxis.z[0] + sectionBoundsByAxis.z[1]) * 0.5).toFixed(1)),
                      flip: false,
                    },
                  });
                }}
                onCameraPreset={(preset: CameraPreset) => issueCameraCommand({ type: preset })}
              />
            );
          })()}
        </main>

        {(docOpen || docs.length > 0) && (
          <React.Suspense fallback={null}>
          <DocPanel
            hidden={!docOpen}
            docs={docs}
            activeId={activeDocId}
            width={clampDocWidth(docWidth, inspectorOpen ? sidebarWidth : 0)}
            onWidthChange={setDocWidth}
            onWidthCommit={commitDocWidth}
            onSelect={setActiveDocId}
            onCloseDoc={closeDoc}
            onHide={() => setDocOpen(false)}
            onOpenFile={() => docInputRef.current?.click()}
            onOpenAsDrawing={(id, data) => void openDocAsDrawing(id, data)}
            onPatchDoc={patchDoc}
            onNewDoc={(name, data) => addDoc(name, data, { unsaved: true, edited: true })}
            wide={docIsWide}
            wideLeft={effInspectorOpen && window.innerWidth >= 1000 ? sidebarWidth : 0}
            onToggleWide={() => setDocWide(!docIsWide)}
            notKept={docsNotKept}
            notice={docNotice ? t.docs.detected : null}
            onDismissNotice={() => setDocNotice(false)}
          />
          </React.Suspense>
        )}
      </div>

      {/* Drag & Drop Overlay */}
      {isDraggingFiles && (
        <div className="fixed inset-0 z-50 bg-[#0E1116]/90 border-2 border-dashed border-sky-400 flex items-center justify-center pointer-events-none">
          <div className="text-center space-y-2">
            <FilePlus2 className="w-10 h-10 text-sky-400 mx-auto" />
            <div className="text-lg font-semibold text-white">{t.viewport.dragDropTitle}</div>
            <div className="text-xs text-slate-400">{t.viewport.dragDropDesc}</div>
          </div>
        </div>
      )}

      {/* Animated CAD Loading Overlay */}
      {overlayState && (
        <div data-testid={cloudProgress ? 'cloud-progress' : undefined} className="fixed inset-0 z-50 bg-[#0E1116]/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#141922] border border-sky-500/25 p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-4">
              <div className="relative w-11 h-11 shrink-0 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full border-2 border-sky-500/20" />
                <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-sky-400 border-r-sky-400/60 animate-spin" />
                <div className="w-2.5 h-2.5 rounded-sm bg-sky-400 animate-pulse" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white truncate">{overlayState.title}</h3>
                  <span className="text-xs font-mono font-semibold text-sky-400 shrink-0">
                    {Math.min(100, Math.max(0, Math.round(overlayState.percent)))}%
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5 truncate">{overlayState.stage}</p>
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-cyan-400 to-sky-400 transition-all duration-200"
                style={{
                  width: `${Math.min(100, Math.max(4, overlayState.percent))}%`,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="truncate">{overlayState.detail || t.loading.wasmProcessing}</span>
              <span className="shrink-0 text-slate-500">{t.appName}</span>
            </div>
            {!cloudProgress && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={cancelLoad}
                  disabled={loadCancelling}
                  data-testid="load-cancel"
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 text-slate-200 text-xs font-medium"
                >
                  {loadCancelling ? t.loading.cancelling : t.loading.cancel}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div data-testid="reopen-bar" className="fixed top-16 left-1/2 -translate-x-1/2 z-[55] max-w-[90vw] rounded-xl bg-[#11151c]/95 border border-sky-500/40 shadow-lg px-3 py-2 flex items-center gap-3 text-xs text-slate-200">
          <span className="truncate">{t.storage.reopenText.replace('{n}', String(pendingFiles.length))}</span>
          <button
            data-testid="reopen-files"
            onClick={() => void reopenPending()}
            className="px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold whitespace-nowrap"
          >
            {t.storage.reopen}
          </button>
        </div>
      )}

      {/* Offline Indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-40 px-3 py-1.5 rounded-lg bg-amber-950 border border-amber-500/40 text-xs text-amber-200 flex items-center gap-2 shadow-xl">
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          <span>{t.offline}</span>
        </div>
      )}

      {/* Info Toast (notices that are not errors, e.g. a thinned-out point cloud) */}
      {shortcutNotice && (
        <ShortcutDialog
          mode={shortcutNotice.mode}
          entries={shortcutNotice.entries}
          onClose={() => setShortcutNotice(null)}
          onPick={() => {
            setShortcutNotice(null);
            void openFilePickerRef.current?.();
          }}
        />
      )}
      {infoMsg && (
        <div
          data-testid="info-toast"
          className="fixed top-16 right-5 z-40 max-w-md px-4 py-2.5 rounded-lg bg-slate-900 border border-sky-500/40 text-xs text-sky-100 flex items-center gap-3 shadow-xl"
        >
          <span>{infoMsg}</span>
          <button onClick={() => setInfoMsg(null)} className="text-sky-300 hover:text-white">
            ✕
          </button>
        </div>
      )}

      {removed && (
        <div role="status" data-testid="model-removed-bar" className="fixed top-16 max-sm:top-auto max-sm:bottom-6 left-1/2 -translate-x-1/2 z-40 max-sm:z-[65] max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-lg bg-slate-800 border border-white/15 text-xs text-slate-100 flex items-center gap-3 shadow-xl">
          <span>{removed.ids.size > 1 ? t.inspector.modelsRemoved.replace('{n}', String(removed.ids.size)) : t.inspector.modelRemoved}</span>
          <button data-testid="model-undo-remove" onClick={undoRemoveModels} className="font-semibold text-sky-300 hover:text-white">
            {t.issues.undoDelete}
          </button>
          <button data-testid="model-undo-close" onClick={() => setRemoved(null)} aria-label={t.modules.close} className="text-slate-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {deletedIssue && (
        <div data-testid="issue-deleted-bar" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 rounded-lg bg-slate-800 border border-white/15 text-xs text-slate-100 flex items-center gap-3 shadow-xl">
          <span>{t.issues.deleted}</span>
          <button data-testid="issue-undo-delete" onClick={undoDeleteIssue} className="font-semibold text-sky-300 hover:text-white">
            {t.issues.undoDelete}
          </button>
          <button onClick={() => setDeletedIssue(null)} className="text-slate-400 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Error Toast */}
      {(errorMsg ?? cloudError) && (
        <div className="fixed top-16 right-5 z-40 px-4 py-2.5 rounded-lg bg-red-950 border border-red-500/40 text-xs text-red-100 flex items-center gap-3 shadow-xl">
          <span>{errorMsg ?? cloudError}</span>
          <button onClick={() => { setErrorMsg(null); setCloudError(null); }} className="text-red-300 hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Help / Shortcuts Modal */}
      <CompareDrawingsDialog
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        models={models.map((m) => ({ id: m.id, fileName: m.fileName }))}
        run={(olderId, newerId, onStep) => {
          const bounds = (id: string) => {
            const m = models.find((x) => x.id === id);
            if (!m || m.worldBox.isEmpty()) return null;
            return { id, min: m.worldBox.min.toArray() as [number, number, number], max: m.worldBox.max.toArray() as [number, number, number] };
          };
          const a = bounds(olderId);
          const b = bounds(newerId);
          if (!a || !b || !planRenderRef.current) return Promise.resolve({ status: 'failed' as const });
          return compareDrawings((req) => planRenderRef.current?.(req) ?? null, a, b, onStep);
        }}
      />
      <CloudLinkDialog
        open={cloudOpen}
        onClose={() => setCloudOpen(false)}
        onOpenLink={(u) => void openCloudLinks([u])}
        baseUrl={`${window.location.origin}${window.location.pathname}`}
        hasDriveKey={!!googleApiKey}
        onCopied={setInfoMsg}
      />
      <PerfNotice onReport={() => setReportOpen(true)} loading={!!loadingState} />
      <RecorderBar />
      {perfOverlay && <PerfOverlay />}
      <BugReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        models={models}
        clashCount={clashes.length}
        settings={{ language: lang, keepModelsInBrowser: keepModelsInBrowser(), perfOverlay }}
      />
      {modulesOpen && <ModulesDialog onClose={() => setModulesOpen(false)} manager={extensions} />}
      {helpOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          {...helpBackdrop}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.nav.help}
            className="w-full max-w-lg rounded-xl bg-[#141922] border border-white/10 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-semibold text-white">
                <Keyboard className="w-4 h-4 text-sky-400" />
                <span>{t.help.title}</span>
              </div>
              <button onClick={() => setHelpOpen(false)} className="p-1 rounded text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-white/[0.06] text-xs">
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.move}</span>
                <span className="font-mono text-sky-300">W A S D / Arrows</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.elevate}</span>
                <span className="font-mono text-sky-300">E / Q</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.boost}</span>
                <span className="font-mono text-sky-300">Shift</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.lookAround}</span>
                <span className="font-mono text-sky-300">Mouse Drag / L</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.measureKey}</span>
                <span className="font-mono text-sky-300">M (Esc)</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.boxSelectKey}</span>
                <span className="font-mono text-sky-300">Shift + Drag</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.toggleWalk}</span>
                <span className="font-mono text-sky-300">V</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.middlePan}</span>
                <span className="font-mono text-sky-300">{lang === 'hu' ? 'Középső gomb / Shift + középső' : 'Middle / Shift + middle'}</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.zoomExtents}</span>
                <span className="font-mono text-sky-300">F</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.toggleToolbar}</span>
                <span className="font-mono text-sky-300">H</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.standardViews}</span>
                <span className="font-mono text-sky-300">1 · 2 · 3 · 4</span>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <span className="text-slate-300">{t.help.openModels}</span>
                <span className="font-mono text-sky-300">Ctrl / ⌘ + O</span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">{t.help.localNote}</p>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="perf-overlay-toggle"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                  data-form-type="other"
                  checked={perfOverlay}
                  onChange={(e) => {
                    setPerfOverlay(e.target.checked);
                    try {
                      localStorage.setItem('kubiro_perf_overlay', e.target.checked ? '1' : '0');
                    } catch {
                      /* private mode: the setting just does not persist */
                    }
                  }}
                />
                {t.perf.overlay}
              </label>
              <button
                data-testid="open-report"
                onClick={() => {
                  setHelpOpen(false);
                  setReportOpen(true);
                }}
                className="px-2 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100"
              >
                {t.perf.report}
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-1.5 text-[11px] text-slate-400 leading-relaxed">
              <div className="text-xs font-semibold text-slate-200">{t.help.aboutTitle}</div>
              <p>{t.help.aboutText}</p>
              <p className="font-mono text-[10px] text-slate-500">{buildLabel}</p>
              <p>{t.help.trademark}</p>
              <a
                href="https://github.com/niricaco/Kubiro"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-sky-400 hover:underline"
              >
                {t.help.sourceCode} ↗
              </a>
              <a
                href={GITHUB_SPONSORS_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="sponsors-link"
                className="ml-3 inline-block text-sky-400 hover:underline"
              >
                {t.help.sponsors} ↗
              </a>
              {supportUrl && supportUrl !== GITHUB_SPONSORS_URL && (
                <a
                  href={supportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="support-link"
                  className="ml-3 inline-block text-sky-400 hover:underline"
                >
                  {supportUrl === DEFAULT_SUPPORT_URL ? t.help.kofi : t.help.support} ↗
                </a>
              )}
              <div className="pt-2 text-xs font-semibold text-slate-200">{t.help.thirdPartyTitle}</div>
              <p>
                LibreDWG (GPL-3.0-or-later) — .dwg / .dxf import ·{' '}
                <a
                  href="https://github.com/LibreDWG/libredwg"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  {t.help.sourceCode} ↗
                </a>{' '}
                ·{' '}
                <a
                  href="https://github.com/niricaco/Kubiro/blob/main/LICENSES/GPL-3.0.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  GPL-3.0 ↗
                </a>
              </p>
              <p>
                PDF.js (Apache-2.0) — .pdf import ·{' '}
                <a
                  href="https://github.com/mozilla/pdf.js"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  {t.help.sourceCode} ↗
                </a>
              </p>
              <p>
                Open CASCADE / occt-import-js (LGPL-2.1) — .step / .iges / .brep import ·{' '}
                <a
                  href="https://github.com/kovacsv/occt-import-js"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  {t.help.sourceCode} ↗
                </a>
              </p>
              <p>
                OpenSKP (MIT) — .skp import ·{' '}
                <a
                  href="https://github.com/iamahsanmehmood/openskp"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  {t.help.sourceCode} ↗
                </a>
              </p>
              <p>
                rvt-rs (Apache-2.0) — .rvt import (beta) ·{' '}
                <a
                  href="https://github.com/DrunkOnJava/rvt-rs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-400 hover:underline"
                >
                  {t.help.sourceCode} ↗
                </a>
              </p>
              <p>{t.help.thirdPartyNote}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
