import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { sanitize } = require('../../electron/windowState.cjs') as {
  sanitize: (s: unknown, d: { workArea: { x: number; y: number; width: number; height: number } }[]) => Record<string, unknown>;
};
const screen = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];

describe('desktop: remembered window size and position', () => {
  it('uses the default size without a saved state or with garbage', () => {
    expect(sanitize(null, screen)).toEqual({ width: 1440, height: 900 });
    expect(sanitize({ width: 'x', height: NaN, x: 'a' }, screen)).toEqual({ width: 1440, height: 900 });
    expect(sanitize({ width: 100, height: 100 }, screen)).toEqual({ width: 1440, height: 900 }); // smaller than the minimum
  });
  it('restores size, position and maximized state', () => {
    expect(sanitize({ width: 1200, height: 700, x: 100, y: 50, maximized: true }, screen)).toEqual({ width: 1200, height: 700, x: 100, y: 50, maximized: true });
  });
  it('drops a position that is off every screen (a monitor was unplugged) but keeps the size', () => {
    expect(sanitize({ width: 1200, height: 700, x: 4000, y: 50 }, screen)).toEqual({ width: 1200, height: 700 });
    expect(sanitize({ width: 1200, height: 700, x: -3000, y: 50 }, screen)).toEqual({ width: 1200, height: 700 });
    expect(sanitize({ width: 1200, height: 700, x: 100, y: 2000 }, screen)).toEqual({ width: 1200, height: 700 });
  });
  it('accepts a position on a second screen', () => {
    const two = [...screen, { workArea: { x: 1920, y: 0, width: 1920, height: 1040 } }];
    expect(sanitize({ width: 1200, height: 700, x: 2500, y: 100 }, two)).toMatchObject({ x: 2500, y: 100 });
  });
});
