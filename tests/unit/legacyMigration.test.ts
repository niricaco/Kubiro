import { afterEach, describe, expect, it, vi } from 'vitest';
import { migrateLegacyDb, migrateLocalStorage } from '../../src/utils/legacyMigration';

const fakeStorage = (init: Record<string, string>): Storage => {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  } as Storage;
};

describe('migrateLocalStorage (BIMScope → Kubiro)', () => {
  it('copies old keys to the new prefix and removes the old ones', () => {
    const s = fakeStorage({ bimscope_units: 'mm', bimscope_lang: 'hu', bimscope_show_edges_v2: '0', other: 'x' });
    migrateLocalStorage(s);
    expect(s.getItem('kubiro_units')).toBe('mm');
    // the old language value is dropped, not copied (it was not an explicit choice)
    expect(s.getItem('kubiro_lang')).toBeNull();
    // edge settings are dropped, not copied (see edgesSetting.test.ts)
    expect(s.getItem('kubiro_show_edges_v2')).toBeNull();
    expect(s.getItem('bimscope_lang')).toBeNull();
    expect(s.getItem('other')).toBe('x');
  });
  it('never overwrites a value already saved under the new name', () => {
    const s = fakeStorage({ bimscope_units: 'mm', kubiro_units: 'm' });
    migrateLocalStorage(s);
    expect(s.getItem('kubiro_units')).toBe('m');
  });
  it('is idempotent', () => {
    const s = fakeStorage({ bimscope_a: '1' });
    migrateLocalStorage(s);
    migrateLocalStorage(s);
    expect(s.getItem('kubiro_a')).toBe('1');
  });
});

describe('migrateLegacyDb', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('closes the old database when copying fails, and keeps it for the next start', async () => {
    const storage = fakeStorage({});
    let closed = 0;
    let deleted = 0;
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('indexedDB', {
      open: () => {
        const req: Record<string, unknown> = {
          result: {
            objectStoreNames: ['user_models'],
            transaction: () => {
              throw new Error('InvalidStateError');
            },
            close: () => closed++,
          },
        };
        void Promise.resolve().then(() => (req.onsuccess as () => void)());
        return req;
      },
      deleteDatabase: () => deleted++,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await migrateLegacyDb({ objectStoreNames: { contains: () => true } } as unknown as IDBDatabase);
    warn.mockRestore();
    expect(closed).toBe(1);
    expect(deleted).toBe(0);
    expect(storage.getItem('kubiro_db_migrated')).toBeNull();
  });
});
