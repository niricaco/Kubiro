import { describe, expect, it } from 'vitest';
import { formatScaleRatio } from '../../src/components/ScaleControl';

describe('formatScaleRatio', () => {
  it('shows a calibrated value close to a standard scale as that scale', () => {
    expect(formatScaleRatio(99.95)).toBe('100');
    expect(formatScaleRatio(50.04)).toBe('50');
  });
  it('keeps other values with up to two decimals', () => {
    expect(formatScaleRatio(87.456)).toBe('87.46');
  });
  it('keeps enlargements (ratio below 1) readable', () => {
    expect(formatScaleRatio(0.5)).toBe('0.5');
    expect(formatScaleRatio(0.004)).toBe('0.004');
  });
});
