import * as THREE from 'three';
import { SweepAndPrune } from '../utils/broadPhase';
import { ClashGroupConfig, compileGroupRules, groupIdsOf, groupLabel, shouldTestPairCompiled } from '../utils/clashGroups';
import { ClashRecord, ElementMesh, IfcElementRecord, LoadedIfcModel } from '../types/bim';
import { yieldNow } from '../utils/yieldNow';

export type ClashTargetFilter =
  | { kind: 'all' }
  | { kind: 'model'; modelId: string }
  | { kind: 'layer'; ifcType: string };

export interface ClashRunOptions {
  models: LoadedIfcModel[];
  targetA: ClashTargetFilter;
  targetB: ClashTargetFilter;
  /** Hard clash tolerance: a penetration smaller than this is ignored (raising it makes clashes disappear). */
  toleranceMm: number;
  /** Optional clearance test: also report pairs that do not touch but are closer than this. 0 = off. */
  clearanceMm?: number;
  hiddenTypes: Set<string>;
  hiddenStoreys: Set<string>;
  visibleOnly: boolean;
  /** Group mode: when set, targetA/targetB are ignored and the group rules decide which pairs are tested. */
  groups?: ClashGroupConfig;
}

const _vA0 = new THREE.Vector3();
const _vA1 = new THREE.Vector3();
const _vA2 = new THREE.Vector3();
const _vB0 = new THREE.Vector3();
const _vB1 = new THREE.Vector3();
const _vB2 = new THREE.Vector3();
const _triBoxA = new THREE.Box3();
const _triBoxB = new THREE.Box3();
const _triA = new THREE.Triangle();
const _triB = new THREE.Triangle();
const _edge1 = new THREE.Vector3();
const _edge2 = new THREE.Vector3();
const _segDir = new THREE.Vector3();
const _segStart = new THREE.Vector3();
const _rayHit = new THREE.Vector3();

function matchesFilter(
  model: LoadedIfcModel,
  el: IfcElementRecord,
  filter: ClashTargetFilter
): boolean {
  if (filter.kind === 'all') return true;
  if (filter.kind === 'model') return model.id === filter.modelId;
  return el.ifcType === filter.ifcType;
}

function isElementVisible(
  model: LoadedIfcModel,
  el: IfcElementRecord,
  hiddenTypes: Set<string>,
  hiddenStoreys: Set<string>
): boolean {
  if (!model.visible) return false;
  if (hiddenTypes.has(el.ifcType)) return false;
  if (hiddenStoreys.has(el.storeyName)) return false;
  return true;
}

/**
 * Checks whether segment (p0 -> p1) intersects triangle (t0, t1, t2)
 */
function segmentIntersectsTriangle(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  t0: THREE.Vector3,
  t1: THREE.Vector3,
  t2: THREE.Vector3
): boolean {
  _segDir.subVectors(p1, p0);
  const len = _segDir.length();
  if (len < 1e-7) return false;
  _segDir.divideScalar(len);

  // Möller–Trumbore ray-triangle test
  _edge1.subVectors(t1, t0);
  _edge2.subVectors(t2, t0);
  const pvec = new THREE.Vector3().crossVectors(_segDir, _edge2);
  const det = _edge1.dot(pvec);
  if (Math.abs(det) < 1e-7) return false;

  const invDet = 1.0 / det;
  _segStart.subVectors(p0, t0);
  const u = _segStart.dot(pvec) * invDet;
  if (u < -1e-4 || u > 1 + 1e-4) return false;

  const qvec = new THREE.Vector3().crossVectors(_segStart, _edge1);
  const v = _segDir.dot(qvec) * invDet;
  if (v < -1e-4 || u + v > 1 + 1e-4) return false;

  const t = _edge2.dot(qvec) * invDet;
  return t >= -1e-4 && t <= len + 1e-4;
}

function trianglesIntersect(
  a0: THREE.Vector3,
  a1: THREE.Vector3,
  a2: THREE.Vector3,
  b0: THREE.Vector3,
  b1: THREE.Vector3,
  b2: THREE.Vector3
): boolean {
  if (
    segmentIntersectsTriangle(a0, a1, b0, b1, b2) ||
    segmentIntersectsTriangle(a1, a2, b0, b1, b2) ||
    segmentIntersectsTriangle(a2, a0, b0, b1, b2) ||
    segmentIntersectsTriangle(b0, b1, a0, a1, a2) ||
    segmentIntersectsTriangle(b1, b2, a0, a1, a2) ||
    segmentIntersectsTriangle(b2, b0, a0, a1, a2)
  ) {
    return true;
  }
  return false;
}

