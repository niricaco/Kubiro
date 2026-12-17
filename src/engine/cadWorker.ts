/// <reference lib="webworker" />
// Web Worker: reads .dwg / .dxf with LibreDWG (WASM, GPL-3.0-or-later) and converts the drawing
// into coloured line segments grouped by CAD layer. Runs off the main thread so large drawings
// never freeze the UI. All data stays in the browser.
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import type { DwgDatabase, DwgEntity } from '@mlightcad/libredwg-web';
import { cleanCadText } from './cadTextClean';
import { fixUnitScaledInserts } from './cadUnitFix';

export interface CadWorkerRequest {
  buffer: ArrayBuffer;
  isDxf: boolean;
}

/** One line of text, already placed in three.js coordinates (drawing units). */
export interface CadTextItem {
  s: string;
  /** Anchor (baseline start for ha 0). */
  o: [number, number, number];
  /** Local X / Y axes, already multiplied by the text height (X also by the width factor). */
  x: [number, number, number];
  y: [number, number, number];
  /** Horizontal alignment: 0 left, 1 centre, 2 right. */
  ha: 0 | 1 | 2;
  /** Target length of the string along X in drawing units (PDF text items): the glyphs are fitted to it. */
  w?: number;
  rgb: [number, number, number];
  /** Index of the entity this text belongs to (see CadEntityInfo). */
  e?: number;
}

/** What the user sees in the properties panel for one top-level drawing entity (a pick unit). */
export interface CadEntityInfo {
  t: string;
  h?: string;
  l: string;
  /** Colour description: "ByLayer", "ACI 5" or "#RRGGBB". */
  c?: string;
  lt?: string;
  lw?: number;
  /** Total length of the drawn lines, drawing units. */
  len?: number;
  /** Area, drawing units squared (circle, closed polyline). */
  area?: number;
  /** Radius, drawing units. */
  r?: number;
  /** Text content. */
  txt?: string;
  /** Block name (INSERT). */
  blk?: string;
  /** Block attributes (tag, value). */
  at?: [string, string][];
  /** Insertion / anchor point, drawing units (CAD axes). */
  pos?: [number, number, number];
  /** Number of vertices. */
  n?: number;
  closed?: boolean;
  /** Rotation (degrees) and scale of an INSERT. */
  rot?: number;
  sc?: [number, number, number];
}

export interface CadFileDiag {
  /** Model-space entity count per type (top level, before block expansion). */
  typeCounts: Record<string, number>;
  /** Line segments produced per entity type (after block expansion). */
  segmentsByType: Record<string, number>;
  insertCount: number;
  /** Block INSERTs whose unit-conversion scale was ignored (content already in host coordinates). */
  unitScaleIgnored?: string[];
  blockCount: number;
  blockEntityTotal: number;
  paperSpaceEntities: number;
  layerCount: number;
  hiddenLayerCount: number;
  textItems: number;
  pointCount: number;
  header: { insUnits?: number; extMin?: unknown; extMax?: unknown; limMin?: unknown; limMax?: unknown; pdSize?: number };
}

export interface CadLayerResult {
  name: string;
  /** Vertex pairs, Y-up three.js coordinates in drawing units: (x, z, -y) of the CAD point. */
  positions: Float32Array;
  /** RGB 0..1 per vertex. */
  /** 0..1 floats (DWG) or 0..255 bytes (PDF pages: a quarter of the memory); cadParser normalises both. */
  colors: Float32Array | Uint8Array;
  texts: CadTextItem[];
  /** Entity index per line segment. */
  ent: Uint32Array;
}

export type CadWorkerResponse =
  | { type: 'progress'; stage: string; percent: number }
  | {
      type: 'done';
      layers: CadLayerResult[];
      entities: CadEntityInfo[];
      insUnits: number;
      entityCount: number;
      skipped: Record<string, number>;
      /** True when the drawing exceeded the segment limit and the rest was dropped. */
      truncated: boolean;
      /** Structure statistics of the file (no names or text content), for the diagnostics report. */
      diag: CadFileDiag;
    }
  | { type: 'error'; message: string };

type Vec3 = { x: number; y: number; z: number };
type Mat = number[]; // 4x4 column-major

const ident = (): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}
const translate = (x: number, y: number, z: number): Mat => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const scaleM = (x: number, y: number, z: number): Mat => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const rotZ = (a: number): Mat => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};
function apply(m: Mat, x: number, y: number, z0: number): Vec3 {
  const z = z0 || 0; // 2D entities (SOLID, 3DFACE, DIMENSION points, ...) carry no Z
  return {
    x: m[0] * x + m[4] * y + m[8] * z + m[12],
    y: m[1] * x + m[5] * y + m[9] * z + m[13],
    z: m[2] * x + m[6] * y + m[10] * z + m[14],
  };
}

