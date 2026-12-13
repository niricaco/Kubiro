import type { UnitSystem } from '../types/bim';

export type Vec3 = [number, number, number];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3) => Math.sqrt(dot(a, a));

/** Angle in degrees at `vertex` between the rays to `a` and `c` (0..180). Returns 0 for degenerate input. */
export function angleAt(a: Vec3, vertex: Vec3, c: Vec3): number {
  const u = sub(a, vertex);
  const v = sub(c, vertex);
  const lu = len(u);
  const lv = len(v);
  if (lu < 1e-12 || lv < 1e-12) return 0;
  const cos = Math.max(-1, Math.min(1, dot(u, v) / (lu * lv)));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Area (m²) of a planar-ish 3D polygon (Newell's method, works for any orientation). */
export function polygonArea(points: Vec3[]): number {
  if (points.length < 3) return 0;
  let n: Vec3 = [0, 0, 0];
  for (let i = 0; i < points.length; i++) {
    const c = cross(points[i], points[(i + 1) % points.length]);
    n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
  }
  return len(n) / 2;
}

export function polygonPerimeter(points: Vec3[]): number {
  let p = 0;
  for (let i = 0; i < points.length; i++) p += len(sub(points[i], points[(i + 1) % points.length]));
  return p;
}

export function polygonCentroid(points: Vec3[]): Vec3 {
  const s: Vec3 = [0, 0, 0];
  for (const p of points) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  const n = Math.max(1, points.length);
  return [s[0] / n, s[1] / n, s[2] / n];
}

export function formatAngle(deg: number): string {
  return `${deg.toFixed(1)}°`;
}

/** Area in the active unit system; `m2` is square metres. */
export function formatArea(m2: number, unit: UnitSystem): string {
  if (unit === 'mm') return `${Math.round(m2 * 1e6).toLocaleString('en-US')} mm²`;
  if (unit === 'cm') return `${(m2 * 1e4).toFixed(1)} cm²`;
  if (unit === 'in') return `${(m2 / 0.00064516).toFixed(1)} in²`;
  if (unit === 'ft') return `${(m2 / 0.09290304).toFixed(2)} ft²`;
  return `${m2.toFixed(3)} m²`;
}
