/** Length, width and height of a shape along its own directions, not along the axes of the model. */
export interface BodySize {
  length: number;
  width: number;
  height: number;
}

type V3 = [number, number, number];

/** Parts measured along their own axis, however they lie: L is the length of the bar. */
const BARS = /BEAM|MEMBER|SEGMENT|REINFORCINGBAR|TENDON|IFCRAIL$/;
/** The same, but the size along the axis is their height. */
const POSTS = /COLUMN|PILE/;
/** Parts that stand or lie: the height is vertical, length and width are taken in plan (tilted plates: in their own plane). */
const UPRIGHT = /WALL|SLAB|ROOF|COVERING|PLATE|DOOR|WINDOW|SPACE|FOOTING|STAIR|RAMP|SITE|BUILDING|RAILING|PROXY$/;
/** Any other part this many times longer than it is thick is a bar too. */
const BAR_RATIO = 4;

/** Smallest rectangle round points in a plane: [side along the direction, side across it, direction]. */
function smallestRectangle(points: [number, number][]): [number, number, [number, number]] {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2], b = out[out.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(points), ...half([...points].reverse())];
  const along = (du: number, dv: number): [number, number, [number, number]] => {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [u, v] of hull.length ? hull : points.slice(0, 1)) {
      const a = u * du + v * dv, b = v * du - u * dv;
      a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b);
    }
    return [a1 - a0, b1 - b0, [du, dv]];
  };
  // a round shape has many rectangles that are as good as each other: the one along the axes stays, unless another is really smaller
  let best = along(1, 0);
  const area = (r: [number, number, unknown]) => r[0] * r[1];
  let least = area(best) * 0.99;
  const h = hull.length;
  if (h < 3) {
    if (h === 2) {
      const len = Math.hypot(hull[1][0] - hull[0][0], hull[1][1] - hull[0][1]);
      if (len >= 1e-4) best = along((hull[1][0] - hull[0][0]) / len, (hull[1][1] - hull[0][1]) / len);
    }
    return best;
  }
  // one side of the smallest rectangle lies along an edge of the hull; the corners that touch the other three sides
  // only move forward from edge to edge, so all the edges together take one walk round (a round slab has thousands)
  let far = 1, top = 1, back = 1;
  let first = true;
  let bestAt: [number, number] | null = null;
  for (let i = 0; i < h; i++) {
    const p = hull[i], q = hull[(i + 1) % h];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 1e-4) continue;
    const du = (q[0] - p[0]) / len, dv = (q[1] - p[1]) / len;
    const a = (k: number) => hull[k][0] * du + hull[k][1] * dv;
    const b = (k: number) => hull[k][1] * du - hull[k][0] * dv;
    if (first) {
      first = false;
      for (let k = 0; k < h; k++) {
        if (a(k) > a(far)) far = k;
        if (b(k) > b(top)) top = k;
        if (a(k) < a(back)) back = k;
      }
    } else {
      for (let n = 0; n < h && a((far + 1) % h) >= a(far); n++) far = (far + 1) % h;
      for (let n = 0; n < h && b((top + 1) % h) >= b(top); n++) top = (top + 1) % h;
      for (let n = 0; n < h && a((back + 1) % h) <= a(back); n++) back = (back + 1) % h;
    }
    const size = (a(far) - a(back)) * (b(top) - b(i));
    if (size < least) {
      least = size;
      bestAt = [du, dv];
    }
  }
  if (bestAt) best = along(...bestAt);
  return best;
}

/** The direction in which the surface is spread most (largest eigenvector of its covariance), or null for no surface. */
function mainAxis(T: Float64Array): V3 | null {
  let total = 0, mx = 0, my = 0, mz = 0;
  const areas = new Float64Array(T.length / 9);
  for (let i = 0, t = 0; i < T.length; i += 9, t++) {
    const ux = T[i + 3] - T[i], uy = T[i + 4] - T[i + 1], uz = T[i + 5] - T[i + 2];
    const vx = T[i + 6] - T[i], vy = T[i + 7] - T[i + 1], vz = T[i + 8] - T[i + 2];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    areas[t] = area;
    total += area;
    mx += (area * (T[i] + T[i + 3] + T[i + 6])) / 3;
    my += (area * (T[i + 1] + T[i + 4] + T[i + 7])) / 3;
    mz += (area * (T[i + 2] + T[i + 5] + T[i + 8])) / 3;
  }
  if (!(total > 0)) return null;
  const mean = [mx / total, my / total, mz / total];
  // exact for the surface: a triangle spreads like its three edge middles
  const C = [0, 0, 0, 0, 0, 0]; // xx yy zz xy xz yz
  for (let i = 0, t = 0; i < T.length; i += 9, t++) {
    for (let e = 0; e < 3; e++) {
      const a = i + e * 3, b = i + ((e + 1) % 3) * 3;
      const x = (T[a] + T[b]) / 2 - mean[0], y = (T[a + 1] + T[b + 1]) / 2 - mean[1], z = (T[a + 2] + T[b + 2]) / 2 - mean[2];
      const w = areas[t];
      C[0] += w * x * x; C[1] += w * y * y; C[2] += w * z * z; C[3] += w * x * y; C[4] += w * x * z; C[5] += w * y * z;
    }
  }
  return largestDirection(C);
}

