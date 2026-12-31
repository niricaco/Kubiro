import { migrateLegacyDb } from './legacyMigration';
import {
  adoptSession,
  ensureSession,
  getDuplicatedFrom,
  isFreshTab,
  liveSessionIds,
  pickOrphans,
  type SessionRecord,
} from './session';
import { WORKSPACE_STATE_KEY } from './workspaceState';
import { cloudExpired, takeCloudOrigin, CLOUD_TTL_MS } from './cloudOrigin';
import { fileHandleOf, keepModelsInBrowser, type DiskHandle } from './fileHandles';

/** Marks stored files that belong to the document panel (text PDFs), not to the 3D workspace. */
export const DOC_FILE_PREFIX = 'doc::';

export type WorkspaceMode = 'demo' | 'custom' | 'empty';

export interface SavedWorkspaceModel {
  id: string;
  fileName: string;
  buffer: Uint8Array;
  addedAt: number;
  /** Set when the file came from a cloud link: when it was downloaded. Such models expire after 7 days. */
  cloudAt?: number;
  /** Local file referenced by handle: the record holds no bytes (File System Access API). */
  handle?: DiskHandle;
  /** PDF changed here: the bytes are kept, because the file on the disk does not have the changes. */
  edited?: boolean;
  /** Changes that are in no file yet (documents of the side panel). */
  unsaved?: boolean;
  /** Id of the stored record this one is made from: a file from a cloud link keeps its download time. */
  madeFrom?: string;
}

// The workspace mode is per tab (sessionStorage). Until the pre-session data is claimed, the old
// shared localStorage value is used as a fallback so the first tab after the update restores its models.
const MODE_SESSION_KEY = 'kubiro_workspace_mode_s';
const MODE_LEGACY_KEY = 'kubiro_workspace_mode';
const DB_NAME = 'kubiro_workspace_db';
const DB_VERSION = 4;
// v2 stores: shared by all tabs, kept only so old data can be moved into the first tab's session
const LEGACY_MODELS = 'user_models';
export const LEGACY_VIEWPOINTS = 'viewpoints';
// v3 stores: keyed by [sessionId, id]
export const MODEL_STORE = 'models_s';
export const VIEWPOINT_STORE = 'viewpoints_s';
export const SESSION_STORE = 'sessions';
/** Downloaded cloud files, shared by all tabs, keyed by provider + file id. */
export const CLOUD_STORE = 'cloud_cache';
export const VIEWPOINT_STORE_NAME = VIEWPOINT_STORE;
/** Saved viewpoints are shared by all tabs and never removed with a session. */
export const GLOBAL_VIEWPOINTS = 'global';

const HEARTBEAT_MS = 20_000;
const CLEANUP_MS = 2 * 60_000;

function parseMode(val: string | null): WorkspaceMode | null {
  return val === 'custom' || val === 'empty' || val === 'demo' ? val : null;
}

export function getWorkspaceMode(): WorkspaceMode {
  try {
    const own = parseMode(sessionStorage.getItem(MODE_SESSION_KEY));
    if (own) return own;
    const legacy = parseMode(localStorage.getItem(MODE_LEGACY_KEY));
    if (legacy) return legacy;
  } catch {
    // ignore storage errors
  }
  return 'demo';
}

export function setWorkspaceMode(mode: WorkspaceMode): void {
  try {
    sessionStorage.setItem(MODE_SESSION_KEY, mode);
  } catch {
    // ignore storage errors
  }
  flushSessionMeta();
}

const sessionRange = (sid: string) => IDBKeyRange.bound([sid, ''], [sid, '\uffff']);

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function reqResult<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

let initPromise: Promise<void> | null = null;
let initTried = false;

/** Opens the DB for the current tab's session; first call per page also migrates old data and cleans up. */
export function openWorkspaceDb(): Promise<IDBDatabase> {
  return openWorkspaceDbRaw().then(async (db) => {
    const init = (initPromise ??= initSessionData(db));
    try {
      await init;
      return db;
    } catch (e) {
      if (initPromise === init) initPromise = null; // a passing fault (storage full, busy) must not last until the page is reloaded
      db.close();
      throw e;
    }
  });
}

/** Runs `fn` on the workspace database and closes the connection however it ends: one left open blocks upgrades and deletion. */
export async function withWorkspaceDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openWorkspaceDb();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

