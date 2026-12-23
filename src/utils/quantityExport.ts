import * as THREE from 'three';
import type { ElementMesh, IfcElementRecord, LoadedIfcModel } from '../types/bim';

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
}

const QTY_NAME = /(length|width|height|depth|thickness|perimeter|area|volume|weight|mass|count)/i;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ab = new THREE.Vector3();
const _ac = new THREE.Vector3();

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
export function elementQuantities(el: Pick<IfcElementRecord, 'meshes' | 'roundSides'>): { area: number; volume: number } | null {
  const q = meshQuantities(el.meshes);
  if (!q) return null;
  return { area: q.area, volume: q.volume * roundVolumeFactor(el.roundSides) };
}

function rowFor(model: LoadedIfcModel, el: IfcElementRecord): QuantityRow {
  const size = new THREE.Vector3();
  const hasBox = !el.worldBox.isEmpty();
  if (hasBox) el.worldBox.getSize(size);
  const q = elementQuantities(el);
  const src: string[] = [];
  for (const ps of el.propertySets) {
    for (const p of ps.properties) {
      if (QTY_NAME.test(p.name) && /^-?[\d.,]+/.test(p.value.trim())) src.push(`${ps.name}.${p.name}=${p.value}`);
    }
  }
  // viewer space is Y-up: horizontal extents are X and Z, height is Y
  const horiz = hasBox ? [size.x, size.z].sort((x, y) => y - x) : [null, null];
  return {
    file: model.fileName,
    category: el.ifcType,
    level: el.storeyName,
    name: el.name,
    globalId: el.globalId,
    lengthM: hasBox ? horiz[0] : null,
    widthM: hasBox ? horiz[1] : null,
    heightM: hasBox ? size.y : null,
    surfaceM2: q ? q.area : null,
    volumeM3: q ? q.volume : null,
    source: src.join('; '),
  };
}

export function buildQuantityRows(models: LoadedIfcModel[]): QuantityRow[] {
  const rows: QuantityRow[] = [];
  for (const m of models) {
    if (!m.visible) continue;
    for (const el of m.elements.values()) rows.push(rowFor(m, el));
  }
  return rows;
}

export interface CsvFormat {
  /** Field separator: ',' for English Excel, ';' where the decimal mark is a comma (e.g. Hungarian Excel). */
  sep: ',' | ';';
  decimal: '.' | ',';
}

export const CSV_FORMAT_EN: CsvFormat = { sep: ',', decimal: '.' };
export const CSV_FORMAT_HU: CsvFormat = { sep: ';', decimal: ',' };

/** Text from model files must not run as a spreadsheet formula when the CSV is opened (CSV injection). */
// A leading + or - is only risky together with a call or link ("-1" or "+2.50 Level" stay as they are).
function safeText(v: string): string {
  return /^[=@\t\r]/.test(v) || /^[+-].*[(!|=]/.test(v) ? `'${v}` : v;
}

export function quantityCsv(rows: QuantityRow[], headers: string[], format: CsvFormat = CSV_FORMAT_EN): string {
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
      ]
        .map(esc)
        .join(format.sep),
    );
  }
  // BOM so Excel reads UTF-8 (accents, m², m³); CRLF line ends as in RFC 4180
  return '\ufeff' + lines.join('\r\n');
}