/** Object coordinate system (arbitrary axis algorithm) for entities with an extrusion direction. */
function ocsMatrix(n?: Vec3): Mat {
  // A zero extrusion vector (seen in some files) means "not set", not "collapse everything to the origin"
  if (!n || Math.hypot(n.x, n.y, n.z) < 1e-9 || (Math.abs(n.x) < 1e-9 && Math.abs(n.y) < 1e-9 && Math.abs(n.z - 1) < 1e-9)) return ident();
  const len = Math.hypot(n.x, n.y, n.z) || 1;
  const nx = n.x / len;
  const ny = n.y / len;
  const nz = n.z / len;
  let ax: Vec3;
  if (Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64) {
    // Wy x N
    ax = { x: nz, y: 0, z: -nx };
  } else {
    // Wz x N
    ax = { x: -ny, y: nx, z: 0 };
  }
  const al = Math.hypot(ax.x, ax.y, ax.z) || 1;
  ax = { x: ax.x / al, y: ax.y / al, z: ax.z / al };
  const ay = { x: ny * ax.z - nz * ax.y, y: nz * ax.x - nx * ax.z, z: nx * ax.y - ny * ax.x };
  return [ax.x, ax.y, ax.z, 0, ay.x, ay.y, ay.z, 0, nx, ny, nz, 0, 0, 0, 0, 1];
}

// AutoCAD Color Index -> RGB (0..255). 1-9 explicit, 10-249 generated, 250-255 greys.
function aciToRgb(i: number): [number, number, number] {
  const base: Record<number, [number, number, number]> = {
    1: [255, 0, 0],
    2: [255, 255, 0],
    3: [0, 255, 0],
    4: [0, 255, 255],
    5: [0, 0, 255],
    6: [255, 0, 255],
    7: [229, 231, 235], // white/black: light grey so it reads on dark backgrounds
    8: [128, 128, 128],
    9: [192, 192, 192],
  };
  if (base[i]) return base[i];
  if (i >= 250 && i <= 255) {
    const g = [0x33, 0x5b, 0x84, 0xad, 0xd6, 0xff][i - 250];
    return [g, g, g];
  }
  if (i >= 10 && i <= 249) {
    const hue = (Math.floor((i - 10) / 10) * 15) / 360;
    const pos = (i - 10) % 10;
    const sat = pos % 2 === 0 ? 1 : 0.5;
    const val = [1, 1, 0.65, 0.65, 0.5, 0.5, 0.3, 0.3, 0.15, 0.15][pos];
    const f = (n: number) => {
      const k = (n + hue * 6) % 6;
      return val - val * sat * Math.max(0, Math.min(k, 4 - k, 1));
    };
    return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
  }
  return [229, 231, 235];
}

/** Black / very dark CAD colours would vanish on the dark viewport: show them light grey instead. */
function legible(rgb: [number, number, number]): [number, number, number] {
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  return lum < 0.22 ? [229, 231, 235] : rgb;
}

