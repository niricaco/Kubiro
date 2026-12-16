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

  it('picking and boxes recomputed from world matrices follow the flattening', () => {
    const group = new THREE.Group();
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 100, 0), new THREE.Vector3(10, 100, 0)]);
    const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial());
    group.add(line);
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 5), new THREE.Vector3(10, 0, 5)]), new THREE.LineBasicMaterial()));
    group.updateMatrixWorld(true);
    const worldBox = new THREE.Box3().setFromObject(group);
    const model = { group, worldBox, elements: new Map() };
    setModelFlat(model, true);
    // same recomputation as the clash run and the snapping use
    const box = geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox!);
    const b = box.clone().applyMatrix4(line.matrixWorld);
    expect(b.max.y - b.min.y).toBeLessThan(1e-6);
    const rc = new THREE.Raycaster(new THREE.Vector3(5, 50, 0.0), new THREE.Vector3(0, 1, 0));
    rc.params.Line = { threshold: 0.5 };
    const hit = rc.intersectObject(line);
    expect(hit.length).toBe(1);
    expect(Math.abs(hit[0].point.y - 50)).toBeLessThan(0.1); // squashed about the middle of 0..100
    // the stored model box is the same plane
    expect(model.worldBox.max.y - model.worldBox.min.y).toBeCloseTo(0.1, 6);
    expect(Math.abs(model.worldBox.max.y - b.max.y)).toBeLessThan(1e-6);
  });
});
