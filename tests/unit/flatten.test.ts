import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { setModelFlat, FLAT_SCALE } from '../../src/utils/flatten';

function make() {
  const group = new THREE.Group();
  group.position.set(5, 2, 7);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  mesh.position.set(0, 100, 0);
  group.add(mesh);
  const worldBox = new THREE.Box3(new THREE.Vector3(4, 2, 6), new THREE.Vector3(6, 152, 8));
  const el = { worldBox: new THREE.Box3(new THREE.Vector3(4, 100, 6), new THREE.Vector3(6, 102, 8)) };
  return { group, worldBox, elements: new Map([[1, el]]), mesh, el };
}

describe('setModelFlat', () => {
  it('squashes the height and restores it exactly', () => {
    const m = make();
    const w0 = new THREE.Vector3();
    m.mesh.getWorldPosition(w0);
    expect(setModelFlat(m, true)).toBe(true);
    const w1 = new THREE.Vector3();
    m.mesh.getWorldPosition(w1);
    expect(m.worldBox.max.y - m.worldBox.min.y).toBeCloseTo(150 * FLAT_SCALE, 6);
    expect(w1.x).toBeCloseTo(w0.x);
    expect(w1.z).toBeCloseTo(w0.z);
    // the model stays near the middle of its old height range
    expect(Math.abs(w1.y - 77)).toBeLessThan(0.1);
    expect(setModelFlat(m, true)).toBe(false);
    setModelFlat(m, false);
    const w2 = new THREE.Vector3();
    m.mesh.getWorldPosition(w2);
    expect(w2.y).toBeCloseTo(w0.y, 6);
    expect(m.worldBox.min.y).toBeCloseTo(2, 6);
    expect(m.worldBox.max.y).toBeCloseTo(152, 6);
    expect(m.el.worldBox.min.y).toBeCloseTo(100, 6);
  });
});