/** Growable Float32Array (doubles when full): 4 bytes per value instead of 8 for number[]. */
const polyArea = (v: { x: number; y: number }[]): number => {
  let a = 0;
  for (let i = 0; i < v.length; i++) {
    const p = v[i];
    const q = v[(i + 1) % v.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
};

/** Properties of a top-level entity for the properties panel (bulge arcs ignored in the area). */
function describeEntity(raw: Record<string, unknown>): CadEntityInfo {
  const type = String(raw.type ?? '?');
  const info: CadEntityInfo = { t: type, l: typeof raw.layer === 'string' ? raw.layer : '0' };
  if (raw.handle !== undefined && raw.handle !== null && raw.handle !== '') info.h = String(raw.handle).toUpperCase();
  const ci = raw.colorIndex;
  if (typeof raw.color === 'number' && raw.color > 0 && raw.color <= 0xffffff) {
    info.c = `#${raw.color.toString(16).padStart(6, '0').toUpperCase()}`;
  } else if (ci === 256 || ci === undefined) info.c = 'ByLayer';
  else if (ci === 0) info.c = 'ByBlock';
  else info.c = `ACI ${String(ci)}`;
  if (typeof raw.lineType === 'string' && raw.lineType) info.lt = raw.lineType;
  if (typeof raw.lineweight === 'number') info.lw = raw.lineweight;
  const pt = (v: unknown): [number, number, number] | undefined => {
    const o = v as { x?: number; y?: number; z?: number } | undefined;
    return o && typeof o.x === 'number' && typeof o.y === 'number' ? [o.x, o.y, o.z ?? 0] : undefined;
  };
  switch (type) {
    case 'LINE':
      info.pos = pt(raw.startPoint);
      break;
    case 'CIRCLE':
      info.pos = pt(raw.center);
      info.r = raw.radius as number;
      info.area = Math.PI * (raw.radius as number) ** 2;
      break;
    case 'ARC':
      info.pos = pt(raw.center);
      info.r = raw.radius as number;
      break;
    case 'LWPOLYLINE':
    case 'POLYLINE2D':
    case 'POLYLINE3D': {
      const v = (raw.vertices as { x: number; y: number }[] | undefined) ?? [];
      info.n = v.length;
      const f = raw.flag as number;
      info.closed = type === 'LWPOLYLINE' ? (f & 512) !== 0 : (f & 1) === 1;
      if (info.closed && v.length > 2) info.area = polyArea(v);
      info.pos = v.length ? [v[0].x, v[0].y, 0] : undefined;
      break;
    }
    case 'TEXT':
      info.txt = String(raw.text ?? '');
      info.pos = pt(raw.startPoint);
      break;
    case 'MTEXT':
      info.txt = cleanCadText(String(raw.text ?? ''), true).join('\n');
      info.pos = pt(raw.insertionPoint);
      break;
    case 'DIMENSION':
      info.txt = String(raw.text ?? '') || undefined;
      info.pos = pt(raw.definitionPoint);
      break;
    case 'INSERT': {
      info.blk = String(raw.name ?? '');
      info.pos = pt(raw.insertionPoint);
      info.rot = ((raw.rotation as number) || 0) * (180 / Math.PI);
      info.sc = [(raw.xScale as number) || 1, (raw.yScale as number) || 1, (raw.zScale as number) || 1];
      const at: [string, string][] = [];
      for (const a of (raw.attribs as Record<string, unknown>[] | undefined) ?? []) {
        const t = a.text as Record<string, unknown> | undefined;
        const tag = String(a.tag ?? (t && t.tag) ?? '');
        const val = t && typeof t === 'object' ? String(t.text ?? '') : '';
        if (tag || val) at.push([tag, val]);
      }
      if (at.length) info.at = at;
      break;
    }
    case 'POINT':
      info.pos = pt(raw.position);
      break;
    default:
      break;
  }
  return info;
}

class UBuf {
  arr = new Uint32Array(2048);
  n = 0;
  push(v: number) {
    if (this.n >= this.arr.length) {
      const bigger = new Uint32Array(this.arr.length * 2);
      bigger.set(this.arr);
      this.arr = bigger;
    }
    this.arr[this.n++] = v;
  }
  finish(): Uint32Array {
    return this.arr.slice(0, this.n);
  }
}

class FBuf {
  arr = new Float32Array(4096);
  n = 0;
  push6(a: number, b: number, c: number, d: number, e: number, f: number) {
    if (this.n + 6 > this.arr.length) {
      const bigger = new Float32Array(this.arr.length * 2);
      bigger.set(this.arr);
      this.arr = bigger;
    }
    const x = this.arr;
    const i = this.n;
    x[i] = a;
    x[i + 1] = b;
    x[i + 2] = c;
    x[i + 3] = d;
    x[i + 4] = e;
    x[i + 5] = f;
    this.n += 6;
  }
  finish(): Float32Array {
    return this.arr.slice(0, this.n);
  }
}

interface LayerBuf {
  pos: FBuf;
  col: FBuf;
  texts: CadTextItem[];
  ent: UBuf;
}
const MAX_ENTITIES = 600_000;
const LINEAR = new Set(['LINE', 'LWPOLYLINE', 'POLYLINE2D', 'POLYLINE3D', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE']);
const MAX_TEXTS = 100_000;
/** Types that are deliberately not drawn and not worth a warning. */
const SILENT_TYPES = new Set(['VIEWPORT', 'ATTDEF', 'ATTRIB']);

interface Ctx {
  depth: number;
  insertLayer?: string;
  parentColor?: [number, number, number];
}

// 4M segments = ~96 MB of Float32 data (positions + colours) inside the worker
const MAX_SEGMENTS = 4_000_000;
const ARC_STEP = Math.PI / 36; // 5 degrees

type Emit = (msg: CadWorkerResponse, transfer?: Transferable[]) => void;

/**
 * Converts one drawing; progress and the result go through `post`. The browser runs it in a Web Worker (below),
 * the command line tools (src/cli) call it directly in Node.
 */
export async function convertCad(req: CadWorkerRequest, post: Emit): Promise<void> {
  post({ type: 'progress', stage: 'init', percent: 5 });
  // The WASM binary is bundled by Vite as a hashed asset next to the worker script.
  const libredwg = await LibreDwg.create();
  post({ type: 'progress', stage: 'read', percent: 20 });
  const ptr = libredwg.dwg_read_data(req.buffer, req.isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
  if (ptr === undefined || ptr === null) throw new Error('Unreadable drawing');
  post({ type: 'progress', stage: 'convert', percent: 45 });
  const db: DwgDatabase = libredwg.convert(ptr);
  try {
    libredwg.dwg_free(ptr);
  } catch {
    // ignore
  }
  post({ type: 'progress', stage: 'geometry', percent: 65 });

  const layerInfo = new Map<string, { rgb: [number, number, number]; hidden: boolean }>();
  for (const l of db.tables?.LAYER?.entries ?? []) {
    const rgb: [number, number, number] =
      l.colorIndex >= 1 && l.colorIndex <= 255
        ? aciToRgb(l.colorIndex)
        : l.color && l.color !== 16777215
          ? [(l.color >> 16) & 255, (l.color >> 8) & 255, l.color & 255]
          : aciToRgb(7);
    layerInfo.set(l.name, { rgb, hidden: !!(l.off || l.frozen) });
  }
  const blocks = new Map<string, DwgEntity[]>();
  for (const b of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (!b.name || b.name.startsWith('*Model_Space') || b.name.startsWith('*Paper_Space')) continue;
    blocks.set(b.name, b.entities ?? []);
  }

  const layers = new Map<string, LayerBuf>();
  let currentType = '';
  let curEnt = 0;
  let segLen = 0;
  const entities: CadEntityInfo[] = [];
  const segmentsByType: Record<string, number> = {};
  const ext = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const getBuf = (layer: string): LayerBuf => {
    let b = layers.get(layer);
    if (!b) {
      b = { pos: new FBuf(), col: new FBuf(), texts: [], ent: new UBuf() };
      layers.set(layer, b);
    }
    return b;
  };
  let textCount = 0;
  const pointList: { ent: number; layer: string; rgb: [number, number, number]; x: number; y: number; z: number }[] = [];
  const skipped: Record<string, number> = {};
  let segmentCount = 0;
  let truncated = false;
  let entityCount = 0;

  const seg = (layer: string, rgb: [number, number, number], m: Mat, a: Vec3, b: Vec3) => {
    if (segmentCount >= MAX_SEGMENTS) {
      truncated = true;
      return;
    }
    let buf = layers.get(layer);
    if (!buf) {
      buf = { pos: new FBuf(), col: new FBuf(), texts: [], ent: new UBuf() };
      layers.set(layer, buf);
    }
    const p = apply(m, a.x, a.y, a.z);
    const q = apply(m, b.x, b.y, b.z);
    // A single non-finite or absurd coordinate would poison the bounding box (camera at NaN = empty view)
    if (!(Math.abs(p.x) < 1e12 && Math.abs(p.y) < 1e12 && Math.abs(p.z) < 1e12 && Math.abs(q.x) < 1e12 && Math.abs(q.y) < 1e12 && Math.abs(q.z) < 1e12)) {
      const k = `invalid ${currentType}`;
      skipped[k] = (skipped[k] ?? 0) + 1;
      return;
    }
    ext.minX = Math.min(ext.minX, p.x, q.x);
    ext.maxX = Math.max(ext.maxX, p.x, q.x);
    ext.minY = Math.min(ext.minY, p.y, q.y);
    ext.maxY = Math.max(ext.maxY, p.y, q.y);
    // CAD Z-up -> three.js Y-up
    buf.pos.push6(p.x, p.z, -p.y, q.x, q.z, -q.y);
    const r = rgb[0] / 255;
    const g = rgb[1] / 255;
    const bl = rgb[2] / 255;
    buf.col.push6(r, g, bl, r, g, bl);
    buf.ent.push(curEnt);
    segLen += Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    segmentCount++;
    segmentsByType[currentType] = (segmentsByType[currentType] ?? 0) + 1;
  };

  const polyline = (layer: string, rgb: [number, number, number], m: Mat, pts: Vec3[], closed: boolean) => {
    for (let i = 0; i + 1 < pts.length; i++) seg(layer, rgb, m, pts[i], pts[i + 1]);
    if (closed && pts.length > 2) seg(layer, rgb, m, pts[pts.length - 1], pts[0]);
  };

  const arcPoints = (cx: number, cy: number, z: number, rx: number, ry: number, rot: number, a0: number, a1: number): Vec3[] => {
    let sweep = a1 - a0;
    while (sweep <= 0) sweep += Math.PI * 2;
    const n = Math.max(4, Math.ceil(sweep / ARC_STEP));
    const pts: Vec3[] = [];
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    for (let i = 0; i <= n; i++) {
      const a = a0 + (sweep * i) / n;
      const lx = Math.cos(a) * rx;
      const ly = Math.sin(a) * ry;
      pts.push({ x: cx + lx * cr - ly * sr, y: cy + lx * sr + ly * cr, z });
    }
    return pts;
  };

  // Polyline segment with bulge -> arc points (excluding the start point)
  const bulgePoints = (p0: Vec3, p1: Vec3, bulge: number): Vec3[] => {
    if (!bulge || Math.abs(bulge) < 1e-9) return [p1];
    const theta = 4 * Math.atan(bulge);
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const chord = Math.hypot(dx, dy);
    if (chord < 1e-12) return [p1];
    const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
    const mx = (p0.x + p1.x) / 2;
    const my = (p0.y + p1.y) / 2;
    const h = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2));
    const sign = bulge > 0 ? 1 : -1;
    const side = Math.abs(theta) > Math.PI ? -sign : sign;
    const cx = mx - (side * h * dy) / chord;
    const cy = my + (side * h * dx) / chord;
    const a0 = Math.atan2(p0.y - cy, p0.x - cx);
    const n = Math.max(2, Math.ceil(Math.abs(theta) / ARC_STEP));
    const out: Vec3[] = [];
    for (let i = 1; i <= n; i++) {
      const a = a0 + (theta * i) / n;
      out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, z: p0.z + ((p1.z - p0.z) * i) / n });
    }
    return out;
  };

  const lin = (m: Mat, x: number, y: number): [number, number, number] => {
    // direction (no translation) in three.js coordinates
    const dx = m[0] * x + m[4] * y;
    const dy = m[1] * x + m[5] * y;
    const dz = m[2] * x + m[6] * y;
    return [dx, dz, -dy];
  };

  /** Places lines of text in the drawing plane. `va`: 0 baseline, 1 bottom, 2 middle, 3 top (of the whole block). */
  const emitText = (
    layer: string,
    rgb: [number, number, number],
    m: Mat,
    origin: Vec3,
    rot: number,
    h: number,
    wf: number,
    ha: 0 | 1 | 2,
    va: number,
    lines: string[]
  ) => {
    if (!(h > 0) || !Number.isFinite(h) || lines.length === 0) return;
    if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y) || !Number.isFinite(rot)) return;
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const ls = 1.6; // line pitch in text heights
    const total = h + (lines.length - 1) * ls * h;
    let first = 0; // baseline of the first line, relative to the anchor
    if (va === 3) first = -h;
    else if (va === 2) first = total / 2 - h;
    else if (va === 1 && lines.length > 1) first = (lines.length - 1) * ls * h;
    const ax = lin(m, c, sn);
    const ay = lin(m, -sn, c);
    const buf = getBuf(layer);
    lines.forEach((line, i) => {
      if (textCount >= MAX_TEXTS) {
        skipped['text (limit)'] = (skipped['text (limit)'] ?? 0) + 1;
        return;
      }
      const dy = first - i * ls * h;
      const w = apply(m, origin.x - sn * dy, origin.y + c * dy, origin.z);
      if (!(Math.abs(w.x) < 1e12 && Math.abs(w.y) < 1e12)) return;
      ext.minX = Math.min(ext.minX, w.x);
      ext.maxX = Math.max(ext.maxX, w.x);
      ext.minY = Math.min(ext.minY, w.y);
      ext.maxY = Math.max(ext.maxY, w.y);
      buf.texts.push({
        s: line,
        o: [w.x, w.z, -w.y],
        x: [ax[0] * h * wf, ax[1] * h * wf, ax[2] * h * wf],
        y: [ay[0] * h, ay[1] * h, ay[2] * h],
        ha,
        rgb,
        e: curEnt,
      });
      textCount++;
    });
  };

  /** TEXT-like record (TEXT entity, or the text part of an ATTRIB). */
  const emitSimpleText = (layer: string, rgb: [number, number, number], m: Mat, t: Record<string, unknown>) => {
    const str = typeof t.text === 'string' ? t.text : '';
    const lines = cleanCadText(str, false);
    const start = t.startPoint as Vec3 | undefined;
    if (!start || lines.length === 0) return;
    const halign = (t.halign as number) || 0;
    const valign = (t.valign as number) || 0;
    const end = t.endPoint as Vec3 | undefined;
    const aligned = (halign === 1 || halign === 2 || halign === 4 || valign !== 0) && halign !== 3 && halign !== 5;
    const anchor = aligned && end && (end.x !== 0 || end.y !== 0) ? end : start;
    const ha: 0 | 1 | 2 = halign === 1 || halign === 4 ? 1 : halign === 2 ? 2 : 0;
    const va = halign === 4 ? 2 : valign;
    const mm = mul(m, ocsMatrix(t.extrusionDirection as Vec3 | undefined));
    emitText(
      layer,
      rgb,
      mm,
      { x: anchor.x, y: anchor.y, z: (t.elevation as number) || 0 },
      (t.rotation as number) || 0,
      (t.textHeight as number) || 0,
      (t.xScale as number) || 1,
      ha,
      va,
      lines
    );
  };

  const hatchOutline = (layer: string, rgb: [number, number, number], m: Mat, raw: Record<string, unknown>) => {
    const paths = (raw.boundaryPaths as Record<string, unknown>[]) ?? [];
    const mm = mul(m, ocsMatrix(raw.extrusionDirection as Vec3 | undefined));
    const z = (raw.elevation as number) || 0;
    for (const path of paths) {
      const verts = path.vertices as { x: number; y: number; bulge?: number }[] | undefined;
      if (verts && verts.length > 1) {
        const pts: Vec3[] = [];
        const closed = path.isClosed !== false;
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i];
          const cur = { x: v.x, y: v.y, z };
          if (i === 0) pts.push(cur);
          const nxt = i + 1 < verts.length ? verts[i + 1] : closed ? verts[0] : null;
          if (!nxt) continue;
          if (v.bulge) {
            const arc = bulgePoints(cur, { x: nxt.x, y: nxt.y, z }, v.bulge);
            if (i + 1 >= verts.length) arc.pop();
            pts.push(...arc);
          } else if (i + 1 < verts.length) pts.push({ x: nxt.x, y: nxt.y, z });
        }
        polyline(layer, rgb, mm, pts, closed);
        continue;
      }
      for (const ed of (path.edges as Record<string, unknown>[]) ?? []) {
        const et = ed.type as number;
        if (et === 1) {
          const a = ed.start as Vec3 | undefined;
          const b = ed.end as Vec3 | undefined;
          if (a && b) seg(layer, rgb, mm, { x: a.x, y: a.y, z }, { x: b.x, y: b.y, z });
        } else if (et === 2) {
          const c = ed.center as Vec3 | undefined;
          const r = ed.radius as number;
          if (!c || !(r > 0)) continue;
          let a0 = (ed.startAngle as number) || 0;
          let a1 = (ed.endAngle as number) || 0;
          if (ed.isCCW === false) [a0, a1] = [a1, a0];
          polyline(layer, rgb, mm, arcPoints(c.x, c.y, z, r, r, 0, a0, a1), false);
        } else if (et === 3) {
          const c = ed.center as Vec3 | undefined;
          const ma = (ed.majorAxisEndPoint ?? ed.endPoint) as Vec3 | undefined;
          if (!c || !ma) continue;
          const rx = Math.hypot(ma.x, ma.y);
          const ry = rx * ((ed.axisRatio as number) || (ed.minorToMajorRatio as number) || 1);
          let a0 = (ed.startAngle as number) || 0;
          let a1 = (ed.endAngle as number) || Math.PI * 2;
          if (ed.isCCW === false) [a0, a1] = [a1, a0];
          polyline(layer, rgb, mm, arcPoints(c.x, c.y, z, rx, ry, Math.atan2(ma.y, ma.x), a0, a1), false);
        } else if (et === 4) {
          const pts = ((ed.fitDatum ?? ed.controlPoints) as { x: number; y: number }[] | undefined) ?? [];
          polyline(layer, rgb, mm, pts.map((p) => ({ x: p.x, y: p.y, z })), false);
        }
      }
    }
  };

  const process = (e: DwgEntity, parent: Mat, ctx: Ctx) => {
    const raw = e as unknown as Record<string, unknown> & DwgEntity;
    if (raw.isVisible === false) return;
    const layerName = raw.layer === '0' && ctx.insertLayer ? ctx.insertLayer : raw.layer || '0';
    const info = layerInfo.get(layerName);
    if (info?.hidden) return;
    let rgb = info?.rgb ?? aciToRgb(7);
    const ci = raw.colorIndex;
    // `color` is a true colour only when set (0 is the "not set" default, not black)
    if (typeof raw.color === 'number' && raw.color > 0 && raw.color <= 0xffffff) {
      rgb = [(raw.color >> 16) & 255, (raw.color >> 8) & 255, raw.color & 255];
    } else if (ci === 0 && ctx.parentColor) {
      rgb = ctx.parentColor;
    } else if (typeof ci === 'number' && ci >= 1 && ci <= 255) {
      rgb = aciToRgb(ci);
    }
    rgb = legible(rgb);
    const type = raw.type;
    currentType = type;
    const n3 = (v: unknown): Vec3 | undefined => (v && typeof v === 'object' ? (v as Vec3) : undefined);

    switch (type) {
      case 'LINE': {
        const s = n3(raw.startPoint);
        const t = n3(raw.endPoint);
        if (s && t) seg(layerName, rgb, parent, s, t);
        break;
      }
      case 'LWPOLYLINE': {
        const verts = (raw.vertices as { x: number; y: number; bulge?: number }[]) ?? [];
        const m = mul(parent, ocsMatrix(n3(raw.extrusionDirection)));
        const elev = (raw.elevation as number) || 0;
        // LibreDWG stores the LWPOLYLINE closed bit as 512 (also for imported DXF)
        const closed = ((raw.flag as number) & 512) !== 0;
        const pts: Vec3[] = [];
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i];
          const cur = { x: v.x, y: v.y, z: elev };
          if (i === 0) pts.push(cur);
          const nextIdx = i + 1 < verts.length ? i + 1 : closed ? 0 : -1;
          if (nextIdx >= 0 && v.bulge) {
            const nv = verts[nextIdx];
            const arc = bulgePoints(cur, { x: nv.x, y: nv.y, z: elev }, v.bulge);
            if (nextIdx === 0) arc.pop(); // closing vertex equals first point
            pts.push(...arc);
          } else if (i > 0) {
            pts.push(cur);
          }
        }
        polyline(layerName, rgb, m, pts, closed);
        break;
      }
      case 'POLYLINE2D':
      case 'POLYLINE3D': {
        const verts = (raw.vertices as (Vec3 & { bulge?: number })[]) ?? [];
        const m = type === 'POLYLINE2D' ? mul(parent, ocsMatrix(n3(raw.extrusionDirection))) : parent;
        const closed = ((raw.flag as number) & 1) === 1;
        const pts: Vec3[] = [];
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i];
          const cur = { x: v.x, y: v.y, z: v.z || 0 };
          if (i === 0) {
            pts.push(cur);
            continue;
          }
          const prev = verts[i - 1];
          if (prev.bulge) pts.push(...bulgePoints({ x: prev.x, y: prev.y, z: prev.z || 0 }, cur, prev.bulge));
          else pts.push(cur);
        }
        polyline(layerName, rgb, m, pts, closed);
        break;
      }
      case 'ARC':
      case 'CIRCLE': {
        const c = n3(raw.center);
        const r = raw.radius as number;
        if (!c || !(r > 0)) break;
        const m = mul(parent, ocsMatrix(n3(raw.extrusionDirection)));
        const pts =
          type === 'CIRCLE'
            ? arcPoints(c.x, c.y, c.z, r, r, 0, 0, Math.PI * 2)
            : arcPoints(c.x, c.y, c.z, r, r, 0, raw.startAngle as number, raw.endAngle as number);
        polyline(layerName, rgb, m, pts, false);
        break;
      }
      case 'ELLIPSE': {
        const c = n3(raw.center);
        const ma = n3(raw.majorAxisEndPoint);
        if (!c || !ma) break;
        const rx = Math.hypot(ma.x, ma.y);
        const ry = rx * ((raw.axisRatio as number) || 1);
        const rot = Math.atan2(ma.y, ma.x);
        let a0 = (raw.startAngle as number) || 0;
        let a1 = (raw.endAngle as number) || Math.PI * 2;
        if (Math.abs(a1 - a0) < 1e-9) {
          a0 = 0;
          a1 = Math.PI * 2;
        }
        polyline(layerName, rgb, parent, arcPoints(c.x, c.y, c.z, rx, ry, rot, a0, a1), false);
        break;
      }
      case 'SPLINE': {
        const fit = (raw.fitPoints as Vec3[]) ?? [];
        const ctrl = (raw.controlPoints as Vec3[]) ?? [];
        const pts = fit.length >= 2 ? fit : ctrl; // control polygon is a fair preview of the curve
        polyline(layerName, rgb, parent, pts, ((raw.flag as number) & 1) === 1);
        break;
      }
      case '3DFACE': {
        const pts = [raw.corner1, raw.corner2, raw.corner3, raw.corner4].filter(Boolean).map((p) => p as Vec3);
        polyline(layerName, rgb, parent, pts, true);
        break;
      }
      case 'SOLID':
      case 'TRACE': {
        const pts = [raw.corner1, raw.corner2, raw.corner4, raw.corner3]
          .filter(Boolean)
          .map((p) => p as Vec3);
        polyline(layerName, rgb, mul(parent, ocsMatrix(n3(raw.extrusionDirection))), pts, true);
        break;
      }
      case 'INSERT': {
        if (ctx.depth >= 6) break;
        // Attribute values are placed in the space the INSERT lives in (not transformed by the block)
        for (const a of (raw.attribs as Record<string, unknown>[] | undefined) ?? []) {
          const flags = (a.flags as number) || 0;
          const t = a.text as Record<string, unknown> | undefined;
          if (flags & 1 || a.isVisible === false || !t || typeof t !== 'object') continue;
          const al = typeof a.layer === 'string' ? a.layer : layerName;
          if (layerInfo.get(al)?.hidden) continue;
          emitSimpleText(al, layerInfo.get(al)?.rgb ?? rgb, parent, t);
        }
        const block = blocks.get(raw.name as string);
        if (!block) break;
        const ip = n3(raw.insertionPoint) ?? { x: 0, y: 0, z: 0 };
        const xs = (raw.xScale as number) || 1;
        const ys = (raw.yScale as number) || 1;
        const zs = (raw.zScale as number) || 1;
        const rot = (raw.rotation as number) || 0;
        const cols = Math.max(1, (raw.columnCount as number) || 1);
        const rows = Math.max(1, (raw.rowCount as number) || 1);
        const cs = (raw.columnSpacing as number) || 0;
        const rs = (raw.rowSpacing as number) || 0;
        const base = mul(parent, ocsMatrix(n3(raw.extrusionDirection)));
        const childCtx: Ctx = {
          depth: ctx.depth + 1,
          insertLayer: layerName === '0' ? ctx.insertLayer : layerName,
          parentColor: rgb,
        };
        for (let r = 0; r < rows && r * cols < 5000; r++) {
          for (let c = 0; c < cols; c++) {
            const m = mul(
              mul(mul(base, translate(ip.x + c * cs, ip.y + r * rs, ip.z)), rotZ(rot)),
              scaleM(xs, ys, zs)
            );
            for (const child of block) process(child, m, childCtx);
          }
        }
        break;
      }
      case 'TEXT': {
        emitSimpleText(layerName, rgb, parent, raw);
        break;
      }
      case 'MTEXT': {
        const ip = n3(raw.insertionPoint);
        if (!ip) break;
        const ap = Math.min(9, Math.max(1, (raw.attachmentPoint as number) || 1));
        const col = (ap - 1) % 3;
        const row = Math.floor((ap - 1) / 3);
        const dir = n3(raw.direction);
        const rot = dir && (dir.x !== 0 || dir.y !== 0) ? Math.atan2(dir.y, dir.x) : (raw.rotation as number) || 0;
        emitText(
          layerName,
          rgb,
          mul(parent, ocsMatrix(n3(raw.extrusionDirection))),
          { x: ip.x, y: ip.y, z: ip.z || 0 },
          rot,
          (raw.textHeight as number) || 0,
          1,
          col === 0 ? 0 : col === 1 ? 1 : 2,
          row === 0 ? 3 : row === 1 ? 2 : 1,
          cleanCadText(typeof raw.text === 'string' ? raw.text : '', true)
        );
        break;
      }
      case 'POINT': {
        const pos = n3(raw.position);
        if (!pos) break;
        const w = apply(parent, pos.x, pos.y, pos.z);
        if (Number.isFinite(w.x) && Number.isFinite(w.y) && Math.abs(w.x) < 1e12 && Math.abs(w.y) < 1e12) {
          pointList.push({ ent: curEnt, layer: layerName, rgb, x: w.x, y: w.y, z: w.z });
        }
        break;
      }
      case 'HATCH': {
        hatchOutline(layerName, rgb, parent, raw);
        break;
      }
      case 'DIMENSION': {
        // A dimension is drawn by its anonymous block (lines, arrow heads, text)
        if (ctx.depth >= 6) break;
        const block = blocks.get(raw.name as string);
        if (!block) {
          skipped[type] = (skipped[type] ?? 0) + 1;
          break;
        }
        const childCtx: Ctx = { depth: ctx.depth + 1, insertLayer: layerName === '0' ? ctx.insertLayer : layerName, parentColor: rgb };
        for (const child of block) process(child, parent, childCtx);
        break;
      }
      default:
        if (!SILENT_TYPES.has(type)) skipped[type] = (skipped[type] ?? 0) + 1;
    }
  };

  const modelEntities = db.entities ?? [];
  const unitFixes = fixUnitScaledInserts(modelEntities as unknown as Record<string, unknown>[], blocks as unknown as Map<string, Record<string, unknown>[]>);
  const typeCounts: Record<string, number> = {};
  for (const e of modelEntities) {
    entityCount++;
    typeCounts[e.type] = (typeCounts[e.type] ?? 0) + 1;
    curEnt = entities.length < MAX_ENTITIES ? entities.length : MAX_ENTITIES - 1;
    segLen = 0;
    const info = describeEntity(e as unknown as Record<string, unknown>);
    if (entities.length < MAX_ENTITIES) entities.push(info);
    process(e, ident(), { depth: 0 });
    if (LINEAR.has(e.type) && segLen > 0 && entities.length <= MAX_ENTITIES) info.len = segLen;
  }

  // Points become small crosses, sized from the PDSIZE variable or the drawing extent
  if (pointList.length > 0) {
    const hdr = db.header as unknown as { PDSIZE?: number } | undefined;
    const diag = Number.isFinite(ext.minX) ? Math.hypot(ext.maxX - ext.minX, ext.maxY - ext.minY) : 0;
    const size = hdr?.PDSIZE && hdr.PDSIZE > 0 ? hdr.PDSIZE / 2 : Math.max(diag * 0.004, 1e-6);
    const id = ident();
    for (const pt of pointList) {
      curEnt = pt.ent;
      seg(pt.layer, pt.rgb, id, { x: pt.x - size, y: pt.y, z: pt.z }, { x: pt.x + size, y: pt.y, z: pt.z });
      seg(pt.layer, pt.rgb, id, { x: pt.x, y: pt.y - size, z: pt.z }, { x: pt.x, y: pt.y + size, z: pt.z });
    }
  }

  post({ type: 'progress', stage: 'pack', percent: 90 });
  const out: CadLayerResult[] = [];
  const transfer: Transferable[] = [];
  for (const [name, buf] of layers) {
    if (buf.pos.n === 0 && buf.texts.length === 0) continue;
    const positions = buf.pos.finish();
    const colors = buf.col.finish();
    const ent = buf.ent.finish();
    out.push({ name, positions, colors, texts: buf.texts, ent });
    transfer.push(positions.buffer, colors.buffer, ent.buffer);
  }
  const header = db.header as unknown as Record<string, unknown> | undefined;
  let blockEntityTotal = 0;
  let paperSpaceEntities = 0;
  for (const b of db.tables?.BLOCK_RECORD?.entries ?? []) {
    const n = b.entities?.length ?? 0;
    if (b.name?.startsWith('*Paper_Space')) paperSpaceEntities += n;
    else if (b.name && !b.name.startsWith('*Model_Space')) blockEntityTotal += n;
  }
  const diag: CadFileDiag = {
    typeCounts,
    segmentsByType,
    insertCount: typeCounts['INSERT'] ?? 0,
    blockCount: blocks.size,
    blockEntityTotal,
    paperSpaceEntities,
    layerCount: layerInfo.size,
    hiddenLayerCount: Array.from(layerInfo.values()).filter((l) => l.hidden).length,
    textItems: textCount,
    unitScaleIgnored: unitFixes.length ? unitFixes : undefined,
    pointCount: pointList.length,
    header: {
      insUnits: header?.INSUNITS as number | undefined,
      extMin: header?.EXTMIN,
      extMax: header?.EXTMAX,
      limMin: header?.LIMMIN,
      limMax: header?.LIMMAX,
      pdSize: header?.PDSIZE as number | undefined,
    },
  };
  post(
    { type: 'done', layers: out, entities, insUnits: (header?.INSUNITS as number | undefined) ?? 0, entityCount, skipped, truncated, diag },
    transfer
  );
}

const workerPost: Emit = (msg, transfer) => (self as unknown as Worker).postMessage(msg, transfer ?? []);

// Only inside a Web Worker: in Node (CLI) there is no `self` and the module is used as a library.
if (typeof self !== 'undefined') {
  self.onmessage = (ev: MessageEvent<CadWorkerRequest>) => {
    convertCad(ev.data, workerPost).catch((err) => {
      workerPost({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    });
  };
}
