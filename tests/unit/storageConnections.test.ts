import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A database that opens but cannot work: every connection must be closed again, or it blocks other tabs.
type Failure = 'none' | 'throw' | 'error' | 'abort';
let failure: Failure;
let opened: number;
let closed: number;
let rows: Record<string, unknown[]>;
let writes: string[];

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
      const cursor = (list: unknown[]) => {
        const r: Record<string, unknown> = { error: tx.error };
        const step = (i: number) => {
          r.result = i < list.length ? { value: list[i], delete: () => void writes.push(`delete ${(list[i] as { id?: string }).id}`), continue: () => step(i + 1) } : null;
          later(() => ((failure === 'none' ? r.onsuccess : failure === 'error' ? r.onerror : undefined) as (() => void) | undefined)?.());
        };
        step(0);
        return r;
      };
      tx.objectStore = (name: string) => ({
        getAll: () => request(rows[name] ?? []),
        get: () => request(undefined),
        count: () => request(0),
        openCursor: () => cursor(rows[name] ?? []),
        put: (v: { id?: string }) => (writes.push(`put ${v.id}`), request(undefined)),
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
  rows = {};
  writes = [];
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
        takeSavedWorkspaceModels: () => store.takeSavedWorkspaceModels(['a']),
        putBackSavedWorkspaceModels: () => store.putBackSavedWorkspaceModels(Promise.resolve([file])),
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

  it('an undo puts the records back before the next removal takes them', async () => {
    const store = await import('../../src/utils/modelStorage');
    await store.prepareSession();
    rows = { models_s: [{ id: 'a', fileName: 'a.ifc' }, { id: 'b', fileName: 'b.ifc' }] };
    writes = [];
    let collected!: (records: { id: string; fileName: string }[]) => void;
    const back = store.putBackSavedWorkspaceModels(new Promise((r) => (collected = r)));
    const next = store.takeSavedWorkspaceModels(['a']); // removed again at once
    await new Promise((r) => setTimeout(r, 30));
    expect(writes).toEqual([]);
    collected([{ id: 'a', fileName: 'a.ifc' }]);
    expect(await back).toBe(true);
    expect((await next).map((x) => x.id)).toEqual(['a']);
    expect(writes).toEqual(['put a', 'delete a']);
  });

  it('an undo that cannot be saved says so, and the next step still runs', async () => {
    const store = await import('../../src/utils/modelStorage');
    await store.prepareSession();
    failure = 'error';
    expect(await store.putBackSavedWorkspaceModels(Promise.resolve([{ id: 'a', fileName: 'a.ifc' }]))).toBe(false);
    failure = 'none';
    expect(await store.putBackSavedWorkspaceModels(Promise.resolve([]))).toBe(true);
    expect(await ends(store.takeSavedWorkspaceModels('all'))).toBe('ended');
  });

  it('a fault while the session is prepared is over with the next call', async () => {
    const store = await import('../../src/utils/modelStorage');
    const rec = { key: 'k', fileName: 'a', version: '1', buffer: new Uint8Array(1), cachedAt: 1, size: 1 };
    failure = 'error';
    expect(await store.putCloudCached(rec)).toBe(false);
    failure = 'none';
    expect(await store.putCloudCached(rec)).toBe(true);
    expect(closed).toBe(opened);
  });

  for (const [when, first, taken] of [
    ['takes over the last closed session while the page starts', 'none', 1],
    ['takes over nothing when the storage works only later: the tab is in use by then', 'error', 0],
  ] as const) {
    it(when, async () => {
      const adopted: string[] = [];
      vi.doMock('../../src/utils/session', async (original) => ({
        ...(await original<object>()),
        ensureSession: async () => 'mine',
        isFreshTab: () => true,
        liveSessionIds: async () => new Set(['mine']),
        pickOrphans: () => [],
        adoptSession: async (id: string) => (adopted.push(id), true),
      }));
      rows = { sessions: [{ sessionId: 'old', lastSeen: 1 }], models_s: [{ sessionId: 'old', id: 'a' }] };
      const store = await import('../../src/utils/modelStorage');
      failure = first;
      await store.prepareSession();
      failure = 'none';
      await store.prepareSession();
      vi.doUnmock('../../src/utils/session');
      expect(adopted).toHaveLength(taken);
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
