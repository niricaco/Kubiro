import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dropInvalidTriangles } from '../../src/engine/meshParser';

const mesh = (pos: number[], index?: number[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (index) g.setIndex(index);
  const m = new THREE.Mesh(g);
  new THREE.Group().add(m);
  return m;
};

describe('triangles with a corner that is NaN or infinite', () => {
  it('are dropped from an indexed mesh and the bounds become finite', () => {
    const m = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, Number.NaN, 1, 1], [0, 1, 2, 0, 1, 3]);
    expect(dropInvalidTriangles([m])).toBe(1);
    expect(Array.from(m.geometry.getIndex()!.array)).toEqual([0, 1, 2]);
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    expect([b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(m.geometry.boundingSphere!.radius)).toBe(true);
  });

  it('are dropped from a mesh without an index', () => {
    const m = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, Infinity, 5, 5, 6, 6, 6]);
    expect(dropInvalidTriangles([m])).toBe(1);
    expect(m.geometry.getIndex()!.count).toBe(3);
  });

  it('a mesh with nothing valid left leaves its parent', () => {
    const m = mesh([Number.NaN, 0, 0, 1, 0, 0, 0, 1, 0]);
    const parent = m.parent!;
    expect(dropInvalidTriangles([m])).toBe(1);
    expect(parent.children).toHaveLength(0);
  });

  it('a clean mesh is not touched', () => {
    const m = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(dropInvalidTriangles([m])).toBe(0);
    expect(m.geometry.getIndex()).toBeNull();
  });

  it('a far-away (georeferenced) model keeps its bounds: the left-out corner is not moved to the origin', () => {
    const X = 650000;
    const Y = 240000;
    const m = mesh([X, Y, 0, X + 1, Y, 0, X, Y + 1, 0, Number.NaN, Y, 0], [0, 1, 2, 0, 1, 3]);
    expect(dropInvalidTriangles([m])).toBe(1);
    const b = new THREE.Box3().setFromObject(m);
    expect(b.min.x).toBeCloseTo(X, 0);
    expect(b.min.y).toBeCloseTo(Y, 0);
    expect(b.max.x).toBeCloseTo(X + 1, 0);
  });
});

describe('element ids of a mesh file', () => {
  it('are the same every time the same file is opened', async () => {
    const { parseMeshFile } = await import('../../src/engine/meshParser');
    const { readFileSync } = await import('node:fs');
    const bytes = new Uint8Array(readFileSync('tests/fixtures/two-boxes.obj'));
    const ids = async () => {
      const r = await parseMeshFile(bytes, 'two-boxes.obj', 0, null, false);
      return [...r.model.elements.values()].map((e) => e.globalId);
    };
    const a = await ids();
    expect(a.length).toBeGreaterThan(0);
    expect(new Set(a).size, 'one id per element').toBe(a.length);
    expect(await ids()).toEqual(a);
  });
});
