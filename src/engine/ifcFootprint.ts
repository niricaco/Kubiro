// The plan outline and the height of a room, for files that give no body for it: IFC has a 'FootPrint' (curves on the floor)
// and a 'Box' (the smallest upright box around it).
import * as THREE from 'three';
import { coordinatesAt, createPlacementReader, numbersOf, placementOf } from './ifcPlacement';
import { argAt, refAt, refListAt, stringAt, typeAt, valueAt, type StepIndex } from './stepText';

export interface Footprint {
  /** Closed outlines without the repeated last corner, the largest first; metres, Y up, before the model is moved. */
  outlines: [number, number, number][][];
  from: 'curve' | 'box';
}
export interface PlanShape {
  footprint?: Footprint;
  height?: number;
}

const MAX_CORNERS = 5_000;
/** Of all rooms together. */
const MAX_ALL_CORNERS = 1_000_000;
const MAX_LINES = 200;

export function createPlanReader(index: StepIndex, metresPerUnit: number): (space: number) => PlanShape {
  const b = index.buffer;
  const placements = createPlacementReader(index);
  let left = MAX_ALL_CORNERS;

  /** Corners of a curve made of straight lines; null for any other, so that no room comes with a wrong outline. */
  const curve = (id: number): THREE.Vector3[] | null => {
    const off = index.offsetOf(id);
    const type = off < 0 ? '' : typeAt(b, off);
    if (type === 'IFCPOLYLINE') {
      const ids: number[] = [];
      refListAt(b, argAt(b, off, 0), ids);
      if (ids.length > MAX_CORNERS) return null;
      const points = ids.map((p) => coordinatesAt(index, p, 'IFCCARTESIANPOINT'));
      return points.every((p) => p !== null) ? (points as THREE.Vector3[]) : null;
    }
    if (type !== 'IFCINDEXEDPOLYCURVE') return null;
    const list = index.offsetOf(refAt(b, argAt(b, off, 0)));
    if (list < 0 || !/^IFCCARTESIANPOINTLIST[23]D$/.test(typeAt(b, list))) return null;
    const rows = valueAt(b, argAt(b, list, 0));
    if (rows.kind !== 'list' || rows.items.length > MAX_CORNERS) return null;
    const points: THREE.Vector3[] = [];
    for (const row of rows.items) {
      const n = numbersOf(row);
      if (!n || n.length < 2) return null;
      points.push(new THREE.Vector3(n[0], n[1], n[2] ?? 0));
    }
    const segments = valueAt(b, argAt(b, off, 1));
    if (segments.kind === 'null') return points;
    if (segments.kind !== 'list') return null;
    const out: THREE.Vector3[] = [];
    for (const s of segments.items) {
      const at = s.kind === 'typed' && s.type === 'IFCLINEINDEX' ? numbersOf(s.inner) : null; // an arc has IFCARCINDEX
      if (!at || at.some((i) => !points[i - 1]) || out.length + at.length > MAX_CORNERS) return null;
      if (out.length > 0 && out[out.length - 1] !== points[at[0] - 1]) return null;
      for (const i of out.length > 0 ? at.slice(1) : at) out.push(points[i - 1]);
    }
    return out;
  };

  /** The curves of a footprint; null when one of them is no closed outline of straight lines. */
  const outlinesOf = (items: number[]): THREE.Vector3[][] | null => {
    const lines: number[] = [];
    for (const id of items) {
      const off = index.offsetOf(id);
      const type = off < 0 ? '' : typeAt(b, off);
      if (type === 'IFCGEOMETRICCURVESET' || type === 'IFCGEOMETRICSET') refListAt(b, argAt(b, off, 0), lines);
      else if (type === 'IFCANNOTATIONFILLAREA') {
        lines.push(refAt(b, argAt(b, off, 0)));
        refListAt(b, argAt(b, off, 1), lines);
      } else lines.push(id);
    }
    if (lines.length === 0 || lines.length > MAX_LINES) return null;
    const out: THREE.Vector3[][] = [];
    let corners = 0;
    for (const id of lines) {
      const points = curve(id);
      if (!points || points.length < 4 || points[0].distanceTo(points[points.length - 1]) * metresPerUnit > 1e-4) return null;
      points.pop();
      corners += points.length;
      if (corners > MAX_CORNERS) return null;
      out.push(points);
    }
    return out;
  };

  const planArea = (points: THREE.Vector3[]) => Math.abs(points.reduce((sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y, 0));

  return (space) => {
    const off = index.offsetOf(space);
    const shape = off < 0 ? -1 : index.offsetOf(refAt(b, argAt(b, off, 6)));
    if (shape < 0) return {};
    const place = placementOf(index, space, placements);
    // a room that does not stand upright has no plan outline
    if (!place || place.elements[10] < 0.9999) return {};
    const representations: number[] = [];
    refListAt(b, argAt(b, shape, 2), representations);
    let outlines: THREE.Vector3[][] | null = null;
    let box: { corner: THREE.Vector3; size: number[] } | null = null;
    for (const r of representations.slice(0, MAX_LINES)) {
      const at = index.offsetOf(r);
      if (at < 0) continue;
      const items: number[] = [];
      const name = (stringAt(b, argAt(b, at, 1)) ?? '').toUpperCase();
      if (name === 'FOOTPRINT' && !outlines) {
        refListAt(b, argAt(b, at, 3), items);
        outlines = outlinesOf(items);
      } else if (name === 'BOX' && !box) {
        refListAt(b, argAt(b, at, 3), items);
        const o = index.offsetOf(items[0] ?? -1);
        if (o < 0 || typeAt(b, o) !== 'IFCBOUNDINGBOX') continue;
        const corner = coordinatesAt(index, refAt(b, argAt(b, o, 0)), 'IFCCARTESIANPOINT');
        const size = [1, 2, 3].map((n) => valueAt(b, argAt(b, o, n))).map((v) => (v.kind === 'number' && Number.isFinite(v.value) ? v.value : 0));
        if (corner && size.every((s) => s > 0)) box = { corner, size };
      }
    }
    const out: PlanShape = {};
    if (box) out.height = box.size[2] * metresPerUnit;
    const from = outlines ? 'curve' : 'box';
    if (!outlines && box) {
      const { corner: c, size: [w, d] } = box;
      outlines = [[c, new THREE.Vector3(c.x + w, c.y, c.z), new THREE.Vector3(c.x + w, c.y + d, c.z), new THREE.Vector3(c.x, c.y + d, c.z)]];
    }
    const corners = outlines?.reduce((n, o) => n + o.length, 0) ?? 0;
    if (!outlines || corners > left) return out;
    left -= corners;
    outlines.sort((p, q) => planArea(q) - planArea(p));
    const v = new THREE.Vector3();
    out.footprint = {
      from,
      outlines: outlines.map((points) =>
        points.map((p) => {
          v.set(p.x, p.y, box ? box.corner.z : p.z).applyMatrix4(place); // at the bottom of the box: outline and height make the room
          return [v.x * metresPerUnit, v.z * metresPerUnit, -v.y * metresPerUnit];
        }),
      ),
    };
    return out;
  };
}
