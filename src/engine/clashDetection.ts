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

const _triA = new THREE.Triangle();
const _triB = new THREE.Triangle();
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
 * World triangles of one element in a flat array that is reused from pair to pair: a run over a huge model makes
 * hundreds of thousands of narrow phases, and an object per corner and box spent more time in the garbage collector
 * than in the tests. One triangle = 9 corner numbers and 6 box numbers (min x,y,z, max x,y,z).
 */
const STRIDE = 15;
class TriangleSoup {
  data = new Float64Array(STRIDE * 256);
  count = 0;

  /** Makes room for one more triangle and returns where it starts. */
  slot(): number {
    const at = this.count * STRIDE;
    if (at + STRIDE > this.data.length) {
      const grown = new Float64Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    return at;
  }
}

/** Does the segment p -> q of `P` cross triangle `t` of `T`? (Möller–Trumbore; p, q and t are array offsets) */
function segmentIntersectsTriangle(P: Float64Array, p: number, q: number, T: Float64Array, t: number): boolean {
  const px = P[p], py = P[p + 1], pz = P[p + 2];
  let dx = P[q] - px, dy = P[q + 1] - py, dz = P[q + 2] - pz;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 1e-7) return false;
  const s = 1 / len;
  dx *= s;
  dy *= s;
  dz *= s;
  const t0x = T[t], t0y = T[t + 1], t0z = T[t + 2];
  const e1x = T[t + 3] - t0x, e1y = T[t + 4] - t0y, e1z = T[t + 5] - t0z;
  const e2x = T[t + 6] - t0x, e2y = T[t + 7] - t0y, e2z = T[t + 8] - t0z;
  const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-7) return false;
  const inv = 1 / det;
  const sx = px - t0x, sy = py - t0y, sz = pz - t0z;
  const u = (sx * hx + sy * hy + sz * hz) * inv;
  if (u < -1e-4 || u > 1 + 1e-4) return false;
  const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x;
  const v = (dx * kx + dy * ky + dz * kz) * inv;
  if (v < -1e-4 || u + v > 1 + 1e-4) return false;
  const along = (e2x * kx + e2y * ky + e2z * kz) * inv;
  return along >= -1e-4 && along <= len + 1e-4;
}

/**
 * Do all corners of triangle `p` lie on one side of the plane of triangle `t`, clear of it by more than the reach of
 * the segment test (0.1 mm past the ends)? Then no edge of `p` can cross `t`. Most box overlaps end here.
 */
function clearOfPlane(P: Float64Array, p: number, T: Float64Array, t: number): boolean {
  const x0 = T[t], y0 = T[t + 1], z0 = T[t + 2];
  const e1x = T[t + 3] - x0, e1y = T[t + 4] - y0, e1z = T[t + 5] - z0;
  const e2x = T[t + 6] - x0, e2y = T[t + 7] - y0, e2z = T[t + 8] - z0;
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  const reach = 2e-4 * Math.sqrt(nx * nx + ny * ny + nz * nz);
  const d0 = (P[p] - x0) * nx + (P[p + 1] - y0) * ny + (P[p + 2] - z0) * nz;
  const d1 = (P[p + 3] - x0) * nx + (P[p + 4] - y0) * ny + (P[p + 5] - z0) * nz;
  const d2 = (P[p + 6] - x0) * nx + (P[p + 7] - y0) * ny + (P[p + 8] - z0) * nz;
  return (d0 > reach && d1 > reach && d2 > reach) || (d0 < -reach && d1 < -reach && d2 < -reach);
}

function trianglesIntersect(A: Float64Array, a: number, B: Float64Array, b: number): boolean {
  if (
    !clearOfPlane(A, a, B, b) &&
    (segmentIntersectsTriangle(A, a, a + 3, B, b) ||
      segmentIntersectsTriangle(A, a + 3, a + 6, B, b) ||
      segmentIntersectsTriangle(A, a + 6, a, B, b))
  ) {
    return true;
  }
  return (
    !clearOfPlane(B, b, A, a) &&
    (segmentIntersectsTriangle(B, b, b + 3, A, a) ||
      segmentIntersectsTriangle(B, b + 3, b + 6, A, a) ||
      segmentIntersectsTriangle(B, b + 6, b, A, a))
  );
}

