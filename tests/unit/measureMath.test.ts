import { describe, expect, it } from 'vitest';
import { angleAt, formatArea, polygonArea, polygonCentroid, polygonPerimeter } from '../../src/utils/measureMath';

describe('measureMath', () => {
  it('measures a right angle and a straight angle', () => {
    expect(angleAt([1, 0, 0], [0, 0, 0], [0, 0, 1])).toBeCloseTo(90, 6);
    expect(angleAt([1, 0, 0], [0, 0, 0], [-1, 0, 0])).toBeCloseTo(180, 6);
    expect(angleAt([1, 0, 0], [0, 0, 0], [1, 1, 0])).toBeCloseTo(45, 6);
  });
  it('returns 0 for a degenerate angle', () => {
    expect(angleAt([0, 0, 0], [0, 0, 0], [1, 0, 0])).toBe(0);
  });
  it('computes the area of a flat square in any orientation', () => {
    expect(polygonArea([[0, 0, 0], [2, 0, 0], [2, 0, 2], [0, 0, 2]])).toBeCloseTo(4, 9);
    expect(polygonArea([[0, 0, 0], [3, 0, 0], [3, 3, 3], [0, 3, 3]])).toBeCloseTo(3 * 3 * Math.SQRT2, 9);
  });
  it('handles triangles, perimeter and centroid', () => {
    const tri: [number, number, number][] = [[0, 0, 0], [4, 0, 0], [0, 3, 0]];
    expect(polygonArea(tri)).toBeCloseTo(6, 9);
    expect(polygonPerimeter(tri)).toBeCloseTo(12, 9);
    expect(polygonCentroid(tri)[0]).toBeCloseTo(4 / 3, 9);
    expect(polygonArea([[0, 0, 0], [1, 0, 0]])).toBe(0);
  });
  it('formats areas per unit', () => {
    expect(formatArea(2, 'm')).toBe('2.000 m²');
    expect(formatArea(1, 'cm')).toBe('10000.0 cm²');
    expect(formatArea(0.09290304, 'ft')).toBe('1.00 ft²');
  });
});
