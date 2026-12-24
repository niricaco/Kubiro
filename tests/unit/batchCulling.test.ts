import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { batchesOnRay, boxFullyInView, installBatchCulling, spatialOrder } from '../../src/utils/batchCulling';

function cameraAt(pos: [number, number, number], lookAt: [number, number, number], fov = 50) {
  const cam = new THREE.PerspectiveCamera(fov, 1.5, 0.1, 1000);
  cam.position.set(...pos);
  cam.lookAt(...lookAt);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  return cam;
}

/** Boxes of 1 m at the given places, in one batch (not transparent, not sorted). */
function batchAt(places: [number, number, number][]) {
  const geom = new THREE.BoxGeometry(1, 1, 1);
  const batch = new THREE.BatchedMesh(places.length, geom.getAttribute('position').count, geom.getIndex()!.count, new THREE.MeshBasicMaterial());
  const g = batch.addGeometry(geom);
  for (const p of places) batch.setMatrixAt(batch.addInstance(g), new THREE.Matrix4().makeTranslation(...p));
  batch.sortObjects = false;
  batch.computeBoundingBox();
  batch.computeBoundingSphere();
  batch.updateMatrixWorld(true);
  return batch;
}

const drawn = (b: THREE.BatchedMesh) => (b as unknown as { _multiDrawCount: number })._multiDrawCount;
const frame = (b: THREE.BatchedMesh, cam: THREE.Camera) =>
  b.onBeforeRender({ isWebGPURenderer: false } as unknown as THREE.WebGLRenderer, new THREE.Scene(), cam, b.geometry, b.material as THREE.Material, null as unknown as THREE.Group);

describe('whole-batch view test', () => {
  const box = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  const I = new THREE.Matrix4();
  it('tells a box completely in view from one cut by the edge, behind the camera or moved by its object', () => {
    expect(boxFullyInView(box, I, cameraAt([0, 0, 10], [0, 0, 0]))).toBe(true);
    expect(boxFullyInView(box, I, cameraAt([0, 0, 10], [6.5, 0, 0]))).toBe(false); // cut by the left edge
    expect(boxFullyInView(box, I, cameraAt([0, 0, 10], [0, 0, 20]))).toBe(false); // behind
    expect(boxFullyInView(box, I, cameraAt([0, 0, 0.5], [0, 0, -5]))).toBe(false); // camera inside
    expect(boxFullyInView(box, new THREE.Matrix4().makeTranslation(50, 0, 0), cameraAt([0, 0, 10], [0, 0, 0]))).toBe(false);
  });

  it('a batch completely in view draws every instance without testing them one by one, frame after frame', () => {
    const batch = batchAt([[-2, 0, 0], [0, 0, 0], [2, 0, 0]]);
    installBatchCulling(batch);
    const all = cameraAt([0, 0, 20], [0, 0, 0]);
    frame(batch, all);
    expect(batch.userData.cullState).toBe('whole');
    expect(batch.perObjectFrustumCulled).toBe(false);
    expect(drawn(batch)).toBe(3);
    // the next frames reuse the list: the per-frame walk over the instances (and the texture upload) is gone
    const uploads = (batch as unknown as { _indirectTexture: THREE.Texture })._indirectTexture.version;
    frame(batch, all);
    frame(batch, cameraAt([0, 5, 20], [0, 0, 0]));
    expect((batch as unknown as { _indirectTexture: THREE.Texture })._indirectTexture.version).toBe(uploads);
    expect(drawn(batch)).toBe(3);
  });

  it('a batch cut by the edge of the view is tested per instance, and is complete again when it comes back', () => {
    const batch = batchAt([[-20, 0, 0], [0, 0, 0], [20, 0, 0]]);
    installBatchCulling(batch);
    frame(batch, cameraAt([0, 0, 100], [0, 0, 0]));
    expect(drawn(batch)).toBe(3);
    frame(batch, cameraAt([20, 0, 6], [20, 0, 0])); // only the box at x = 20
    expect(batch.userData.cullState).toBe('perObject');
    expect(drawn(batch)).toBe(1);
    frame(batch, cameraAt([0, 0, 100], [0, 0, 0]));
    expect(batch.userData.cullState).toBe('whole');
    expect(drawn(batch)).toBe(3);
  });

  it('hiding an instance still takes effect while the batch is completely in view', () => {
    const batch = batchAt([[-2, 0, 0], [0, 0, 0], [2, 0, 0]]);
    installBatchCulling(batch);
    const all = cameraAt([0, 0, 20], [0, 0, 0]);
    frame(batch, all);
    batch.setVisibleAt(1, false);
    frame(batch, all);
    expect(drawn(batch)).toBe(2);
  });

  it('follows instances that were moved (exploded view): the box is taken again', () => {
    const batch = batchAt([[-2, 0, 0], [0, 0, 0], [2, 0, 0]]);
    installBatchCulling(batch);
    const cam = cameraAt([0, 0, 20], [0, 0, 0]);
    frame(batch, cam);
    batch.setMatrixAt(2, new THREE.Matrix4().makeTranslation(500, 0, 0));
    batch.boundingBox = null;
    batch.boundingSphere = null;
    frame(batch, cam);
    expect(batch.userData.cullState).toBe('perObject');
    expect(drawn(batch)).toBe(2);
  });

  it('leaves batches alone that are sorted every frame (transparent ones)', () => {
    const batch = batchAt([[0, 0, 0]]);
    batch.sortObjects = true;
    const before = batch.onBeforeRender;
    installBatchCulling(batch);
    expect(batch.onBeforeRender).toBe(before);
  });
});