interface WorldTri {
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  box: THREE.Box3;
}

function extractTrianglesInBox(
  meshes: ElementMesh[],
  clipBox: THREE.Box3,
  maxTriangles = 6000
): WorldTri[] {
  const tris: WorldTri[] = [];
  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const posAttr = geom.getAttribute('position');
    if (!posAttr) continue;
    const indexAttr = geom.getIndex();
    const matrix = mesh.matrixWorld;

    const triCount = indexAttr
      ? Math.floor(indexAttr.count / 3)
      : Math.floor(posAttr.count / 3);

    if (triCount > maxTriangles) {
      // Fallback: sample stride for extremely dense curved meshes
      const step = Math.ceil(triCount / maxTriangles);
      for (let t = 0; t < triCount; t += step) {
        const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
        const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

        const p0 = new THREE.Vector3().fromBufferAttribute(posAttr, i0).applyMatrix4(matrix);
        const p1 = new THREE.Vector3().fromBufferAttribute(posAttr, i1).applyMatrix4(matrix);
        const p2 = new THREE.Vector3().fromBufferAttribute(posAttr, i2).applyMatrix4(matrix);

        const box = new THREE.Box3().setFromPoints([p0, p1, p2]);
        if (box.intersectsBox(clipBox)) {
          tris.push({ p0, p1, p2, box });
        }
      }
      continue;
    }

    for (let t = 0; t < triCount; t++) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      _vA0.fromBufferAttribute(posAttr, i0).applyMatrix4(matrix);
      _vA1.fromBufferAttribute(posAttr, i1).applyMatrix4(matrix);
      _vA2.fromBufferAttribute(posAttr, i2).applyMatrix4(matrix);

      _triBoxA.makeEmpty();
      _triBoxA.expandByPoint(_vA0);
      _triBoxA.expandByPoint(_vA1);
      _triBoxA.expandByPoint(_vA2);

      if (_triBoxA.intersectsBox(clipBox)) {
        tris.push({
          p0: _vA0.clone(),
          p1: _vA1.clone(),
          p2: _vA2.clone(),
          box: _triBoxA.clone(),
        });
      }
    }
  }
  return tris;
}

function minDistanceBetweenPointsAndTri(
  pts: THREE.Vector3[],
  tri: WorldTri
): number {
  _triA.set(tri.p0, tri.p1, tri.p2);
  let best = Infinity;
  for (const p of pts) {
    _triA.closestPointToPoint(p, _rayHit);
    const d = p.distanceTo(_rayHit);
    if (d < best) best = d;
  }
  return best;
}

/** Smallest dimension of an element's box in metres: the depth of an element that lies completely inside another. */
function elementMinSize(el: IfcElementRecord): number {
  const size = new THREE.Vector3();
  el.worldBox.getSize(size);
  return Math.min(size.x, size.y, size.z);
}

const _ray = new THREE.Ray();
const _rayDir = new THREE.Vector3(0.8137, 0.4521, 0.3654).normalize();
const _tv0 = new THREE.Vector3();
const _tv1 = new THREE.Vector3();
const _tv2 = new THREE.Vector3();

/** Ray parity: is the point inside the closed surface made of these meshes? (skipped for very dense meshes) */
function pointInsideMeshes(point: THREE.Vector3, meshes: ElementMesh[]): boolean {
  _ray.set(point, _rayDir);
  let hits = 0;
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) continue;
    const index = mesh.geometry.getIndex();
    const n = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    if (n > 60000) return false;
    for (let t = 0; t < n; t++) {
      _tv0.fromBufferAttribute(pos, index ? index.getX(t * 3) : t * 3).applyMatrix4(mesh.matrixWorld);
      _tv1.fromBufferAttribute(pos, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(mesh.matrixWorld);
      _tv2.fromBufferAttribute(pos, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(mesh.matrixWorld);
      if (_ray.intersectTriangle(_tv0, _tv1, _tv2, false, _rayHit)) hits++;
    }
  }
  return hits % 2 === 1;
}