/** Eigenvector of the largest eigenvalue of a symmetric matrix given as xx yy zz xy xz yz (Jacobi rotations). */
function largestDirection(C: number[]): V3 {
  const A = [[C[0], C[3], C[4]], [C[3], C[1], C[5]], [C[4], C[5], C[2]]];
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let round = 0; round < 30; round++) {
    if (Math.abs(A[0][1]) + Math.abs(A[0][2]) + Math.abs(A[1][2]) <= 1e-15 * (A[0][0] + A[1][1] + A[2][2])) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (A[p][q] === 0) continue;
      const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (const M of [A, V]) for (let k = 0; k < 3; k++) {
        const x = M[k][p], y = M[k][q];
        M[k][p] = c * x - s * y;
        M[k][q] = s * x + c * y;
      }
      for (let k = 0; k < 3; k++) {
        const x = A[p][k], y = A[q][k];
        A[p][k] = c * x - s * y;
        A[q][k] = s * x + c * y;
      }
    }
  }
  const k = A[0][0] >= A[1][1] && A[0][0] >= A[2][2] ? 0 : A[1][1] >= A[2][2] ? 1 : 2;
  return [V[0][k], V[1][k], V[2][k]];
}

interface Bar {
  long: number;
  /** The two sides across the axis; `rise` tells how upright each is (0..1). */
  across: { size: number; rise: number }[];
}

/** Sizes along a direction and across it (the smallest rectangle round the shape seen from its end). */
function alongAxis(T: Float64Array, [x, y, z]: V3, every = 1): Bar {
  // two directions across: one level, the other as upright as it can be
  const flat = Math.hypot(x, z);
  const u: V3 = flat > 1e-6 ? [z / flat, 0, -x / flat] : [1, 0, 0];
  const v: V3 = [y * u[2] - z * u[1], z * u[0] - x * u[2], x * u[1] - y * u[0]];
  let lo = Infinity, hi = -Infinity;
  const seen: [number, number][] = [];
  for (let i = 0; i < T.length; i += 3 * every) {
    const h = T[i] * x + T[i + 1] * y + T[i + 2] * z;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
    seen.push([T[i] * u[0] + T[i + 1] * u[1] + T[i + 2] * u[2], T[i] * v[0] + T[i + 1] * v[1] + T[i + 2] * v[2]]);
  }
  const [a, b, [du, dv]] = smallestRectangle(seen);
  return { long: hi - lo, across: [{ size: a, rise: Math.abs(dv * v[1]) }, { size: b, rise: Math.abs(du * v[1]) }] };
}

/**
 * The bar along its own axis. The spread of the surface gives the axis of a straight bar with square ends; mitred
 * ends or a plate on one end turn it a little, then the direction of one of its long edges fits better.
 */
function measureBar(T: Float64Array, axis: V3): Bar {
  const every = Math.max(1, Math.floor(T.length / 3 / 2000));
  const box = (b: Bar) => b.long * b.across[0].size * b.across[1].size;
  let best = axis;
  let least = box(alongAxis(T, axis, every)) * 0.999;
  const edges: { len: number; d: V3 }[] = [];
  for (let i = 0; i < T.length; i += 9) {
    for (let e = 0; e < 3; e++) {
      const a = i + e * 3, b = i + ((e + 1) % 3) * 3;
      const d: V3 = [T[b] - T[a], T[b + 1] - T[a + 1], T[b + 2] - T[a + 2]];
      const len = Math.hypot(...d);
      if (!(len > 0)) continue;
      const dot = (d[0] * axis[0] + d[1] * axis[1] + d[2] * axis[2]) / len;
      if (Math.abs(dot) < 0.94) continue; // within 20 degrees
      edges.push({ len, d: [d[0] / len, d[1] / len, d[2] / len] });
    }
  }
  edges.sort((p, q) => q.len - p.len);
  const tried: V3[] = [];
  for (const { d } of edges) {
    if (tried.length >= 24) break;
    if (tried.some((t) => Math.abs(t[0] * d[0] + t[1] * d[1] + t[2] * d[2]) > 1 - 1e-9)) continue;
    tried.push(d);
    const size = box(alongAxis(T, d, every));
    if (size < least) {
      best = d;
      least = size;
    }
  }
  return alongAxis(T, best);
}

