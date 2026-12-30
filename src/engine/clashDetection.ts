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
  /** Stop at the first clash (when only the question is whether there is one). */
  firstOnly?: boolean;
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

/** At most this many triangles of one element are looked at in one contact region (about 36 MB of numbers). */
const MAX_REGION_TRIANGLES = 300_000;
/** At most this many pairs of triangles that are close to each other are looked at for one pair of elements. */
const MAX_TRIANGLE_PAIRS = 20_000_000;

/**
 * Fills `out` with the world triangles of these meshes whose box meets `clipBox`. More than `most` of them: evenly
 * chosen ones. Returns whether all are there.
 */
function extractTrianglesInBox(meshes: ElementMesh[], clipBox: THREE.Box3, out: TriangleSoup, most = Infinity): boolean {
  const found = collectTriangles(meshes, clipBox, out, 1, most);
  if (found <= most) return true;
  collectTriangles(meshes, clipBox, out, Math.ceil(found / most), most);
  return false;
}

/** Every `step`-th triangle that meets the box, `most` at the most. Returns how many meet it. */
function collectTriangles(meshes: ElementMesh[], clipBox: THREE.Box3, out: TriangleSoup, step: number, most: number): number {
  out.count = 0;
  let found = 0;
  const { min, max } = clipBox;
  for (const mesh of meshes) {
    const geom = mesh.geometry;
    const pos = geom.getAttribute('position');
    if (!pos) continue;
    const index = geom.getIndex();
    const e = mesh.matrixWorld.elements;
    const triCount = Math.floor((index ? index.count : pos.count) / 3);
    for (let t = 0; t < triCount; t++) {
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
      if (found++ % step !== 0 || out.count >= most) continue;
      d[at + 9] = x0;
      d[at + 10] = y0;
      d[at + 11] = z0;
      d[at + 12] = x1;
      d[at + 13] = y1;
      d[at + 14] = z1;
      out.count++;
    }
  }
  return found;
}

/**
 * The triangles of a soup in a tree of boxes, to find those near a triangle of the other element without going
 * through all of them. Children of node n: 2n + 1 and 2n + 2; every node holds a stretch of `order`.
 */
class TriangleTree {
  private readonly order: Int32Array;
  private readonly boxes: Float64Array;
  private readonly inner: number;
  /** Boxes looked at so far. */
  looked = 0;

  constructor(private readonly soup: TriangleSoup) {
    const { count } = soup;
    this.order = Int32Array.from({ length: count }, (_, i) => i * STRIDE);
    let leaves = 1;
    while (leaves * 8 < count) leaves *= 2;
    this.inner = leaves - 1;
    this.boxes = new Float64Array((2 * leaves - 1) * 6);
    this.build(0, 0, count);
  }

