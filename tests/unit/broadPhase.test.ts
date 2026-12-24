import { describe, expect, it } from 'vitest';
import { SweepAndPrune, type BoxLike } from '../../src/utils/broadPhase';

const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number): BoxLike => ({
  min: { x, y, z },
  max: { x: x + sx, y: y + sy, z: z + sz },
});

const brute = (boxes: BoxLike[], tol: number) => {
  const out = new Set<string>();
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const ok = (['x', 'y', 'z'] as const).every((k) => a.min[k] - b.max[k] <= tol && b.min[k] - a.max[k] <= tol);
      if (ok) out.add(`${i}-${j}`);
    }
  return out;
};
const sweep = (boxes: BoxLike[], tol: number) => {
  const out = new Set<string>();
  for (const [p, q] of new SweepAndPrune(boxes, tol).pairs()) out.add(p < q ? `${p}-${q}` : `${q}-${p}`);
  return out;
};

describe('SweepAndPrune', () => {
  it('finds exactly the overlapping pairs (random boxes, with and without tolerance)', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const boxes = Array.from({ length: 300 }, () =>
      box(rnd() * 50, rnd() * 50, rnd() * 20, rnd() * 4 + 0.1, rnd() * 4 + 0.1, rnd() * 3 + 0.1)
    );
    for (const tol of [0, 0.05, 0.5]) expect(sweep(boxes, tol)).toEqual(brute(boxes, tol));
  });
  it('yields each pair once and handles empty / single input', () => {
    expect([...new SweepAndPrune([], 0).pairs()]).toEqual([]);
    expect([...new SweepAndPrune([box(0, 0, 0, 1, 1, 1)], 0).pairs()]).toEqual([]);
    const pairs = [...new SweepAndPrune([box(0, 0, 0, 2, 2, 2), box(1, 1, 1, 2, 2, 2)], 0).pairs()];
    expect(pairs).toHaveLength(1);
  });
  it('separated boxes are only matched within the tolerance', () => {
    const b = [box(0, 0, 0, 1, 1, 1), box(1.03, 0, 0, 1, 1, 1)];
    expect(sweep(b, 0).size).toBe(0);
    expect(sweep(b, 0.05).size).toBe(1);
  });
  it('visits far fewer pairs than all-vs-all on a spread-out model', () => {
    const boxes = Array.from({ length: 4000 }, (_, i) => box((i % 80) * 3, Math.floor(i / 80) * 3, 0, 1, 1, 1));
    expect(sweep(boxes, 0).size).toBe(0);
  });
  it('long elements that span the whole model do not make every box meet every other one', () => {
    // 6000 beams along x, each as long as the building, in a 100 x 60 grid of rows: no two touch.
    // A sweep along one axis has to compare all of them with each other (18 million tests).
    const beams = Array.from({ length: 6000 }, (_, i) => box(0, (i % 100) * 0.5, Math.floor(i / 100) * 3, 90 + (i % 7), 0.2, 0.3));
    const s = new SweepAndPrune(beams, 0);
    expect([...s.pairs()]).toEqual([]);
    expect(s.comparisons).toBeLessThan(6000 * 60);
  });
  it('storeys stacked on each other are not compared across the whole plan', () => {
    // 20 storeys of 30 x 30 small boxes plus one slab per storey: the only pairs are box-on-its-slab
    const boxes: BoxLike[] = [];
    for (let st = 0; st < 20; st++) {
      boxes.push(box(0, 0, st * 3, 60, 60, 0.25));
      for (let i = 0; i < 900; i++) boxes.push(box((i % 30) * 2, Math.floor(i / 30) * 2, st * 3 + 0.2, 0.3, 0.3, 2));
    }
    const s = new SweepAndPrune(boxes, 0);
    let count = 0;
    for (const _ of s.pairs()) { void _; count++; }
    expect(count).toBe(20 * 900);
    expect(s.comparisons).toBeLessThan(boxes.length * 200); // the one-axis sweep needed about 600 per box
  });
  it('gives the pairs in sweep order: by the start of the first box, then by the start of the second', () => {
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const boxes = Array.from({ length: 400 }, () => box(rnd() * 200, rnd() * 20, rnd() * 20, rnd() * 30 + 0.1, rnd() * 6 + 0.1, rnd() * 6 + 0.1));
    const pairs = [...new SweepAndPrune(boxes, 0.1).pairs()];
    expect(pairs.length).toBeGreaterThan(100);
    for (const [i, j] of pairs) expect(boxes[i].min.x).toBeLessThanOrEqual(boxes[j].min.x);
    for (let k = 1; k < pairs.length; k++) {
      const [pi, pj] = pairs[k - 1];
      const [i, j] = pairs[k];
      expect(boxes[pi].min.x).toBeLessThanOrEqual(boxes[i].min.x);
      if (pi === i) expect(boxes[pj].min.x).toBeLessThanOrEqual(boxes[j].min.x);
    }
  });
  it('finds exactly the overlapping pairs when a few boxes are huge and many are tiny', () => {
    let seed = 3;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const boxes = Array.from({ length: 500 }, (_, i) =>
      i % 50 === 0
        ? box(rnd() * 10, rnd() * 10, rnd() * 30, 80, 80, 0.3)
        : box(rnd() * 100, rnd() * 100, rnd() * 30, rnd() + 0.05, rnd() + 0.05, rnd() * 3 + 0.05)
    );
    for (const tol of [0, 0.3]) expect(sweep(boxes, tol)).toEqual(brute(boxes, tol));
  });
  it('one stray element far away does not undo the order of the others', () => {
    // a 100 m building in no particular order and one box 5000 km away (map coordinates next to a point left at 0,0,0):
    // the whole building used to land in one cell, and every box was compared with a third of the others
    let seed = 5;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const boxes = Array.from({ length: 6000 }, () => box(rnd() * 100, rnd() * 20, rnd() * 100, 0.8, 0.8, 0.8));
    const near = sweep(boxes, 0);
    for (const far of [5e6, 1e30]) {
      const s = new SweepAndPrune([...boxes, box(far, 0, far, 1, 1, 1)], 0);
      const found = new Set([...s.pairs()].map(([p, q]) => (p < q ? `${p}-${q}` : `${q}-${p}`)));
      expect(found).toEqual(near);
      expect(s.comparisons).toBeLessThan(boxes.length * 200);
    }
  });
  it('reports progress up to 1', () => {
    const s = new SweepAndPrune([box(0, 0, 0, 1, 1, 1), box(5, 0, 0, 1, 1, 1)], 0);
    for (const _ of s.pairs()) void _;
    expect(s.progress).toBe(1);
  });
});