describe('batches a ray can touch', () => {
  it('keeps the batch the ray passes through and drops the others and the ones beyond the ray length', () => {
    const near = batchAt([[0, 0, 0], [1, 0, 0]]);
    const aside = batchAt([[0, 30, 0]]);
    const far = batchAt([[0, 0, -80]]);
    const rc = new THREE.Raycaster(new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, -1));
    expect(batchesOnRay(rc, [near, aside, far])).toEqual([near, far]);
    rc.far = 30;
    expect(batchesOnRay(rc, [near, aside, far])).toEqual([near]);
    // a ray that starts inside a batch's box still gets that batch
    const inside = new THREE.Raycaster(new THREE.Vector3(0.5, 0, 0), new THREE.Vector3(1, 0, 0));
    inside.far = 0.2;
    expect(batchesOnRay(inside, [near])).toEqual([near]);
  });
});

describe('spatial order', () => {
  it('puts neighbours next to each other, whatever order they came in', () => {
    // an 8 x 8 x 8 grid of points in a scrambled order
    const pts: number[] = [];
    for (let k = 0; k < 512; k++) {
      const i = (k * 197) % 512;
      pts.push(i % 8, Math.floor(i / 8) % 8, Math.floor(i / 64));
    }
    const order = spatialOrder(pts);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 512 }, (_, i) => i));
    // cut into 8 runs of 64: every run is one compact eighth of the cube (4 x 4 x 4 points), not a slice through it
    for (let run = 0; run < 8; run++) {
      const box = new THREE.Box3();
      for (const i of order.subarray(run * 64, run * 64 + 64)) box.expandByPoint(new THREE.Vector3(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
      expect(box.getSize(new THREE.Vector3()).toArray()).toEqual([3, 3, 3]);
    }
  });
  it('keeps neighbours together when other items are far away, at several distances', () => {
    const pts: number[] = [];
    for (let k = 0; k < 512; k++) {
      const i = (k * 197) % 512;
      pts.push(i % 8, Math.floor(i / 8) % 8, Math.floor(i / 64));
    }
    for (const far of [1e5, 1e9, 1e14, 1e30, 1e300]) pts.push(far, far, far);
    pts.push(NaN, 0, 0, Infinity, 0, 0);
    const order = [...spatialOrder(pts)];
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 519 }, (_, i) => i));
    const grid = order.filter((i) => i < 512);
    for (let run = 0; run < 8; run++) {
      const box = new THREE.Box3();
      for (const i of grid.slice(run * 64, run * 64 + 64)) box.expandByPoint(new THREE.Vector3(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
      expect(box.getSize(new THREE.Vector3()).toArray()).toEqual([3, 3, 3]);
    }
  });
  it('copes with a single place, an empty list and invalid coordinates', () => {
    expect([...spatialOrder([1, 1, 1, 1, 1, 1])]).toEqual([0, 1]);
    expect(spatialOrder([]).length).toBe(0);
    expect([...spatialOrder([NaN, 0, 0, 5, 5, 5, 0, 0, 0])].sort()).toEqual([0, 1, 2]);
  });
});
