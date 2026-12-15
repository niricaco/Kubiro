import { describe, expect, it } from 'vitest';
import { canShareFiles } from '../../src/utils/exportFile';
import { hasPending, markChanged, markExported, readFlags } from '../../src/utils/markupHistory';

const file = new File(['x'], 'a.pdf', { type: 'application/pdf' });
const nav = (ok: boolean) => ({ canShare: () => ok, share: async () => undefined }) as unknown as Navigator;

describe('share sheet or download', () => {
  it('uses the share sheet on a touch device that can share files', () => {
    expect(canShareFiles(file, nav(true), true)).toBe(true);
  });
  it('downloads on a desktop (fine pointer) even if sharing exists', () => {
    expect(canShareFiles(file, nav(true), false)).toBe(false);
  });
  it('downloads when the browser cannot share this file', () => {
    expect(canShareFiles(file, nav(false), true)).toBe(false);
    expect(canShareFiles(file, {} as Navigator, true)).toBe(false);
  });
});

describe('"not exported yet" flag', () => {
  const mem = () => {
    const m: Record<string, string> = {};
    return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => void (m[k] = v) };
  };
  it('is pending after a change and clears on export', () => {
    expect(hasPending({ changed: 0, exported: 0 })).toBe(false);
    expect(hasPending({ changed: 5, exported: 3 })).toBe(true);
    expect(hasPending({ changed: 5, exported: 5 })).toBe(false);
    expect(readFlags(mem())).toEqual({ changed: 0, exported: 0 });
  });
  it('writes the flags', () => {
    // markChanged / markExported use localStorage; here only that they do not throw without it
    expect(() => markChanged(1)).not.toThrow();
    expect(() => markExported(2)).not.toThrow();
  });
});
