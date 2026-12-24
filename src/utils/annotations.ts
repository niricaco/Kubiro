// Markup notes drawn on top of a drawing or model (pen, text, rectangle, revision cloud, arrow). They are stored in
// the file's own coordinates (viewer position minus the origin shift, divided by the drawing scale) so they stay on
// the same spot after a restart or a rescale, and are kept per file in this browser only (localStorage). Only the
// markup itself is stored: no file contents, no paths.

import { mergeLists } from './mergeLists';

export type V3 = [number, number, number];
export type AnnotationKind = 'pen' | 'text' | 'rect' | 'cloud' | 'arrow';

export interface Annotation {
  id: string;
  kind: AnnotationKind;
  color: string;
  /** Line width in screen pixels. */
  width: number;
  /** pen: the stroke, text: one anchor, rect/cloud/arrow: two corner points. */
  pts: V3[];
  text?: string;
  t: number;
}

export const ANNOTATION_COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7', '#111827'];
export const ANNOTATION_WIDTHS = [2, 4, 7];

export const ANNOTATIONS_KEY = 'kubiro_annotations';
const MAX_FILES = 60;
// Safari and Chrome give an origin about 5 MB of localStorage, shared with the other settings
const MAX_BYTES = 3_500_000;

type Store = Record<string, { t: number; items: Annotation[] }>;

export const annotationKey = (name: string, size: number): string => `${name}|${size}`;

/** The text this module stored last, with its parsed entries and the text of each, so a save need not parse and write it all again. */
let last: { raw: string; store: Store; part: Map<string, string> } | null = null;

const readRaw = (storage: Pick<Storage, 'getItem'>): string | null => {
  try {
    return storage.getItem(ANNOTATIONS_KEY);
  } catch {
    return null;
  }
};

const read = (storage: Pick<Storage, 'getItem'> | undefined): Store => {
  try {
    const raw = storage?.getItem(ANNOTATIONS_KEY);
    if (raw && raw === last?.raw) return last.store;
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== 'object') return {};
    // a damaged entry must not stop the others from being read and saved
    return Object.fromEntries(Object.entries(v as Store).filter(([, e]) => e && typeof e === 'object'));
  } catch {
    return {};
  }
};

const valid = (a: unknown): a is Annotation => {
  const x = a as Annotation;
  return (
    !!x &&
    typeof x.id === 'string' &&
    ['pen', 'text', 'rect', 'cloud', 'arrow'].includes(x.kind) &&
    Array.isArray(x.pts) &&
    x.pts.length > 0 &&
    x.pts.every((p) => Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n)))
  );
};

export function loadAnnotations(
  key: string,
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): Annotation[] {
  const e = read(storage)[key];
  return e && Array.isArray(e.items) ? e.items.filter(valid) : [];
}

/**
 * The marks of a file with what another tab stored since `base` was read. A file missing from the store was
 * dropped to make room, so its marks stay; a file whose marks were all deleted has an empty entry.
 */
export function mergeStoredAnnotations(
  key: string,
  base: Annotation[],
  mine: Annotation[],
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): Annotation[] {
  const stored = read(storage)[key];
  if (!stored || !Array.isArray(stored.items)) return mine;
  return mergeLists(base, mine, stored.items.filter(valid), (a) => a.id);
}