  private build(node: number, from: number, to: number): void {
    const { order, boxes } = this;
    const T = this.soup.data;
    const at = node * 6;
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = from; i < to; i++) {
        lo = Math.min(lo, T[order[i] + 9 + k]);
        hi = Math.max(hi, T[order[i] + 12 + k]);
      }
      boxes[at + k] = lo;
      boxes[at + 3 + k] = hi;
    }
    if (node >= this.inner) return;
    // where the middles are spread most: long slivers side by side all span the region the long way
    const size = [0, 1, 2].map((k) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = from; i < to; i++) {
        const middle = T[order[i] + 9 + k] + T[order[i] + 12 + k];
        lo = Math.min(lo, middle);
        hi = Math.max(hi, middle);
      }
      return hi - lo;
    });
    const k = size[0] >= size[1] && size[0] >= size[2] ? 0 : size[1] >= size[2] ? 1 : 2;
    order.subarray(from, to).sort((p, q) => T[p + 9 + k] + T[p + 12 + k] - T[q + 9 + k] - T[q + 12 + k]);
    const half = (from + to) >> 1;
    this.build(2 * node + 1, from, half);
    this.build(2 * node + 2, half, to);
  }

  /** Fills `out` with the offsets of the triangles whose box is not further than `reach` from triangle `a`, in the order of the soup. */
  near(A: Float64Array, a: number, reach: number, out: number[]): void {
    out.length = 0;
    this.visit(0, 0, this.order.length, A, a, reach, out);
    out.sort((p, q) => p - q);
  }

  private visit(node: number, from: number, to: number, A: Float64Array, a: number, reach: number, out: number[]): void {
    const { boxes } = this;
    const at = node * 6;
    this.looked++;
    for (let k = 0; k < 3; k++) if (A[a + 12 + k] + reach < boxes[at + k] || A[a + 9 + k] - reach > boxes[at + 3 + k]) return;
    if (node >= this.inner) {
      const T = this.soup.data;
      this.looked += to - from;
      for (let i = from; i < to; i++) {
        const b = this.order[i];
        if (
          A[a + 12] + reach >= T[b + 9] && A[a + 9] - reach <= T[b + 12] &&
          A[a + 13] + reach >= T[b + 10] && A[a + 10] - reach <= T[b + 13] &&
          A[a + 14] + reach >= T[b + 11] && A[a + 11] - reach <= T[b + 14]
        ) out.push(b);
      }
      return;
    }
    const half = (from + to) >> 1;
    this.visit(2 * node + 1, from, half, A, a, reach, out);
    this.visit(2 * node + 2, half, to, A, a, reach, out);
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

/** Set when a question about a pair stayed open because of the limits here. */
let insideUnsure = false;
let insideWork = 0;

const _reach = new THREE.Box3();
const _part = new TriangleSoup();
const _other = new TriangleSoup();
/** Above this many triangle pairs a contact is not looked at more closely: it is reported as the region says. */
const MAX_SECTION_WORK = 4_000_000;
/** A shape with more different corner heights than this inside the contact is not looked at more closely. */
const MAX_LEVELS = 40;
/** Shorter pieces of a cut line than this (metres) are rounding, not contact. */
const SECTION_EPS = 1e-4;

/**
 * Cuts `other` at levels along one axis of a flat `part` and looks where the cut lines run in the part's outline (the
 * part seen along that axis, openings included):
 * - deep: a line runs through the outline with material for at least `margin` on all four sides, so it goes in;
 * - narrow: a line runs over material with none left at `margin` on both sides (a bar, the wall of a tube), so
 *   nothing can be said about going in;
 * - neither: the lines stay outside or follow the edge of the outline. The two only touch there.
 */
class SectionTest {
  private readonly iu: number;
  private readonly iv: number;
  readonly usable: boolean;

  constructor(part: ElementMesh[], private readonly box: THREE.Box3, private readonly axis: 0 | 1 | 2, other: ElementMesh[], beyond: number) {
    this.iu = (axis + 1) % 3;
    this.iv = (axis + 2) % 3;
    // every triangle counts here: one left out would be a hole in the outline
    extractTrianglesInBox(part, box, _part);
    extractTrianglesInBox(other, _reach.copy(box).expandByScalar(beyond + 0.001), _other);
    this.usable = _part.count * _other.count <= MAX_SECTION_WORK;
  }

  /** Pieces of the line p + f * d (f from 0 to 1) that lie on the part, as pairs of f. */
  private covered(pu: number, pv: number, du: number, dv: number): number[] {
    const { iu, iv } = this;
    const T = _part.data;
    const out: number[] = [];
    const u0 = Math.min(pu, pu + du), u1 = Math.max(pu, pu + du), v0 = Math.min(pv, pv + dv), v1 = Math.max(pv, pv + dv);
    for (let t = 0; t < _part.count * STRIDE; t += STRIDE) {
      if (u1 < T[t + 9 + iu] || u0 > T[t + 12 + iu] || v1 < T[t + 9 + iv] || v0 > T[t + 12 + iv]) continue;
      const au = T[t + iu], av = T[t + iv];
      const area = (T[t + 3 + iu] - au) * (T[t + 6 + iv] - av) - (T[t + 3 + iv] - av) * (T[t + 6 + iu] - au);
      if (Math.abs(area) < 1e-12) continue; // seen edge-on
      const side = area > 0 ? 1 : -1;
      let from = 0, to = 1;
      for (let e = 0; e < 9 && from <= to; e += 3) {
        const a = t + e, b = t + ((e + 3) % 9);
        const eu = (T[b + iu] - T[a + iu]) * side, ev = (T[b + iv] - T[a + iv]) * side;
        const at0 = eu * (pv - T[a + iv]) - ev * (pu - T[a + iu]);
        const slope = eu * dv - ev * du;
        const slack = 1e-7 * Math.hypot(eu, ev);
        if (Math.abs(slope) < 1e-14) {
          if (at0 < -slack) to = -1;
        } else if (slope > 0) from = Math.max(from, (-slack - at0) / slope);
        else to = Math.min(to, (-slack - at0) / slope);
      }
      if (from < to) out.push(from, to);
    }
    return out;
  }

  /**
   * One level between every two heights at which `other` has corners: its section can only change there. Steps lower
   * than `least` are left out. Null when there are too many (a curved shape): then nothing can be said.
   */
  levels(lo: number, hi: number, least: number): number[] | null {
    const stops = new Set<number>([lo, hi]);
    for (let t = 0; t < _other.count * STRIDE; t += STRIDE) {
      for (let c = 0; c < 9; c += 3) {
        const h = Math.round(_other.data[t + c + this.axis] * 1e4) / 1e4;
        if (h > lo && h < hi) stops.add(h);
      }
      if (stops.size > MAX_LEVELS) return null;
    }
    const sorted = [...stops].sort((a, b) => a - b);
    const out: number[] = [];
    for (let k = 1; k < sorted.length; k++) if (sorted[k] - sorted[k - 1] > least) out.push((sorted[k] + sorted[k - 1]) / 2);
    return out;
  }

  at(level: number, margin: number): 'deep' | 'narrow' | 'none' {
    const { axis, iu, iv, box } = this;
    const T = _other.data;
    const u0 = box.min.getComponent(iu), u1 = box.max.getComponent(iu), v0 = box.min.getComponent(iv), v1 = box.max.getComponent(iv);
    let narrow = false;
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
      if (n < 2 || Math.max(pu, qu) < u0 || Math.min(pu, qu) > u1 || Math.max(pv, qv) < v0 || Math.min(pv, qv) > v1) continue;
      const du = qu - pu, dv = qv - pv;
      const length = Math.hypot(du, dv);
      if (length < SECTION_EPS) continue;
      const here = this.covered(pu, pv, du, dv);
      if (here.length === 0) continue;
      const sides = [
        this.covered(pu + margin, pv, du, dv), this.covered(pu - margin, pv, du, dv),
        this.covered(pu, pv + margin, du, dv), this.covered(pu, pv - margin, du, dv),
      ];
      const stops = [...here, ...sides.flat()].sort((a, b) => a - b);
      const on = (set: number[], f: number) => {
        for (let k = 0; k < set.length; k += 2) if (f >= set[k] && f <= set[k + 1]) return true;
        return false;
      };
      for (let k = 1; k < stops.length; k++) {
        if ((stops[k] - stops[k - 1]) * length < SECTION_EPS) continue;
        const f = (stops[k] + stops[k - 1]) / 2;
        if (!on(here, f)) continue;
        const [right, left, up, down] = sides.map((set) => on(set, f));
        if (right && left && up && down) return 'deep';
        if ((!right && !left) || (!up && !down)) narrow = true;
      }
    }
    return narrow ? 'narrow' : 'none';
  }
}

