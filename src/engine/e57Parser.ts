import { parseXml, child, childrenOf, type XmlNode } from './xmlLite';
import { yieldNow } from '../utils/yieldNow';

// E57 (ASTM E2807), the exchange format of terrestrial laser scanners. A file is a 48 byte header, binary sections and
// an XML description, all cut into 1024 byte pages whose last four bytes are a checksum. Every scan lists its points as
// a "compressed vector": data packets that hold, for each field of a point (x, y, z, colour, intensity ...), a stream of
// bit-packed numbers.

/** A scan's points, in the scan's own frame, before they are placed with the scan's pose. */
export interface E57Sink {
  add(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number): void;
}

export interface E57Summary {
  scans: number;
  /** Points in the file. */
  total: number;
  hasColor: boolean;
  hasIntensity: boolean;
}

const PAGE = 1024;

/** The file without the checksum that ends each page, so offsets inside it are plain byte positions. */
function stripChecksums(buf: Uint8Array, pageSize: number): Uint8Array {
  const payload = pageSize - 4;
  const pages = Math.floor(buf.byteLength / pageSize);
  const out = new Uint8Array(pages * payload + Math.max(0, buf.byteLength - pages * pageSize));
  for (let p = 0; p < pages; p++) out.set(buf.subarray(p * pageSize, p * pageSize + payload), p * payload);
  return out;
}

type Kind = 'float32' | 'float64' | 'int';
interface Field {
  name: string;
  kind: Kind;
  bits: number;
  min: number;
  scale: number;
  offset: number;
  /** position of its byte stream in a data packet */
  stream: number;
}

const num = (s: string | undefined, d: number): number => {
  if (s === undefined || s === '') return d;
  const v = Number(s);
  return Number.isFinite(v) ? v : d;
};

function fieldOf(node: XmlNode, stream: number): Field | null {
  const type = node.attrs.type;
  if (type === 'Float') {
    const single = node.attrs.precision === 'single';
    return { name: node.name, kind: single ? 'float32' : 'float64', bits: single ? 32 : 64, min: 0, scale: 1, offset: 0, stream };
  }
  if (type === 'Integer' || type === 'ScaledInteger') {
    const min = num(node.attrs.minimum, 0);
    const max = num(node.attrs.maximum, min);
    const range = Math.max(0, max - min);
    const bits = range === 0 ? 0 : Math.ceil(Math.log2(range + 1));
    if (bits > 53) throw new Error('E57: integer field wider than 53 bits');
    const scaled = type === 'ScaledInteger';
    return { name: node.name, kind: 'int', bits, min, scale: scaled ? num(node.attrs.scale, 1) : 1, offset: scaled ? num(node.attrs.offset, 0) : 0, stream };
  }
  return null; // strings and the like carry no point data
}

/** Reads the numbers of one byte stream; a value may run from one packet into the next. */
class StreamReader {
  private buf = new Uint8Array(0);
  private bit = 0;
  constructor(private f: Field) {}

  push(chunk: Uint8Array) {
    if (chunk.length === 0) return;
    const keep = this.buf.subarray(this.bit >> 3);
    const joined = new Uint8Array(keep.length + chunk.length);
    joined.set(keep);
    joined.set(chunk, keep.length);
    this.bit &= 7;
    this.buf = joined;
  }

  /** The values that are complete now. */
  drain(out: number[]) {
    const f = this.f;
    if (f.bits === 0) return; // a field with one possible value takes no room: handled by the caller
    for (;;) {
      if (this.buf.length * 8 - this.bit < f.bits) return;
      let v: number;
      if (f.kind === 'float32' || f.kind === 'float64') {
        const bytes = f.bits >> 3;
        const o = this.bit >> 3; // floats start on a byte boundary
        const dv = new DataView(this.buf.buffer, this.buf.byteOffset + o, bytes);
        v = f.kind === 'float32' ? dv.getFloat32(0, true) : dv.getFloat64(0, true);
        this.bit += f.bits;
      } else {
        v = 0;
        let got = 0;
        let bit = this.bit;
        while (got < f.bits) {
          const byte = this.buf[bit >> 3];
          const inByte = 8 - (bit & 7);
          const take = Math.min(inByte, f.bits - got);
          const part = (byte >> (bit & 7)) & ((1 << take) - 1);
          v += part * 2 ** got;
          got += take;
          bit += take;
        }
        this.bit = bit;
        v = (v + f.min) * f.scale + f.offset;
      }
      out.push(v);
    }
  }
}

interface Pose {
  q: [number, number, number, number]; // w x y z
  t: [number, number, number];
}

