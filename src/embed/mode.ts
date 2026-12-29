// Embedded mode: Kubiro shown inside a page of another site (`?embed=1` in the address). Such a Kubiro belongs to the
// page that shows it, not to the visitor: it reads and writes nothing of what the visitor keeps for Kubiro itself.
// Only a Kubiro that really is in a frame is embedded: `?embed=1` in a tab of its own is the visitor's normal Kubiro,
// with all its questions.

export const isEmbedSearch = (search: string): boolean => {
  try {
    const v = new URLSearchParams(search).get('embed');
    return v !== null && v !== '0' && v !== 'false';
  } catch {
    return false;
  }
};

export const isEmbedded = (win: Pick<Window, 'parent' | 'location'>): boolean =>
  (win.parent as unknown) !== win && isEmbedSearch(win.location.search);

export const embedded: boolean = typeof window !== 'undefined' && isEmbedded(window);

/** A Storage that lives in memory only, for as long as the page is open. */
export function createMemoryStorage(): Storage {
  const m = new Map<string, string>();
  const s = {
    get length() {
      return m.size;
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => (m.has(String(k)) ? (m.get(String(k)) as string) : null),
    setItem: (k: string, v: string) => void m.set(String(k), String(v)),
    removeItem: (k: string) => void m.delete(String(k)),
    clear: () => m.clear(),
  };
  return s as Storage;
}

/**
 * Takes the browser's own storage away from the page: local and session storage become memory, IndexedDB is not there.
 * Everything that keeps something (settings, the open models, markup, issues) then works for this visit only, and a
 * site that embeds Kubiro cannot make it read or leave anything in the visitor's browser.
 */
export function enterEmbedMode(win: Window = window): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(win, name, { value: createMemoryStorage(), configurable: true });
  }
  Object.defineProperty(win, 'indexedDB', { value: undefined, configurable: true });
  // no stored copies of files or pages either
  try {
    Object.defineProperty(win, 'caches', { value: undefined, configurable: true });
  } catch {
    // not every browser lets it go; nothing in the app depends on it
  }
}