async function initSessionData(db: IDBDatabase): Promise<void> {
  // what another session left is taken over only while the page starts: a later try finds a tab that is already in use
  const starting = !initTried;
  initTried = true;
  const sid = await ensureSession();
  // One-time copy of data saved under the old app name (BIMScope) into the legacy stores
  await migrateLegacyDb(db);
  await claimLegacyData(db, sid);
  if (starting) await copySession(db, getDuplicatedFrom(), sid);
  await mergeViewpointsToGlobal(db);
  await cleanupOrphans(db, sid);
  await purgeExpiredCloud(db);
  if (starting && isFreshTab()) await adoptLastClosedSession(db, sid);
  sessionReady = true;
  await touchSession(db, await ensureSession());
  window.setInterval(() => flushSessionMeta(), HEARTBEAT_MS);
  window.setInterval(
    () =>
      void withDb(async (d) => {
        await cleanupOrphans(d, await ensureSession());
        await purgeExpiredCloud(d);
      }),
    CLEANUP_MS,
  );
}

let sessionReady = false;

/** Writes the tab's last-seen time plus its mode/state copies into the session record (best effort). */
export function flushSessionMeta(): void {
  if (!sessionReady) return;
  void withDb(async (d) => touchSession(d, await ensureSession()));
}

/** Call before the first render: opens the DB, migrates, cleans up and lets a new tab take over a closed session. */
export async function prepareSession(): Promise<void> {
  try {
    (await openWorkspaceDb()).close();
  } catch {
    // storage unavailable: the app runs without persistence
  }
}

async function countByPrefix(db: IDBDatabase): Promise<Map<string, { models: number; bytes: number }>> {
  const out = new Map<string, { models: number; bytes: number }>();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MODEL_STORE, 'readonly');
    const req = tx.objectStore(MODEL_STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      const v = c.value as { sessionId: string; buffer?: { byteLength?: number } };
      const e = out.get(v.sessionId) ?? { models: 0, bytes: 0 };
      e.models += 1;
      e.bytes += v.buffer?.byteLength ?? 0;
      out.set(v.sessionId, e);
      c.continue();
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return out;
}

/** A new tab takes over the most recently used closed session that still holds models. */
async function adoptLastClosedSession(db: IDBDatabase, sid: string): Promise<void> {
  try {
    const live = await liveSessionIds();
    if (!live) return; // without Web Locks a closed tab cannot be told from an open one
    const sessions = (await reqResult(db.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).getAll())) as SessionRecord[];
    const counts = await countByPrefix(db);
    const candidates = sessions
      .filter((r) => r.sessionId !== sid && !live.has(r.sessionId) && (counts.get(r.sessionId)?.models ?? 0) > 0)
      .sort((a, b) => b.lastSeen - a.lastSeen);
    for (const c of candidates) {
      if (!(await adoptSession(c.sessionId))) continue; // another new tab was faster
      try {
        if (c.mode) sessionStorage.setItem(MODE_SESSION_KEY, c.mode);
        else sessionStorage.setItem(MODE_SESSION_KEY, 'custom');
        if (c.state) sessionStorage.setItem(WORKSPACE_STATE_KEY, c.state);
      } catch {
        // ignore
      }
      return;
    }
  } catch {
    // best effort: the tab simply starts empty
  }
}

/** Viewpoints saved by version 1.8.0 per session are folded into the shared set. */
async function mergeViewpointsToGlobal(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction(VIEWPOINT_STORE, 'readwrite');
    const store = tx.objectStore(VIEWPOINT_STORE);
    const rows = (await reqResult(store.getAll())) as Array<{ sessionId: string; id: string }>;
    for (const r of rows) {
      if (r.sessionId === GLOBAL_VIEWPOINTS) continue;
      store.delete([r.sessionId, r.id]);
      store.put({ ...r, sessionId: GLOBAL_VIEWPOINTS });
    }
    await done(tx);
  } catch {
    // retried on next start
  }
}

async function withDb(fn: (db: IDBDatabase) => Promise<unknown>): Promise<void> {
  try {
    const db = await openWorkspaceDbRaw();
    try {
      await fn(db);
    } finally {
      db.close();
    }
  } catch {
    // maintenance is best effort
  }
}

/** A duplicated tab starts with a copy of the models of the tab it was duplicated from. */
async function copySession(db: IDBDatabase, from: string, to: string): Promise<void> {
  if (!from || from === to) return;
  try {
    const tx = db.transaction(MODEL_STORE, 'readwrite');
    const store = tx.objectStore(MODEL_STORE);
    const rows = (await reqResult(store.getAll(sessionRange(from)))) as Array<{ sessionId: string }>;
    for (const r of rows) store.put({ ...r, sessionId: to });
    await done(tx);
  } catch {
    // the duplicate simply starts empty
  }
}

