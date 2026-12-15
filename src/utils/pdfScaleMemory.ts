// The scale a user typed or calibrated for a PDF page is remembered on this computer (localStorage), keyed by
// the page's name and the file size, so opening the same drawing again after a restart needs no calibration.
// Only the ratio is stored: no file contents, no paths.
const KEY = 'kubiro_pdf_scales';
const MAX_ENTRIES = 300;

type Store = Record<string, { r: number; t: number }>;

const keyOf = (name: string, size: number) => `${name}|${size}`;

function read(storage: Pick<Storage, 'getItem'> | undefined): Store {
  try {
    const raw = storage?.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' ? (v as Store) : {};
  } catch {
    return {};
  }
}

export function recallPdfScale(
  name: string,
  size: number,
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): number | null {
  const e = read(storage)[keyOf(name, size)];
  return e && typeof e.r === 'number' && e.r > 0 && Number.isFinite(e.r) ? e.r : null;
}

export function rememberPdfScale(
  name: string,
  size: number,
  ratio: number,
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage,
  now: number = Date.now(),
): void {
  if (!(ratio > 0) || !Number.isFinite(ratio)) return;
  const all = read(storage);
  all[keyOf(name, size)] = { r: ratio, t: now };
  const entries = Object.entries(all);
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => b[1].t - a[1].t);
    for (const [k] of entries.slice(MAX_ENTRIES)) delete all[k];
  }
  try {
    storage?.setItem(KEY, JSON.stringify(all));
  } catch {
    // private mode or full storage: the scale just is not remembered
  }
}
