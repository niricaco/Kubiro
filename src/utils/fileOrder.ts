/** The order of the file cards in the Files panel, kept for this browser session only. */
export const FILE_ORDER_KEY = 'kubiro_file_order';

export function readFileOrder(): string[] {
  try {
    const raw = sessionStorage.getItem(FILE_ORDER_KEY);
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function writeFileOrder(keys: string[]): void {
  try {
    sessionStorage.setItem(FILE_ORDER_KEY, JSON.stringify(keys));
  } catch {
    // ignore: the order then starts over on reload
  }
}
