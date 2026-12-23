import * as THREE from 'three';
import type { ElementGeometry } from '../types/bim';

/**
 * The shape of one element piece, read from the buffers of the BatchedMesh that draws it.
 *
 * The loaders used to keep every piece twice: once in the batch (for drawing) and once as a BufferGeometry of its
 * own (for edges, clash tests, quantities, export). The second copy cost its vertex data again plus about 2 KB of
 * objects per piece, a quarter of a gigabyte on a model of 100,000 elements. This view gives the same data from the
 * batch: `getAttribute('position' | 'normal')` and `getIndex()` hand out short-lived wrappers, nothing is copied.
 */
export class BatchGeometryView implements ElementGeometry {
  private readonly vertexStart: number;
  private readonly vertexCount: number;
  private readonly indexStart: number;
  private readonly indexCount: number;

  constructor(
    private readonly batch: THREE.BatchedMesh,
    private readonly geometryId: number,
  ) {
    const r = batch.getGeometryRangeAt(geometryId)!;
    this.vertexStart = r.vertexStart;
    this.vertexCount = r.vertexCount;
    this.indexStart = r.indexStart;
    this.indexCount = r.indexCount;
  }

  getAttribute(name: string): THREE.BufferAttribute | undefined {
    const src = this.batch.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!src) return undefined;
    const size = src.itemSize;
    const arr = src.array as Float32Array;
    return new THREE.BufferAttribute(arr.subarray(this.vertexStart * size, (this.vertexStart + this.vertexCount) * size), size);
  }

  /** Vertex numbers of the triangles, counted from this piece's first vertex (as in a geometry of its own). */
  getIndex(): THREE.BufferAttribute | null {
    const src = this.batch.geometry.getIndex();
    if (!src) return null;
    const arr = src.array;
    const start = this.indexStart;
    const base = this.vertexStart;
    const view = {
      isBufferAttribute: true,
      itemSize: 1,
      count: this.indexCount,
      getX: (i: number) => arr[start + i] - base,
    };
    return view as unknown as THREE.BufferAttribute;
  }

  get boundingBox(): THREE.Box3 | null {
    return this.batch.getBoundingBoxAt(this.geometryId, new THREE.Box3());
  }

  dispose(): void {
    // the batch owns the data
  }
}

/** A BufferGeometry of its own (position, normal, index) for code that changes or exports the shape. */
export function toBufferGeometry(g: ElementGeometry): THREE.BufferGeometry {
  if (g instanceof THREE.BufferGeometry) return g.clone();
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (a) out.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(), a.itemSize));
  }
  const idx = g.getIndex();
  if (idx) {
    const copy = new Uint32Array(idx.count);
    for (let i = 0; i < idx.count; i++) copy[i] = idx.getX(i);
    out.setIndex(new THREE.BufferAttribute(copy, 1));
  }
  return out;
}
