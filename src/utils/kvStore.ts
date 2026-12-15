// A tiny IndexedDB key-value store (one object store per database), for data that must survive a closed tab:
// markup history, exported files, the Drive upload queue. All calls fail soft: no storage means no safety net, not a crash.

const open = (db: string, store: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(db, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export interface KvStore {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  /** All entries, in key order; with a prefix, only the keys that start with it. */
  all<T>(prefix?: string): Promise<{ key: string; value: T }[]>;
}

export function kvStore(db: string, store = 'kv'): KvStore {
  const run = async <R>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> => {
    const d = await open(db, store);
    try {
      return await new Promise<R>((resolve, reject) => {
        const tx = d.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      d.close();
    }
  };
  return {
    get: (key) => run('readonly', (s) => s.get(key)),
    put: async (key, value) => {
      await run('readwrite', (s) => s.put(value, key));
    },
    del: async (key) => {
      await run('readwrite', (s) => s.delete(key));
    },
    all: async <T,>(prefix?: string) => {
      const d = await open(db, store);
      try {
        return await new Promise<{ key: string; value: T }[]>((resolve, reject) => {
          const out: { key: string; value: T }[] = [];
          const req = d.transaction(store, 'readonly').objectStore(store).openCursor(prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : undefined);
          req.onsuccess = () => {
            const c = req.result;
            if (c) {
              out.push({ key: String(c.key), value: c.value });
              c.continue();
            } else resolve(out);
          };
          req.onerror = () => reject(req.error);
        });
      } finally {
        d.close();
      }
    },
  };
}
