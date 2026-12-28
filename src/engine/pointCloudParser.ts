import * as THREE from 'three';
import type { IfcElementRecord, LoadedIfcModel, PointColorMode } from '../types/bim';
import { MODEL_TINT_PALETTE } from '../utils/ifcCategories';
import type { Language } from '../i18n/LanguageContext';
import { en } from '../i18n/en';
import { hu } from '../i18n/hu';
import { pointLod } from './pointLod';
// the LAZ decoder (WebAssembly) is only fetched when a .laz file is opened
import lazWasmUrl from 'laz-perf/lib/laz-perf.wasm?url';
import { yieldNow } from '../utils/yieldNow';

/** Largest number of points kept in memory and drawn; bigger files are thinned out evenly while reading. */
export const MAX_POINTS = 6_000_000;

/** Points as read from a file: positions relative to `base` (file axes, Z up, file units = metres). */
export interface RawCloud {
  pos: Float32Array;
  rgb?: Uint8Array;
  intensity?: Uint16Array;
  cls?: Uint8Array;
  count: number;
  /** Points in the file (>= count when thinned). */
  total: number;
  base: [number, number, number];
  /** Set when the file's length units were not metres and the points were converted. */
  unitNote?: string;
}

/**
 * The points with finite coordinates only. A scanner marks a failed measurement as NaN (PCD files do so on purpose);
 * one such point would turn the cloud's bounds, and so the camera, into NaN. Returns the cloud and how many were left out.
 */
export function withoutInvalidPoints(raw: RawCloud): { raw: RawCloud; dropped: number } {
  const n = raw.count;
  let bad = 0;
  for (let i = 0; i < n; i++) if (!Number.isFinite(raw.pos[3 * i] + raw.pos[3 * i + 1] + raw.pos[3 * i + 2])) bad++;
  if (bad === 0) return { raw, dropped: 0 };
  const keep = n - bad;
  const pos = new Float32Array(3 * keep);
  const rgb = raw.rgb ? new Uint8Array(3 * keep) : undefined;
  const intensity = raw.intensity ? new Uint16Array(keep) : undefined;
  const cls = raw.cls ? new Uint8Array(keep) : undefined;
  let k = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(raw.pos[3 * i] + raw.pos[3 * i + 1] + raw.pos[3 * i + 2])) continue;
    pos[3 * k] = raw.pos[3 * i];
    pos[3 * k + 1] = raw.pos[3 * i + 1];
    pos[3 * k + 2] = raw.pos[3 * i + 2];
    if (rgb && raw.rgb) {
      rgb[3 * k] = raw.rgb[3 * i];
      rgb[3 * k + 1] = raw.rgb[3 * i + 1];
      rgb[3 * k + 2] = raw.rgb[3 * i + 2];
    }
    if (intensity && raw.intensity) intensity[k] = raw.intensity[i];
    if (cls && raw.cls) cls[k] = raw.cls[i];
    k++;
  }
  return { raw: { ...raw, pos, rgb, intensity, cls, count: keep, total: Math.max(keep, raw.total - bad) }, dropped: bad };
}