/** Data written before sessions existed moves, once, into the session of the first tab that opens. */
async function claimLegacyData(db: IDBDatabase, sid: string): Promise<void> {
  try {
    const tx = db.transaction([LEGACY_MODELS, LEGACY_VIEWPOINTS, MODEL_STORE, VIEWPOINT_STORE], 'readwrite');
    const [models, vps] = await Promise.all([
      reqResult(tx.objectStore(LEGACY_MODELS).getAll()),
      reqResult(tx.objectStore(LEGACY_VIEWPOINTS).getAll()),
    ]);
    for (const m of models) tx.objectStore(MODEL_STORE).put({ ...m, sessionId: sid });
    for (const v of vps) tx.objectStore(VIEWPOINT_STORE).put({ ...v, sessionId: GLOBAL_VIEWPOINTS });
    tx.objectStore(LEGACY_MODELS).clear();
    tx.objectStore(LEGACY_VIEWPOINTS).clear();
    await done(tx);
    if (models.length > 0 || vps.length > 0) {
      // this tab inherits the old workspace mode too
      const legacyMode = parseMode(localStorage.getItem(MODE_LEGACY_KEY));
      if (legacyMode && !sessionStorage.getItem(MODE_SESSION_KEY)) setWorkspaceMode(legacyMode);
    }
    localStorage.removeItem(MODE_LEGACY_KEY);
  } catch {
    // retried on next start
  }
}

async function touchSession(db: IDBDatabase, sid: string): Promise<void> {
  const tx = db.transaction(SESSION_STORE, 'readwrite');
  let mode: string | null = null;
  let state: string | null = null;
  try {
    mode = sessionStorage.getItem(MODE_SESSION_KEY);
    state = sessionStorage.getItem(WORKSPACE_STATE_KEY);
  } catch {
    // ignore
  }
  tx.objectStore(SESSION_STORE).put({ sessionId: sid, lastSeen: Date.now(), mode, state } satisfies SessionRecord);
  await done(tx);
}

export async function deleteSessions(db: IDBDatabase, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const tx = db.transaction([MODEL_STORE, SESSION_STORE], 'readwrite');
  for (const id of ids) {
    tx.objectStore(MODEL_STORE).delete(sessionRange(id));
    tx.objectStore(SESSION_STORE).delete(id);
  }
  await done(tx);
}

/** Removes the stored data of sessions whose tab is gone. Returns how many sessions were removed. */
async function cleanupOrphans(db: IDBDatabase, sid: string, graceMs?: number): Promise<number> {
  const sessions = await reqResult(db.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).getAll());
  const live = await liveSessionIds();
  const orphans = pickOrphans(sessions as SessionRecord[], live, Date.now(), sid, graceMs);
  await deleteSessions(db, orphans);
  return orphans.length;
}

function openWorkspaceDbRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    // a browser that never answers (seen in Firefox) must not leave the loading screen up for ever: the cache is optional
    let gaveUp = false;
    const giveUp = (e: Error) => {
      gaveUp = true;
      reject(e);
    };
    const stuck = window.setTimeout(() => giveUp(new Error('IndexedDB did not answer')), OPEN_TIMEOUT_MS);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY_MODELS)) db.createObjectStore(LEGACY_MODELS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(LEGACY_VIEWPOINTS)) db.createObjectStore(LEGACY_VIEWPOINTS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(MODEL_STORE)) db.createObjectStore(MODEL_STORE, { keyPath: ['sessionId', 'id'] });
      if (!db.objectStoreNames.contains(VIEWPOINT_STORE)) db.createObjectStore(VIEWPOINT_STORE, { keyPath: ['sessionId', 'id'] });
      if (!db.objectStoreNames.contains(SESSION_STORE)) db.createObjectStore(SESSION_STORE, { keyPath: 'sessionId' });
      if (!db.objectStoreNames.contains(CLOUD_STORE)) db.createObjectStore(CLOUD_STORE, { keyPath: 'key' });
    };
    req.onblocked = () => giveUp(new Error('IndexedDB upgrade blocked by another open tab'));
    req.onsuccess = () => {
      window.clearTimeout(stuck);
      const db = req.result;
      if (gaveUp) {
        db.close(); // the answer came too late: nobody uses this connection
        return;
      }
      // Let a newer app version (other tab / updated PWA) upgrade the database.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      window.clearTimeout(stuck);
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });
}

const OPEN_TIMEOUT_MS = 8000;

