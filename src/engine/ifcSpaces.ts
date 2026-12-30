// The spaces (rooms) of an IFC file for modules: not drawn and not counted as elements. Their shapes are read from the kept
// file only when a module asks, by the same engine that reads the elements, and are not kept afterwards.
import * as THREE from 'three';
import type { IfcObjectData, LoadedIfcModel } from '../types/bim';
import { checkSolid } from '../utils/solidCheck';
import type { IfcGeometryChunk } from './ifcExtract';
import { ifcObjectOf } from './ifcObjects';
import { readIfcShapes } from './ifcParser';

/** More spaces than any real building has; the rest is left out and the answer says so. */
export const MAX_SPACES = 20_000;
/** A room has some dozens of triangles, one with round walls some thousands. */
export const MAX_SPACE_TRIANGLES = 100_000;
/** Shapes of one answer together, about 150 MB. */
const MAX_ALL_TRIANGLES = 3_000_000;
const MAX_STEPS_UP = 32;

export interface SpaceShape {
  positions: Float32Array;
  index: Uint32Array;
  closed: boolean;
}
export interface SpaceRecord {
  id: number;
  data: IfcObjectData;
  storey: string;
  shape: SpaceShape | null;
  /** Why there is no shape. */
  missing?: 'none' | 'tooBig' | 'fileNotKept';
}
export interface ModelSpaces {
  status: 'read' | 'none' | 'unsupported';
  spaces: SpaceRecord[];
  truncated: boolean;
}

type SpaceModel = Pick<LoadedIfcModel, 'elements' | 'ifcObjects' | 'rawBuffer' | 'originOffset'>;

/** Name of the storey an object is in, up through the spaces and storeys it is a part of. */
function storeyOf(m: SpaceModel, id: number): string {
  const met = new Set<number>();
  for (let step = 0; step < MAX_STEPS_UP && !met.has(id); step++) {
    met.add(id);
    const o = ifcObjectOf(m, id);
    if (!o) break;
    if (o.type === 'IFCBUILDINGSTOREY') return o.name ?? '';
    const up = o.partOf?.find((p) => p.relation === 'aggregates') ?? o.partOf?.find((p) => p.relation === 'container');
    if (!up) break;
    id = up.id;
  }
  return '';
}

/** Adds the pieces of a block to the spaces they belong to, moved to their place in the viewer. */
function place(chunk: IfcGeometryChunk, pieces: Map<number, THREE.BufferGeometry[]>, offset: readonly number[]) {
  const known = new Map(chunk.geometries.map((g) => [g.id, g]));
  const matrix = new THREE.Matrix4();
  const v = new THREE.Vector3();
  for (let i = 0; i < chunk.ids.length / 2; i++) {
    const g = known.get(chunk.ids[i * 2 + 1]);
    if (!g) continue;
    matrix.fromArray(chunk.matrices, i * 16);
    const out = new Float32Array(g.positions.length);
    for (let k = 0; k < out.length; k += 3) {
      v.fromArray(g.positions, k).applyMatrix4(matrix);
      out[k] = v.x + offset[0];
      out[k + 1] = v.y + offset[1];
      out[k + 2] = v.z + offset[2];
    }
    const index = g.indices.slice();
    if (matrix.determinant() < 0) for (let k = 0; k + 2 < index.length; k += 3) [index[k], index[k + 1]] = [index[k + 1], index[k]]; // a mirrored piece keeps facing outwards
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    const id = chunk.ids[i * 2];
    const list = pieces.get(id);
    if (list) list.push(geometry);
    else pieces.set(id, [geometry]);
  }
}

/** One shape of all pieces. */
function join(list: THREE.BufferGeometry[]): SpaceShape {
  const vertices = list.reduce((n, g) => n + g.getAttribute('position').array.length, 0);
  const corners = list.reduce((n, g) => n + g.getIndex()!.count, 0);
  const positions = new Float32Array(vertices);
  const index = new Uint32Array(corners);
  let v = 0;
  let c = 0;
  for (const g of list) {
    const from = g.getIndex()!.array;
    for (let i = 0; i < from.length; i++) index[c++] = from[i] + v / 3;
    positions.set(g.getAttribute('position').array, v);
    v += g.getAttribute('position').array.length;
  }
  const triangles = new Float64Array(corners * 3);
  for (let i = 0; i < corners; i++) for (let k = 0; k < 3; k++) triangles[i * 3 + k] = positions[index[i] * 3 + k];
  return { positions, index, closed: checkSolid(triangles).closed };
}

export async function readIfcSpaces(m: SpaceModel, options: { shapes?: boolean } = {}): Promise<ModelSpaces> {
  if (!m.ifcObjects) return { status: 'unsupported', spaces: [], truncated: false };
  const ids: number[] = [];
  let truncated = false;
  for (const [id, o] of m.ifcObjects.others) {
    if (o.type !== 'IFCSPACE') continue;
    if (ids.length >= MAX_SPACES) {
      truncated = true;
      break;
    }
    ids.push(id);
  }
  if (ids.length === 0) return { status: 'none', spaces: [], truncated: false };

  const pieces = new Map<number, THREE.BufferGeometry[]>();
  let tooBig = new Set<number>();
  if (options.shapes !== false && m.rawBuffer) {
    const offset = m.originOffset ?? [0, 0, 0];
    tooBig = await readIfcShapes(m.rawBuffer, { ids, perElement: MAX_SPACE_TRIANGLES, together: MAX_ALL_TRIANGLES }, (chunk) => place(chunk, pieces, offset));
  }
  const spaces = ids.map((id): SpaceRecord => {
    const list = tooBig.has(id) ? undefined : pieces.get(id);
    const missing = tooBig.has(id) ? 'tooBig' : m.rawBuffer ? 'none' : 'fileNotKept';
    return { id, data: ifcObjectOf(m, id)!, storey: storeyOf(m, id), shape: list ? join(list) : null, ...(list || options.shapes === false ? {} : { missing }) };
  });
  return { status: 'read', spaces, truncated };
}
