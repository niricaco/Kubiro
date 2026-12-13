import { describe, expect, it } from 'vitest';
import { viewerToFile } from '../../src/utils/coords';

describe('viewerToFile', () => {
  it('removes the viewer translation and maps Y-up back to Z-up', () => {
    const r = viewerToFile({ x: 10, y: 3, z: -4 }, [2, 1, 0]);
    expect(r).toEqual({ x: 8, y: 4, z: 2 });
  });
  it('applies the map conversion (rotation, scale, offsets)', () => {
    const r = viewerToFile({ x: 1, y: 0, z: 0 }, undefined, {
      eastings: 100,
      northings: 200,
      height: 5,
      scale: 2,
      rotation: Math.PI / 2,
    });
    expect(r.map!.e).toBeCloseTo(100, 6);
    expect(r.map!.n).toBeCloseTo(202, 6);
    expect(r.map!.h).toBeCloseTo(5, 6);
  });
});
