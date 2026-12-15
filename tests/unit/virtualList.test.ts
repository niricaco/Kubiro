import { describe, expect, it } from 'vitest';
import { visibleRange } from '../../src/utils/virtualList';

describe('visibleRange', () => {
  it('shows only the rows around the viewport', () => {
    const r = visibleRange(0, 600, 100, 150, 1000);
    expect(r.start).toBe(0);
    expect(r.end).toBeLessThan(15);
  });
  it('follows the scroll position', () => {
    const r = visibleRange(15000, 600, 100, 150, 1000);
    expect(r.start).toBeGreaterThan(90);
    expect(r.end - r.start).toBeLessThan(20);
  });
  it('clamps to the list and never goes negative', () => {
    expect(visibleRange(999999, 600, 0, 150, 10)).toEqual({ start: 10, end: 10 });
    expect(visibleRange(-500, 600, 0, 150, 3).start).toBe(0);
  });
});
