import { GLOBAL_VIEWPOINTS, VIEWPOINT_STORE, withWorkspaceDb } from './modelStorage';
import { ensureSession } from './session';
import type { SavedViewpoint, SectionPlanesState } from '../types/bim';

const range = (sid: string) => IDBKeyRange.bound([sid, ''], [sid, '\uffff']);

async function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore, sid: string) => IDBRequest<T> | void
): Promise<T | undefined> {
  await ensureSession();
  const sid = GLOBAL_VIEWPOINTS;
  return withWorkspaceDb(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const t = db.transaction(VIEWPOINT_STORE, mode);
        const req = run(t.objectStore(VIEWPOINT_STORE), sid);
        t.oncomplete = () => resolve(req ? (req.result as T) : undefined);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error); // storage full: an abort without an error event
      }),
  );
}

/** Viewpoints are shared by all tabs and survive closed sessions. */
export async function loadViewpoints(): Promise<SavedViewpoint[]> {
  try {
    const all = (await tx<Array<SavedViewpoint & { sessionId?: string }>>('readonly', (s, sid) => s.getAll(range(sid)))) ?? [];
    return all
      .map(({ sessionId: _sid, ...vp }) => vp as SavedViewpoint)
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

export async function putViewpoints(items: SavedViewpoint[]): Promise<void> {
  try {
    await tx('readwrite', (s, sid) => {
      for (const v of items) s.put({ ...v, sessionId: sid });
    });
  } catch {
    // storage unavailable: viewpoints stay in memory only
  }
}

export async function deleteViewpoint(id: string): Promise<void> {
  try {
    await tx('readwrite', (s, sid) => {
      s.delete([sid, id]);
    });
  } catch {
    // ignore
  }
}

const AXES = ['x', 'y', 'z'] as const;

function normaliseSection(raw: unknown): SavedViewpoint['section'] | null {
  const sec = raw as { enabled?: unknown; planes?: Record<string, { enabled?: unknown; position?: unknown; flip?: unknown }> } | null;
  if (!sec || typeof sec !== 'object' || typeof sec.enabled !== 'boolean' || !sec.planes) return null;
  const planes = {} as SectionPlanesState;
  for (const axis of AXES) {
    const p = sec.planes[axis];
    if (!p || typeof p.position !== 'number' || !Number.isFinite(p.position)) return null;
    planes[axis] = { enabled: p.enabled === true, position: p.position, flip: p.flip === true };
  }
  return { enabled: sec.enabled, planes };
}

/** Validate and normalise an imported viewpoints JSON file; invalid entries are skipped. */
export function parseViewpointsJson(text: string): SavedViewpoint[] {
  const data = JSON.parse(text) as { app?: string; viewpoints?: unknown };
  const list = Array.isArray(data.viewpoints) ? data.viewpoints : [];
  const out: SavedViewpoint[] = [];
  const isVec3 = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
  for (const raw of list as Partial<SavedViewpoint>[]) {
    if (!raw || typeof raw.name !== 'string' || !raw.camera) continue;
    if (!isVec3(raw.camera.position) || !isVec3(raw.camera.target)) continue;
    const section = normaliseSection(raw.section);
    if (!section) continue;
    out.push({
      id: `vp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: raw.name.slice(0, 80),
      createdAt: Date.now() + out.length,
      camera: { position: raw.camera.position, target: raw.camera.target },
      section,
      hiddenTypes: strings(raw.hiddenTypes),
      hiddenStoreys: strings(raw.hiddenStoreys),
      hiddenModels: strings(raw.hiddenModels),
      modelFiles: Array.isArray(raw.modelFiles) ? strings(raw.modelFiles) : undefined,
    });
  }
  return out;
}
