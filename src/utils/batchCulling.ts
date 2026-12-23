import * as THREE from 'three';

// A BatchedMesh with `perObjectFrustumCulled` tests every instance against the view on every frame (matrix read,
// sphere transform, plane tests) and uploads the draw list again: about 0.3 ms per thousand instances, 60 ms a frame
// on a model of 200,000 pieces, even when the whole model is on the screen. The loaders put neighbouring pieces into
// the same batch (`spatialOrder`), so most batches are either completely in view or completely out of it:
// - completely out: three.js skips the batch itself (its bounding sphere),
// - completely in: nothing to test per instance, the draw list of the last "everything" pass is reused,
// - cut by the edge of the view: tested per instance as before.

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();
const _corner = new THREE.Vector3();

/** Is the box (local frame of an object with this world matrix) completely inside the camera's view volume? */
export function boxFullyInView(box: THREE.Box3, matrixWorld: THREE.Matrix4, camera: THREE.Camera): boolean {
  _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(matrixWorld);
  _frustum.setFromProjectionMatrix(_m, camera.coordinateSystem, (camera as THREE.PerspectiveCamera).reversedDepth);
  for (const plane of _frustum.planes) {
    // the corner of the box that lies deepest on the outer side of this plane
    _corner.set(
      plane.normal.x > 0 ? box.min.x : box.max.x,
      plane.normal.y > 0 ? box.min.y : box.max.y,
      plane.normal.z > 0 ? box.min.z : box.max.z,
    );
    if (plane.distanceToPoint(_corner) < 0) return false;
  }
  return true;
}

type CullState = 'whole' | 'perObject';

/**
 * Makes the batch skip the per-instance view test on frames where it is completely in view.
 * Batches that are sorted every frame (transparent ones) walk their instances anyway and are left alone.
 */
export function installBatchCulling(batch: THREE.BatchedMesh): void {
  if (batch.sortObjects) return;
  const original = batch.onBeforeRender;
  let state: CullState = 'perObject';
  batch.perObjectFrustumCulled = true;
  batch.onBeforeRender = function (this: THREE.BatchedMesh, renderer, scene, camera, geometry, material, group) {
    if (this.boundingBox === null) this.computeBoundingBox();
    const whole = boxFullyInView(this.boundingBox!, this.matrixWorld, camera);
    if (whole) {
      if (state !== 'whole') {
        // the stored draw list is the culled one of an earlier frame: have it rebuilt once with every instance
        (this as unknown as { _visibilityChanged: boolean })._visibilityChanged = true;
        state = 'whole';
      }
      this.perObjectFrustumCulled = false;
    } else {
      this.perObjectFrustumCulled = true;
      state = 'perObject';
    }
    this.userData.cullState = state;
    original.call(this, renderer, scene, camera, geometry, material, group);
  };
}

const _box = new THREE.Box3();
const _hit = new THREE.Vector3();

/**
 * The batches a ray can touch: three.js tests every instance of every batch it is given, so the ones whose box the
 * ray misses are dropped first (with neighbours batched together, that is most of a large model).
 */
export function batchesOnRay<T extends THREE.BatchedMesh>(raycaster: THREE.Raycaster, batches: T[]): T[] {
  const out: T[] = [];
  for (const b of batches) {
    if (b.boundingBox === null) b.computeBoundingBox();
    _box.copy(b.boundingBox!).applyMatrix4(b.matrixWorld);
    if (raycaster.ray.intersectBox(_box, _hit) === null) continue;
    if (Number.isFinite(raycaster.far) && raycaster.ray.origin.distanceTo(_hit) > raycaster.far && !_box.containsPoint(raycaster.ray.origin)) continue;
    out.push(b);
  }
  return out;
}

/** Spreads the lowest 10 bits of v so that two zero bits follow each bit. */
function part1By2(v: number): number {
  v &= 0x3ff;
  v = (v | (v << 16)) & 0xff0000ff;
  v = (v | (v << 8)) & 0x0300f00f;
  v = (v | (v << 4)) & 0x030c30c3;
  v = (v | (v << 2)) & 0x09249249;
  return v >>> 0;
}

/**
 * Order (indices into the input) that keeps neighbours in space next to each other: points sorted along a Z-order
 * curve through their bounding box. `centers` holds x, y, z per item.
 */
export function spatialOrder(centers: Float64Array | Float32Array | number[]): Uint32Array {
  const n = Math.floor(centers.length / 3);
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = centers[i * 3], y = centers[i * 3 + 1], z = centers[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  // one scale for the three axes: a cell of the curve is a cube in space, whatever the shape of the model
  const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  const sx = extent > 0 ? 1023 / extent : 0;
  const sy = sx;
  const sz = sx;
  const codes = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = centers[i * 3], y = centers[i * 3 + 1], z = centers[i * 3 + 2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue; // stays 0: first, with the corner
    codes[i] = (part1By2((x - minX) * sx) | (part1By2((y - minY) * sy) << 1) | (part1By2((z - minZ) * sz) << 2)) >>> 0;
  }
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  // equal codes keep their input order (the comparison falls back to the index)
  return order.sort((a, b) => codes[a] - codes[b] || a - b);
}
