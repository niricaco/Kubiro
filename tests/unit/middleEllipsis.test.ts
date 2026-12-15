import { describe, expect, it } from 'vitest';
import { fitMiddle } from '../../src/components/MiddleEllipsis';

// every character 1 unit wide
const measure = (s: string) => Array.from(s).length;

describe('fitMiddle', () => {
  it('keeps short text as it is', () => {
    expect(fitMiddle('short.ifc', 20, measure)).toBe('short.ifc');
  });

  it('cuts the middle and keeps the start and the end within the width', () => {
    const name = 'Architecture_North_Wing_Level03_v12_FINAL.ifc';
    const out = fitMiddle(name, 16, measure);
    expect(out.includes('…')).toBe(true);
    expect(measure(out)).toBeLessThanOrEqual(16);
    expect(out.startsWith('Arch')).toBe(true);
    expect(out.endsWith('.ifc')).toBe(true);
  });

  it('returns only the ellipsis when there is no room', () => {
    expect(fitMiddle('abcdef.ifc', 1, measure)).toBe('…');
  });

  it('cuts by code points, so accented letters are not broken', () => {
    const out = fitMiddle('ééééééééééé.ifc', 8, measure);
    expect(out).toMatch(/^é+….+$/);
    expect(measure(out)).toBeLessThanOrEqual(8);
  });
});
