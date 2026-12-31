// The plan outline and the height of a room, for files that give no body for it: IFC has a 'FootPrint' (curves on the floor)
// and a 'Box' (the smallest upright box around it).
import * as THREE from 'three';
import { createPlacementReader, createPointReader, numbersOf, once, placementOf } from './ifcPlacement';
import { argAt, listLengthAt, refAt, refListAt, stringAt, typeAt, valueAt, type StepIndex } from './stepText';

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

/** What a room's shape says, in the room's own axes and the file's unit. */
interface PlanParts {
  outlines: THREE.Vector3[][] | null;
  box: { corner: THREE.Vector3; size: number[] } | null;
}

const planArea = (points: THREE.Vector3[]) =>
  Math.abs(points.reduce((sum, p, i) => sum + p.x * points[(i + 1) % points.length].y - points[(i + 1) % points.length].x * p.y, 0));

/** Every line of the file is read once at most: rooms may share their shape, or shapes a list with a million points. */
export function createPlanReader(index: StepIndex, metresPerUnit: number): (space: number) => PlanShape {
  const b = index.buffer;
  const placements = createPlacementReader(index);
  const pointOf = createPointReader(index);
  const typeOf = (id: number) => (index.offsetOf(id) < 0 ? '' : typeAt(b, index.offsetOf(id)));
  let left = MAX_ALL_CORNERS;

  /** The references in a list argument; null when there are more than `max`. */
  const refs = (id: number, arg: number, max: number): number[] | null => {
    const at = argAt(b, index.offsetOf(id), arg);
    if (listLengthAt(b, at, max) > max) return null;
    const out: number[] = [];
    refListAt(b, at, out);
    return out;
  };

  const pointList = once((id): THREE.Vector3[] | null => {
    if (!/^IFCCARTESIANPOINTLIST[23]D$/.test(typeOf(id))) return null;
    const at = argAt(b, index.offsetOf(id), 0);
    if (listLengthAt(b, at, MAX_CORNERS) > MAX_CORNERS) return null;
    const rows = valueAt(b, at);
    const points: THREE.Vector3[] = [];
    for (const row of rows.kind === 'list' ? rows.items : []) {
      const n = numbersOf(row);
      if (!n || n.length < 2) return null;
      points.push(new THREE.Vector3(n[0], n[1], n[2] ?? 0));
    }
    return points;
  });

  /** Corners of a curve made of straight lines, closing one included; null for any other, so that no room gets a wrong outline. */
  const corners = (id: number): THREE.Vector3[] | null => {
    const type = typeOf(id);
    if (type === 'IFCPOLYLINE') {
      const points = refs(id, 0, MAX_CORNERS)?.map(pointOf);
      return points?.every((p) => p !== null) ? (points as THREE.Vector3[]) : null;
    }
    if (type !== 'IFCINDEXEDPOLYCURVE') return null;
    const off = index.offsetOf(id);
    const points = pointList(refAt(b, argAt(b, off, 0)));
    const at = argAt(b, off, 1);
    if (!points || listLengthAt(b, at, MAX_CORNERS) > MAX_CORNERS) return null;
    const segments = valueAt(b, at);
    if (segments.kind === 'null') return points;
    if (segments.kind !== 'list') return null;
    const out: THREE.Vector3[] = [];
    for (const s of segments.items) {
      const line = s.kind === 'typed' && s.type === 'IFCLINEINDEX' ? numbersOf(s.inner) : null; // an arc has IFCARCINDEX
      if (!line || line.some((i) => !points[i - 1]) || out.length + line.length > MAX_CORNERS) return null;
      if (out.length > 0 && out[out.length - 1] !== points[line[0] - 1]) return null;
      for (const i of out.length > 0 ? line.slice(1) : line) out.push(points[i - 1]);
    }
    return out;
  };
  const outlineOf = once((id): THREE.Vector3[] | null => {
    const points = corners(id);
    if (!points || points.length < 4 || points[0].distanceTo(points[points.length - 1]) * metresPerUnit > 1e-4) return null;
    return points.slice(0, -1);
  });

  /** The curves a line of a footprint stands for. */
  const curvesOf = once((id): number[] | null => {
    const type = typeOf(id);
    if (type === 'IFCGEOMETRICCURVESET' || type === 'IFCGEOMETRICSET') return refs(id, 0, MAX_LINES);
    if (type !== 'IFCANNOTATIONFILLAREA') return [id];
    const inner = refs(id, 1, MAX_LINES);
    return inner && [refAt(b, argAt(b, index.offsetOf(id), 0)), ...inner];
  });

  /** The outlines of a footprint, the largest first; null when one of its curves is no closed outline of straight lines. */
  const outlinesOf = (items: number[]): THREE.Vector3[][] | null => {
    const out: THREE.Vector3[][] = [];
    let count = 0;
    for (const item of items) {
      const curves = curvesOf(item);
      if (!curves || out.length + curves.length > MAX_LINES) return null;
      for (const id of curves) {
        const points = outlineOf(id);
        count += points?.length ?? 0;
        if (!points || count > MAX_CORNERS) return null;
        out.push(points);
      }
    }
    const area = new Map(out.map((points) => [points, planArea(points)]));
    return out.length > 0 ? out.sort((p, q) => area.get(q)! - area.get(p)!) : null;
  };

  const boxOf = once((id): PlanParts['box'] => {
    if (typeOf(id) !== 'IFCBOUNDINGBOX') return null;
    const off = index.offsetOf(id);
    const corner = pointOf(refAt(b, argAt(b, off, 0)));
    const size = [1, 2, 3].map((n) => valueAt(b, argAt(b, off, n))).map((v) => (v.kind === 'number' && Number.isFinite(v.value) ? v.value : 0));
    return corner && size.every((s) => s > 0) ? { corner, size } : null;
  });

  const representation = once((id): PlanParts => {
    const off = index.offsetOf(id);
    const name = off < 0 ? '' : (stringAt(b, argAt(b, off, 1)) ?? '').toUpperCase();
    const items = name === 'FOOTPRINT' || name === 'BOX' ? refs(id, 3, MAX_LINES) : null;
    return { outlines: items && name === 'FOOTPRINT' ? outlinesOf(items) : null, box: items && name === 'BOX' ? boxOf(items[0] ?? -1) : null };
  });

  const shape = once((id): PlanParts => {
    const out: PlanParts = { outlines: null, box: null };
    for (const r of (index.offsetOf(id) < 0 ? null : refs(id, 2, MAX_LINES)) ?? []) {
      const part = representation(r);
      out.outlines ??= part.outlines;
      out.box ??= part.box;
    }
    return out;
  });

  return (space) => {
    const off = index.offsetOf(space);
    const { outlines: drawn, box } = shape(off < 0 ? -1 : refAt(b, argAt(b, off, 6)));
    if (!drawn && !box) return {};
    const place = placementOf(index, space, placements);
    // a room that does not stand upright has no plan outline
    if (!place || place.elements[10] < 0.9999) return {};
    const out: PlanShape = {};
    if (box) out.height = box.size[2] * metresPerUnit;
    let outlines = drawn;
    if (!outlines && box) {
      const { corner: c, size: [w, d] } = box;
      outlines = [[c, new THREE.Vector3(c.x + w, c.y, c.z), new THREE.Vector3(c.x + w, c.y + d, c.z), new THREE.Vector3(c.x, c.y + d, c.z)]];
    }
    const count = outlines!.reduce((n, o) => n + o.length, 0);
    if (count > left) return out;
    left -= count;
    const v = new THREE.Vector3();
    out.footprint = {
      from: drawn ? 'curve' : 'box',
      outlines: outlines!.map((points) =>
        points.map((p) => {
          v.set(p.x, p.y, box ? box.corner.z : p.z).applyMatrix4(place); // at the bottom of the box: outline and height make the room
          return [v.x * metresPerUnit, v.z * metresPerUnit, -v.y * metresPerUnit];
        }),
      ),
    };
    return out;
  };
}
