import * as THREE from 'three';
import { CSV_FORMAT_EN, CSV_FORMAT_HU, csvSafeText, type CsvFormat } from './csv';
import { solidsOverlap } from '../engine/clashDetection';
import type { ElementMesh, IfcElementRecord, LoadedIfcModel } from '../types/bim';
import { bodySize, type BodySize } from './bodySize';
import { checkSolid, signedVolume, worldTriangles } from './solidCheck';
import { yieldNow } from './yieldNow';

export interface QuantityRow {
  file: string;
  category: string;
  level: string;
  name: string;
  globalId: string;
  lengthM: number | null;
  widthM: number | null;
  heightM: number | null;
  surfaceM2: number | null;
  volumeM3: number | null;
  source: string;
  type: string;
  materials: string;
  /** Why there is no volume: the surface has gaps, or bodies of the element lie in each other. */
  note: '' | VolumeNote;
}

export type VolumeNote = 'open' | 'overlap';

/** What the notes say in the CSV. */
export type NoteLabels = Record<VolumeNote, string>;

const QTY_NAME = /(length|width|height|depth|thickness|perimeter|area|volume|weight|mass|count)/i;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();

/** The volume of the element, or why there is none that means anything. */
export function solidVolume(T: Float64Array): number | VolumeNote {
  const solid = checkSolid(T);
  if (!solid.closed) return 'open';
  const parts = solid.bodies.map((body) => {
    const box = new THREE.Box3();
    for (let i = 0; i < body.length; i += 3) box.expandByPoint(_a.set(body[i], body[i + 1], body[i + 2]));
    return { body, box, volume: signedVolume(body) };
  });
  // most files let the faces look outwards; one that does not has them all inwards
  const side = parts.reduce((sum, p) => sum + p.volume, 0) < 0 ? -1 : 1;
  const full = parts.filter((p) => p.volume * side > 0);
  let volume = full.reduce((sum, p) => sum + p.volume * side, 0);
  for (const p of parts) {
    if (p.volume * side > 0) continue;
    // looks the other way: a hollow when it lies in another body, else a body with its faces turned
    if (full.some((f) => f.box.containsBox(p.box))) volume += p.volume * side;
    else {
      full.push(p);
      volume -= p.volume * side;
    }
  }
  if (full.length > 1 && solidsOverlap(full.map((p) => p.body))) return 'overlap';
  return volume;
}

/** Surface area and volume (m², m³) from the element's meshes. Volume is exact only for closed meshes. */
export function meshQuantities(meshes: ElementMesh[]): { area: number; volume: number } | null {
  let area = 0;
  let vol = 0;
  let any = false;
  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const pos = geom?.getAttribute('position');
    if (!pos) continue;
    any = true;
    const idx = geom.getIndex();
    const count = idx ? idx.count : pos.count;
    const m = mesh.matrixWorld;
    let mv = 0;
    for (let i = 0; i + 2 < count; i += 3) {
      const i0 = idx ? idx.getX(i) : i;
      const i1 = idx ? idx.getX(i + 1) : i + 1;
      const i2 = idx ? idx.getX(i + 2) : i + 2;
      _a.fromBufferAttribute(pos, i0).applyMatrix4(m);
      _b.fromBufferAttribute(pos, i1).applyMatrix4(m);
      _c.fromBufferAttribute(pos, i2).applyMatrix4(m);
      area += _n.crossVectors(_ab.subVectors(_b, _a), _ac.subVectors(_c, _a)).length() / 2;
      mv += _a.dot(_n.crossVectors(_b, _c)) / 6;
    }
    vol += Math.abs(mv);
  }
  return any ? { area, volume: vol } : null;
}

/**
 * How much larger a circle is than the regular polygon of `sides` corners drawn into it. A round part drawn with 9
 * sides (big files) has only 92 % of its volume in the mesh, with 19 sides (small files) 98 %.
 */
export function roundVolumeFactor(sides: number | undefined): number {
  if (!sides || !(sides >= 3)) return 1;
  return (2 * Math.PI) / (sides * Math.sin((2 * Math.PI) / sides));
}

/**
 * Surface area and volume of an element. For a part that is round all along (`roundSides`) the volume is that of the
 * round part, not of the polygon it is drawn with. The surface area stays that of the mesh (up to 2 % low on the
 * curved side with 9 sides).
 */
