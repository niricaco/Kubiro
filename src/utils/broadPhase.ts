// Broad phase for clash detection: which boxes can touch at all?
// The boxes are kept in a tree of boxes (neighbours in space share a branch), and every box asks the tree for the
// others it overlaps: ~N log N + the real overlaps. A plain sweep along one axis is not enough for buildings: every
// storey, and every long beam, pipe run or slab, overlaps most of the model on that axis, so the sweep compared
// almost every box with every other one (16 of the 20 s of a run on 200,000 elements).
// The pairs still come out in sweep order (by the start of the first box on the widest axis, then of the second).

import { spatialOrder } from './batchCulling';

export interface BoxLike {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

const LEAF = 8;

export class SweepAndPrune {
  /** Fraction (0..1) of the sweep that has been processed. */
  progress = 0;
  private readonly order: Int32Array;
  private readonly lo: [Float64Array, Float64Array, Float64Array];
  private readonly hi: [Float64Array, Float64Array, Float64Array];
  private readonly axis: 0 | 1 | 2;
  /** Box-against-box and box-against-branch tests done so far (a measure of the work, used by the tests). */
  comparisons = 0;
  // the tree: leaves hold up to LEAF boxes that are neighbours in space, branches hold two children
  private readonly rank: Int32Array;
  private readonly leafItems: Uint32Array;
  private nodeCount = 0;
  private readonly nodeLo: Float64Array;
  private readonly nodeHi: Float64Array;
  private readonly nodeMaxRank: Int32Array;
  /** Branch: index of the left child (the right one follows its subtree, see `nodeRight`). Leaf: -1. */
  private readonly nodeRight: Int32Array;
  private readonly nodeStart: Int32Array;
  private readonly nodeEnd: Int32Array;

  /** `tol` widens every box on all axes (clearance distance). Empty boxes must be filtered out by the caller. */
  constructor(boxes: BoxLike[], private readonly tol = 0) {
    const n = boxes.length;
    const mk = () => [new Float64Array(n), new Float64Array(n), new Float64Array(n)] as [Float64Array, Float64Array, Float64Array];
    this.lo = mk();
    this.hi = mk();
    for (let i = 0; i < n; i++) {
      const b = boxes[i];
      this.lo[0][i] = b.min.x; this.lo[1][i] = b.min.y; this.lo[2][i] = b.min.z;
      this.hi[0][i] = b.max.x; this.hi[1][i] = b.max.y; this.hi[2][i] = b.max.z;
    }
    // sort on the axis with the widest spread of box centres (fewest false candidates)
    let best: 0 | 1 | 2 = 0;
    let bestSpread = -1;
    for (const a of [0, 1, 2] as const) {
      let mn = Infinity, mx = -Infinity;
      for (let i = 0; i < n; i++) {
        const c = (this.lo[a][i] + this.hi[a][i]) / 2;
        if (c < mn) mn = c;
        if (c > mx) mx = c;
      }
      if (mx - mn > bestSpread) { bestSpread = mx - mn; best = a; }
    }
    this.axis = best;
    this.order = Int32Array.from({ length: n }, (_, i) => i).sort(
      (p, q) => this.lo[best][p] - this.lo[best][q]
    );
    this.rank = new Int32Array(n);
    for (let k = 0; k < n; k++) this.rank[this.order[k]] = k;

    const centers = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      for (let a = 0; a < 3; a++) centers[i * 3 + a] = (this.lo[a][i] + this.hi[a][i]) / 2;
    }
    this.leafItems = spatialOrder(centers);
    const maxNodes = Math.max(1, 2 * Math.ceil(n / LEAF));
    this.nodeLo = new Float64Array(maxNodes * 3);
    this.nodeHi = new Float64Array(maxNodes * 3);
    this.nodeMaxRank = new Int32Array(maxNodes);
    this.nodeRight = new Int32Array(maxNodes).fill(-1);
    this.nodeStart = new Int32Array(maxNodes);
    this.nodeEnd = new Int32Array(maxNodes);
    if (n > 0) this.build(0, n);
  }

