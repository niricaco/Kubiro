import { describe, expect, it } from 'vitest';
import { pageAfter, readDocView, startView, wheelTurner, writeDocView } from '../../src/utils/docView';

const a4 = { width: 794, height: 1123 };
const a1 = { width: 3179, height: 2245 };
const store = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};

describe('how a document opens', () => {
  it('shows two whole pages on a large screen', () => {
    expect(startView(a4, { width: 3490, height: 1950 }, 5, null)).toEqual({ fit: 'page', two: true, paged: true });
  });
  it('shows one whole page when there is only one, or no room for two', () => {
    expect(startView(a4, { width: 3490, height: 1950 }, 1, null)).toEqual({ fit: 'page', two: false, paged: true });
    expect(startView(a4, { width: 1500, height: 1950 }, 5, null)).toEqual({ fit: 'page', two: false, paged: true });
  });
  it('fits the width where a whole page would be smaller than life-size', () => {
    expect(startView(a4, { width: 1900, height: 900 }, 5, null)).toEqual({ fit: 'width', two: false, paged: false });
    expect(startView(a4, { width: 420, height: 1950 }, 5, null)).toEqual({ fit: 'width', two: false, paged: false });
  });
  it('follows the choice of the user, but a large sheet always opens whole', () => {
    const chosen = { fit: 'width', two: true, paged: false } as const;
    expect(startView(a4, { width: 3490, height: 1950 }, 5, chosen)).toEqual(chosen);
    expect(startView(a1, { width: 1100, height: 650 }, 5, chosen)).toEqual({ fit: 'page', two: false, paged: true });
  });
  it('keeps the choice, and survives a damaged one', () => {
    const s = store();
    expect(readDocView(s)).toBeNull();
    writeDocView({ fit: 'page', two: true, paged: false }, s);
    expect(readDocView(s)).toEqual({ fit: 'page', two: true, paged: false });
    writeDocView(null, s);
    expect(readDocView(s)).toBeNull();
    for (const bad of ['{', '3', '{"fit":"x"}']) {
      s.setItem('kubiro_doc_view_v1', bad);
      expect(readDocView(s)).toBeNull();
    }
  });
});

describe('turning pages', () => {
  it('goes by one, or by pairs', () => {
    expect([pageAfter(1, 3, 1, false), pageAfter(3, 3, 1, false), pageAfter(1, 3, -1, false)]).toEqual([2, null, null]);
    expect([pageAfter(1, 5, 1, true), pageAfter(2, 5, 1, true), pageAfter(4, 5, 1, true), pageAfter(5, 5, 1, true)]).toEqual([3, 3, 5, null]);
    expect([pageAfter(4, 5, -1, true), pageAfter(2, 5, -1, true)]).toEqual([1, null]);
  });
  it('turns one page for each wheel notch', () => {
    const turn = wheelTurner();
    expect([0, 80, 160, 1000].map((t) => turn(100, t))).toEqual([1, 1, 1, 1]);
    expect(turn(-100, 1020)).toBe(-1); // turning back is not held up
  });
  it('a swipe on a touchpad does not run through the document', () => {
    const turn = wheelTurner();
    const swipe = [4, 12, 30, 55, 80, 96, 90, 81, 70, 58, 47, 36, 27, 19, 12, 7, 4, 2, 1];
    expect(swipe.map((d, i) => turn(d, i * 16)).filter((x) => x !== 0)).toEqual([1]);
    expect(swipe.map((d, i) => turn(d, 1000 + i * 16)).filter((x) => x !== 0)).toEqual([1]);
  });
});