export function elementQuantities(el: Pick<IfcElementRecord, 'meshes' | 'roundSides'>, T = worldTriangles(el.meshes)): { area: number; volume: number | null; note: '' | VolumeNote } | null {
  const q = meshQuantities(el.meshes);
  if (!q) return null;
  const volume = q.area > 0 ? solidVolume(T) : 0;
  if (typeof volume !== 'number') return { area: q.area, volume: null, note: volume };
  // thinner than a hundredth of a millimetre: a surface drawn from both sides, not a body
  if (q.area > 0 && volume < q.area * 5e-6) return { area: q.area, volume: null, note: 'open' };
  return { area: q.area, volume: volume * roundVolumeFactor(el.roundSides), note: '' };
}

/** Length, width and height of an element along its own directions; its box for one without surfaces. */
function elementSize(el: IfcElementRecord, T: Float64Array, volume: number | null): BodySize | null {
  const own = bodySize(T, el.ifcType, volume);
  if (own || el.worldBox.isEmpty()) return own;
  // viewer space is Y-up: horizontal extents are X and Z, height is Y
  const { x, y, z } = el.worldBox.getSize(new THREE.Vector3());
  return { length: Math.max(x, z), width: Math.min(x, z), height: y };
}

function rowFor(model: LoadedIfcModel, el: IfcElementRecord): QuantityRow {
  const T = worldTriangles(el.meshes);
  const q = elementQuantities(el, T);
  const size = elementSize(el, T, q && q.volume !== null ? q.volume / roundVolumeFactor(el.roundSides) : null);
  const src: string[] = [];
  for (const ps of el.propertySets) {
    for (const p of ps.properties) {
      if (QTY_NAME.test(p.name) && /^-?[\d.,]+/.test(p.value.trim())) src.push(`${ps.name}.${p.name}=${p.value}`);
    }
  }
  return {
    file: model.fileName,
    category: el.ifcType,
    level: el.storeyName,
    name: el.name,
    globalId: el.globalId,
    lengthM: size ? size.length : null,
    widthM: size ? size.width : null,
    heightM: size ? size.height : null,
    surfaceM2: q ? q.area : null,
    volumeM3: q ? q.volume : null,
    source: src.join('; '),
    type: el.typeInfo?.name ?? '',
    materials: el.materials?.join('; ') ?? '',
    note: q?.note ?? '',
  };
}

export function buildQuantityRows(models: LoadedIfcModel[]): QuantityRow[] {
  return [...quantityRowJob(models)];
}

function* quantityRowJob(models: LoadedIfcModel[]): Generator<QuantityRow, void, void> {
  for (const m of models) {
    if (!m.visible) continue;
    for (const el of m.elements.values()) yield rowFor(m, el);
  }
}

/** The same rows without holding up the page: a big model takes many seconds. */
export async function buildQuantityRowsAsync(models: LoadedIfcModel[]): Promise<QuantityRow[]> {
  const rows: QuantityRow[] = [];
  let since = performance.now();
  for (const row of quantityRowJob(models)) {
    rows.push(row);
    if (performance.now() - since < 25) continue;
    await yieldNow();
    since = performance.now();
  }
  return rows;
}

export { CSV_FORMAT_EN, CSV_FORMAT_HU, type CsvFormat };

const safeText = csvSafeText;

export function quantityCsv(rows: QuantityRow[], headers: string[], format: CsvFormat = CSV_FORMAT_EN, notes: NoteLabels = { open: 'open mesh', overlap: 'overlapping bodies' }): string {
  const num = (v: number | null) => {
    if (v == null) return '';
    const s = String(Math.round(v * 1e4) / 1e4);
    return format.decimal === ',' ? s.replace('.', ',') : s;
  };
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(format.sep)];
  for (const r of rows) {
    lines.push(
      [
        ...[r.file, r.category, r.level, r.name, r.globalId].map(safeText),
        num(r.lengthM), num(r.widthM), num(r.heightM), num(r.surfaceM2), num(r.volumeM3),
        safeText(r.source),
        safeText(r.type),
        safeText(r.materials),
        safeText(r.note ? notes[r.note] : ''),
      ]
        .map(esc)
        .join(format.sep),
    );
  }
  // BOM so Excel reads UTF-8 (accents, m², m³); CRLF line ends as in RFC 4180
  return '\ufeff' + lines.join('\r\n');
}
