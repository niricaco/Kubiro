import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A database that opens but cannot work: every connection must be closed again, or it blocks other tabs.
type Failure = 'none' | 'throw' | 'error' | 'abort';
let failure: Failure;
let opened: number;
let closed: number;

/** The database's own calls answer after the caller has set its handlers, like the real one. */
const later = (fn: () => void) => void Promise.resolve().then(fn);

function connection() {
  opened++;
  let open = true;
  return {
    objectStoreNames: { contains: () => true, length: 0, [Symbol.iterator]: () => [][Symbol.iterator]() },
    close: () => {
      if (open) closed++;
      open = false;
    },
    transaction: () => {
      if (failure === 'throw') throw new Error('InvalidStateError');
      const tx: Record<string, unknown> = { error: new Error('QuotaExceededError') };
      const request = (result: unknown) => {
        const r: Record<string, unknown> = { result, error: tx.error };
        later(() => (failure === 'error' ? (r.onerror as (() => void) | undefined)?.() : failure === 'none' && (r.onsuccess as (() => void) | undefined)?.()));
        return r;
      };
      tx.objectStore = () => ({
        getAll: () => request([]),
        get: () => request(undefined),
        count: () => request(0),
        openCursor: () => request(null),
        put: () => request(undefined),
        delete: () => request(undefined),
        clear: () => request(undefined),
      });
      setTimeout(() => ((failure === 'none' ? tx.oncomplete : failure === 'abort' ? tx.onabort : tx.onerror) as (() => void) | undefined)?.(), 0);
      return tx;
    },
  };
}

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: () => null, length: 0, clear: () => m.clear() };
};

let answer: (() => void) | null;
let holdAnswer: boolean;

beforeEach(() => {
  vi.resetModules();
  failure = 'none';
  opened = 0;
  closed = 0;
  answer = null;
  holdAnswer = false;
  vi.stubGlobal('localStorage', memory());
  vi.stubGlobal('sessionStorage', memory());
  localStorage.setItem('kubiro_db_migrated', '1');
  vi.stubGlobal('window', { setTimeout, clearTimeout, setInterval: () => 0, dispatchEvent: () => true, addEventListener: () => undefined, location: { reload: () => undefined } });
  vi.stubGlobal('IDBKeyRange', { bound: () => ({}) });
  vi.stubGlobal('indexedDB', {
    open: () => {
      const req: Record<string, unknown> = {};
      const go = () => {
        req.result = connection();
        (req.onsuccess as () => void)();
      };
      if (holdAnswer) answer = go;
      else later(go);
      return req;
    },
    deleteDatabase: () => ({}),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A call that never ends must fail the test, not stop it. */
const ends = <T,>(p: Promise<T>) => Promise.race([p.then(() => 'ended', () => 'ended'), new Promise((r) => setTimeout(() => r('still waiting'), 300))]);

describe('connections to the browser database', () => {
  for (const kind of ['throw', 'error', 'abort'] as const) {
    it(`are closed when a transaction fails (${kind})`, async () => {
      const store = await import('../../src/utils/modelStorage');
      const viewpoints = await import('../../src/utils/viewpointStorage');
      await store.prepareSession();
      expect(opened).toBeGreaterThan(0);
      expect(closed).toBe(opened);
      failure = kind;
      const file = { id: 'a', fileName: 'a.ifc', buffer: new Uint8Array(1), addedAt: 1 };
      const calls: Record<string, () => Promise<unknown>> = {
        saveWorkspaceModels: () => store.saveWorkspaceModels([file], true),
        removeSavedWorkspaceModel: () => store.removeSavedWorkspaceModel('a'),
        clearSavedWorkspaceModels: () => store.clearSavedWorkspaceModels(),
        clearSavedWorkspaceModelsExcept: () => store.clearSavedWorkspaceModelsExcept(['b']),
        deleteClosedSession: () => store.deleteClosedSession('x'),
        putCloudCached: () => store.putCloudCached({ key: 'k', fileName: 'a', version: '1', buffer: new Uint8Array(1), cachedAt: 1, size: 1 }),
        deleteCloudStored: () => store.deleteCloudStored('a'),
        convertToDiskCopy: () => store.convertToDiskCopy('a', undefined, null),
        putViewpoints: () => viewpoints.putViewpoints([{ id: 'v' } as never]),
        deleteViewpoint: () => viewpoints.deleteViewpoint('v'),
        // reads wait for the answer to their request, which an aborted transaction gives as an error too
        ...(kind === 'abort'
          ? {}
          : {
              loadSavedWorkspaceModels: () => store.loadSavedWorkspaceModels(),
              getStorageInfo: () => store.getStorageInfo(),
              restoreClosedSession: () => store.restoreClosedSession('x'),
              getCloudCached: () => store.getCloudCached('k'),
              listCloudStored: () => store.listCloudStored(),
              listDiskModels: () => store.listDiskModels(),
              getStoredKind: () => store.getStoredKind('a'),
              clearStoredData: () => store.clearStoredData(),
              loadViewpoints: () => viewpoints.loadViewpoints(),
            }),
      };
      const bad: string[] = [];
      for (const [name, call] of Object.entries(calls)) {
        const before = opened;
        if ((await ends(call())) !== 'ended') bad.push(`${name}: never ends`);
        if (opened === before) bad.push(`${name}: did not open`);
        if (closed !== opened) bad.push(`${name}: left open`);
        closed = opened;
      }
      expect(bad).toEqual([]);
    });
  }

  it('are closed when the database answers after Kubiro gave up waiting', async () => {
    vi.useFakeTimers();
    window.setTimeout = setTimeout as never;
    holdAnswer = true;
    const store = await import('../../src/utils/modelStorage');
    const waiting = store.prepareSession();
    await vi.advanceTimersByTimeAsync(10_000);
    await waiting;
    expect(opened).toBe(0);
    answer!();
    expect(opened).toBe(1);
    expect(closed).toBe(1);
  });
});
