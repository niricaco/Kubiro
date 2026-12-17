import { describe, expect, it } from 'vitest';
import { northFromRatios, northFromRotation } from '../../src/utils/north';

describe('north', () => {
  it('map conversion: unrotated frame has no special north; 90 degrees puts north along local +X', () => {
    expect(northFromRotation(0)).toBeUndefined();
    const n = northFromRotation(Math.PI / 2)!;
    expect(n[0]).toBeCloseTo(1);
    expect(n[1]).toBeCloseTo(0);
    // local X rotated 30 degrees counter-clockwise from east: north sits 30 degrees clockwise from local +Y
    const m = northFromRotation(Math.PI / 6)!;
    expect(Math.hypot(m[0], m[1])).toBeCloseTo(1);
    expect(m[0]).toBeGreaterThan(0);
  });
  it('TrueNorth ratios are normalised; the default (0,1) and junk are ignored', () => {
    expect(northFromRatios([0, 1])).toBeUndefined();
    expect(northFromRatios([0, 0])).toBeUndefined();
    expect(northFromRatios(undefined)).toBeUndefined();
    const n = northFromRatios([3, 4])!;
    expect(n[0]).toBeCloseTo(0.6);
    expect(n[1]).toBeCloseTo(0.8);
  });
});
