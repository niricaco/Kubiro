import type * as THREE from 'three';
import type { ElementMesh } from '../types/bim';

/** Corners closer than this (metres) are one corner. */
const WELD_M = 1e-4;
/** Above this many leftover edge × corner tests a surface counts as open. */
const MAX_SPLIT_WORK = 20_000_000;

/** World triangles, 9 numbers each. A mirrored mesh is turned round, so that its faces still look outwards. */
export function worldTriangles(meshes: ElementMesh[]): Float64Array {
  let n = 0;
  for (const m of meshes) {
    const pos = m.geometry?.getAttribute('position');
    if (pos) n += Math.floor((m.geometry.getIndex()?.count ?? pos.count) / 3);
  }
  const out = new Float64Array(n * 9);
  let o = 0;
  for (const m of meshes) {
    const pos = m.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const index = m.geometry.getIndex();
    const e = m.matrixWorld.elements;
    const mirrored = m.matrixWorld.determinant() < 0;
    const count = Math.floor((index?.count ?? pos.count) / 3);
    for (let t = 0; t < count; t++) {
      for (let c = 0; c < 3; c++) {
        const k = t * 3 + (mirrored ? 2 - c : c);
        const i = index ? index.getX(k) : k;
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        out[o++] = e[0] * x + e[4] * y + e[8] * z + e[12];
        out[o++] = e[1] * x + e[5] * y + e[9] * z + e[13];
        out[o++] = e[2] * x + e[6] * y + e[10] * z + e[14];
      }
    }
  }
  return out;
}

interface Welded {
  ids: Int32Array;
  /** Offset in the triangles of each different corner. */
  at: number[];
}

/** Gives every corner a number: the same one for the very same place. */
function weldSame(T: Float64Array): Welded {
  const n = T.length / 3;
  const ids = new Int32Array(n);
  const at: number[] = [];
  let size = 16;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const words = new Uint32Array(6);
  const place = new Float64Array(words.buffer);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    place[0] = T[o] + 0; // -0 and 0 are the same place
    place[1] = T[o + 1] + 0;
    place[2] = T[o + 2] + 0;
    let h = 0;
    for (let k = 0; k < 6; k++) h = Math.imul(h ^ words[k], 0x9e3779b1) ^ (h >>> 15);
    let slot = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const id = table[slot];
      if (id < 0) {
        table[slot] = ids[i] = at.length;
        at.push(o);
        break;
      }
      const q = at[id];
      if (T[q] === T[o] && T[q + 1] === T[o + 1] && T[q + 2] === T[o + 2]) {
        ids[i] = id;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  return { ids, at };
}

/** Joins the corners that lie within WELD_M of each other. */
function weldNear(T: Float64Array, same: Welded): Welded {
  const cells = new Map<string, number[]>();
  const at: number[] = [];
  const to = same.at.map((o) => {
    const x = T[o], y = T[o + 1], z = T[o + 2];
    const cx = Math.floor(x / WELD_M), cy = Math.floor(y / WELD_M), cz = Math.floor(z / WELD_M);
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cy - 1; b <= cy + 1; b++) {
        for (let c = cz - 1; c <= cz + 1; c++) {
          for (const id of cells.get(`${a},${b},${c}`) ?? []) {
            const q = at[id];
            if (Math.hypot(T[q] - x, T[q + 1] - y, T[q + 2] - z) <= WELD_M) return id;
          }
        }
      }
    }
    const cell = `${cx},${cy},${cz}`;
    const list = cells.get(cell);
    if (list) list.push(at.length);
    else cells.set(cell, [at.length]);
    at.push(o);
    return at.length - 1;
  });
  return { ids: same.ids.map((id) => to[id]), at };
}

/** Edges that are not passed equally often in both directions, as [from, to, times]. */
function unbalanced(edges: Iterable<[number, number, number]>, corners: number): [number, number, number][] {
  const sum = new Map<number, number>();
  for (const [p, q, times] of edges) {
    if (p === q) continue;
    const key = p < q ? p * corners + q : q * corners + p;
    const v = (sum.get(key) ?? 0) + (p < q ? times : -times);
    if (v === 0) sum.delete(key);
    else sum.set(key, v);
  }
  return [...sum].map(([key, v]) => {
    const p = Math.floor(key / corners), q = key % corners;
    return v > 0 ? [p, q, v] : [q, p, -v];
  });
}