export function saveAnnotations(
  key: string,
  items: Annotation[],
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage,
): boolean {
  if (!storage) return false;
  // The store is up to 3.5 MB, and a pen stroke saves it again. When the stored text is the one this module wrote last,
  // reuse what it knows of it (the entries and their text) so only the changed file is written out again.
  const raw = readRaw(storage);
  const known = raw !== null && raw === last?.raw ? last : null;
  const store: Store = known ? { ...known.store } : read(storage);
  const part = known ? new Map(known.part) : new Map<string, string>();
  if (!known) part.clear();
  // a file whose last mark was deleted keeps an empty entry: a missing one means it was dropped to make room, and
  // another tab that still shows its marks then keeps them
  if (items.length > 0 || key in store) store[key] = { t: Date.now(), items: items.map(compact) };
  // keep the most recently used files only; empty entries go first. The one being saved always stays
  // (entries may be dated later than now when the clock of the computer was put right)
  const isEmpty = (k: string) => !store[k].items?.length;
  const newestFirst = (a: string, b: string) => Number(isEmpty(a)) - Number(isEmpty(b)) || store[b].t - store[a].t;
  const others = Object.keys(store).filter((k) => k !== key).sort(newestFirst);
  for (const k of others.slice(MAX_FILES - (key in store ? 1 : 0))) delete store[k];
  for (const k of [...part.keys()]) if (!(k in store)) part.delete(k);
  // The stored text is `{"k":entry,"k2":entry2}`: write each changed entry out once, drop the oldest until it fits, and
  // join the pieces, instead of writing the whole store out again after every removal.
  for (const k of Object.keys(store)) {
    if (known && k !== key && part.has(k)) continue;
    part.set(k, `${JSON.stringify(k)}:${JSON.stringify(store[k])}`);
  }
  let total = 1;
  for (const text of part.values()) total += text.length + 1;
  if (total > MAX_BYTES) {
    const oldestFirst = Object.keys(store)
      .filter((k) => k !== key)
      .sort((a, b) => newestFirst(b, a));
    for (const k of oldestFirst) {
      if (total <= MAX_BYTES) break;
      total -= (part.get(k)?.length ?? 0) + 1;
      part.delete(k);
      delete store[k];
    }
    if (total > MAX_BYTES) return false;
  }
  const json = `{${[...part.values()].join(',')}}`;
  try {
    storage.setItem(ANNOTATIONS_KEY, json);
    last = { raw: json, store, part };
    return true;
  } catch {
    return false;
  }
}

/**
 * Coordinates kept to 7 significant digits, so a pen stroke takes about half the room, and to more where that is not
 * far below a pixel: in a file with map coordinates (5,200,000 m) 7 digits are whole metres, so the digits kept there
 * go down to a hundred thousandth of the mark's own size (two decimals for a single point).
 */
function compact(a: Annotation): Annotation {
  let size = 0;
  for (const axis of [0, 1, 2]) {
    let min = Infinity, max = -Infinity;
    for (const p of a.pts) {
      if (p[axis] < min) min = p[axis];
      if (p[axis] > max) max = p[axis];
    }
    size = Math.max(size, max - min);
  }
  const step = size > 0 ? Math.floor(Math.log10(size)) - 5 : -2;
  const round = (n: number) => {
    if (n === 0 || !Number.isFinite(n)) return n;
    const digits = Math.floor(Math.log10(Math.abs(n))) + 1 - step;
    return Number(n.toPrecision(Math.min(15, Math.max(7, digits))));
  };
  return { ...a, pts: a.pts.map((p) => [round(p[0]), round(p[1]), round(p[2])] as V3) };
}

/** Viewer position -> stored file position. */
export const toStored = (p: V3, origin: V3 | undefined, ratio: number): V3 => {
  const o = origin ?? [0, 0, 0];
  const r = ratio > 0 ? ratio : 1;
  return [(p[0] - o[0]) / r, (p[1] - o[1]) / r, (p[2] - o[2]) / r];
};

/** Stored file position -> viewer position. */
export const fromStored = (p: V3, origin: V3 | undefined, ratio: number): V3 => {
  const o = origin ?? [0, 0, 0];
  const r = ratio > 0 ? ratio : 1;
  return [p[0] * r + o[0], p[1] * r + o[1], p[2] * r + o[2]];
};

