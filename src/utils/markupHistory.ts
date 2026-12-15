// Safety net for markup: every saved state of a file's markup is also kept in IndexedDB with a time stamp (the last 30
// per file), so a wrong "clear all" or a lost localStorage never costs the work. Plus the "not exported yet" flag.
import { kvStore } from './kvStore';
import type { Annotation } from './annotations';

const store = kvStore('kubiro_markup_history', 'states');
const KEEP = 30;
const COALESCE_MS = 60_000;
const FLAGS = 'kubiro_markup_flags';

export interface HistoryEntry {
  key: string;
  t: number;
  count: number;
  items: Annotation[];
}

const entryKey = (file: string, t: number) => `${file}\u0000${String(t).padStart(15, '0')}`;

/** Remember the current state of a file's markup (skipped when it equals the newest entry). */
export async function pushHistory(file: string, items: Annotation[]): Promise<void> {
  try {
    const mine = (await store.all<HistoryEntry>(`${file}\u0000`)).filter((e) => e.key.startsWith(`${file}\u0000`));
    const newest = mine[mine.length - 1];
    const last = newest?.value;
    if (last && JSON.stringify(last.items) === JSON.stringify(items)) return;
    const t = Date.now();
    // strokes drawn within a minute of each other replace the newest state, so the kept states span more time;
    // a state with fewer marks (something erased or cleared) always starts a new entry, so the one before stays
    if (newest && t - last!.t < COALESCE_MS && items.length >= last!.count && mine.length > 1) {
      await store.del(newest.key);
      mine.pop();
    }
    await store.put(entryKey(file, t), { key: file, t, count: items.length, items } satisfies HistoryEntry);
    for (const old of mine.slice(0, Math.max(0, mine.length + 1 - KEEP))) await store.del(old.key);
  } catch {
    // no storage: markup is still in localStorage
  }
}

export async function listHistory(file: string): Promise<HistoryEntry[]> {
  try {
    return (await store.all<HistoryEntry>(`${file}\u0000`))
      .filter((e) => e.key.startsWith(`${file}\u0000`))
      .map((e) => e.value)
      .sort((a, b) => b.t - a.t);
  } catch {
    return [];
  }
}

type Flags = { changed: number; exported: number };

export function readFlags(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): Flags {
  try {
    const v = JSON.parse(storage?.getItem(FLAGS) ?? '{}') as Partial<Flags>;
    return { changed: Number(v.changed) || 0, exported: Number(v.exported) || 0 };
  } catch {
    return { changed: 0, exported: 0 };
  }
}

function writeFlags(f: Flags, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(FLAGS, JSON.stringify(f));
  } catch {
    // not remembered
  }
}

export const markChanged = (now = Date.now()): void => writeFlags({ ...readFlags(), changed: now });
export const markExported = (now = Date.now()): void => writeFlags({ ...readFlags(), exported: now });
/** True when markup was changed after the last export (nothing has left this browser since). */
export const hasPending = (f: Flags = readFlags()): boolean => f.changed > f.exported;
