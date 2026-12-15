import type { InspectorTab, NavMode, SectionPlanesState } from '../types/bim';

// The tab's working state (camera, section planes, hidden layers, ...) is kept in sessionStorage:
// it survives a reload / Ctrl+F5, belongs to this tab only and disappears when the tab is closed.
export const WORKSPACE_STATE_KEY = 'kubiro_workspace_state_s';

export interface WorkspaceState {
  version: 1;
  camera: { position: [number, number, number]; target: [number, number, number] } | null;
  navMode: NavMode;
  walkSpeed: number;
  sectionEnabled: boolean;
  sectionPlanes: SectionPlanesState | null;
  hiddenTypes: string[];
  hiddenStoreys: string[];
  hiddenModels: string[]; // by file name
  xrayMode: boolean;
  colorByCategory: boolean;
  colorOverrideAll: boolean;
  categoryColors: Record<string, string>;
  showGrid: boolean;
  activeTab: InspectorTab;
  inspectorOpen: boolean;
  dockCollapsed: boolean;
  selection: { fileName: string; expressID: number } | null;
  /** Order of the file cards in the Files panel (entry keys: file name, or pdf:<base>). */
  fileOrder?: string[];
}

const TABS: InspectorTab[] = ['models', 'layers', 'clash', 'measure', 'views'];
const isVec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function planes(raw: unknown): SectionPlanesState | null {
  const r = raw as Record<string, { enabled?: unknown; position?: unknown; flip?: unknown }> | null;
  if (!r || typeof r !== 'object') return null;
  const out = {} as SectionPlanesState;
  for (const a of ['x', 'y', 'z'] as const) {
    const p = r[a];
    if (!p || typeof p.position !== 'number' || !Number.isFinite(p.position)) return null;
    out[a] = { enabled: p.enabled === true, position: p.position, flip: p.flip === true };
  }
  return out;
}

/** Validates stored JSON; anything malformed yields null (the app then starts fresh). */
export function parseWorkspaceState(text: string | null): WorkspaceState | null {
  if (!text) return null;
  try {
    const r = JSON.parse(text) as Partial<WorkspaceState> & Record<string, unknown>;
    if (!r || r.version !== 1) return null;
    const cam = r.camera as { position?: unknown; target?: unknown } | null | undefined;
    const colors: Record<string, string> = {};
    if (r.categoryColors && typeof r.categoryColors === 'object') {
      for (const [k, v] of Object.entries(r.categoryColors)) if (typeof v === 'string') colors[k] = v;
    }
    const sel = r.selection as { fileName?: unknown; expressID?: unknown } | null | undefined;
    return {
      version: 1,
      camera: cam && isVec3(cam.position) && isVec3(cam.target) ? { position: cam.position, target: cam.target } : null,
      navMode: r.navMode === 'walk' ? 'walk' : 'orbit',
      walkSpeed: typeof r.walkSpeed === 'number' && r.walkSpeed > 0 ? r.walkSpeed : 6,
      sectionEnabled: r.sectionEnabled === true,
      sectionPlanes: planes(r.sectionPlanes),
      hiddenTypes: strings(r.hiddenTypes),
      hiddenStoreys: strings(r.hiddenStoreys),
      hiddenModels: strings(r.hiddenModels),
      xrayMode: r.xrayMode === true,
      colorByCategory: r.colorByCategory !== false,
      colorOverrideAll: r.colorOverrideAll === true,
      categoryColors: colors,
      showGrid: r.showGrid !== false,
      activeTab: TABS.includes(r.activeTab as InspectorTab) ? (r.activeTab as InspectorTab) : 'models',
      inspectorOpen: r.inspectorOpen !== false,
      dockCollapsed: r.dockCollapsed === true,
      selection:
        sel && typeof sel.fileName === 'string' && typeof sel.expressID === 'number'
          ? { fileName: sel.fileName, expressID: sel.expressID }
          : null,
      fileOrder: strings(r.fileOrder),
    };
  } catch {
    return null;
  }
}

export function readWorkspaceState(storage: Pick<Storage, 'getItem'> | undefined = globalThis.sessionStorage): WorkspaceState | null {
  try {
    return parseWorkspaceState(storage?.getItem(WORKSPACE_STATE_KEY) ?? null);
  } catch {
    return null;
  }
}

export function writeWorkspaceState(state: WorkspaceState, storage: Pick<Storage, 'setItem'> | undefined = globalThis.sessionStorage): void {
  try {
    storage?.setItem(WORKSPACE_STATE_KEY, JSON.stringify(state));
  } catch {
    // storage restrictions: state is simply not remembered
  }
}