/** Where a stored file came from. `heldCloudAt`: the download time while unsaved changes keep the file from expiring. */
interface StoredCloudInfo {
  cloudAt?: number;
  heldCloudAt?: number;
  cloudRef?: string;
}

export async function saveWorkspaceModels(
  entries: SavedWorkspaceModel[],
  replaceExisting: boolean
): Promise<boolean> {
  if (entries.length === 0 && !replaceExisting) return true;
  await puttingBack;
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      const finished = done(tx);
      finished.catch(() => undefined); // awaited below, unless something fails before
      const store = tx.objectStore(MODEL_STORE);
      if (replaceExisting) store.delete(sessionRange(sid));
      for (const entry of entries) {
        // the mark is used once: a local file opened later under the same name stays local
        const origin = entry.cloudAt === undefined ? takeCloudOrigin(entry.fileName) : undefined;
        // changed bytes exist nowhere else: they neither expire nor point to the downloaded file
        // (until they are saved to a file: from then on the download time counts again)
        const stored = reqResult(store.get([sid, entry.madeFrom ?? entry.id]));
        // (a transaction that is given up may never answer the request)
        const before = (await Promise.race([stored, finished.then(() => undefined)])) as StoredCloudInfo | undefined;
        const downloadedAt = entry.cloudAt ?? origin?.at ?? before?.cloudAt ?? before?.heldCloudAt;
        const hold = !!entry.edited && !!entry.unsaved;
        const cloudAt = hold ? undefined : downloadedAt;
        // a file held by the cloud cache is stored once: the tab keeps only a reference to it
        const cloudRef = entry.edited ? undefined : (origin?.cacheKey ?? before?.cloudRef);
        const isDoc = entry.fileName.startsWith(DOC_FILE_PREFIX);
        // a local file is referenced by its disk handle (no bytes); without a handle it is not cached unless the user opted in
        const keep = keepModelsInBrowser() || !!entry.edited;
        const handle = !cloudAt && !isDoc && !keep ? (entry.handle ?? fileHandleOf(entry.fileName)) : undefined;
        if (!cloudAt && !isDoc && !keep && !handle) continue;
        store.put({
          sessionId: sid,
          id: entry.id,
          fileName: entry.fileName,
          buffer: cloudRef || handle ? new Uint8Array(0) : entry.buffer,
          addedAt: entry.addedAt,
          ...(cloudAt ? { cloudAt } : {}),
          ...(hold && downloadedAt ? { heldCloudAt: downloadedAt } : {}),
          ...(cloudRef ? { cloudRef } : {}),
          ...(handle ? { handle } : {}),
          ...(entry.edited ? { edited: true } : {}),
          ...(entry.unsaved ? { unsaved: true } : {}),
        });
      }
      await finished;
    });
    notifyStorageChanged();
    return true;
  } catch {
    // Ignore quota / private-browsing IndexedDB restrictions gracefully
    return false;
  }
}

export async function loadSavedWorkspaceModels(): Promise<SavedWorkspaceModel[]> {
  try {
    const sid = await ensureSession();
    const raw = await withWorkspaceDb(async (db) => {
      return (await reqResult(
        db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).getAll(sessionRange(sid))
      )) as Array<{ id: string; fileName: string; buffer: Uint8Array | ArrayBuffer; addedAt: number; cloudAt?: number; cloudRef?: string; handle?: DiskHandle; edited?: boolean; unsaved?: boolean }>;
    });
    pendingHandles = [];
    // records that are not restored now; a pending one keeps its record (it comes back on "Reopen" or the next visit)
    const skip = new Set<string>();
    for (const m of raw) {
      if (!m.handle) continue;
      let st: string | undefined = 'prompt';
      try {
        st = await m.handle.queryPermission?.({ mode: 'read' });
      } catch {
        st = 'prompt';
      }
      if (st === 'granted') {
        try {
          m.buffer = new Uint8Array(await (await m.handle.getFile()).arrayBuffer());
        } catch {
          // the file was moved or deleted: nothing to restore
          skip.add(m.id);
          void removeSavedWorkspaceModel(m.id);
        }
      } else {
        pendingHandles.push({ id: m.id, fileName: m.fileName, handle: m.handle, addedAt: m.addedAt || 0 });
        // not restored now, but the record must stay: marking it like an expired cloud file (cloudAt 0) deleted it below
        skip.add(m.id);
      }
    }
    for (const m of raw) {
      if (!m.cloudRef || cloudExpired(m.cloudAt)) continue;
      const rec = await getCloudCached(m.cloudRef);
      if (rec) m.buffer = rec.buffer;
      else {
        // the cache entry is gone (expired or deleted): the model cannot be restored
        skip.add(m.id);
        void removeSavedWorkspaceModel(m.id);
      }
    }
    const expired = raw.filter((m) => !skip.has(m.id) && cloudExpired(m.cloudAt));
    for (const m of expired) void removeSavedWorkspaceModel(m.id);
    return raw
      .filter((m) => !skip.has(m.id) && !cloudExpired(m.cloudAt))
      .map((item) => ({
        id: item.id,
        fileName: item.fileName,
        buffer: item.buffer instanceof Uint8Array ? item.buffer : new Uint8Array(item.buffer),
        addedAt: item.addedAt || 0,
        ...(item.cloudAt ? { cloudAt: item.cloudAt } : {}),
        ...(item.edited ? { edited: true } : {}),
        ...(item.unsaved ? { unsaved: true } : {}),
      }))
      .sort((a, b) => a.addedAt - b.addedAt);
  } catch {
    return [];
  }
}