// ---------------------------------------------------------------------------------------------
// growable point store (thins itself by half whenever it is full: keeps an even sample)
// ---------------------------------------------------------------------------------------------
class PointStore {
  pos = new Float32Array(3 * 1024);
  rgb: Uint16Array | null = null;
  intensity: Uint16Array | null = null;
  cls: Uint8Array | null = null;
  n = 0;
  stride = 1;
  seen = 0;
  base: [number, number, number] | null = null;
  constructor(
    private cap: number,
    private wantRgb: boolean,
    private wantIntensity: boolean,
    private wantCls: boolean
  ) {
    if (wantRgb) this.rgb = new Uint16Array(3 * 1024);
    if (wantIntensity) this.intensity = new Uint16Array(1024);
    if (wantCls) this.cls = new Uint8Array(1024);
  }
  private grow() {
    const cap = this.pos.length / 3;
    const next = cap * 2;
    const g = <T extends Float32Array | Uint8Array | Uint16Array>(a: T, k: number): T => {
      const b = new (a.constructor as new (n: number) => T)(next * k);
      b.set(a);
      return b;
    };
    this.pos = g(this.pos, 3);
    if (this.rgb) this.rgb = g(this.rgb, 3);
    if (this.intensity) this.intensity = g(this.intensity, 1);
    if (this.cls) this.cls = g(this.cls, 1);
  }
  private halve() {
    let w = 0;
    for (let r = 0; r < this.n; r += 2, w++) {
      this.pos[3 * w] = this.pos[3 * r];
      this.pos[3 * w + 1] = this.pos[3 * r + 1];
      this.pos[3 * w + 2] = this.pos[3 * r + 2];
      if (this.rgb) {
        this.rgb[3 * w] = this.rgb[3 * r];
        this.rgb[3 * w + 1] = this.rgb[3 * r + 1];
        this.rgb[3 * w + 2] = this.rgb[3 * r + 2];
      }
      if (this.intensity) this.intensity[w] = this.intensity[r];
      if (this.cls) this.cls[w] = this.cls[r];
    }
    this.n = w;
    this.stride *= 2;
  }
  add(x: number, y: number, z: number, r = 0, g = 0, b = 0, intensity = 0, cls = 0) {
    this.seen++;
    if ((this.seen - 1) % this.stride !== 0) return;
    if (!this.base) this.base = [Math.round(x), Math.round(y), Math.round(z)];
    if (this.n >= this.cap) this.halve();
    if (this.n * 3 >= this.pos.length) this.grow();
    const i = this.n++;
    this.pos[3 * i] = x - this.base[0];
    this.pos[3 * i + 1] = y - this.base[1];
    this.pos[3 * i + 2] = z - this.base[2];
    if (this.rgb) {
      this.rgb[3 * i] = r;
      this.rgb[3 * i + 1] = g;
      this.rgb[3 * i + 2] = b;
    }
    if (this.intensity) this.intensity[i] = intensity;
    if (this.cls) this.cls[i] = cls;
  }
  finish(): RawCloud {
    let rgb8: Uint8Array | undefined;
    if (this.rgb) {
      const src = this.rgb.subarray(0, 3 * this.n);
      let mx = 0;
      for (let i = 0; i < src.length; i++) if (src[i] > mx) mx = src[i];
      // colours are 16 bit in LAS; files that only use 0..255 are left as they are
      const shift = mx > 255 ? 8 : 0;
      rgb8 = new Uint8Array(src.length);
      for (let i = 0; i < src.length; i++) rgb8[i] = src[i] >> shift;
    }
    return {
      pos: this.pos.subarray(0, 3 * this.n),
      rgb: rgb8,
      intensity: this.intensity?.subarray(0, this.n),
      cls: this.cls?.subarray(0, this.n),
      count: this.n,
      total: this.seen,
      base: this.base ?? [0, 0, 0],
    };
  }
}

// ---------------------------------------------------------------------------------------------
// LAS / LAZ
// ---------------------------------------------------------------------------------------------
const LAS_RGB_OFFSET: Record<number, number> = { 2: 20, 3: 28, 5: 28, 7: 30, 8: 30, 10: 30 };

interface LasHeader {
  offsetToPoints: number;
  format: number;
  compressed: boolean;
  recLen: number;
  count: number;
  scale: [number, number, number];
  offset: [number, number, number];
}

function readLasHeader(dv: DataView): LasHeader {
  if (dv.byteLength < 227 || dv.getUint32(0, true) !== 0x4653414c) throw new Error('Not a LAS/LAZ file');
  const minor = dv.getUint8(25);
  const fmtByte = dv.getUint8(104);
  let count = dv.getUint32(107, true);
  if (minor >= 4 && dv.byteLength >= 375) {
    const big = Number(dv.getBigUint64(247, true));
    if (big > 0) count = big;
  }
  return {
    offsetToPoints: dv.getUint32(96, true),
    format: fmtByte & 0x3f,
    compressed: (fmtByte & 0xc0) !== 0,
    recLen: dv.getUint16(105, true),
    count,
    scale: [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)],
    offset: [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)],
  };
}

/** Decoding millions of points: let the page paint and stay responsive every so often. */
const YIELD_EVERY = 250_000;
const yieldToUi = yieldNow;

