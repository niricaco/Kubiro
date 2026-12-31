// Where an IFC file puts an object, read from the file text: for storeys and for the outlines of rooms, which the engine
// that makes the triangles does not hand over. In the file's own axes (Z up) and length unit.
import * as THREE from 'three';
import { argAt, listLengthAt, refAt, typeAt, valueAt, type StepIndex, type StepValue } from './stepText';

/** Reads what a line says once, however many others refer to it. Lines that refer to each other in a circle need care of their own. */
export function once<T>(read: (id: number) => T): (id: number) => T {
  const known = new Map<number, T>();
  return (id) => {
    if (known.has(id)) return known.get(id)!;
    const value = read(id);
    known.set(id, value);
    return value;
  };
}

/** The numbers of a list `(1.,2.,3.)`; null when something else is in it. */
export function numbersOf(v: StepValue): number[] | null {
  if (v.kind !== 'list') return null;
  const out: number[] = [];
  for (const i of v.items) {
    if (i.kind !== 'number' || !Number.isFinite(i.value)) return null;
    out.push(i.value);
  }
  return out;
}

/** Coordinates of a point or direction line; a missing third one is 0. */
function coordinatesAt(index: StepIndex, id: number, type: 'IFCCARTESIANPOINT' | 'IFCDIRECTION'): THREE.Vector3 | null {
  const off = index.offsetOf(id);
  if (off < 0 || typeAt(index.buffer, off) !== type) return null;
  const list = argAt(index.buffer, off, 0);
  const n = listLengthAt(index.buffer, list, 3) > 3 ? null : numbersOf(valueAt(index.buffer, list));
  return n && n.length >= 2 ? new THREE.Vector3(n[0], n[1], n[2] ?? 0) : null;
}

/** Reads points, each line once; do not change what it gives. */
export const createPointReader = (index: StepIndex) => once((id) => coordinatesAt(index, id, 'IFCCARTESIANPOINT'));

/** An IFCAXIS2PLACEMENT3D or 2D as a matrix. */
function axisPlacement(index: StepIndex, id: number, point: (id: number) => THREE.Vector3 | null, direction: (id: number) => THREE.Vector3 | null): THREE.Matrix4 | null {
  const b = index.buffer;
  const off = index.offsetOf(id);
  const type = off < 0 ? '' : typeAt(b, off);
  const flat = type === 'IFCAXIS2PLACEMENT2D';
  if (!flat && type !== 'IFCAXIS2PLACEMENT3D') return null;
  const ref = (n: number) => refAt(b, argAt(b, off, n));
  const origin = point(ref(0));
  if (!origin) return null;
  const z = (flat ? null : direction(ref(1))?.clone()) ?? new THREE.Vector3(0, 0, 1);
  const x = direction(ref(flat ? 1 : 2))?.clone() ?? new THREE.Vector3(1, 0, 0);
  z.normalize();
  x.addScaledVector(z, -x.dot(z)); // the file may give a direction that is only roughly square to the axis
  if (z.lengthSq() < 0.5 || x.lengthSq() < 1e-12) return null;
  x.normalize();
  return new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z).setPosition(origin);
}

/** Reads IFCLOCALPLACEMENT lines with all they are relative to; null for one that cannot be read or leads back to itself. */
export function createPlacementReader(index: StepIndex): (id: number) => THREE.Matrix4 | null {
  const b = index.buffer;
  const memo = new Map<number, THREE.Matrix4 | null>();
  const point = createPointReader(index);
  const direction = once((id) => coordinatesAt(index, id, 'IFCDIRECTION'));
  const axis = once((id) => axisPlacement(index, id, point, direction));
  return (id) => {
    // up to the first known one, then down again: a long chain does not fill the call stack
    const chain: number[] = [];
    let at = id;
    while (at >= 0 && !memo.has(at)) {
      memo.set(at, null); // met again on the way: a circle
      chain.push(at);
      const off = index.offsetOf(at);
      at = off < 0 || typeAt(b, off) !== 'IFCLOCALPLACEMENT' ? -1 : refAt(b, argAt(b, off, 0));
    }
    let above: THREE.Matrix4 | null = at >= 0 ? memo.get(at)! : new THREE.Matrix4();
    for (const next of chain.reverse()) {
      const off = index.offsetOf(next);
      const own: THREE.Matrix4 | null = above && off >= 0 && typeAt(b, off) === 'IFCLOCALPLACEMENT' ? axis(refAt(b, argAt(b, off, 1))) : null;
      above = above && own ? above.clone().multiply(own) : null;
      memo.set(next, above);
    }
    return memo.get(id) ?? null;
  };
}

/** The placement of a product (storey, space, wall ...); null when it has none that can be read. */
export function placementOf(index: StepIndex, id: number, read: (id: number) => THREE.Matrix4 | null): THREE.Matrix4 | null {
  const off = index.offsetOf(id);
  const placement = off < 0 ? -1 : refAt(index.buffer, argAt(index.buffer, off, 5));
  return placement < 0 ? null : read(placement);
}