/**
 * Does `other` go straight through a part that is thin along `axis`? The part cannot be entered deeper than its own
 * thickness, so the size of the contact says nothing: a beam through a 3 mm plate would pass for two faces that
 * touch. Here `other` has to go in at four levels, just inside both faces of the part and `limit` beyond them, each
 * time more than `limit` inside the outline. A part that only touches along its edges (a stiffener between flanges),
 * lies against a face, sits in a groove or is grazed at the rim does not pass.
 */
function goesThroughThinPart(thin: ElementMesh[], whole: THREE.Box3, axis: 0 | 1 | 2, other: ElementMesh[], otherBox: THREE.Box3, limit: number): boolean {
  // only the piece of the part around the other matters: the rest of a finely divided surface is work for nothing
  const box = otherBox.clone().expandByScalar(limit + 0.001).intersect(whole);
  box.min.setComponent(axis, whole.min.getComponent(axis));
  box.max.setComponent(axis, whole.max.getComponent(axis));
  if (box.isEmpty()) return false;
  const section = new SectionTest(thin, box, axis, other, limit);
  if (!section.usable) {
    insideUnsure = true;
    return false;
  }
  const lo = box.min.getComponent(axis), hi = box.max.getComponent(axis);
  const skin = (hi - lo) * 0.1;
  return [lo + skin, hi - skin, lo - limit, hi + limit].every((level) => section.at(level, limit) === 'deep');
}