/** Does a vertex of `inner` lie inside the solid made of `outer`? A few vertices are sampled. */
function anySampleInside(inner: ElementMesh[], outer: ElementMesh[]): boolean {
  const p = new THREE.Vector3();
  for (const mesh of inner) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos || pos.count === 0) continue;
    for (const i of [0, Math.floor(pos.count / 2), pos.count - 1]) {
      p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (pointInsideMeshes(p, outer)) return true;
    }
  }
  return false;
}

/**
 * Grows `region` by the vertices of `tris` that lie inside the solid `outer`. The contact curve alone is flat when
 * only one face of the other element is crossed (a pipe or beam that ends inside a wall); the vertices inside give
 * the real depth. Vertices on the other's box surface (flush contacts) are left out; at most `max` are tested.
 */
function growByInsideVertices(tris: WorldTri[], outer: ElementMesh[], outerBox: THREE.Box3, region: THREE.Box3, max = 24): void {
  const inner = outerBox.clone().expandByScalar(-0.001);
  if (inner.isEmpty()) return;
  const seen = new Set<string>();
  const cand: THREE.Vector3[] = [];
  for (const t of tris) {
    for (const v of [t.p0, t.p1, t.p2]) {
      if (!inner.containsPoint(v)) continue;
      const k = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      cand.push(v);
    }
  }
  const step = Math.max(1, Math.ceil(cand.length / max));
  for (let i = 0; i < cand.length; i += step) {
    if (pointInsideMeshes(cand[i], outer)) region.expandByPoint(cand[i]);
  }
}

// Time-based yielding: the clock is checked every so many steps and control is handed back after ~25 ms,
// so cancel and progress stay responsive whatever the pair count or the triangle work per pair.
const TIME_SLICE_MS = 25;

/** Maximum number of clashes reported; the run stops and flags `truncated` beyond this. */
export const MAX_CLASH_RESULTS = 5000;

export interface ClashRunResult {
  clashes: ClashRecord[];
  /** True when the run stopped at MAX_CLASH_RESULTS. */
  truncated: boolean;
}

interface Item {
  model: LoadedIfcModel;
  el: IfcElementRecord;
  inA: boolean;
  inB: boolean;
  groups: number[];
}

/**
 * The clash run as a resumable job: it `yield`s the progress (0..1) regularly so a caller can keep the UI
 * responsive and allow cancelling. Broad phase = sweep-and-prune on the element boxes; only overlapping
 * pairs reach the group rules and the triangle-level narrow phase.
 */