export interface Solid {
  /** Is the surface closed? Only then it has a volume. */
  closed: boolean;
  /** The separate bodies as world triangles; only filled for a closed surface. */
  bodies: Float64Array[];
}

/**
 * Closed means: every edge is passed equally often in both directions and no face is there twice. An edge of one face
 * may meet two shorter ones of its neighbours (cut openings leave such corners). Two faces back to back cancel out:
 * where two bodies touch, or on a sheet drawn from both sides, which has nothing left then and is open.
 */
export function checkSolid(T: Float64Array): Solid {
  const same = weldSame(T);
  const quick = checkWelded(T, same);
  return quick.closed ? quick : checkWelded(T, weldNear(T, same));
}

/** The corners among `points` that lie on the edge from p to q, with both ends, in order. */
function cutEdge(T: Float64Array, at: number[], p: number, q: number, points: number[]): number[] {
  const o = at[p], d = at[q];
  const dx = T[d] - T[o], dy = T[d + 1] - T[o + 1], dz = T[d + 2] - T[o + 2];
  const len = Math.hypot(dx, dy, dz);
  const on: [number, number][] = [];
  for (const k of points) {
    if (k === p || k === q) continue;
    const x = T[at[k]] - T[o], y = T[at[k] + 1] - T[o + 1], z = T[at[k] + 2] - T[o + 2];
    const along = (x * dx + y * dy + z * dz) / len;
    if (along <= 0 || along >= len) continue;
    const f = along / len;
    if (Math.hypot(x - dx * f, y - dy * f, z - dz * f) <= WELD_M) on.push([along, k]);
  }
  on.sort((u, v) => u[0] - v[0]);
  return [p, ...on.map(([, k]) => k), q];
}

/**
 * Some programs write a watertight surface with faces that look partly in and partly out. Turns the faces of every connected
 * part that is mixed like that the same way, outwards, and says which ones it turned; null when there is nothing to turn.
 * A part whose faces agree already stays as it is: one that looks inwards may be a hollow. Whether the result is closed is
 * for checkSolid to say.
 */
export function facesToTurn(T: Float64Array): Uint8Array | null {
  const { ids, at } = weldNear(T, weldSame(T));
  const corners = at.length;
  /** Per edge the faces on it, as face * 2 + direction. */
  const edges = new Map<number, number[]>();
  const add = (p: number, q: number, face: number) => {
    const key = p < q ? p * corners + q : q * corners + p;
    const use = face * 2 + (p < q ? 0 : 1);
    const list = edges.get(key);
    if (list) list.push(use);
    else edges.set(key, [use]);
  };
  const faces = ids.length / 3;
  const real = (f: number) => ids[f * 3] !== ids[f * 3 + 1] && ids[f * 3 + 1] !== ids[f * 3 + 2] && ids[f * 3 + 2] !== ids[f * 3];
  for (let f = 0; f < faces; f++) if (real(f)) for (let c = 0; c < 3; c++) add(ids[f * 3 + c], ids[f * 3 + ((c + 1) % 3)], f);
  // an edge with a single face may meet two shorter ones
  const single = [...edges].filter(([, uses]) => uses.length === 1);
  const points = [...new Set(single.flatMap(([key]) => [Math.floor(key / corners), key % corners]))];
  if (points.length * single.length > MAX_SPLIT_WORK) return null;
  for (const [key, [use]] of single) {
    const stops = cutEdge(T, at, Math.floor(key / corners), key % corners, points);
    if (stops.length === 2) continue;
    edges.delete(key);
    if (use % 2 === 1) stops.reverse();
    for (let i = 1; i < stops.length; i++) add(stops[i - 1], stops[i], use >> 1);
  }

  const next: number[][] = Array.from({ length: faces }, () => []);
  for (const uses of edges.values()) {
    if (uses.length !== 2) continue; // where more faces meet, the edge does not say which belong together
    const [u, v] = uses;
    const against = u % 2 === v % 2 ? 1 : 0; // passed twice in the same direction: one of the two is the wrong way round
    next[u >> 1].push((v >> 1) * 2 + against);
    next[v >> 1].push((u >> 1) * 2 + against);
  }
  const turn = new Uint8Array(faces);
  const met = new Uint8Array(faces);
  let any = false;
  for (let f = 0; f < faces; f++) {
    if (met[f] || !real(f)) continue;
    met[f] = 1;
    const part = [f];
    for (let i = 0; i < part.length; i++) {
      for (const n of next[part[i]]) {
        const g = n >> 1;
        if (met[g]) continue;
        met[g] = 1;
        turn[g] = turn[part[i]] ^ (n & 1);
        part.push(g);
      }
    }
    if (!part.some((g) => turn[g])) continue;
    any = true;
    const own = new Float64Array(part.length * 9);
    part.forEach((g, i) => {
      own.set(T.subarray(g * 9, g * 9 + 9), i * 9);
      if (turn[g]) turnFace(own, i);
    });
    if (signedVolume(own) < 0) for (const g of part) turn[g] ^= 1;
  }
  return any ? turn : null;
}