  /** Builds the branch over leafItems[start, end) and returns its node index. Children are stored right after it. */
  private build(start: number, end: number): number {
    const node = this.nodeCount++;
    const { nodeLo, nodeHi, lo, hi, leafItems, rank } = this;
    this.nodeStart[node] = start;
    this.nodeEnd[node] = end;
    if (end - start <= LEAF) {
      let maxRank = -1;
      for (let a = 0; a < 3; a++) { nodeLo[node * 3 + a] = Infinity; nodeHi[node * 3 + a] = -Infinity; }
      for (let k = start; k < end; k++) {
        const i = leafItems[k];
        if (rank[i] > maxRank) maxRank = rank[i];
        for (let a = 0; a < 3; a++) {
          if (lo[a][i] < nodeLo[node * 3 + a]) nodeLo[node * 3 + a] = lo[a][i];
          if (hi[a][i] > nodeHi[node * 3 + a]) nodeHi[node * 3 + a] = hi[a][i];
        }
      }
      this.nodeMaxRank[node] = maxRank;
      return node;
    }
    // split on a multiple of LEAF so that every leaf but the last is full
    const leaves = Math.ceil((end - start) / LEAF);
    const mid = start + Math.ceil(leaves / 2) * LEAF;
    const left = this.build(start, mid);
    const right = this.build(mid, end);
    this.nodeRight[node] = right;
    for (let a = 0; a < 3; a++) {
      nodeLo[node * 3 + a] = Math.min(nodeLo[left * 3 + a], nodeLo[right * 3 + a]);
      nodeHi[node * 3 + a] = Math.max(nodeHi[left * 3 + a], nodeHi[right * 3 + a]);
    }
    this.nodeMaxRank[node] = Math.max(this.nodeMaxRank[left], this.nodeMaxRank[right]);
    return node;
  }

  /** Yields index pairs (i, j) of boxes that overlap (within `tol`) on all three axes; each pair once. */
  *pairs(): Generator<[number, number]> {
    const { order, rank, lo, hi, axis, tol, nodeLo, nodeHi, nodeMaxRank, nodeRight, nodeStart, nodeEnd, leafItems } = this;
    const n = order.length;
    const a1 = (axis + 1) % 3;
    const a2 = (axis + 2) % 3;
    const stack = new Int32Array(128);
    let hits = new Int32Array(64);
    for (let k = 0; k < n; k++) {
      this.progress = n === 0 ? 1 : k / n;
      const i = order[k];
      const limit = hi[axis][i] + tol;
      // every box that starts after this one on the sort axis and overlaps it (within `tol`) on all three axes
      let found = 0;
      let top = 0;
      stack[top++] = 0;
      while (top > 0) {
        const node = stack[--top];
        this.comparisons++;
        if (nodeMaxRank[node] <= k) continue; // everything in here starts before this box: it reports the pair itself
        const b = node * 3;
        if (nodeLo[b + axis] > limit) continue;
        if (nodeLo[b + a1] - hi[a1][i] > tol || lo[a1][i] - nodeHi[b + a1] > tol) continue;
        if (nodeLo[b + a2] - hi[a2][i] > tol || lo[a2][i] - nodeHi[b + a2] > tol) continue;
        const right = nodeRight[node];
        if (right !== -1) {
          stack[top++] = right;
          stack[top++] = node + 1;
          continue;
        }
        for (let m = nodeStart[node], end = nodeEnd[node]; m < end; m++) {
          const j = leafItems[m];
          this.comparisons++;
          if (rank[j] <= k) continue;
          if (lo[axis][j] > limit) continue;
          if (lo[a1][j] - hi[a1][i] > tol || lo[a1][i] - hi[a1][j] > tol) continue;
          if (lo[a2][j] - hi[a2][i] > tol || lo[a2][i] - hi[a2][j] > tol) continue;
          if (found === hits.length) {
            const grown = new Int32Array(hits.length * 2);
            grown.set(hits);
            hits = grown;
          }
          hits[found++] = rank[j];
        }
      }
      if (found > 1) hits.subarray(0, found).sort();
      for (let h = 0; h < found; h++) yield [i, order[hits[h]]];
    }
    this.progress = 1;
  }
}