export async function removeSavedWorkspaceModel(id: string): Promise<void> {
  await puttingBack;
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      tx.objectStore(MODEL_STORE).delete([sid, id]);
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

/** A stored record as it is in the database (its fields are not looked at, only put back). */
export type TakenRecord = { id: string; fileName: string };

/**
 * Removes saved models of this session and returns their records, so that an undo can put them back: the ones with these
 * ids, or all of them (documents of the side panel stay). Nothing of them is left in the browser's storage meanwhile.
 */
export async function takeSavedWorkspaceModels(ids: string[] | 'all'): Promise<TakenRecord[]> {
  const taken: TakenRecord[] = [];
  await puttingBack;
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      const req = tx.objectStore(MODEL_STORE).openCursor(sessionRange(sid));
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        const v = cur.value as TakenRecord;
        if (ids === 'all' ? !String(v.fileName ?? '').startsWith(DOC_FILE_PREFIX) : ids.includes(v.id)) {
          taken.push(v);
          cur.delete();
        }
        cur.continue();
      };
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
  return taken;
}

/** The put-back of the last undo while it is under way: whatever changes the saved models next waits for it. */
let puttingBack: Promise<unknown> = Promise.resolve();

/**
 * Puts records back that `takeSavedWorkspaceModels` returned (or is still collecting). False when they could not be saved
 * (storage full or not available): the model is open, but will not be there after a reload.
 */
export function putBackSavedWorkspaceModels(taken: Promise<TakenRecord[]>): Promise<boolean> {
  const before = puttingBack;
  const run = (async () => {
    await before;
    const records = await taken;
    if (records.length === 0) return true;
    try {
      await withWorkspaceDb(async (db) => {
        const tx = db.transaction(MODEL_STORE, 'readwrite');
        for (const r of records) tx.objectStore(MODEL_STORE).put(r);
        await done(tx);
      });
      notifyStorageChanged();
      return true;
    } catch {
      return false;
    }
  })();
  puttingBack = run.catch(() => undefined);
  return run;
}

/** Removes this session's saved models except the given ids (documents of the side panel stay too). */
export async function clearSavedWorkspaceModelsExcept(keepIds: string[]): Promise<void> {
  await puttingBack;
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const keep = new Set(keepIds);
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      const req = tx.objectStore(MODEL_STORE).openCursor(sessionRange(sid));
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        const v = cur.value as { id?: string; fileName?: string };
        if (!keep.has(String(v.id)) && !String(v.fileName ?? '').startsWith(DOC_FILE_PREFIX)) cur.delete();
        cur.continue();
      };
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

export async function clearSavedWorkspaceModels(): Promise<void> {
  await puttingBack;
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction(MODEL_STORE, 'readwrite');
      // documents of the side panel are not models: they stay
      const req = tx.objectStore(MODEL_STORE).openCursor(sessionRange(sid));
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        if (!String((cur.value as { fileName?: string }).fileName ?? '').startsWith(DOC_FILE_PREFIX)) cur.delete();
        cur.continue();
      };
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

export interface ClosedSessionInfo {
  sessionId: string;
  lastSeen: number;
  models: number;
  bytes: number;
}

