import { describe, it, expect } from 'vitest';
import { formatDistance } from '../../src/utils/units';

describe('formatDistance', () => {
  it('metric', () => {
    expect(formatDistance(1.2346, 'm')).toBe('1.235 m');
    expect(formatDistance(1.2346, 'cm')).toBe('123.5 cm');
    expect(formatDistance(1.2346, 'mm')).toBe('1235 mm');
  });
  it('imperial: feet and inches to 1/16, or decimal inches', () => {
    expect(formatDistance(0.3048, 'ft')).toBe(`1' 0"`);
    expect(formatDistance(0.3048 + 0.0254 * 3.5, 'ft')).toBe(`1' 3 1/2"`);
    expect(formatDistance(0.0254 * 5, 'ft')).toBe(`5"`);
    expect(formatDistance(0.0254 * 2.5, 'in')).toBe('2.50 in');
  });
});

describe('a length that rounds to nothing in feet and inches', () => {
  it('is 0", never -0"', async () => {
    const { formatDistance } = await import('../../src/utils/units');
    expect(formatDistance(-0.0001, 'ft')).toBe('0"');
    expect(formatDistance(-0.3048, 'ft')).toBe(`-1' 0"`);
    expect(formatDistance(0, 'ft')).toBe('0"');
  });
  it('writes what belongs to a length under 1 cm in hundredths of a millimetre', () => {
    expect(formatDistance(0.00042, 'm', 0.00042)).toBe('0.42 mm');
    expect(formatDistance(0.0005, 'cm', 0.009)).toBe('0.50 mm');
    expect(formatDistance(0.0005, 'm', 0.02)).toBe('0.001 m');
    expect(formatDistance(0.0254, 'in', 0.001)).toBe('1.00 in');
  });
});