export function* clashJob(options: ClashRunOptions): Generator<number, ClashRunResult, void> {
  const { models, targetA, targetB, toleranceMm, clearanceMm = 0, hiddenTypes, hiddenStoreys, visibleOnly, groups: groupCfg } = options;
  const rules = groupCfg ? compileGroupRules(groupCfg) : null;

  const items: Item[] = [];
  const pieceBox = new THREE.Box3();
  let lastYieldAt = performance.now();
  let steps = 0;
  for (const model of models) {
    model.group.updateMatrixWorld(true);
    for (const el of model.elements.values()) {
      // collecting the elements of a huge model takes long enough to be felt: hand control back here as well
      if (++steps % 1024 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
        yield 0;
        lastYieldAt = performance.now();
      }
      // Refresh worldBox to reflect any transform
      el.worldBox.makeEmpty();
      for (const m of el.meshes) {
        (m as Partial<THREE.Object3D>).updateWorldMatrix?.(true, false);
        const box = m.geometry.boundingBox;
        if (box) el.worldBox.union(pieceBox.copy(box).applyMatrix4(m.matrixWorld));
      }
      if (visibleOnly && !isElementVisible(model, el, hiddenTypes, hiddenStoreys)) continue;
      if (el.worldBox.isEmpty()) continue;
      const inA = rules ? true : matchesFilter(model, el, targetA);
      const inB = rules ? true : matchesFilter(model, el, targetB);
      if (!inA && !inB) continue;
      items.push({ model, el, inA, inB, groups: rules ? rules.indicesOf(model.fileName, el.ifcType) : [] });
    }
  }

  const toleranceM = Math.max(0, toleranceMm) / 1000;
  const clearanceM = Math.max(0, clearanceMm) / 1000;
  // Minimum physical penetration (5 mm) to ignore flush adjacent wall/slab surface contacts
  const flushIgnoreM = 0.005;

  const clashes: ClashRecord[] = [];
  const seenPairs = new Set<string>();
  const intersectBox = new THREE.Box3();
  const clipBox = new THREE.Box3();
  const expandedBoxA = new THREE.Box3();
  const expandedBoxB = new THREE.Box3();
  let truncated = false;

  const sweep = new SweepAndPrune(items.map((i) => i.el.worldBox), clearanceM);
  yield 0;
  lastYieldAt = performance.now();
  let visited = 0;

  for (const [p, q] of sweep.pairs()) {
    visited++;
    if (++steps % 64 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
      lastYieldAt = performance.now();
      yield sweep.progress;
    }
    const ip = items[p];
    const iq = items[q];
    if (ip.el.id === iq.el.id) continue;

    // Orientation: A must be in the A list and B in the B list
    let itemA: Item;
    let itemB: Item;
    if (ip.inA && iq.inB && iq.inA && ip.inB) {
      [itemA, itemB] = ip.el.id < iq.el.id ? [ip, iq] : [iq, ip];
    } else if (ip.inA && iq.inB) {
      [itemA, itemB] = [ip, iq];
    } else if (iq.inA && ip.inB) {
      [itemA, itemB] = [iq, ip];
    } else {
      continue;
    }

    if (rules && !shouldTestPairCompiled(itemA.groups, itemB.groups, rules)) continue;
    // an ungrouped model is a group of its own: no self-check unless asked for
    if (rules && !groupCfg?.checkWithinModel && itemA.model.id === itemB.model.id && itemA.groups.length === 0 && itemB.groups.length === 0) continue;

    const boxA = itemA.el.worldBox;
    const boxB = itemB.el.worldBox;

    // Exact physical box intersection (without tolerance expansion)
    intersectBox.copy(boxA).intersect(boxB);
    const hasBoxOverlap = !intersectBox.isEmpty();

    const pairKey =
      itemA.el.id < itemB.el.id ? `${itemA.el.id}__${itemB.el.id}` : `${itemB.el.id}__${itemA.el.id}`;
    if (seenPairs.has(pairKey)) continue;

    // Narrow phase: Triangle-level verification inside the overlapping clip region
    expandedBoxA.copy(boxA).expandByScalar(clearanceM);
    clipBox.copy(expandedBoxA).intersect(expandedBoxB.copy(boxB).expandByScalar(clearanceM)).expandByScalar(0.02);
    const trisA = extractTrianglesInBox(itemA.el.meshes, clipBox);
    const trisB = extractTrianglesInBox(itemB.el.meshes, clipBox);

    // (no triangles in the contact region can still mean one element lies wholly inside the other: tested below)

    let confirmedHard = false;
    let minClearance = Infinity;
    const clashRegion = new THREE.Box3();

    for (const tA of trisA) {
      for (const tB of trisB) {
        if (++steps % 64 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
          lastYieldAt = performance.now();
          yield sweep.progress;
        }
        if (tA.box.intersectsBox(tB.box)) {
          if (trianglesIntersect(tA.p0, tA.p1, tA.p2, tB.p0, tB.p1, tB.p2)) {
            confirmedHard = true;
            const overlap = tA.box.clone().intersect(tB.box);
            clashRegion.union(overlap);
          }
        }
        if (!confirmedHard && clearanceM > 0) {
          const d1 = minDistanceBetweenPointsAndTri([tA.p0, tA.p1, tA.p2], tB);
          const d2 = minDistanceBetweenPointsAndTri([tB.p0, tB.p1, tB.p2], tA);
          const d = Math.min(d1, d2);
          if (d < minClearance) minClearance = d;
          if (d <= clearanceM) {
            clashRegion.union(tA.box.clone().expandByScalar(0.02));
          }
        }
      }
      if (confirmedHard && clashRegion.isEmpty() === false && trisA.length * trisB.length > 60000) {
        break;
      }
    }

    // Complete containment (a small element wholly inside a solid one, no surface crossing): a real inside test with
    // a ray-parity check of sample points, not a box test (diagonal pipes and beams have huge, mostly empty boxes).
    let penetrationM = 0;
    if (confirmedHard && !clashRegion.isEmpty()) {
      growByInsideVertices(trisA, itemB.el.meshes, boxB, clashRegion);
      growByInsideVertices(trisB, itemA.el.meshes, boxA, clashRegion);
      const size = new THREE.Vector3();
      clashRegion.getSize(size);
      penetrationM = Math.min(size.x, size.y, size.z);
    }
    if (!confirmedHard && hasBoxOverlap) {
      const inside =
        (boxA.containsBox(boxB) && anySampleInside(itemB.el.meshes, itemA.el.meshes) && elementMinSize(itemB.el)) ||
        (boxB.containsBox(boxA) && anySampleInside(itemA.el.meshes, itemB.el.meshes) && elementMinSize(itemA.el)) ||
        0;
      if (inside > 0) {
        confirmedHard = true;
        penetrationM = inside;
        clashRegion.copy(intersectBox);
      }
    }
    // hard-clash tolerance: a penetration not deeper than the tolerance is ignored (flush contacts under 5 mm always)
    if (confirmedHard && penetrationM <= Math.max(toleranceM, flushIgnoreM) - 1e-9) {
      confirmedHard = false;
      minClearance = Infinity;
    }

    // a narrow phase can be slow: give the caller a chance to breathe after each one
    yield sweep.progress;
    lastYieldAt = performance.now();

    if (!confirmedHard && (clearanceM === 0 || minClearance > clearanceM)) continue;

    seenPairs.add(pairKey);

    const finalBox = !clashRegion.isEmpty() ? clashRegion : !intersectBox.isEmpty() ? intersectBox : clipBox;
    const center = new THREE.Vector3();
    finalBox.getCenter(center);

    const penMm = confirmedHard
      ? Math.max(1, Math.round(penetrationM * 1000))
      : -Math.round(minClearance * 1000);

    clashes.push({
      id: pairKey,
      index: 0,
      severity: confirmedHard ? 'hard' : 'clearance',
      status: 'open',
      modelAId: itemA.model.id,
      modelAName: itemA.model.fileName,
      elementAExpressID: itemA.el.expressID,
      elementAName: itemA.el.name,
      elementAType: itemA.el.ifcType,
      modelBId: itemB.model.id,
      modelBName: itemB.model.fileName,
      elementBExpressID: itemB.el.expressID,
      elementBName: itemB.el.name,
      elementBType: itemB.el.ifcType,
      intersectionCenter: [center.x, center.y, center.z],
      intersectionMin: [finalBox.min.x, finalBox.min.y, finalBox.min.z],
      intersectionMax: [finalBox.max.x, finalBox.max.y, finalBox.max.z],
      penetrationMm: penMm,
      storeyName: itemA.el.storeyName || itemB.el.storeyName,
      ...(groupCfg
        ? {
            groupAName: groupLabel(groupIdsOf(itemA.model.fileName, itemA.el.ifcType, groupCfg.groups), groupCfg),
            groupBName: groupLabel(groupIdsOf(itemB.model.fileName, itemB.el.ifcType, groupCfg.groups), groupCfg),
          }
        : {}),
    });

    if (clashes.length >= MAX_CLASH_RESULTS) {
      truncated = true;
      break;
    }
  }

  clashes.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'hard' ? -1 : 1;
    return b.penetrationMm - a.penetrationMm;
  });
  clashes.forEach((c, idx) => {
    c.index = idx + 1;
  });

  return { clashes, truncated };
}

/** Synchronous run (tests, small models). */
export function runClashDetection(options: ClashRunOptions): ClashRecord[] {
  const job = clashJob(options);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value.clashes;
  }
}

/** Run without freezing the UI: works in ~25 ms slices, reports progress (0..1) and can be cancelled. */
export async function runClashDetectionAsync(
  options: ClashRunOptions,
  hooks: { onProgress?: (fraction: number) => void; signal?: { cancelled: boolean } } = {}
): Promise<ClashRunResult | null> {
  const job = clashJob(options);
  let sliceStart = performance.now();
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
    if (hooks.signal?.cancelled) return null;
    if (performance.now() - sliceStart > 25) {
      hooks.onProgress?.(r.value);
      await yieldNow();
      if (hooks.signal?.cancelled) return null;
      sliceStart = performance.now();
    }
  }
}
