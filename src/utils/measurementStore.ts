import type { MeasurementRecord } from '../types/bim';
import { fromStored, toStored, type V3 } from './annotations';

// Measurements belong to the file they were made on: they are kept in this browser next to the file's name and size, in
// the file's own coordinates and units, and come back when the same file is opened again.

export const MEASUREMENTS_KEY = 'kubiro_measurements';
const MAX_FILES = 60;
const MAX_PER_FILE = 300;
// localStorage holds about 5 MB for the whole origin, shared with the markup and the other settings
const MAX_BYTES = 1_000_000;

/** How a file is placed in the viewer: the translation applied to it and the drawing scale (1 for 3D files). */
export interface Placement {
  origin?: V3;
  ratio: number;
}

export interface StoredMeasurement {
  id: string;
  kind?: MeasurementRecord['kind'];
  p1: V3;
  p2: V3;
  points?: V3[];
  /** Length values in file units; the viewer values are these times the file's drawing scale. */
  distance: number;
  dx: number;
  dy: number;
  dz: number;
  angleDeg?: number;
  /** Square file units. */
  area?: number;
  /** The other files the measurement touches (name|size), besides the one it is stored under. */
  others?: string[];
}

type Store = Record<string, { t: number; items: StoredMeasurement[] }>;

const read = (storage: Pick<Storage, 'getItem'> | undefined): Store => {
  try {
    const raw = storage?.getItem(MEASUREMENTS_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Store).filter(([, e]) => e && typeof e === 'object' && Array.isArray(e.items)));
  } catch {
    return {};
  }
};

const v3 = (p: unknown): p is V3 => Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n));
const valid = (m: StoredMeasurement): boolean =>
  !!m && typeof m.id === 'string' && v3(m.p1) && v3(m.p2) && [m.distance, m.dx, m.dy, m.dz].every(Number.isFinite) && (!m.points || m.points.every(v3));

/** A measurement in file units, to be kept with the file it was made on (`others`: keys of the other files it touches). */
export function toStoredMeasurement(m: MeasurementRecord, place: Placement, others: string[] = []): StoredMeasurement {
  const r = place.ratio > 0 ? place.ratio : 1;
  const s: StoredMeasurement = {
    id: m.id,
    p1: toStored(m.p1, place.origin, r),
    p2: toStored(m.p2, place.origin, r),
    distance: m.distance / r,
    dx: m.dx / r,
    dy: m.dy / r,
    dz: m.dz / r,
  };
  if (m.kind) s.kind = m.kind;
  if (m.points) s.points = m.points.map((p) => toStored(p, place.origin, r));
  if (m.angleDeg !== undefined) s.angleDeg = m.angleDeg;
  if (m.area !== undefined) s.area = m.area / (r * r);
  if (others.length) s.others = others;
  return s;
}

/** The measurement as the viewer shows it for the file as placed now. `label` is for the caller to fill in. */
export function fromStoredMeasurement(s: StoredMeasurement, place: Placement): Omit<MeasurementRecord, 'label' | 'modelIds'> {
  const r = place.ratio > 0 ? place.ratio : 1;
  const m: Omit<MeasurementRecord, 'label' | 'modelIds'> = {
    id: s.id,
    p1: fromStored(s.p1, place.origin, r),
    p2: fromStored(s.p2, place.origin, r),
    distance: s.distance * r,
    dx: s.dx * r,
    dy: s.dy * r,
    dz: s.dz * r,
  };
  if (s.kind) m.kind = s.kind;
  if (s.points) m.points = s.points.map((p) => fromStored(p, place.origin, r));
  if (s.angleDeg !== undefined) m.angleDeg = s.angleDeg;
  if (s.area !== undefined) m.area = s.area * r * r;
  return m;
}

export function loadStoredMeasurements(
  key: string,
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): StoredMeasurement[] {
  return (read(storage)[key]?.items ?? []).filter(valid);
}

/** Keeps the measurements of one file (an empty list removes them); the files used longest ago make room. */
export function saveStoredMeasurements(
  key: string,
  items: StoredMeasurement[],
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = globalThis.localStorage,
): boolean {
  if (!storage) return false;
  const store = read(storage);
  const had = key in store;
  delete store[key]; // saved last, so of equal age it counts as the newest
  if (items.length === 0 && !had) return true;
  if (items.length > 0) store[key] = { t: Date.now(), items: items.slice(-MAX_PER_FILE) };
  const order = Object.keys(store);
  const others = order.filter((k) => k !== key).sort((a, b) => store[b].t - store[a].t || order.indexOf(b) - order.indexOf(a));
  for (const k of others.slice(MAX_FILES)) delete store[k];
  let json = JSON.stringify(store);
  // the files used longest ago make room, so the store never grows past what is left of the origin's room
  for (const k of [...others].reverse()) {
    if (json.length <= MAX_BYTES) break;
    delete store[k];
    json = JSON.stringify(store);
  }
  try {
    storage.setItem(MEASUREMENTS_KEY, json);
    return true;
  } catch {
    return false;
  }
}
