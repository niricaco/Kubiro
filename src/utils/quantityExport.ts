import * as THREE from 'three';
import type { IfcElementRecord, LoadedIfcModel } from '../types/bim';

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

/** Surface area and volume (m², m³) from the element's meshes. Volume is exact only for closed meshes. */
export function meshQuantities(meshes: THREE.Mesh[]): { area: number; volume: number } | null {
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
      area += _n.crossVectors(_b.clone().sub(_a), _c.clone().sub(_a)).length() / 2;
      mv += _a.dot(_n.crossVectors(_b, _c)) / 6;
    }
    vol += Math.abs(mv);
  }
  return any ? { area, volume: vol } : null;
}

function rowFor(model: LoadedIfcModel, el: IfcElementRecord): QuantityRow {
  const size = new THREE.Vector3();
  const hasBox = !el.worldBox.isEmpty();
  if (hasBox) el.worldBox.getSize(size);
  const q = meshQuantities(el.meshes);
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

export function quantityCsv(rows: QuantityRow[], headers: string[]): string {
  const num = (v: number | null) => (v == null ? '' : String(Math.round(v * 1e4) / 1e4));
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.file, r.category, r.level, r.name, r.globalId,
        num(r.lengthM), num(r.widthM), num(r.heightM), num(r.surfaceM2), num(r.volumeM3), r.source,
      ]
        .map(esc)
        .join(','),
    );
  }
  return '﻿' + lines.join('\n');
}