/** Length units declared in the LAS variable length records (GeoTIFF keys or a WKT string): metres per unit. */
export function lasUnits(dv: DataView): { h: number; v: number; note?: string } {
  const FOOT = 0.3048;
  const USFOOT = 1200 / 3937;
  const byCode = (c: number) => (c === 9002 ? FOOT : c === 9003 ? USFOOT : 1);
  const res = { h: 1, v: 1 } as { h: number; v: number; note?: string };
  let vSet = false;
  try {
    const headerSize = dv.getUint16(94, true);
    const nVlr = dv.getUint32(100, true);
    const dataStart = dv.getUint32(96, true);
    let o = headerSize;
    for (let i = 0; i < nVlr && o + 54 <= dataStart; i++) {
      const rid = dv.getUint16(o + 18, true);
      const len = dv.getUint16(o + 20, true);
      const body = o + 54;
      if (body + len > dv.byteLength) break;
      if (rid === 34735 && len >= 8) {
        const nKeys = dv.getUint16(body + 6, true);
        for (let k = 0; k < nKeys && 8 + 8 * (k + 1) <= len; k++) {
          const ko = body + 8 + 8 * k;
          const key = dv.getUint16(ko, true);
          const val = dv.getUint16(ko + 6, true);
          if (key === 3076) res.h = byCode(val); // ProjLinearUnitsGeoKey
          if (key === 4099) {
            res.v = byCode(val); // VerticalUnitsGeoKey
            vSet = true;
          }
        }
      } else if (rid === 2112) {
        // OGC WKT: the LAST UNIT[...] of a vertical/projected CS names the linear unit
        let wkt = '';
        for (let k = 0; k < len; k++) wkt += String.fromCharCode(dv.getUint8(body + k));
        const m = [...wkt.matchAll(/UNIT\["([^"]+)"/gi)].map((x) => x[1].toLowerCase());
        const lin = m.filter((u) => !/degree|radian/.test(u));
        const u = lin[0] ?? '';
        const f = /survey/.test(u) ? USFOOT : /foot|feet|ft/.test(u) ? FOOT : 1;
        if (f !== 1) {
          res.h = f;
          res.v = lin[lin.length - 1] && /survey/.test(lin[lin.length - 1]) ? USFOOT : /foot|feet|ft/.test(lin[lin.length - 1] ?? '') ? FOOT : f;
        }
      }
      o = body + len;
    }
  } catch {
    /* unreadable records: assume metres */
  }
  // no vertical unit declared: heights use the horizontal one
  if (!vSet && res.v === 1) res.v = res.h;
  if (res.h !== 1 || res.v !== 1) {
    const name = (f: number) => (f === 1 ? 'm' : Math.abs(f - FOOT) < 1e-9 ? 'ft' : 'US ft');
    res.note = `${name(res.h)}${res.v !== res.h ? ` / ${name(res.v)}` : ''}`;
  }
  return res;
}

export async function parseLas(buffer: Uint8Array): Promise<RawCloud> {
  const dv = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const h = readLasHeader(dv);
  const units = lasUnits(dv);
  const rgbAt = LAS_RGB_OFFSET[h.format];
  const store = new PointStore(MAX_POINTS, rgbAt !== undefined, true, true);
  const stride = Math.max(1, Math.ceil(h.count / MAX_POINTS));
  // the loops below already skip by `stride`: the store itself keeps every point it is given (stride 1)
  const isNew = h.format >= 6;
  const emit = (rec: DataView, o: number) => {
    const x = (rec.getInt32(o, true) * h.scale[0] + h.offset[0]) * units.h;
    const y = (rec.getInt32(o + 4, true) * h.scale[1] + h.offset[1]) * units.h;
    const z = (rec.getInt32(o + 8, true) * h.scale[2] + h.offset[2]) * units.v;
    const inten = rec.getUint16(o + 12, true);
    const cls = isNew ? rec.getUint8(o + 16) : rec.getUint8(o + 15) & 0x1f;
    let r = 0;
    let g = 0;
    let b = 0;
    if (rgbAt !== undefined) {
      const r0 = rec.getUint16(o + rgbAt, true);
      const g0 = rec.getUint16(o + rgbAt + 2, true);
      const b0 = rec.getUint16(o + rgbAt + 4, true);
      r = r0;
      g = g0;
      b = b0;
    }
    store.add(x, y, z, r, g, b, inten, cls);
  };
  if (!h.compressed) {
    const n = Math.min(h.count, Math.floor((buffer.byteLength - h.offsetToPoints) / h.recLen));
    for (let i = 0; i < n; i += stride) {
      emit(dv, h.offsetToPoints + i * h.recLen);
      if (i % (YIELD_EVERY * stride) === 0 && i > 0) await yieldToUi();
    }
    store.seen = n;
  } else {
    const lazMod = await import('laz-perf/lib/laz-perf.js');
    const createLazPerf = lazMod.default as unknown as (o: { locateFile: () => string }) => Promise<{
      LASZip: new () => { open(p: number, l: number): void; getPoint(d: number): void; getCount(): number; delete(): void };
      _malloc(n: number): number;
      _free(p: number): void;
      HEAPU8: Uint8Array;
    }>;
    const laz = await createLazPerf({ locateFile: () => lazWasmUrl });
    const filePtr = laz._malloc(buffer.byteLength);
    laz.HEAPU8.set(buffer, filePtr);
    const dec = new laz.LASZip();
    const recPtr = laz._malloc(h.recLen);
    try {
      dec.open(filePtr, buffer.byteLength);
      const n = Math.min(h.count || dec.getCount(), dec.getCount());
      let heap = laz.HEAPU8.buffer;
      let view = new DataView(heap);
      for (let i = 0; i < n; i++) {
        dec.getPoint(recPtr);
        if (i % YIELD_EVERY === 0 && i > 0) await yieldToUi();
        if (i % stride !== 0) continue;
        // the wasm heap can be replaced when it grows: re-create the view only then (no copy per point)
        if (laz.HEAPU8.buffer !== heap) {
          heap = laz.HEAPU8.buffer;
          view = new DataView(heap);
        }
        emit(view, recPtr);
      }
      store.seen = n;
    } finally {
      dec.delete();
      laz._free(recPtr);
      laz._free(filePtr);
    }
  }
  const out = store.finish();
  if (units.note) out.unitNote = units.note;
  return out;
}

// ---------------------------------------------------------------------------------------------
// text formats: XYZ / PTS / TXT / CSV-like (x y z [intensity] [r g b])
// ---------------------------------------------------------------------------------------------
export function parseXyzText(buffer: Uint8Array): RawCloud {
  const n = buffer.length;
  const vals = new Float64Array(16);
  let cols = 0;
  let layout: 'xyz' | 'xyzi' | 'xyzrgb' | 'xyzirgb' | null = null;
  const store = new PointStore(MAX_POINTS, true, true, false);
  let hasRgb = false;
  let hasIntensity = false;
  let i = 0;
  let maxIntensity = 0;
  const flush = () => {
    if (cols >= 3 && !(cols === 1)) {
      if (!layout) {
        if (cols >= 7) layout = 'xyzirgb';
        else if (cols === 6) {
          const rgbLike = [3, 4, 5].every((k) => vals[k] >= 0 && vals[k] <= 255 && Number.isInteger(vals[k]));
          layout = rgbLike ? 'xyzrgb' : 'xyz';
        } else if (cols === 4) layout = 'xyzi';
        else layout = 'xyz';
        hasRgb = layout === 'xyzrgb' || layout === 'xyzirgb';
        hasIntensity = layout === 'xyzi' || layout === 'xyzirgb';
      }
      let r = 0;
      let g = 0;
      let b = 0;
      let inten = 0;
      if (layout === 'xyzi') inten = vals[3];
      if (layout === 'xyzrgb') [r, g, b] = [vals[3], vals[4], vals[5]];
      if (layout === 'xyzirgb' && cols >= 7) {
        inten = vals[3];
        [r, g, b] = [vals[4], vals[5], vals[6]];
      }
      if (inten > maxIntensity) maxIntensity = inten;
      store.add(vals[0], vals[1], vals[2], r, g, b, inten);
    }
    cols = 0;
  };
  while (i < n) {
    const c = buffer[i];
    if (c === 10 || c === 13) {
      flush();
      i++;
      continue;
    }
    if (c === 32 || c === 9 || c === 44 || c === 59) {
      i++;
      continue;
    }
    // number start (sign, digit or dot); anything else (header text) poisons the rest of the line
    if (c === 45 || c === 43 || c === 46 || (c >= 48 && c <= 57)) {
      let sign = 1;
      if (c === 45) {
        sign = -1;
        i++;
      } else if (c === 43) i++;
      let v = 0;
      while (i < n && buffer[i] >= 48 && buffer[i] <= 57) v = v * 10 + (buffer[i++] - 48);
      if (i < n && buffer[i] === 46) {
        i++;
        let f = 0.1;
        while (i < n && buffer[i] >= 48 && buffer[i] <= 57) {
          v += (buffer[i++] - 48) * f;
          f /= 10;
        }
      }
      if (i < n && (buffer[i] === 101 || buffer[i] === 69)) {
        i++;
        let es = 1;
        if (buffer[i] === 45) {
          es = -1;
          i++;
        } else if (buffer[i] === 43) i++;
        let e = 0;
        while (i < n && buffer[i] >= 48 && buffer[i] <= 57) e = e * 10 + (buffer[i++] - 48);
        v *= Math.pow(10, es * e);
      }
      if (cols < 16) vals[cols++] = sign * v;
    } else {
      // text token: skip the whole line
      while (i < n && buffer[i] !== 10 && buffer[i] !== 13) i++;
      cols = 0;
    }
  }
  flush();
  const raw = store.finish();
  if (!hasRgb) raw.rgb = undefined;
  if (!hasIntensity) raw.intensity = undefined;
  else if (raw.intensity && maxIntensity > 65535) {
    // scale unusual intensity ranges (floats, 0..1, large) into 16 bit
    const k = 65535 / maxIntensity;
    for (let j = 0; j < raw.intensity.length; j++) raw.intensity[j] = Math.min(65535, raw.intensity[j] * k);
  }
  if (raw.intensity && maxIntensity > 0 && maxIntensity <= 1.0001) {
    for (let j = 0; j < raw.intensity.length; j++) raw.intensity[j] = Math.round((raw.intensity[j] / 65535) * 65535);
  }
  return raw;
}

/** A PLY header without faces describes a point cloud. */
export function plyHasFaces(buffer: Uint8Array): boolean {
  const head = new TextDecoder().decode(buffer.subarray(0, Math.min(buffer.length, 4096)));
  const m = /element\s+face\s+(\d+)/i.exec(head);
  return !!m && Number(m[1]) > 0;
}

function fromAttributes(
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  color?: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
): RawCloud {
  const total = position.count;
  const stride = Math.max(1, Math.ceil(total / MAX_POINTS));
  const store = new PointStore(MAX_POINTS, !!color, false, false);
  // the loops below already skip by `stride`: the store itself keeps every point it is given (stride 1)
  for (let i = 0; i < total; i += stride) {
    let r = 0;
    let g = 0;
    let b = 0;
    if (color) {
      const k = color.normalized || color.array instanceof Uint8Array ? 255 : 255;
      const scale = color.array instanceof Uint8Array || color.array instanceof Uint16Array ? (color.normalized ? 255 : 1) : k;
      r = color.getX(i) * scale;
      g = color.getY(i) * scale;
      b = color.getZ(i) * scale;
    }
    store.add(position.getX(i), position.getY(i), position.getZ(i), r, g, b);
  }
  store.seen = total;
  return store.finish();
}

export async function parsePly(buffer: Uint8Array): Promise<RawCloud> {
  const { PLYLoader } = await import('three/addons/loaders/PLYLoader.js');
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const geom = new PLYLoader().parse(ab);
  const pos = geom.getAttribute('position');
  if (!pos || pos.count === 0) throw new Error('No points');
  return fromAttributes(pos, geom.getAttribute('color'));
}

export async function parsePcd(buffer: Uint8Array): Promise<RawCloud> {
  const { PCDLoader } = await import('three/addons/loaders/PCDLoader.js');
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const pts = new PCDLoader().parse(ab);
  const pos = pts.geometry.getAttribute('position');
  if (!pos || pos.count === 0) throw new Error('No points');
  return fromAttributes(pos, pts.geometry.getAttribute('color'));
}

/** E57 laser scanner files: every scan, placed with its pose; colour and intensity when the scans have them. */
export async function parseE57(buffer: Uint8Array): Promise<RawCloud> {
  const { readE57 } = await import('./e57Parser');
  const store = new PointStore(MAX_POINTS, true, true, false);
  const info = await readE57(buffer, { add: (x, y, z, r, g, b, i) => store.add(x, y, z, r, g, b, i) });
  const raw = store.finish();
  if (raw.count === 0) throw new Error('No points');
  // the file's own count is the total (points marked invalid are left out of what is kept)
  return { ...raw, total: Math.max(raw.count, info.total), rgb: info.hasColor ? raw.rgb : undefined, intensity: info.hasIntensity ? raw.intensity : undefined };
}

// ---------------------------------------------------------------------------------------------
// colouring
// ---------------------------------------------------------------------------------------------
/** ASPRS standard classes 0..18 (name, colour). */
export const LAS_CLASSES: { en: string; hu: string; rgb: [number, number, number] }[] = [
  { en: 'Never classified', hu: 'Nem osztályozott', rgb: [160, 160, 160] },
  { en: 'Unclassified', hu: 'Besorolatlan', rgb: [190, 190, 190] },
  { en: 'Ground', hu: 'Talaj', rgb: [150, 110, 60] },
  { en: 'Low vegetation', hu: 'Alacsony növényzet', rgb: [120, 200, 80] },
  { en: 'Medium vegetation', hu: 'Közepes növényzet', rgb: [60, 170, 60] },
  { en: 'High vegetation', hu: 'Magas növényzet', rgb: [20, 120, 40] },
  { en: 'Building', hu: 'Épület', rgb: [230, 120, 60] },
  { en: 'Low point (noise)', hu: 'Alacsony pont (zaj)', rgb: [255, 0, 255] },
  { en: 'Model key point', hu: 'Modell kulcspont', rgb: [200, 200, 0] },
  { en: 'Water', hu: 'Víz', rgb: [60, 120, 230] },
  { en: 'Rail', hu: 'Vasút', rgb: [110, 80, 80] },
  { en: 'Road surface', hu: 'Útfelület', rgb: [90, 90, 100] },
  { en: 'Overlap', hu: 'Átfedés', rgb: [230, 230, 120] },
  { en: 'Wire guard', hu: 'Vezetékvédő', rgb: [255, 200, 0] },
  { en: 'Wire conductor', hu: 'Vezeték', rgb: [255, 150, 0] },
  { en: 'Transmission tower', hu: 'Távvezetéki oszlop', rgb: [200, 60, 60] },
  { en: 'Wire connector', hu: 'Vezetékkötő', rgb: [255, 100, 100] },
  { en: 'Bridge deck', hu: 'Hídpálya', rgb: [100, 150, 200] },
  { en: 'High noise', hu: 'Magas zaj', rgb: [255, 0, 200] },
];
const classRgb = (c: number): [number, number, number] =>
  LAS_CLASSES[c]?.rgb ?? [(c * 53) % 255, (c * 97) % 255, (c * 151) % 255];

const ramp = (t: number): [number, number, number] => {
  // blue -> cyan -> green -> yellow -> red
  const x = Math.min(1, Math.max(0, t)) * 4;
  const i = Math.min(3, Math.floor(x));
  const f = x - i;
  const stops: [number, number, number][] = [
    [40, 70, 220],
    [40, 200, 220],
    [60, 200, 60],
    [240, 220, 40],
    [230, 50, 40],
  ];
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};

interface Layer {
  key: string;
  name: string;
  /** Points of this layer (random order, so that a prefix is an even sample). */
  pos: Float32Array; // Y-up, relative to base
  rgb?: Uint8Array;
  intensity?: Uint16Array;
  cls: number;
  count: number;
  points: THREE.Points;
  colors: Uint8Array;
  /** Index in the whole file's order of kept points (for the picker). */
  firstId: number;
}

// small deterministic PRNG so that the sample is the same on every open
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function buildPointCloudModel(
  raw: RawCloud,
  fileName: string,
  fileBytes: number,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  lang: Language,
  rawBuffer?: Uint8Array
): Promise<{ model: LoadedIfcModel; modelOffset: THREE.Vector3; notice?: string }> {
  const t = lang === 'hu' ? hu : en;
  const isHu = lang === 'hu';
  const cleaned = withoutInvalidPoints(raw);
  raw = cleaned.raw;
  if (raw.count === 0) throw new Error(t.error.pointCloudEmpty.replace('{file}', fileName));
  const n = raw.count;
  const hasRgb = !!raw.rgb;
  const hasIntensity = !!raw.intensity && raw.intensity.some((v) => v > 0);
  const rgb8 = raw.rgb;
  const clsSet = new Set<number>();
  if (raw.cls) for (let i = 0; i < n; i++) clsSet.add(raw.cls[i]);
  const byClass = !!raw.cls && clsSet.size > 1;

  // bounding box in Y-up space (file x, z, -y)
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < n; i++) {
    const x = raw.pos[3 * i];
    const y = raw.pos[3 * i + 2];
    const z = -raw.pos[3 * i + 1];
    if (x < min.x) min.x = x;
    if (y < min.y) min.y = y;
    if (z < min.z) min.z = z;
    if (x > max.x) max.x = x;
    if (y > max.y) max.y = y;
    if (z > max.z) max.z = z;
  }
  const baseY = new THREE.Vector3(raw.base[0], raw.base[2], -raw.base[1]);
  const center = min.clone().add(max).multiplyScalar(0.5);
  // own offset: the bounding box centre goes to the origin, its lowest point to height 0 (like other formats)
  const ownOffset = new THREE.Vector3(-(center.x + baseY.x), -(min.y + baseY.y), -(center.z + baseY.z));
  let appliedOffset = ownOffset;
  if (alignToSharedOrigin && sharedOffset) {
    const anchorAfterShared = ownOffset.clone().negate().add(sharedOffset);
    if (anchorAfterShared.length() <= 2500) appliedOffset = sharedOffset.clone();
  }
  const groupPos = baseY.clone().add(appliedOffset);

  const modelId = `pc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const group = new THREE.Group();
  group.name = fileName;
  group.userData = { modelId, fileName };

  // split into layers
  const classKeys = byClass ? Array.from(clsSet).sort((a, b) => a - b) : [-1];
  const idxByClass = new Map<number, number[]>();
  for (const c of classKeys) idxByClass.set(c, []);
  for (let i = 0; i < n; i++) idxByClass.get(byClass ? raw.cls![i] : -1)!.push(i);

  const rand = mulberry(12345);
  const layers: Layer[] = [];
  let firstId = 0;
  const heightRange = Math.max(1e-6, max.y - min.y);
  let maxIntensity = 1;
  if (hasIntensity) {
    // 98th percentile-ish: the brightest few outliers would otherwise grey out everything
    const sample: number[] = [];
    const step = Math.max(1, Math.floor(n / 20000));
    for (let i = 0; i < n; i += step) sample.push(raw.intensity![i]);
    sample.sort((a, b) => a - b);
    maxIntensity = Math.max(1, sample[Math.floor(sample.length * 0.98)] || 1);
  }
  const elements = new Map<number, IfcElementRecord>();
  const types: string[] = [];
  const storeyName = isHu ? 'Pontfelhő' : 'Point cloud';
  const worldBox = new THREE.Box3(min.clone().add(groupPos), max.clone().add(groupPos));
  let expressID = 1;

  for (const c of classKeys) {
    const idx = idxByClass.get(c)!;
    const m = idx.length;
    if (m === 0) continue;
    // shuffle (Fisher-Yates)
    for (let i = m - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = idx[i];
      idx[i] = idx[j];
      idx[j] = tmp;
    }
    const pos = new Float32Array(3 * m);
    const lrgb = hasRgb ? new Uint8Array(3 * m) : undefined;
    const lint = raw.intensity ? new Uint16Array(m) : undefined;
    for (let k = 0; k < m; k++) {
      const s = idx[k];
      pos[3 * k] = raw.pos[3 * s];
      pos[3 * k + 1] = raw.pos[3 * s + 2];
      pos[3 * k + 2] = -raw.pos[3 * s + 1];
      if (lrgb && rgb8) {
        lrgb[3 * k] = rgb8[3 * s];
        lrgb[3 * k + 1] = rgb8[3 * s + 1];
        lrgb[3 * k + 2] = rgb8[3 * s + 2];
      }
      if (lint) lint[k] = raw.intensity![s];
    }
    const name = byClass ? (isHu ? LAS_CLASSES[c]?.hu : LAS_CLASSES[c]?.en) ?? `${isHu ? 'Osztály' : 'Class'} ${c}` : isHu ? 'Pontok' : 'Points';
    const key = `cad:${fileName}|${name}`;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const colors = new Uint8Array(3 * m);
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
    const bb = new THREE.Box3();
    for (let k = 0; k < m; k++) bb.expandByPoint(new THREE.Vector3(pos[3 * k], pos[3 * k + 1], pos[3 * k + 2]));
    geom.boundingBox = bb;
    geom.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
    const mat = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, toneMapped: false });
    // colours are stored as sRGB bytes; the output pass expects linear values
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        '#include <color_vertex>\n#ifdef USE_COLOR\n vColor.rgb = pow(vColor.rgb, vec3(2.2));\n#endif'
      );
    };
    const points = new THREE.Points(geom, mat);
    points.position.copy(groupPos);
    points.userData = { cadLayer: key, pointCloud: true, firstId };
    points.raycast = () => {};
    points.frustumCulled = false;
    const full = m;
    points.onBeforeRender = () => {
      geom.setDrawRange(0, pointLod.moving ? Math.ceil(full * pointLod.movingFraction) : full);
    };
    group.add(points);
    layers.push({ key, name, pos, rgb: lrgb, intensity: lint, cls: c, count: m, points, colors, firstId });
    firstId += m;

    const id = expressID++;
    const lbox = bb.clone();
    lbox.min.add(groupPos);
    lbox.max.add(groupPos);
    elements.set(id, {
      id: `${modelId}:${id}`,
      modelId,
      expressID: id,
      ifcType: key,
      name,
      globalId: `pc_${id}`,
      storeyId: null,
      storeyName,
      meshes: [],
      renderInstances: [],
      worldBox: lbox,
      propertySets: [
        {
          name: isHu ? 'Pontfelhő réteg' : 'Point cloud layer',
          properties: [
            { name: isHu ? 'Fájlnév' : 'File Name', value: fileName },
            { name: isHu ? 'Réteg' : 'Layer', value: name },
            { name: isHu ? 'Pontok' : 'Points', value: String(m) },
          ],
        },
      ],
    });
    types.push(key);
  }

  const info = {
    mode: (hasRgb ? 'rgb' : hasIntensity ? 'intensity' : 'elevation') as PointColorMode,
    size: 2,
    has: { rgb: hasRgb, intensity: hasIntensity, classification: byClass },
    count: n,
    total: raw.total,
    setStyle: (patch: { mode?: PointColorMode; size?: number }) => {
      if (patch.size !== undefined) {
        info.size = patch.size;
        for (const l of layers) (l.points.material as THREE.PointsMaterial).size = patch.size;
      }
      if (patch.mode !== undefined) {
        info.mode = patch.mode;
        recolor(info.mode);
      }
    },
  };

  const recolor = (mode: PointColorMode) => {
    for (const l of layers) {
      const col = l.colors;
      for (let k = 0; k < l.count; k++) {
        let r = 200;
        let g = 200;
        let b = 200;
        if (mode === 'rgb' && l.rgb) {
          r = l.rgb[3 * k];
          g = l.rgb[3 * k + 1];
          b = l.rgb[3 * k + 2];
        } else if (mode === 'intensity' && l.intensity) {
          const v = Math.min(1, l.intensity[k] / maxIntensity) * 235 + 20;
          r = g = b = v;
        } else if (mode === 'class') {
          [r, g, b] = classRgb(l.cls < 0 ? 1 : l.cls);
        } else if (mode === 'elevation') {
          // world height relative to the lowest point of the cloud
          [r, g, b] = ramp((l.pos[3 * k + 1] + baseY.y - (min.y + baseY.y)) / heightRange);
        }
        col[3 * k] = r;
        col[3 * k + 1] = g;
        col[3 * k + 2] = b;
      }
      (l.points.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    }
  };
  recolor(info.mode);

  // picking: global point id -> element record with the point's attributes
  const crossSize = Math.max(0.02, Math.max(max.x - min.x, max.y - min.y, max.z - min.z) * 0.004);
  const pickEntity = (ent: number): IfcElementRecord | null => {
    let layer: Layer | undefined;
    for (const l of layers) {
      if (ent >= l.firstId && ent < l.firstId + l.count) {
        layer = l;
        break;
      }
    }
    if (!layer) return null;
    const k = ent - layer.firstId;
    const x = layer.pos[3 * k];
    const y = layer.pos[3 * k + 1];
    const z = layer.pos[3 * k + 2];
    // back to file axes: X = x, Y = -z, Z = y (+ file base)
    const fx = x + raw.base[0];
    const fy = -z + raw.base[1];
    const fz = y + raw.base[2];
    const f3 = (v: number) => v.toFixed(3);
    const props = [
      { name: isHu ? 'Fájlnév' : 'File Name', value: fileName },
      { name: isHu ? 'Pont X (fájl)' : 'Point X (file)', value: f3(fx) },
      { name: isHu ? 'Pont Y (fájl)' : 'Point Y (file)', value: f3(fy) },
      { name: isHu ? 'Pont Z (fájl)' : 'Point Z (file)', value: f3(fz) },
      { name: isHu ? 'Réteg' : 'Layer', value: layer.name },
    ];
    if (layer.intensity) props.push({ name: isHu ? 'Intenzitás' : 'Intensity', value: String(layer.intensity[k]) });
    if (byClass) props.push({ name: isHu ? 'Osztály' : 'Classification', value: `${layer.cls} (${layer.name})` });
    if (layer.rgb) props.push({ name: 'RGB', value: `${layer.rgb[3 * k]}, ${layer.rgb[3 * k + 1]}, ${layer.rgb[3 * k + 2]}` });
    const w = new THREE.Vector3(x, y, z).add(groupPos);
    const cs = crossSize;
    const positions = new Float32Array([x - cs, y, z, x + cs, y, z, x, y - cs, z, x, y + cs, z, x, y, z - cs, x, y, z + cs]);
    const expressID = 1_000_000 + ent;
    return {
      id: `${modelId}:${expressID}`,
      modelId,
      expressID,
      ifcType: layer.key,
      name: `${isHu ? 'Pont' : 'Point'} #${ent + 1}`,
      globalId: `pcp_${ent}`,
      storeyId: null,
      storeyName,
      meshes: [],
      renderInstances: [],
      worldBox: new THREE.Box3(w.clone().subScalar(cs), w.clone().addScalar(cs)),
      propertySets: [{ name: isHu ? 'Pont' : 'Point', properties: props }],
      cadHighlight: { positions, unit: 1, offset: groupPos.clone() },
    };
  };

  const model: LoadedIfcModel = {
    id: modelId,
    fileName,
    fileSize: fileBytes,
    schema: (fileName.split('.').pop() || 'POINTS').toUpperCase(),
    visible: true,
    opacity: 1,
    tintColor: MODEL_TINT_PALETTE[modelIndex % MODEL_TINT_PALETTE.length],
    useTintColor: false,
    elementCount: n,
    triangleCount: n,
    group,
    worldBox,
    batches: [],
    elements,
    types,
    pickEntity,
    pointCloud: info,
    storeys: [{ name: storeyName, elevation: 0, count: elements.size }],
    rawBuffer,
  };
  const parts: string[] = [];
  if (raw.total > raw.count) {
    parts.push(
      t.error.pointCloudThinned
        .replace('{file}', fileName)
        .replace('{shown}', raw.count.toLocaleString())
        .replace('{total}', raw.total.toLocaleString())
    );
  }
  if (cleaned.dropped > 0) parts.push(t.error.pointCloudInvalid.replace('{file}', fileName).replace('{n}', cleaned.dropped.toLocaleString(lang === 'hu' ? 'hu-HU' : 'en-US')));
  if (raw.unitNote) parts.push(t.error.pointCloudUnits.replace('{file}', fileName).replace('{unit}', raw.unitNote));
  return { model, modelOffset: appliedOffset, notice: parts.length ? parts.join(' ') : undefined };
}

export async function parsePointCloudFile(
  buffer: Uint8Array,
  fileName: string,
  modelIndex: number,
  sharedOffset: THREE.Vector3 | null,
  alignToSharedOrigin: boolean,
  lang: Language
) {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  let raw: RawCloud;
  if (ext === 'las' || ext === 'laz') raw = await parseLas(buffer);
  else if (ext === 'ply') raw = await parsePly(buffer);
  else if (ext === 'pcd') raw = await parsePcd(buffer);
  else if (ext === 'e57') raw = await parseE57(buffer);
  else raw = parseXyzText(buffer);
  return buildPointCloudModel(
    raw,
    fileName,
    buffer.byteLength,
    modelIndex,
    sharedOffset,
    alignToSharedOrigin,
    lang,
    buffer.byteLength <= 64 * 1024 * 1024 ? buffer : undefined
  );
}
