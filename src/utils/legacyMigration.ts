// The app was renamed from "BIMScope" to "Kubiro". Existing users keep their settings,
// saved models and viewpoints: old `bimscope_*` data is copied to the new `kubiro_*` names once.

export const LEGACY_PREFIX = 'bimscope_';
export const PREFIX = 'kubiro_';
export const LEGACY_DB_NAME = 'bimscope_workspace_db';
const DB_MIGRATED_FLAG = 'kubiro_db_migrated';

/** Copies `bimscope_*` localStorage entries to `kubiro_*` (never overwrites existing new keys). */
export function migrateLocalStorage(storage: Storage | undefined = globalThis.localStorage): void {
  try {
    if (!storage) return;
    const legacyKeys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(LEGACY_PREFIX)) legacyKeys.push(k);
    }
    // Edge settings are never carried over: old saved "off" values must not hide edges after the rename.
    // The old language value is dropped too: it was written on every visit, so it is not a real choice
    // (an explicit pick now lives in kubiro_lang_user, see i18n/initialLanguage.ts).
    for (const k of legacyKeys) {
      if (k.startsWith(LEGACY_PREFIX + 'show_edges') || k === LEGACY_PREFIX + 'lang') {
        storage.removeItem(k);
        continue;
      }
      const next = PREFIX + k.slice(LEGACY_PREFIX.length);
      if (storage.getItem(next) === null) {
        const v = storage.getItem(k);
        if (v !== null) storage.setItem(next, v);
      }
      storage.removeItem(k);
    }
  } catch {
    // storage unavailable: nothing to migrate
  }
}

/** Copies all records of the old IndexedDB (if it exists) into `target`. Runs once per browser profile. */
export async function migrateLegacyDb(target: IDBDatabase): Promise<void> {
  try {
    if (typeof indexedDB === 'undefined' || localStorage.getItem(DB_MIGRATED_FLAG) === '1') return;
    const legacy = await new Promise<IDBDatabase | null>((resolve) => {
      let existed = true;
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onupgradeneeded = () => {
        existed = false; // it did not exist: opening just created an empty one
        req.transaction?.abort();
      };
      req.onsuccess = () => resolve(existed ? req.result : null);
      req.onerror = () => {
        if (!existed) indexedDB.deleteDatabase(LEGACY_DB_NAME);
        resolve(null);
      };
    });
    if (!legacy) {
      localStorage.setItem(DB_MIGRATED_FLAG, '1');
      return;
    }
    try {
      const stores = Array.from(legacy.objectStoreNames).filter((n) => target.objectStoreNames.contains(n));
      if (stores.length > 0) {
        const records = await new Promise<Record<string, unknown[]>>((resolve, reject) => {
          const tx = legacy.transaction(stores, 'readonly');
          const out: Record<string, unknown[]> = {};
          for (const n of stores) {
            const r = tx.objectStore(n).getAll();
            r.onsuccess = () => (out[n] = r.result);
          }
          tx.oncomplete = () => resolve(out);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
        await new Promise<void>((resolve, reject) => {
          const tx = target.transaction(stores, 'readwrite');
          for (const n of stores) {
            const st = tx.objectStore(n);
            for (const rec of records[n] ?? []) st.put(rec); // put: keeps anything already saved under the new name
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        });
      }
    } finally {
      legacy.close();
    }
    indexedDB.deleteDatabase(LEGACY_DB_NAME);
    localStorage.setItem(DB_MIGRATED_FLAG, '1');
  } catch (e) {
    console.warn('[kubiro] legacy DB migration failed', e);
    // keep the old data untouched and try again next start
  }
}