/** Keeps every n-th point of a long stroke (plus the last) so a pen stroke stays small; near-duplicates are dropped. */
export function thinStroke<T extends { x: number; y: number }>(pts: T[], minDist = 1.5): T[] {
  if (pts.length <= 2) return pts.slice();
  const out: T[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i].x - l.x, pts[i].y - l.y) >= minDist) out.push(pts[i]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Points along the outline of a rectangle (clockwise on screen) spaced about `step` apart; the outline is closed. */
export function outlinePoints(x0: number, y0: number, x1: number, y1: number, step: number): { x: number; y: number }[] {
  const l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), b = Math.max(y0, y1);
  const corners = [
    { x: l, y: t },
    { x: r, y: t },
    { x: r, y: b },
    { x: l, y: b },
  ];
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const c = corners[(i + 1) % 4];
    const len = Math.hypot(c.x - a.x, c.y - a.y);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((c.x - a.x) * k) / n, y: a.y + ((c.y - a.y) * k) / n });
  }
  out.push({ ...out[0] });
  return out;
}

/** The two barbs of an arrow head at `b` for a line a -> b. */
export function arrowHead(ax: number, ay: number, bx: number, by: number, size: number): [{ x: number; y: number }, { x: number; y: number }] {
  const ang = Math.atan2(by - ay, bx - ax);
  const spread = Math.PI / 7;
  return [
    { x: bx - size * Math.cos(ang - spread), y: by - size * Math.sin(ang - spread) },
    { x: bx - size * Math.cos(ang + spread), y: by - size * Math.sin(ang + spread) },
  ];
}

/** Distance from a point to a polyline (screen pixels), used to pick a mark for erasing. */
export function distToPolyline(px: number, py: number, pts: { x: number; y: number }[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(px - pts[0].x, py - pts[0].y);
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const u = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(px - (a.x + u * dx), py - (a.y + u * dy)));
  }
  return best;
}

/** A page-sized PDF holding one JPEG (the annotated view), written by hand: no library needed. */
export function jpegToPdf(jpeg: Uint8Array, w: number, h: number): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    chunks.push(u);
    len += u.length;
  };
  // the page is the image size in points, capped to 14400 pt (the PDF limit is 200 in)
  const k = Math.min(1, 14400 / Math.max(w, h));
  const pw = Math.max(1, Math.round(w * k)), ph = Math.max(1, Math.round(h * k));
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
  push('%PDF-1.4\n');
  const obj = (n: number, body: string) => {
    offsets[n] = len;
    push(`${n} 0 obj\n${body}\nendobj\n`);
  };
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Contents 4 0 R /Resources << /XObject << /Im0 5 0 R >> >> >>`);
  obj(4, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  offsets[5] = len;
  push(`5 0 obj\n<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
  push(jpeg);
  push('\nendstream\nendobj\n');
  const xref = len;
  let x = 'xref\n0 6\n0000000000 65535 f \n';
  for (let i = 1; i <= 5; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  push(x + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** What the 3D viewport offers the markup layer (filled by the viewport). */
export interface AnnotationApi {
  /** Viewer position -> pixels inside the viewport element; null when behind the camera. */
  project: (p: V3) => { x: number; y: number } | null;
  /** Pixels on the screen (client coordinates) -> viewer position on the drawing; `anchor` keeps later points on the plane of the first. */
  unproject: (clientX: number, clientY: number, anchor?: V3 | null) => V3 | null;
  /** Called for every pointerdown before the viewer sees it; return true to take the gesture (navigation stays off until `release`). */
  setInterceptor: (fn: ((e: PointerEvent) => boolean) | null) => void;
  /** Turns the viewer navigation back on after a markup gesture. */
  release: () => void;
  /** Called after every rendered frame (the camera moved or the model changed). */
  subscribe: (cb: () => void) => () => void;
  /** The WebGL canvas, redrawn right before it is read (snapshots). */
  renderedCanvas: () => HTMLCanvasElement | null;
  /** The viewport element's rectangle on screen. */
  rect: () => DOMRect;
}