export interface StorageInfo {
  /** Browser-wide usage / quota for this origin (null if the browser cannot tell). */
  usage: number | null;
  quota: number | null;
  /** Size of the app's offline cache (program files, WASM engines); not deleted by "clear stored data". */
  appCacheBytes: number | null;
  /** Size of all saved models in the database, every tab and closed sessions included. */
  dataBytes: number;
  /** Bytes of models saved by this tab, and how many models. */
  ownBytes: number;
  ownModels: number;
  /** Number of other tabs that are open right now. */
  otherLive: number;
  /** Sessions whose tab is gone; kept until the cleanup after 30 days or until deleted by hand. */
  closed: ClosedSessionInfo[];
  /** Number of saved viewpoints (shared by all tabs). */
  viewpoints: number;
}

/** Size of the Cache Storage entries the app keeps for offline use. Null when the browser has no Cache API. */
async function measureAppCache(): Promise<number | null> {
  try {
    if (typeof caches === 'undefined') return null;
    let total = 0;
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const res = await cache.match(req);
        if (!res) continue;
        const len = Number(res.headers.get('content-length'));
        total += Number.isFinite(len) && len > 0 ? len : (await res.blob()).size;
      }
    }
    return total;
  } catch {
    return null;
  }
}

export async function getStorageInfo(): Promise<StorageInfo> {
  const info: StorageInfo = {
    usage: null,
    quota: null,
    appCacheBytes: await measureAppCache(),
    dataBytes: 0,
    ownBytes: 0,
    ownModels: 0,
    otherLive: 0,
    closed: [],
    viewpoints: 0,
  };
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) {
      info.usage = est.usage ?? null;
      info.quota = est.quota ?? null;
    }
  } catch {
    // ignore
  }
  try {
    const sid = await ensureSession();
    const { sessions, counts } = await withWorkspaceDb(async (db) => {
      const sessions = (await reqResult(
        db.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).getAll()
      )) as SessionRecord[];
      const counts = await countByPrefix(db);
      for (const v of counts.values()) info.dataBytes += v.bytes;
      info.dataBytes += (await listCloudCacheBytes(db));
      info.viewpoints = await reqResult(db.transaction(VIEWPOINT_STORE, 'readonly').objectStore(VIEWPOINT_STORE).count());
      return { sessions, counts };
    });
    const own = counts.get(sid);
    info.ownModels = own?.models ?? 0;
    info.ownBytes = own?.bytes ?? 0;
    const orphanIds = new Set(pickOrphans(sessions, await liveSessionIds(), Date.now(), sid, 0));
    info.otherLive = sessions.filter((s) => s.sessionId !== sid && !orphanIds.has(s.sessionId)).length;
    info.closed = sessions
      .filter((s) => orphanIds.has(s.sessionId))
      .map((s) => ({ sessionId: s.sessionId, lastSeen: s.lastSeen, models: counts.get(s.sessionId)?.models ?? 0, bytes: counts.get(s.sessionId)?.bytes ?? 0 }))
      .sort((a, b) => b.lastSeen - a.lastSeen);
  } catch {
    // ignore
  }
  return info;
}

/** Deletes one closed session's saved models. */
export async function deleteClosedSession(id: string): Promise<void> {
  try {
    await withWorkspaceDb(async (db) => {
      await deleteSessions(db, [id]);
    });
  } catch {
    // ignore
  }
}

/** Makes this tab continue a closed session: its mode/state are taken over and the page reloads. */
export async function restoreClosedSession(id: string): Promise<void> {
  const rec = await withWorkspaceDb(async (db) => {
    return (await reqResult(db.transaction(SESSION_STORE, 'readonly').objectStore(SESSION_STORE).get(id))) as SessionRecord | undefined;
  });
  try {
    sessionStorage.setItem('kubiro_session_id', id);
    sessionStorage.setItem(MODE_SESSION_KEY, rec?.mode || 'custom');
    if (rec?.state) sessionStorage.setItem(WORKSPACE_STATE_KEY, rec.state);
    else sessionStorage.removeItem(WORKSPACE_STATE_KEY);
  } catch {
    return;
  }
  window.location.reload();
}

/** Deletes this tab's saved models, all saved viewpoints and every closed session. Other open tabs keep their models. */
export async function clearStoredData(): Promise<void> {
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      await cleanupOrphans(db, sid, 0);
      const tx = db.transaction([MODEL_STORE, VIEWPOINT_STORE, CLOUD_STORE], 'readwrite');
      tx.objectStore(CLOUD_STORE).clear();
      tx.objectStore(MODEL_STORE).delete(sessionRange(sid));
      tx.objectStore(VIEWPOINT_STORE).delete(sessionRange(GLOBAL_VIEWPOINTS));
      await done(tx);
    });
    setWorkspaceMode('empty');
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