/** How far a cut line may run inside the outline of a part and still count as following its edge. */
const TOUCH_M = 0.002;

/** Corners at heights closer than this (metres) are at the same height. */
const FLAT_M = 5e-4;

/**
 * Are all faces either square to the axis or along it? Then the section is one and the same between two corner
 * heights and one cut there tells everything. With `lo` and `hi` the square faces must also be at those two ends, so
 * that the outline is the section all along. A turned or sloping shape is neither: its outline says nothing about
 * where it really is.
 */
function isStraight(soup: TriangleSoup, axis: 0 | 1 | 2, lo?: number, hi?: number): boolean {
  const T = soup.data;
  const iu = (axis + 1) % 3, iv = (axis + 2) % 3;
  for (let t = 0; t < soup.count * STRIDE; t += STRIDE) {
    const bottom = T[t + 9 + axis], top = T[t + 12 + axis];
    if (top - bottom <= FLAT_M) {
      if (lo !== undefined && hi !== undefined && Math.min(Math.abs(bottom - lo), Math.abs(top - hi)) > FLAT_M) return false;
      continue;
    }
    // along the axis: the lean of the face over its own height stays under the same limit
    const e1u = T[t + 3 + iu] - T[t + iu], e1v = T[t + 3 + iv] - T[t + iv], e1h = T[t + 3 + axis] - T[t + axis];
    const e2u = T[t + 6 + iu] - T[t + iu], e2v = T[t + 6 + iv] - T[t + iv], e2h = T[t + 6 + axis] - T[t + axis];
    const nh = Math.abs(e1u * e2v - e1v * e2u), across = Math.hypot(e1v * e2h - e1h * e2v, e1h * e2u - e1u * e2h);
    if (nh * (top - bottom) > FLAT_M * across) return false;
  }
  return true;
}

/**
 * Do the two only touch around the edges of `part`? The contacts of a stiffener with two flanges and the web, or of a
 * wall with the floor and the upstand of one slab, add up to a region as large as the whole part, although nothing
 * goes into anything. The answer is yes only for straight shapes, where the sections prove it (see isStraight).
 */
function onlyTouchesAlongEdges(part: ElementMesh[], box: THREE.Box3, axis: 0 | 1 | 2, other: ElementMesh[]): boolean {
  const section = new SectionTest(part, box, axis, other, 0);
  const lo = box.min.getComponent(axis), hi = box.max.getComponent(axis);
  if (!section.usable || !isStraight(_part, axis, lo, hi) || !isStraight(_other, axis)) return false;
  const levels = section.levels(lo, hi, TOUCH_M);
  if (!levels) return false;
  if (levels.some((level) => section.at(level, TOUCH_M) !== 'none')) return false;
  // no line of the other in the outline also holds where the part lies wholly inside the other: not a touch
  const p = new THREE.Vector3();
  const T = _part.data;
  let faces = 0;
  for (let at = 0; at < _part.count * STRIDE; at += STRIDE) {
    if (T[at + 12 + axis] - T[at + 9 + axis] > FLAT_M) continue; // a side face has its middle on the outline
    if (T[at + 9 + axis] - lo > FLAT_M) continue; // one end is enough, the outline is the same all along
    if (++faces > MAX_LEVELS) return false;
    p.set(T[at] + T[at + 3] + T[at + 6], T[at + 1] + T[at + 4] + T[at + 7], T[at + 2] + T[at + 5] + T[at + 8]).divideScalar(3);
    for (const level of levels) {
      if (pointInsideMeshes(p.setComponent(axis, level), other, true)) return false;
    }
  }
  return faces > 0;
}