/** Turns a face round by changing its first two corners. */
export function turnFace(T: Float64Array, face: number): void {
  for (let k = face * 9; k < face * 9 + 3; k++) [T[k], T[k + 3]] = [T[k + 3], T[k]];
}

function checkWelded(T: Float64Array, { ids, at }: Welded): Solid {
  const open: Solid = { closed: false, bodies: [] };
  const corners = at.length;
  // a number is quicker, as long as it can hold three corners
  const keyOf = corners < 200_000 ? (p: number, q: number, r: number) => (p * corners + q) * corners + r : (p: number, q: number, r: number) => `${p},${q},${r}`;
  const faces = new Map<string | number, { t: number; turn: 1 | -1 }>();
  for (let t = 0; t < ids.length; t += 3) {
    const a = ids[t], b = ids[t + 1], c = ids[t + 2];
    if (a === b || b === c || c === a) continue;
    const [p, q, r] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b];
    const turn = q < r ? 1 : -1;
    const key = q < r ? keyOf(p, q, r) : keyOf(p, r, q);
    const same = faces.get(key);
    if (!same) faces.set(key, { t, turn });
    else if (same.turn === turn) return open;
    else faces.delete(key);
  }
  if (faces.size === 0) return open;
  const kept = [...faces.values()].map((f) => f.t);

  function* edges(): Generator<[number, number, number]> {
    for (const t of kept) for (let c = 0; c < 3; c++) yield [ids[t + c], ids[t + ((c + 1) % 3)], 1];
  }
  let left = unbalanced(edges(), corners);
  if (left.length > 0) {
    // cut the leftover edges at the leftover corners that lie on them
    const points = [...new Set(left.flatMap(([p, q]) => [p, q]))];
    if (points.length * left.length > MAX_SPLIT_WORK) return open;
    const pieces: [number, number, number][] = [];
    for (const [p, q, times] of left) {
      const stops = cutEdge(T, at, p, q, points);
      for (let i = 1; i < stops.length; i++) pieces.push([stops[i - 1], stops[i], times]);
    }
    left = unbalanced(pieces, corners);
    if (left.length > 0) return open;
  }

  // the separate bodies: faces joined by a common corner
  const parent = Int32Array.from({ length: corners }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (const t of kept) {
    parent[root(ids[t + 1])] = root(ids[t]);
    parent[root(ids[t + 2])] = root(ids[t]);
  }
  const groups = new Map<number, number[]>();
  for (const t of kept) {
    const r = root(ids[t]);
    const list = groups.get(r);
    if (list) list.push(t);
    else groups.set(r, [t]);
  }
  const bodies = [...groups.values()].map((list) => {
    const out = new Float64Array(list.length * 9);
    list.forEach((t, i) => out.set(T.subarray(t * 3, t * 3 + 9), i * 9));
    return out;
  });
  return { closed: true, bodies };
}

/** Volume inside a closed surface; negative when its faces look inwards. */
export function signedVolume(T: Float64Array): number {
  // measured from a corner of the shape: far from the origin the numbers would lose digits
  const ox = T[0], oy = T[1], oz = T[2];
  let volume = 0;
  for (let i = 0; i < T.length; i += 9) {
    const ax = T[i] - ox, ay = T[i + 1] - oy, az = T[i + 2] - oz;
    const bx = T[i + 3] - ox, by = T[i + 4] - oy, bz = T[i + 5] - oz;
    const cx = T[i + 6] - ox, cy = T[i + 7] - oy, cz = T[i + 8] - oz;
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }
  return volume;
}