/** The storage panel listens to this to refresh its figures after anything was stored or removed. */
export const STORAGE_CHANGED_EVENT = 'kubiro-storage-changed';
export function notifyStorageChanged(): void {
  try {
    window.dispatchEvent(new Event(STORAGE_CHANGED_EVENT));
  } catch {
    // ignore
  }
}

// ---- downloaded cloud files ----

export interface CloudCacheRecord {
  key: string;
  fileName: string;
  /** Provider version marker (Drive: md5Checksum, else modifiedTime + size). */
  version: string;
  buffer: Uint8Array;
  cachedAt: number;
  size: number;
}

export async function getCloudCached(key: string): Promise<CloudCacheRecord | null> {
  try {
    const rec = await withWorkspaceDb(async (db) => {
      return (await reqResult(db.transaction(CLOUD_STORE, 'readonly').objectStore(CLOUD_STORE).get(key))) as CloudCacheRecord | undefined;
    });
    if (!rec || cloudExpired(rec.cachedAt)) return null;
    return { ...rec, buffer: rec.buffer instanceof Uint8Array ? rec.buffer : new Uint8Array(rec.buffer) };
  } catch {
    return null;
  }
}

/** Stores (or overwrites) a downloaded file, so there is never more than one version of it. */
export async function putCloudCached(rec: CloudCacheRecord): Promise<boolean> {
  try {
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction(CLOUD_STORE, 'readwrite');
      tx.objectStore(CLOUD_STORE).put(rec);
      await done(tx);
    });
    notifyStorageChanged();
    return true;
  } catch {
    // quota or private mode: the file simply is not cached
    return false;
  }
}

/** Deletes cache entries and per-tab saved models of cloud origin that are older than 7 days. */
export async function purgeExpiredCloud(db: IDBDatabase): Promise<void> {
  try {
    const tx = db.transaction([CLOUD_STORE, MODEL_STORE], 'readwrite');
    const now = Date.now();
    const sweep = (name: string, at: (v: Record<string, unknown>) => number | undefined) => {
      const req = tx.objectStore(name).openCursor();
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        if (cloudExpired(at(c.value as Record<string, unknown>), now)) c.delete();
        c.continue();
      };
    };
    sweep(CLOUD_STORE, (v) => v.cachedAt as number | undefined);
    sweep(MODEL_STORE, (v) => v.cloudAt as number | undefined);
    await done(tx);
    notifyStorageChanged();
  } catch {
    // best effort
  }
}

export interface CloudStoredItem {
  fileName: string;
  /** Bytes held in the browser for this file (cache copy plus the copy saved with the tab, if any). */
  bytes: number;
  expiresAt: number;
}

/** Everything of cloud origin held in the browser, one row per file name, with its expiry. */
export async function listCloudStored(): Promise<CloudStoredItem[]> {
  const out = new Map<string, CloudStoredItem>();
  const add = (name: string, bytes: number, at: number) => {
    const e = out.get(name);
    if (e) {
      e.bytes += bytes;
      e.expiresAt = Math.min(e.expiresAt, at + CLOUD_TTL_MS);
    } else out.set(name, { fileName: name, bytes, expiresAt: at + CLOUD_TTL_MS });
  };
  try {
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction([CLOUD_STORE, MODEL_STORE], 'readonly');
      const walk = (name: string, fn: (v: Record<string, unknown>) => void) =>
        new Promise<void>((resolve) => {
          const req = tx.objectStore(name).openCursor();
          req.onsuccess = () => {
            const c = req.result;
            if (!c) return resolve();
            fn(c.value as Record<string, unknown>);
            c.continue();
          };
          req.onerror = () => resolve();
        });
      const len = (v: Record<string, unknown>) => (v.buffer as { byteLength?: number } | undefined)?.byteLength ?? 0;
      await walk(CLOUD_STORE, (v) => add(String(v.fileName), len(v), Number(v.cachedAt)));
      await walk(MODEL_STORE, (v) => {
        if (typeof v.cloudAt === 'number') add(String(v.fileName), len(v), v.cloudAt);
      });
    });
  } catch {
    // ignore
  }
  return [...out.values()].sort((a, b) => a.expiresAt - b.expiresAt);
}