/** Depth of a hard contact: the smallest side of its region, unless one part goes through a thin one or only touches. */
function contactDepth(region: THREE.Vector3, a: ElementMesh[], boxA: THREE.Box3, b: ElementMesh[], boxB: THREE.Box3, limit: number, flush: number): number {
  const depth = Math.min(region.x, region.y, region.z);
  const axis = region.x === depth ? 0 : region.y === depth ? 1 : 2;
  const sides = [[a, boxA, b, boxB], [b, boxB, a, boxA]] as const;
  const extent = (box: THREE.Box3) => box.max.getComponent(axis) - box.min.getComponent(axis);
  if (depth > flush) {
    if (depth <= limit) return depth;
    for (const [part, box, other] of sides) {
      // only a region as thick as the whole part can be made of contacts around its edges
      if (extent(box) <= depth + 0.001 && onlyTouchesAlongEdges(part, box, axis, other)) return 0;
    }
    return depth;
  }
  const across = Math.min(region.getComponent((axis + 1) % 3), region.getComponent((axis + 2) % 3));
  if (across <= limit) return depth;
  for (const [thin, box, other, otherBox] of sides) {
    if (extent(box) > flush) continue;
    if (!goesThroughThinPart(thin, box, axis, other, otherBox, limit)) continue;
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
const _toLocal = new THREE.Matrix4();
const _localRay = new THREE.Ray();

/** Above this many triangles in one mesh the inside of an element is not looked at. */
const MAX_INSIDE_TRIANGLES = 1_000_000;
/** At most this many triangles of detailed meshes are gone through for the inside tests of one pair of elements. */
const MAX_INSIDE_WORK = 60_000_000;

/** How often the ray `_ray` meets a detailed mesh; `left` counts the faces met from behind minus those met from the front. */
function rayHits(mesh: ElementMesh, n: number, tally: { hits: number; left: number }): void {
  const pos = mesh.geometry.getAttribute('position');
  if (!pos) return;
  const index = mesh.geometry.getIndex();
  // the ray goes to the mesh, not every corner of the mesh to the ray (not normalised: only the crossings count)
  _toLocal.copy(mesh.matrixWorld).invert();
  _localRay.origin.copy(_ray.origin).applyMatrix4(_toLocal);
  _localRay.direction.copy(_ray.origin).add(_ray.direction).applyMatrix4(_toLocal).sub(_localRay.origin);
  const { x: ox, y: oy, z: oz } = _localRay.origin;
  const { x: dx, y: dy, z: dz } = _localRay.direction;
  const turned = mesh.matrixWorld.determinant() < 0 ? -1 : 1;
  for (let t = 0; t < n; t++) {
    const i = index ? index.getX(t * 3) : t * 3, j = index ? index.getX(t * 3 + 1) : t * 3 + 1, k = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    const ax = pos.getX(i), ay = pos.getY(i), az = pos.getZ(i);
    const e1x = pos.getX(j) - ax, e1y = pos.getY(j) - ay, e1z = pos.getZ(j) - az;
    const e2x = pos.getX(k) - ax, e2y = pos.getY(k) - ay, e2z = pos.getZ(k) - az;
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (det === 0) continue;
    const sx = ox - ax, sy = oy - ay, sz = oz - az;
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (!(u >= 0 && u <= 1)) continue;
    const kx = sy * e1z - sz * e1y, ky = sz * e1x - sx * e1z, kz = sx * e1y - sy * e1x;
    const v = (dx * kx + dy * ky + dz * kz) / det;
    if (!(v >= 0 && u + v <= 1)) continue;
    if ((e2x * kx + e2y * ky + e2z * kz) / det < 0) continue;
    tally.hits++;
    tally.left += (det < 0 ? 1 : -1) * turned;
  }
}

/**
 * Ray parity: is the point inside the closed surface made of these meshes? (not told for extremely dense meshes)
 * With `orUnsure` the answer is also yes when it cannot be told: a very dense mesh, or bodies of one element that
 * overlap each other, where the parity cancels out but more faces are left than entered.
 */
function pointInsideMeshes(point: THREE.Vector3, meshes: ElementMesh[], orUnsure = false): boolean {
  _ray.set(point, _rayDir);
  let hits = 0;
  let left = 0;
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) continue;
    const index = mesh.geometry.getIndex();
    const n = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
    if (n > MAX_INSIDE_TRIANGLES) {
      insideUnsure = true;
      return orUnsure;
    }
    if (n > 60000) {
      insideWork += n;
      if (insideWork > MAX_INSIDE_WORK) {
        insideUnsure = true;
        return orUnsure;
      }
      const tally = { hits: 0, left: 0 };
      rayHits(mesh, n, tally);
      hits += tally.hits;
      if (orUnsure) left += tally.left;
      continue;
    }
    for (let t = 0; t < n; t++) {
      _tv0.fromBufferAttribute(pos, index ? index.getX(t * 3) : t * 3).applyMatrix4(mesh.matrixWorld);
      _tv1.fromBufferAttribute(pos, index ? index.getX(t * 3 + 1) : t * 3 + 1).applyMatrix4(mesh.matrixWorld);
      _tv2.fromBufferAttribute(pos, index ? index.getX(t * 3 + 2) : t * 3 + 2).applyMatrix4(mesh.matrixWorld);
      if (_ray.intersectTriangle(_tv0, _tv1, _tv2, false, _rayHit)) {
        hits++;
        if (orUnsure) left += _tv1.sub(_tv0).cross(_tv2.sub(_tv0)).dot(_rayDir) > 0 ? 1 : -1;
      }
    }
  }
  return hits % 2 === 1 || left !== 0;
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
 * An element of several pieces can have one piece wholly inside the other element while the rest stands outside (an
 * anchor plate of a railing in a slab): the smallest side of the thickest such piece in metres, 0 when there is none.
 */
function pieceInside(pieces: ElementMesh[], outer: ElementMesh[], outerBox: THREE.Box3): number {
  if (pieces.length < 2) return 0;
  const size = new THREE.Vector3();
  let depth = 0;
  for (const piece of pieces) {
    if (!piece.geometry.boundingBox) continue;
    const box = _reach.copy(piece.geometry.boundingBox).applyMatrix4(piece.matrixWorld);
    if (!outerBox.containsBox(box)) continue;
    box.getSize(size);
    const least = Math.min(size.x, size.y, size.z);
    if (least > depth && anySampleInside([piece], outer)) depth = least;
  }
  return depth;
}

/**
 * Grows `region` by the vertices of `tris` that lie inside the solid `outer`. The contact curve alone is flat when
 * only one face of the other element is crossed (a pipe or beam that ends inside a wall); the vertices inside give
 * the real depth. Vertices on the other's box surface (flush contacts) are left out; at most `max` are tested.
 */
function growByInsideVertices(tris: TriangleSoup, outer: ElementMesh[], outerBox: THREE.Box3, region: THREE.Box3, margin = 0.001, max = 24): void {
  const inner = outerBox.clone().expandByScalar(-margin);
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
  /** Pairs so detailed that only a part of their triangles was compared: with no clash listed there may still be one. */
  partialPairs: number;
}

/**
 * Which pairs of elements a run with these options checks against each other, kept as it was when the run started
 * (models then open and shown, the filters, the group rules), so it can still be asked once the user has changed
 * the view or opened more files. Pairs that are far apart count as checked: they were eligible and cannot clash.
 */
export function makePairTester(options: ClashRunOptions): (a: { model: LoadedIfcModel; el: IfcElementRecord }, b: { model: LoadedIfcModel; el: IfcElementRecord }) => boolean {
  const { targetA, targetB, visibleOnly, groups: groupCfg } = options;
  const rules = groupCfg ? compileGroupRules(groupCfg) : null;
  const known = new Set(options.models.map((m) => m.id));
  const shown = new Set(options.models.filter((m) => m.visible).map((m) => m.id));
  const hiddenTypes = new Set(options.hiddenTypes);
  const hiddenStoreys = new Set(options.hiddenStoreys);
  const eligible = (model: LoadedIfcModel, el: IfcElementRecord) => {
    if (!known.has(model.id) || model.elements.get(el.expressID) !== el) return false;
    if (visibleOnly && (!shown.has(model.id) || hiddenTypes.has(el.ifcType) || hiddenStoreys.has(el.storeyName))) return false;
    return !el.worldBox.isEmpty();
  };
  return (a, b) => {
    if (a.el === b.el || !eligible(a.model, a.el) || !eligible(b.model, b.el)) return false;
    const aInA = rules ? true : matchesFilter(a.model, a.el, targetA);
    const aInB = rules ? true : matchesFilter(a.model, a.el, targetB);
    const bInA = rules ? true : matchesFilter(b.model, b.el, targetA);
    const bInB = rules ? true : matchesFilter(b.model, b.el, targetB);
    if (!((aInA && bInB) || (bInA && aInB))) return false;
    if (rules) {
      const ga = rules.indicesOf(a.model.fileName, a.el.ifcType);
      const gb = rules.indicesOf(b.model.fileName, b.el.ifcType);
      if (!shouldTestPairCompiled(ga, gb, rules)) return false;
      if (!groupCfg?.checkWithinModel && a.model.id === b.model.id && ga.length === 0 && gb.length === 0) return false;
    }
    return true;
  };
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
  let partialPairs = 0;
  const near: number[] = [];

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
    let partial = !extractTrianglesInBox(itemA.el.meshes, clipBox, trisA, MAX_REGION_TRIANGLES);
    trisB.count = 0;
    if (trisA.count > 0 && !extractTrianglesInBox(itemB.el.meshes, clipBox, trisB, MAX_REGION_TRIANGLES)) partial = true;
    insideUnsure = false;
    insideWork = 0;
    const A = trisA.data;
    const B = trisB.data;

    // (no triangles in the contact region can still mean one element lies wholly inside the other: tested below)

    let confirmedHard = false;
    let minClearance = Infinity;
    const clashRegion = new THREE.Box3();

    const dense = trisA.count * trisB.count > 60000;
    const tree = dense ? new TriangleTree(trisB) : null;
    const reach = clearanceM > 0 ? clearanceM + 2e-6 : 0;
    let work = 0;
    /** Where the comparison was left when the first contact of a dense pair was found (-1: not left early). */
    let resumeAt = -1;
    const compareFrom = function* (start: number, stopAtFirst: boolean): Generator<number, void, void> {
      let stride = 1;
      for (let a = start; a < trisA.count * STRIDE; a += STRIDE * stride) {
        const lookedBefore = tree?.looked ?? 0;
        tree?.near(A, a, reach, near);
        const candidates = tree ? near.length : trisB.count;
        work += tree ? 2 * candidates + tree.looked - lookedBefore : candidates; // (what is found is sorted as well)
        if (work > MAX_TRIANGLE_PAIRS) {
          // too much for one pair: go on with fewer and fewer triangles, spread over the rest of the contact
          partial = true;
          if (stride > 10) return;
          stride *= 10;
          work = 0;
        }
        // (the tree itself takes time as well, also where it finds nothing)
        if (tree && (steps += 16) % 64 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
          lastYieldAt = performance.now();
          yield sweep.progress;
        }
        for (let i = 0; i < candidates; i++) {
          const b = tree ? near[i] : i * STRIDE;
          if (++steps % 64 === 0 && performance.now() - lastYieldAt > TIME_SLICE_MS) {
            lastYieldAt = performance.now();
            yield sweep.progress;
          }
          if (boxesMeet(A, a, B, b) && trianglesIntersect(A, a, B, b)) {
            // until here the region held what is merely near: that is no part of the overlap
            if (!confirmedHard) clashRegion.makeEmpty();
            confirmedHard = true;
            pieceBox.min.set(Math.max(A[a + 9], B[b + 9]), Math.max(A[a + 10], B[b + 10]), Math.max(A[a + 11], B[b + 11]));
            pieceBox.max.set(Math.min(A[a + 12], B[b + 12]), Math.min(A[a + 13], B[b + 13]), Math.min(A[a + 14], B[b + 14]));
            clashRegion.union(pieceBox);
          }
          // boxes further apart than the clearance: the triangles are too, no need to measure them
          if (!confirmedHard && clearanceM > 0 && boxesWithin(A, a, B, b, clearanceM + 1e-6)) {
            work += 8; // this costs more than the other tests
            const d = cornerDistance(A, a, B, b);
            if (d < minClearance) minClearance = d;
            if (d <= clearanceM) {
              pieceBox.min.fromArray(A, a + 9);
              pieceBox.max.fromArray(A, a + 12);
              clashRegion.union(pieceBox.expandByScalar(0.02));
            }
          }
        }
        if (stopAtFirst && confirmedHard && !clashRegion.isEmpty()) {
          resumeAt = a + STRIDE;
          return;
        }
      }
    };
    yield* compareFrom(0, dense);

    // Complete containment (a small element wholly inside a solid one, no surface crossing): a real inside test with
    // a ray-parity check of sample points, not a box test (diagonal pipes and beams have huge, mostly empty boxes).
    let penetrationM = 0;
    const measureDepth = () => {
      growByInsideVertices(trisA, itemB.el.meshes, boxB, clashRegion);
      growByInsideVertices(trisB, itemA.el.meshes, boxA, clashRegion);
      const size = new THREE.Vector3();
      const depth = () =>
        contactDepth(clashRegion.getSize(size), itemA.el.meshes, boxA, itemB.el.meshes, boxB, Math.max(toleranceM, flushIgnoreM), flushIgnoreM);
      penetrationM = depth();
      if (penetrationM <= flushIgnoreM) {
        // looks flush: a part that ends a hair short of the other's far face has its end corners just under it
        growByInsideVertices(trisA, itemB.el.meshes, boxB, clashRegion, 0.0002);
        growByInsideVertices(trisB, itemA.el.meshes, boxA, clashRegion, 0.0002);
        penetrationM = depth();
      }
    };
    if (confirmedHard && !clashRegion.isEmpty()) {
      measureDepth();
      // the first contact alone would be dismissed as flush or within the tolerance: the others decide
      if (resumeAt >= 0 && penetrationM <= Math.max(toleranceM, flushIgnoreM)) {
        yield* compareFrom(resumeAt, false);
        measureDepth();
      }
    }
    if (!confirmedHard && hasBoxOverlap) {
      const inside =
        (boxA.containsBox(boxB) && anySampleInside(itemB.el.meshes, itemA.el.meshes) && elementMinSize(itemB.el)) ||
        (boxB.containsBox(boxA) && anySampleInside(itemA.el.meshes, itemB.el.meshes) && elementMinSize(itemA.el)) ||
        pieceInside(itemB.el.meshes, itemA.el.meshes, boxA) ||
        pieceInside(itemA.el.meshes, itemB.el.meshes, boxB);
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
    if (insideUnsure) partial = true;

    // a narrow phase can be slow: give the caller a chance to breathe after each one
    yield sweep.progress;
    lastYieldAt = performance.now();

    if (partial) partialPairs++;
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
      ...(partial ? { partial: true as const } : {}),
      ...(groupCfg
        ? {
            groupAName: groupLabel(groupIdsOf(itemA.model.fileName, itemA.el.ifcType, groupCfg.groups), groupCfg),
            groupBName: groupLabel(groupIdsOf(itemB.model.fileName, itemB.el.ifcType, groupCfg.groups), groupCfg),
          }
        : {}),
    });
    if (options.firstOnly) break;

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

  return { clashes, truncated, partialPairs };
}

/** Do some of these closed bodies (world triangles, 9 numbers each) go into each other by more than a touch (5 mm)? */
export function solidsOverlap(bodies: Float64Array[]): boolean {
  const matrixWorld = new THREE.Matrix4();
  const elements = new Map<number, IfcElementRecord>();
  bodies.forEach((body, i) => {
    // corners far from the origin would lose digits in the 32-bit arrays of a mesh, these stay as they are
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(body, 3));
    geometry.computeBoundingBox();
    elements.set(i, { id: `s:${i}`, modelId: 's', expressID: i, ifcType: '', name: '', storeyName: '', meshes: [{ geometry, matrixWorld }], worldBox: new THREE.Box3() } as unknown as IfcElementRecord);
  });
  const model = { id: 's', fileName: '', visible: true, group: new THREE.Group(), elements } as unknown as LoadedIfcModel;
  const all = { kind: 'all' } as const;
  return runClashDetection({ models: [model], targetA: all, targetB: all, toleranceMm: 0, hiddenTypes: new Set(), hiddenStoreys: new Set(), visibleOnly: false, firstOnly: true }).length > 0;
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