function poseOf(scan: XmlNode): Pose | null {
  const p = child(scan, 'pose');
  if (!p) return null;
  const r = child(p, 'rotation');
  const t = child(p, 'translation');
  const q: Pose['q'] = r
    ? [num(child(r, 'w')?.text.trim(), 1), num(child(r, 'x')?.text.trim(), 0), num(child(r, 'y')?.text.trim(), 0), num(child(r, 'z')?.text.trim(), 0)]
    : [1, 0, 0, 0];
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return { q: [q[0] / n, q[1] / n, q[2] / n, q[3] / n], t: t ? [num(child(t, 'x')?.text.trim(), 0), num(child(t, 'y')?.text.trim(), 0), num(child(t, 'z')?.text.trim(), 0)] : [0, 0, 0] };
}

const limit = (scan: XmlNode, group: string, key: string): number | undefined => {
  const v = child(child(scan, group), key)?.text.trim();
  return v === undefined || v === '' ? undefined : Number(v);
};

/**
 * Reads every scan of an E57 file and gives its points, placed with the scan's pose, to `sink` one by one.
 * Cartesian and spherical coordinates are read; points the scanner marked invalid are left out.
 */
export async function readE57(file: Uint8Array, sink: E57Sink): Promise<E57Summary> {
  if (file.byteLength < 48 || String.fromCharCode(...file.subarray(0, 8)) !== 'ASTM-E57') throw new Error('Not an E57 file');
  const hv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const major = hv.getUint32(8, true);
  if (major !== 1) throw new Error(`E57: unsupported version ${major}`);
  // after the file length come the physical offset of the XML section and then its logical length
  const xmlOffset = Number(hv.getBigUint64(24, true));
  const xmlLength = Number(hv.getBigUint64(32, true));
  const pageSize = Number(hv.getBigUint64(40, true)) || PAGE;
  if (pageSize <= 4 || pageSize > 1 << 20) throw new Error('E57: bad page size');
  const payload = pageSize - 4;
  const logical = stripChecksums(file, pageSize);
  const at = (phys: number) => Math.floor(phys / pageSize) * payload + (phys % pageSize);
  if (at(xmlOffset) + xmlLength > logical.length) throw new Error('E57: the file is cut short');
  const xml = parseXml(new TextDecoder().decode(logical.subarray(at(xmlOffset), at(xmlOffset) + xmlLength)));
  const data3D = child(xml, 'data3D');
  const scans = childrenOf(data3D, 'vectorChild');
  if (scans.length === 0) throw new Error('E57: the file holds no 3D scan');

  let total = 0;
  let hasColor = false;
  let hasIntensity = false;
  for (const scan of scans) {
    const points = child(scan, 'points');
    if (!points || points.attrs.type !== 'CompressedVector') continue;
    const records = num(points.attrs.recordCount, 0);
    const proto = child(points, 'prototype');
    if (!proto) continue;
    const fields = new Map<string, Field>();
    proto.children.forEach((n, i) => {
      const f = fieldOf(n, i);
      if (f) fields.set(n.name, f);
    });
    const cart = ['cartesianX', 'cartesianY', 'cartesianZ'].every((k) => fields.has(k));
    const sph = ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'].every((k) => fields.has(k));
    if (!cart && !sph) continue;
    const names = cart ? ['cartesianX', 'cartesianY', 'cartesianZ'] : ['sphericalRange', 'sphericalAzimuth', 'sphericalElevation'];
    const invalidName = cart ? 'cartesianInvalidState' : 'sphericalInvalidState';
    const wanted = [...names, ...(fields.has(invalidName) ? [invalidName] : []), 'colorRed', 'colorGreen', 'colorBlue', 'intensity'].filter((k) => fields.has(k));
    const color = ['colorRed', 'colorGreen', 'colorBlue'].every((k) => fields.has(k));
    const inten = fields.has('intensity');
    hasColor ||= color;
    hasIntensity ||= inten;
    const cMax = [limit(scan, 'colorLimits', 'colorRedMaximum'), limit(scan, 'colorLimits', 'colorGreenMaximum'), limit(scan, 'colorLimits', 'colorBlueMaximum')];
    const cMin = [limit(scan, 'colorLimits', 'colorRedMinimum') ?? 0, limit(scan, 'colorLimits', 'colorGreenMinimum') ?? 0, limit(scan, 'colorLimits', 'colorBlueMinimum') ?? 0];
    const iField = fields.get('intensity');
    const iMin = limit(scan, 'intensityLimits', 'intensityMinimum') ?? (iField ? iField.min * iField.scale + iField.offset : 0);
    const iMax = limit(scan, 'intensityLimits', 'intensityMaximum') ?? (iField ? (iField.min + 2 ** iField.bits - 1) * iField.scale + iField.offset : 1);
    const pose = poseOf(scan);
    total += records;

    const offset = at(num(points.attrs.fileOffset, NaN));
    if (!Number.isFinite(offset) || offset + 32 > logical.length) throw new Error('E57: the file is cut short');
    const lv = new DataView(logical.buffer, logical.byteOffset, logical.byteLength);
    if (logical[offset] !== 1) throw new Error('E57: bad data section');
    const sectionEnd = Math.min(logical.length, offset + Number(lv.getBigUint64(offset + 8, true)));
    let p = at(Number(lv.getBigUint64(offset + 16, true)));

    const readers = wanted.map((k) => new StreamReader(fields.get(k)!));
    const queues: number[][] = wanted.map(() => []);
    // a field that has a single possible value is not stored: its value is the minimum
    const constant = wanted.map((k) => (fields.get(k)!.bits === 0 ? fields.get(k)!.min * fields.get(k)!.scale + fields.get(k)!.offset : null));
    let done = 0;
    let sinceYield = 0;
    const place = (x: number, y: number, z: number): [number, number, number] => {
      if (!pose) return [x, y, z];
      const [w, qx, qy, qz] = pose.q;
      // rotate by the quaternion, then translate
      const tx = 2 * (qy * z - qz * y);
      const ty = 2 * (qz * x - qx * z);
      const tz = 2 * (qx * y - qy * x);
      return [x + w * tx + (qy * tz - qz * ty) + pose.t[0], y + w * ty + (qz * tx - qx * tz) + pose.t[1], z + w * tz + (qx * ty - qy * tx) + pose.t[2]];
    };
    const emit = (vals: number[]) => {
      let i = 3;
      if (fields.has(invalidName)) {
        if (vals[i] !== 0) return;
        i++;
      }
      let x = vals[0];
      let y = vals[1];
      let z = vals[2];
      if (sph) {
        const r = vals[0];
        const az = vals[1];
        const el = vals[2];
        x = r * Math.cos(el) * Math.cos(az);
        y = r * Math.cos(el) * Math.sin(az);
        z = r * Math.sin(el);
      }
      let r8 = 0;
      let g8 = 0;
      let b8 = 0;
      if (color) {
        const c = [vals[i], vals[i + 1], vals[i + 2]];
        i += 3;
        const to8 = (v: number, k: number) => {
          const hi = cMax[k] ?? (fields.get(['colorRed', 'colorGreen', 'colorBlue'][k])!.min + 2 ** fields.get(['colorRed', 'colorGreen', 'colorBlue'][k])!.bits - 1);
          const span = hi - cMin[k];
          return span > 0 ? Math.max(0, Math.min(255, Math.round(((v - cMin[k]) / span) * 255))) : 0;
        };
        r8 = to8(c[0], 0);
        g8 = to8(c[1], 1);
        b8 = to8(c[2], 2);
      }
      let it = 0;
      if (inten) {
        const span = iMax - iMin;
        it = span > 0 ? Math.max(0, Math.min(65535, Math.round(((vals[i] - iMin) / span) * 65535))) : 0;
      }
      const [px, py, pz] = place(x, y, z);
      sink.add(px, py, pz, r8, g8, b8, it);
    };

    while (done < records && p + 4 <= sectionEnd) {
      const type = logical[p];
      const len = (logical[p + 2] | (logical[p + 3] << 8)) + 1;
      if (len < 4 || p + len > logical.length) throw new Error('E57: the file is cut short');
      if (type === 1) {
        const streams = logical[p + 4] | (logical[p + 5] << 8);
        let at2 = p + 6 + 2 * streams;
        for (let s = 0; s < streams; s++) {
          const bytes = logical[p + 6 + 2 * s] | (logical[p + 7 + 2 * s] << 8);
          const w = wanted.findIndex((k) => fields.get(k)!.stream === s);
          if (w >= 0) readers[w].push(logical.subarray(at2, at2 + bytes));
          at2 += bytes;
        }
        for (let w = 0; w < wanted.length; w++) if (constant[w] === null) readers[w].drain(queues[w]);
        // as many whole points as every field has values for
        let n = Infinity;
        for (let w = 0; w < wanted.length; w++) if (constant[w] === null) n = Math.min(n, queues[w].length);
        if (n === Infinity) n = records - done; // nothing but constants: cannot happen for coordinates
        n = Math.min(n, records - done);
        const vals = new Array<number>(wanted.length);
        for (let k = 0; k < n; k++) {
          for (let w = 0; w < wanted.length; w++) vals[w] = constant[w] ?? queues[w][k];
          emit(vals);
        }
        for (let w = 0; w < wanted.length; w++) if (constant[w] === null) queues[w] = queues[w].slice(n);
        done += n;
        sinceYield += n;
        if (sinceYield > 250_000) {
          sinceYield = 0;
          await yieldNow();
        }
      }
      p += len;
    }
  }
  if (total === 0) throw new Error('E57: the file holds no points Kubiro can read');
  return { scans: scans.length, total, hasColor, hasIntensity };
}