/**
 * A tilted plate of one thickness in its own plane, or null when the closed body is not surely one, or is upright or
 * level within a degree (then it is measured in plan). One thickness: the area of a face times the thickness is the
 * volume, which a tapered, curved, stepped or hollowed body does not pass. Kubiro Cloud measures by the same rule.
 */
function tiltedPlate(T: Float64Array, volume: number): BodySize | null {
  const C = [0, 0, 0, 0, 0, 0];
  const normals: V3[] = [];
  for (let i = 0; i < T.length; i += 9) {
    const ux = T[i + 3] - T[i], uy = T[i + 4] - T[i + 1], uz = T[i + 5] - T[i + 2];
    const vx = T[i + 6] - T[i], vy = T[i + 7] - T[i + 1], vz = T[i + 8] - T[i + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z);
    if (len < 1e-18) continue;
    normals.push([x, y, z]);
    C[0] += (x * x) / len; C[1] += (y * y) / len; C[2] += (z * z) / len; C[3] += (x * y) / len; C[4] += (x * z) / len; C[5] += (y * z) / len;
  }
  if (normals.length === 0) return null;
  const d = largestDirection(C);
  const rise = Math.abs(d[1]);
  if (rise >= Math.cos(Math.PI / 180) || rise <= Math.sin(Math.PI / 180)) return null;
  // a normal is twice as long as its triangle is large, and both faces count
  const face = normals.reduce((sum, n) => sum + Math.abs(n[0] * d[0] + n[1] * d[1] + n[2] * d[2]), 0) / 4;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < T.length; i += 3) {
    const h = T[i] * d[0] + T[i + 1] * d[1] + T[i + 2] * d[2];
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  const thick = hi - lo;
  if (thick > Math.sqrt(face) / 3 || Math.abs(face * thick - volume) > 0.02 * volume) return null;
  const [p, q] = alongAxis(T, d).across;
  const [long, short] = p.size >= q.size ? [p, q] : [q, p];
  if (rise >= Math.SQRT1_2) return { length: long.size, width: short.size, height: thick };
  const [side, up] = long.rise > short.rise + 1e-6 ? [short, long] : [long, short];
  return { length: side.size, width: thick, height: up.size };
}

/**
 * The size of an element from its world triangles (Y is up). `kind` is its category (IFC class or the like), `volume`
 * that of the closed body, null when it is not surely closed.
 */
export function bodySize(T: Float64Array, kind: string, volume: number | null): BodySize | null {
  if (T.length === 0) return null;
  const type = kind.toUpperCase();
  const known = BARS.test(type) || POSTS.test(type);
  const axis = known || !UPRIGHT.test(type) ? mainAxis(T) : null;
  if (axis) {
    const bar = measureBar(T, axis);
    const [p, q] = bar.across;
    if (known || bar.long >= BAR_RATIO * Math.max(p.size, q.size)) {
      if (POSTS.test(type)) return { length: Math.max(p.size, q.size), width: Math.min(p.size, q.size), height: bar.long };
      // of the two sides the more upright one is the height; on an upright bar neither is, then the larger is the width
      const [side, up] = Math.abs(p.rise - q.rise) > 1e-3 ? (p.rise > q.rise ? [q, p] : [p, q]) : p.size >= q.size ? [p, q] : [q, p];
      return { length: bar.long, width: side.size, height: up.size };
    }
  }
  const plate = volume !== null && volume > 0 ? tiltedPlate(T, volume) : null;
  if (plate) return plate;
  let lo = Infinity, hi = -Infinity;
  const plan: [number, number][] = [];
  for (let i = 0; i < T.length; i += 3) {
    lo = Math.min(lo, T[i + 1]);
    hi = Math.max(hi, T[i + 1]);
    plan.push([T[i], T[i + 2]]);
  }
  const [a, b] = smallestRectangle(plan);
  return { length: Math.max(a, b), width: Math.min(a, b), height: hi - lo };
}