/** Fills `out` with the world triangles of these meshes whose box meets `clipBox`. */
function extractTrianglesInBox(meshes: ElementMesh[], clipBox: THREE.Box3, out: TriangleSoup, maxTriangles = 6000): void {
  out.count = 0;
  const { min, max } = clipBox;
  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const pos = geom.getAttribute('position');
    if (!pos) continue;
    const index = geom.getIndex();
    const e = mesh.matrixWorld.elements;
    const triCount = Math.floor((index ? index.count : pos.count) / 3);
    // extremely dense curved meshes: every step-th triangle only
    const step = triCount > maxTriangles ? Math.ceil(triCount / maxTriangles) : 1;
    for (let t = 0; t < triCount; t += step) {
      const at = out.slot();
      const d = out.data;
      for (let c = 0; c < 3; c++) {
        const i = index ? index.getX(t * 3 + c) : t * 3 + c;
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
        const o = at + c * 3;
        d[o] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
        d[o + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
        d[o + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
      }
      const x0 = Math.min(d[at], d[at + 3], d[at + 6]), x1 = Math.max(d[at], d[at + 3], d[at + 6]);
      if (!(x1 >= min.x && x0 <= max.x)) continue;
      const y0 = Math.min(d[at + 1], d[at + 4], d[at + 7]), y1 = Math.max(d[at + 1], d[at + 4], d[at + 7]);
      if (!(y1 >= min.y && y0 <= max.y)) continue;
      const z0 = Math.min(d[at + 2], d[at + 5], d[at + 8]), z1 = Math.max(d[at + 2], d[at + 5], d[at + 8]);
      if (!(z1 >= min.z && z0 <= max.z)) continue;
      d[at + 9] = x0;
      d[at + 10] = y0;
      d[at + 11] = z0;
      d[at + 12] = x1;
      d[at + 13] = y1;
      d[at + 14] = z1;
      out.count++;
    }
  }
}

function boxesMeet(A: Float64Array, a: number, B: Float64Array, b: number): boolean {
  return (
    A[a + 12] >= B[b + 9] && A[a + 9] <= B[b + 12] &&
    A[a + 13] >= B[b + 10] && A[a + 10] <= B[b + 13] &&
    A[a + 14] >= B[b + 11] && A[a + 11] <= B[b + 14]
  );
}

/** Are the two boxes not further apart than `reach`? */
function boxesWithin(A: Float64Array, a: number, B: Float64Array, b: number, reach: number): boolean {
  const dx = Math.max(0, A[a + 9] - B[b + 12], B[b + 9] - A[a + 12]);
  const dy = Math.max(0, A[a + 10] - B[b + 13], B[b + 10] - A[a + 13]);
  const dz = Math.max(0, A[a + 11] - B[b + 14], B[b + 11] - A[a + 14]);
  return dx * dx + dy * dy + dz * dz <= reach * reach;
}

function setTriangle(tri: THREE.Triangle, T: Float64Array, t: number): THREE.Triangle {
  tri.a.fromArray(T, t);
  tri.b.fromArray(T, t + 3);
  tri.c.fromArray(T, t + 6);
  return tri;
}

/** Smallest distance between a corner of either triangle and the other triangle. */
function cornerDistance(A: Float64Array, a: number, B: Float64Array, b: number): number {
  const tA = setTriangle(_triA, A, a);
  const tB = setTriangle(_triB, B, b);
  let best = Infinity;
  const measure = (p: THREE.Vector3, tri: THREE.Triangle) => {
    tri.closestPointToPoint(p, _rayHit);
    best = Math.min(best, p.distanceTo(_rayHit));
  };
  measure(tA.a, tB);
  measure(tA.b, tB);
  measure(tA.c, tB);
  measure(tB.a, tA);
  measure(tB.b, tA);
  measure(tB.c, tA);
  return best;
}

/** Smallest dimension of an element's box in metres: the depth of an element that lies completely inside another. */
function elementMinSize(el: IfcElementRecord): number {
  const size = new THREE.Vector3();
  el.worldBox.getSize(size);
  return Math.min(size.x, size.y, size.z);
}

/** Is the point (u, v) covered by one of these triangles, looking along the axis that is left out? */
function coversPoint(soup: TriangleSoup, iu: number, iv: number, u: number, v: number): boolean {
  const T = soup.data;
  for (let t = 0; t < soup.count * STRIDE; t += STRIDE) {
    if (u < T[t + 9 + iu] || u > T[t + 12 + iu] || v < T[t + 9 + iv] || v > T[t + 12 + iv]) continue;
    const au = T[t + iu], av = T[t + iv], bu = T[t + 3 + iu], bv = T[t + 3 + iv], cu = T[t + 6 + iu], cv = T[t + 6 + iv];
    if (Math.abs((bu - au) * (cv - av) - (bv - av) * (cu - au)) < 1e-12) continue; // seen edge-on
    const s0 = (bu - au) * (v - av) - (bv - av) * (u - au);
    const s1 = (cu - bu) * (v - bv) - (cv - bv) * (u - bu);
    const s2 = (au - cu) * (v - cv) - (av - cv) * (u - cu);
    if ((s0 >= -1e-9 && s1 >= -1e-9 && s2 >= -1e-9) || (s0 <= 1e-9 && s1 <= 1e-9 && s2 <= 1e-9)) return true;
  }
  return false;
}

const _reach = new THREE.Box3();
const _plate = new TriangleSoup();
const _other = new TriangleSoup();

/**
 * Does `other` go straight through a flat part that is thin along `axis`? The part cannot be entered deeper than its
 * own thickness, so the size of the contact says nothing: a beam through a 3 mm plate would pass for two faces that
 * touch. Here the surface of `other` has to cross four levels, just inside both faces of the part and `limit` beyond
 * them, each time more than `limit` inside the part's outline. A part that only touches along its edges (a stiffener
 * between flanges), lies against a face, sits in a groove or is grazed at the rim does not pass.
 */
function goesThroughThinPart(thin: ElementMesh[], box: THREE.Box3, axis: 0 | 1 | 2, other: ElementMesh[], limit: number): boolean {
  extractTrianglesInBox(thin, box, _plate);
  extractTrianglesInBox(other, _reach.copy(box).expandByScalar(limit + 0.001), _other);
  const iu = (axis + 1) % 3, iv = (axis + 2) % 3;
  const lo = box.min.getComponent(axis), hi = box.max.getComponent(axis);
  // a point more than `limit` inside the outline is that far inside the box as well
  const u0 = box.min.getComponent(iu) + limit, u1 = box.max.getComponent(iu) - limit;
  const v0 = box.min.getComponent(iv) + limit, v1 = box.max.getComponent(iv) - limit;
  if (!(u0 < u1 && v0 < v1)) return false;
  const T = _other.data;
  const crossedAt = (level: number): boolean => {
    for (let t = 0; t < _other.count * STRIDE; t += STRIDE) {
      if (T[t + 9 + axis] > level || T[t + 12 + axis] < level) continue;
      // the line in which this triangle cuts the level
      let n = 0, pu = 0, pv = 0, qu = 0, qv = 0;
      for (let e = 0; e < 9 && n < 2; e += 3) {
        const a = t + e, b = t + ((e + 3) % 9);
        const da = T[a + axis] - level, db = T[b + axis] - level;
        if (da > 0 === db > 0) continue;
        const f = da / (da - db);
        const u = T[a + iu] + (T[b + iu] - T[a + iu]) * f;
        const v = T[a + iv] + (T[b + iv] - T[a + iv]) * f;
        if (n++ === 0) { pu = u; pv = v; } else { qu = u; qv = v; }
      }
      if (n < 2) continue;
      // the piece of it inside the narrowed box
      let from = 0, to = 1;
      for (const [p, d, min, max] of [[pu, qu - pu, u0, u1], [pv, qv - pv, v0, v1]]) {
        if (Math.abs(d) < 1e-12) {
          if (p < min || p > max) to = -1;
          continue;
        }
        const a = (min - p) / d, b = (max - p) / d;
        from = Math.max(from, Math.min(a, b));
        to = Math.min(to, Math.max(a, b));
      }
      if (from > to) continue;
      for (let k = 0; k <= 8; k++) {
        const f = from + ((to - from) * k) / 8;
        const u = pu + (qu - pu) * f, v = pv + (qv - pv) * f;
        if (
          coversPoint(_plate, iu, iv, u, v) &&
          coversPoint(_plate, iu, iv, u + limit, v) && coversPoint(_plate, iu, iv, u - limit, v) &&
          coversPoint(_plate, iu, iv, u, v + limit) && coversPoint(_plate, iu, iv, u, v - limit)
        ) return true;
      }
    }
    return false;
  };
  const skin = (hi - lo) * 0.1;
  return crossedAt(lo + skin) && crossedAt(hi - skin) && crossedAt(lo - limit) && crossedAt(hi + limit);
}

/** Depth of a hard contact: the smallest side of its region, except where one part goes straight through a thin one. */
function contactDepth(region: THREE.Vector3, a: ElementMesh[], boxA: THREE.Box3, b: ElementMesh[], boxB: THREE.Box3, limit: number, flush: number): number {
  const depth = Math.min(region.x, region.y, region.z);
  if (depth > flush) return depth;
  const axis = region.x === depth ? 0 : region.y === depth ? 1 : 2;
  const across = Math.min(region.getComponent((axis + 1) % 3), region.getComponent((axis + 2) % 3));
  if (across <= limit) return depth;
  for (const [thin, box, other, otherBox] of [[a, boxA, b, boxB], [b, boxB, a, boxA]] as const) {
    if (box.max.getComponent(axis) - box.min.getComponent(axis) > flush) continue;
    if (!goesThroughThinPart(thin, box, axis, other, limit)) continue;
    // how far the thin part would have to move along the axis to come free
    const free = Math.min(box.max.getComponent(axis) - otherBox.min.getComponent(axis), otherBox.max.getComponent(axis) - box.min.getComponent(axis));
    return Math.max(depth, Math.min(across, free));
  }
  return depth;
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
function growByInsideVertices(tris: TriangleSoup, outer: ElementMesh[], outerBox: THREE.Box3, region: THREE.Box3, max = 24): void {
  const inner = outerBox.clone().expandByScalar(-0.001);
  if (inner.isEmpty()) return;
  const seen = new Set<string>();
  const cand: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (let t = 0; t < tris.count; t++) {
    for (let c = 0; c < 9; c += 3) {
      if (!inner.containsPoint(v.fromArray(tris.data, t * STRIDE + c))) continue;
      const k = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      cand.push(v.clone());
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
  const trisA = new TriangleSoup();
  const trisB = new TriangleSoup();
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

    // Narrow phase: Triangle-level verification inside the overlapping clip region
    expandedBoxA.copy(boxA).expandByScalar(clearanceM);
    clipBox.copy(expandedBoxA).intersect(expandedBoxB.copy(boxB).expandByScalar(clearanceM)).expandByScalar(0.02);
    extractTrianglesInBox(itemA.el.meshes, clipBox, trisA);
    trisB.count = 0;
    if (trisA.count > 0) extractTrianglesInBox(itemB.el.meshes, clipBox, trisB);
    const A = trisA.data;
    const B = trisB.data;

    // (no triangles in the contact region can still mean one element lies wholly inside the other: tested below)

    let confirmedHard = false;
    let minClearance = Infinity;
    const clashRegion = new THREE.Box3();

    for (let a = 0; a < trisA.count * STRIDE; a += STRIDE) {
      for (let b = 0; b < trisB.count * STRIDE; b += STRIDE) {
        if (++steps % 64 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
          lastYieldAt = performance.now();
          yield sweep.progress;
        }
        if (boxesMeet(A, a, B, b) && trianglesIntersect(A, a, B, b)) {
          confirmedHard = true;
          pieceBox.min.set(Math.max(A[a + 9], B[b + 9]), Math.max(A[a + 10], B[b + 10]), Math.max(A[a + 11], B[b + 11]));
          pieceBox.max.set(Math.min(A[a + 12], B[b + 12]), Math.min(A[a + 13], B[b + 13]), Math.min(A[a + 14], B[b + 14]));
          clashRegion.union(pieceBox);
        }
        // boxes further apart than the clearance: the triangles are too, no need to measure them
        if (!confirmedHard && clearanceM > 0 && boxesWithin(A, a, B, b, clearanceM + 1e-6)) {
          const d = cornerDistance(A, a, B, b);
          if (d < minClearance) minClearance = d;
          if (d <= clearanceM) {
            pieceBox.min.fromArray(A, a + 9);
            pieceBox.max.fromArray(A, a + 12);
            clashRegion.union(pieceBox.expandByScalar(0.02));
          }
        }
      }
      if (confirmedHard && clashRegion.isEmpty() === false && trisA.count * trisB.count > 60000) {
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
      penetrationM = contactDepth(size, itemA.el.meshes, boxA, itemB.el.meshes, boxB, Math.max(toleranceM, flushIgnoreM), flushIgnoreM);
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

    const pairKey =
      itemA.el.id < itemB.el.id ? `${itemA.el.id}__${itemB.el.id}` : `${itemB.el.id}__${itemA.el.id}`;
    if (seenPairs.has(pairKey)) continue;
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
