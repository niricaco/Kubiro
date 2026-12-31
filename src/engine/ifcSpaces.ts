// The spaces (rooms) of an IFC file for modules: not drawn and not counted as elements. Their shapes are read from the kept
// file only when a module asks, by the same engine that reads the elements, and are not kept afterwards.
import * as THREE from 'three';
import type { IfcObjectData, LoadedIfcModel } from '../types/bim';
import { checkSolid, facesToTurn, turnFace } from '../utils/solidCheck';
import { yieldNow } from '../utils/yieldNow';
import type { IfcGeometryChunk } from './ifcExtract';
import { createPlanReader, type Footprint } from './ifcFootprint';
import { ifcObjectOf } from './ifcObjects';
import { readIfcShapes } from './ifcParser';
import { createStepIndexer } from './stepText';

/** More spaces than any real building has; the rest is left out and the answer says so. */
export const MAX_SPACES = 20_000;
/** A room has some dozens of triangles, one with round walls some thousands. Checking this many takes about 0.2 s. */
export const MAX_SPACE_TRIANGLES = 50_000;
/** Shapes of one answer together, about 150 MB. */
const MAX_ALL_TRIANGLES = 3_000_000;
/** Up to this many, faces that look partly in and partly out are turned the same way; for more it would take too long. */
const MAX_TURN_TRIANGLES = 20_000;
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
  /** Plan outline and height, when the file gives them; the outline where the viewer shows the building. */
  footprint?: Footprint;
  height?: number;
  /** Why there is no shape. */
  missing?: 'none' | 'tooBig' | 'fileNotKept';
}
export interface ModelSpaces {
  status: 'read' | 'none' | 'unsupported';
  spaces: SpaceRecord[];
  truncated: boolean;
}

type SpaceModel = Pick<LoadedIfcModel, 'elements' | 'ifcObjects' | 'rawBuffer' | 'originOffset' | 'lengthUnit'>;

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
  if (checkSolid(triangles).closed) return { positions, index, closed: true };
  const turn = index.length / 3 <= MAX_TURN_TRIANGLES ? facesToTurn(triangles) : null;
  if (!turn) return { positions, index, closed: false };
  for (let f = 0; f < turn.length; f++) if (turn[f]) turnFace(triangles, f);
  if (!checkSolid(triangles).closed) return { positions, index, closed: false }; // as the file has it
  for (let f = 0; f < turn.length; f++) if (turn[f]) [index[f * 3], index[f * 3 + 1]] = [index[f * 3 + 1], index[f * 3]];
  return { positions, index, closed: true };
}

/** Reads under way, by the data of the file: a second caller gets the same one. */
const running = new WeakMap<object, Promise<ModelSpaces>>();
/** The end of the last read: an opened file can take hundreds of MB, so there is never more than one at a time. */
let queue: Promise<unknown> = Promise.resolve();

/** Every caller gets shapes of its own: a module may change its arrays or hand them to a worker. */
const ownCopy = (r: ModelSpaces): ModelSpaces => ({
  ...r,
  spaces: r.spaces.map((s) => ({
    ...s,
    ...(s.shape ? { shape: { ...s.shape, positions: s.shape.positions.slice(), index: s.shape.index.slice() } } : {}),
    ...(s.footprint ? { footprint: { ...s.footprint, outlines: s.footprint.outlines.map((o) => o.map((p): [number, number, number] => [...p])) } } : {}),
  })),
});

export function readIfcSpaces(m: SpaceModel, options: { shapes?: boolean } = {}): Promise<ModelSpaces> {
  if (options.shapes === false || !m.ifcObjects) return read(m, false); // from what is in memory, no file is opened
  const known = running.get(m.ifcObjects);
  if (known) return known.then(ownCopy);
  const key = m.ifcObjects;
  const result = queue.then(() => read(m, true));
  running.set(key, result);
  queue = result.catch(() => undefined).then(() => void running.delete(key));
  return result.then(ownCopy);
}

async function read(m: SpaceModel, shapes: boolean): Promise<ModelSpaces> {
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
  let planOf: ReturnType<typeof createPlanReader> | null = null;
  const offset = m.originOffset ?? [0, 0, 0];
  if (shapes && m.rawBuffer) {
    const indexer = createStepIndexer(m.rawBuffer);
    while (!indexer.advance(8 * 1024 * 1024)) await yieldNow();
    planOf = createPlanReader(indexer.finish(), m.lengthUnit ?? 1);
    tooBig = await readIfcShapes(m.rawBuffer, { ids, perElement: MAX_SPACE_TRIANGLES, together: MAX_ALL_TRIANGLES }, (chunk) => place(chunk, pieces, offset));
  }
  const spaces: SpaceRecord[] = [];
  let last = performance.now();
  for (const id of ids) {
    const list = tooBig.has(id) ? undefined : pieces.get(id);
    pieces.delete(id);
    const missing = tooBig.has(id) ? 'tooBig' : m.rawBuffer ? 'none' : 'fileNotKept';
    const { footprint, height } = planOf?.(id) ?? {};
    for (const p of footprint?.outlines.flat() ?? []) for (let k = 0; k < 3; k++) p[k] += offset[k];
    spaces.push({
      id,
      data: ifcObjectOf(m, id)!,
      storey: storeyOf(m, id),
      shape: list ? join(list) : null,
      ...(footprint ? { footprint } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(list || !shapes ? {} : { missing }),
    });
    if (shapes && performance.now() - last > 16) {
      await yieldNow(); // up to millions of triangles are checked here: the page must stay usable
      last = performance.now();
    }
  }
  return { status: 'read', spaces, truncated };
}