/** Deletes a cloud file everywhere: the cache entry and the copies saved with any tab. */
export async function deleteCloudStored(fileName: string): Promise<void> {
  try {
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction([CLOUD_STORE, MODEL_STORE], 'readwrite');
      for (const name of [CLOUD_STORE, MODEL_STORE]) {
        const req = tx.objectStore(name).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          const v = c.value as { fileName?: string; cloudAt?: number };
          if (v.fileName === fileName && (name === CLOUD_STORE || typeof v.cloudAt === 'number')) c.delete();
          c.continue();
        };
      }
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

async function listCloudCacheBytes(db: IDBDatabase): Promise<number> {
  let total = 0;
  await new Promise<void>((resolve) => {
    const req = db.transaction(CLOUD_STORE, 'readonly').objectStore(CLOUD_STORE).openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve();
      total += (c.value as { buffer?: { byteLength?: number } }).buffer?.byteLength ?? 0;
      c.continue();
    };
    req.onerror = () => resolve();
  });
  return total;
}

// ---- local files referenced by handle ----

export interface PendingHandleModel {
  id: string;
  fileName: string;
  handle: DiskHandle;
  addedAt: number;
}
let pendingHandles: PendingHandleModel[] = [];

/** Models of the last restore whose file needs the user's permission again (the browser asks on a click). */
export function getPendingHandleModels(): PendingHandleModel[] {
  return pendingHandles;
}

/** Asks for read permission (needs a user gesture) and reads the pending files. */
export async function reopenPendingHandleModels(): Promise<SavedWorkspaceModel[]> {
  const out: SavedWorkspaceModel[] = [];
  const list = pendingHandles;
  pendingHandles = [];
  for (const p of list) {
    try {
      let st = await p.handle.queryPermission?.({ mode: 'read' });
      if (st !== 'granted') st = await p.handle.requestPermission?.({ mode: 'read' });
      if (st !== 'granted') {
        pendingHandles.push(p);
        continue;
      }
      const f = await p.handle.getFile();
      out.push({ id: p.id, fileName: p.fileName, buffer: new Uint8Array(await f.arrayBuffer()), addedAt: p.addedAt });
    } catch {
      void removeSavedWorkspaceModel(p.id); // moved or deleted
    }
  }
  notifyStorageChanged();
  return out;
}

/** Names of the models this tab keeps as references to files on the computer (no bytes in the browser). */
export async function listDiskModels(): Promise<string[]> {
  const out: string[] = [];
  try {
    const sid = await ensureSession();
    const all = await withWorkspaceDb(async (db) => {
      return (await reqResult(db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).getAll(sessionRange(sid)))) as Array<{ fileName: string; handle?: unknown }>;
    });
    for (const m of all) if (m.handle) out.push(m.fileName);
  } catch {
    // ignore
  }
  return out;
}

/**
 * A cloud file was saved to the computer: its bytes leave the browser (cache entry and this tab's copy). With a file
 * handle the tab keeps a reference to the file on disk; without one nothing is kept and the file is opened again by hand.
 */
export async function convertToDiskCopy(fileName: string, storageId: string | undefined, handle: DiskHandle | null): Promise<void> {
  try {
    const sid = await ensureSession();
    await withWorkspaceDb(async (db) => {
      const tx = db.transaction([CLOUD_STORE, MODEL_STORE], 'readwrite');
      const cache = tx.objectStore(CLOUD_STORE).openCursor();
      cache.onsuccess = () => {
        const c = cache.result;
        if (!c) return;
        if ((c.value as { fileName?: string }).fileName === fileName) c.delete();
        c.continue();
      };
      if (storageId) {
        const models = tx.objectStore(MODEL_STORE);
        const get = models.get([sid, storageId]);
        get.onsuccess = () => {
          const rec = get.result as Record<string, unknown> | undefined;
          if (!rec) return;
          if (handle) {
            const { cloudAt: _a, cloudRef: _b, ...rest } = rec;
            void _a;
            void _b;
            models.put({ ...rest, buffer: new Uint8Array(0), handle });
          } else models.delete([sid, storageId]);
        };
      }
      await done(tx);
    });
    notifyStorageChanged();
  } catch {
    // ignore
  }
}

/** How a saved model of this tab is stored: bytes in the browser, a cloud copy, a reference to a file on disk, or not at all. */
export async function getStoredKind(storageId: string): Promise<'bytes' | 'cloud' | 'disk' | 'none'> {
  try {
    const sid = await ensureSession();
    const rec = await withWorkspaceDb(async (db) => {
      return (await reqResult(db.transaction(MODEL_STORE, 'readonly').objectStore(MODEL_STORE).get([sid, storageId]))) as
        | { cloudAt?: number; handle?: unknown }
        | undefined;
    });
    if (!rec) return 'none';
    if (rec.handle) return 'disk';
    return rec.cloudAt ? 'cloud' : 'bytes';
  } catch {
    return 'none';
  }
}
