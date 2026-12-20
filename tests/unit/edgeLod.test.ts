import { describe, expect, it } from 'vitest';
import { edgeFade, EDGE_LOD_MIN_PX, maxScale, partThickness } from '../../src/utils/edgeLod';

// a box of the given size, rotated about z by `angle` (radians), as x,y,z triples of its 8 corners (+ midpoints)
function box(sx: number, sy: number, sz: number, angle = 0): number[] {
  const out: number[] = [];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  for (const x of [-sx / 2, 0, sx / 2]) for (const y of [-sy / 2, sy / 2]) for (const z of [-sz / 2, sz / 2]) out.push(c * x - s * y, s * x + c * y, z);
  return out;
}

// a cylinder (pipe) of length len and diameter d along x, rotated about z by angle
function pipe(len: number, d: number, angle = 0): number[] {
  const out: number[] = [];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  for (let i = 0; i <= 10; i++) {
    const x = -len / 2 + (len * i) / 10;
    for (let k = 0; k < 16; k++) {
      const y = (d / 2) * Math.cos((k / 16) * Math.PI * 2);
      const z = (d / 2) * Math.sin((k / 16) * Math.PI * 2);
      out.push(c * x - s * y, s * x + c * y, z);
    }
  }
  return out;
}

describe('edges only where they help: part size', () => {
  it('a pipe counts as thin (its diameter), whichever way it runs', () => {
    expect(partThickness(pipe(6, 0.05))).toBeCloseTo(0.05, 2);
    expect(partThickness(pipe(6, 0.05, Math.PI / 4))).toBeCloseTo(0.05, 2);
    expect(partThickness(pipe(6, 0.05, 0.3))).toBeCloseTo(0.05, 2);
  });
  it('a wall counts by its height, a slab by its width, a small head by its size', () => {
    expect(partThickness(box(8, 0.25, 3))).toBeCloseTo(3, 5);
    expect(partThickness(box(20, 12, 0.3, 0.5))).toBeCloseTo(12, 3);
    expect(partThickness(box(0.06, 0.06, 0.08))).toBeCloseTo(0.06, 5);
  });
  it('takes the scale of the placement into account', () => {
    expect(maxScale([0.001, 0, 0, 0, 0, 0.001, 0, 0, 0, 0, 0.001, 0, 5, 6, 7, 1])).toBeCloseTo(0.001);
  });
});

describe('edges only where they help: what the GPU shows', () => {
  // a 60° perspective camera (projection[1][1] = 1/tan(30°)) on a 1000 px high view
  const p11 = 1 / Math.tan(Math.PI / 6);
  it('a 5 cm pipe 30 m away has no edges, 2 m away full edges; a 3 m wall 30 m away keeps them', () => {
    expect(edgeFade(0.05, p11, 1000, 30, EDGE_LOD_MIN_PX)).toBe(0);
    expect(edgeFade(0.05, p11, 1000, 2, EDGE_LOD_MIN_PX)).toBe(1);
    expect(edgeFade(3, p11, 1000, 30, EDGE_LOD_MIN_PX)).toBe(1);
  });
  it('fades in between, and shows everything when switched off (edges-only mode)', () => {
    const mid = edgeFade(0.05, p11, 1000, 0.05 * p11 * 500 / (1.5 * EDGE_LOD_MIN_PX), EDGE_LOD_MIN_PX);
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(0.9);
    expect(edgeFade(0.05, p11, 1000, 30, 0)).toBe(1);
  });
});
