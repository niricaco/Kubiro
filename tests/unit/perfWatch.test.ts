import { describe, expect, it } from 'vitest';
import { classifyScripts, likelyCause, shouldNotify, type Stall } from '../../src/utils/perfWatch';

const stall = (at: number, durationMs: number, source: Stall['source'] = 'unknown'): Stall => ({ at, durationMs, source });

describe('perf watch', () => {
  it('recognises scripts of browser extensions and of the app itself', () => {
    expect(classifyScripts(['chrome-extension://abcdef/autofill.bundle.js'], 'https://x.io').source).toBe('extension');
    expect(classifyScripts(['chrome-extension://abcdef/autofill.bundle.js'], 'https://x.io').script).toBe('chrome-extension://abcdef');
    expect(classifyScripts(['https://x.io/assets/index.js'], 'https://x.io').source).toBe('own');
    expect(classifyScripts([], 'https://x.io').source).toBe('unknown');
  });
  it('raises the notice only for several long stalls in a short window, and not again soon', () => {
    const list = [stall(1000, 3000), stall(5000, 3100), stall(9000, 3200)];
    expect(shouldNotify(list, 10_000, -Infinity)).toBe(true);
    expect(shouldNotify(list.slice(0, 2), 10_000, -Infinity)).toBe(false);
    // stalls up to the quiet time (a model was loading) do not count
    expect(shouldNotify(list, 10_000, -Infinity, 9_999)).toBe(false);
    expect(shouldNotify([stall(1000, 600), stall(2000, 700), stall(3000, 800)], 10_000, -Infinity)).toBe(false);
    expect(shouldNotify(list, 10_000, 5000)).toBe(false);
    expect(shouldNotify(list, 200_000, -Infinity)).toBe(false);
  });
  it('names the likely cause', () => {
    expect(likelyCause([stall(1, 3000, 'extension'), stall(2, 3000, 'extension')])).toBe('extension');
    expect(likelyCause([stall(1, 3000, 'own'), stall(2, 3000, 'own')])).toBe('own');
    expect(likelyCause([stall(1, 3000)])).toBe('unknown');
  });
});
