import { describe, expect, it } from 'vitest';
import { KEPT_LEVELS, MAX_LEVELS, PdfNestingError, nestingFilter } from '../../src/engine/pdfDepth';

const ops = { save: 10, restore: 11 };
const S = 10, R = 11, LINE = 91;
const kept = (fnArray: number[]) => {
  const filter = nestingFilter(ops);
  return fnArray.filter((_, i) => filter(i, { fnArray }));
};

describe('deeply nested PDF pages', () => {
  it('leaves an ordinary page as it is, also with a restore too many', () => {
    const page = [S, LINE, S, LINE, R, R, R, LINE, S, LINE, R];
    expect(kept(page)).toEqual(page);
  });

  it('leaves out only the states beyond the limit, each with its own restore', () => {
    const deep = KEPT_LEVELS + 5;
    const out = kept([...Array(deep).fill(S), LINE, R, R, LINE, S, LINE, ...Array(deep - 1).fill(R), LINE]);
    expect(out.filter((f) => f === S)).toHaveLength(KEPT_LEVELS);
    expect(out.filter((f) => f === R)).toHaveLength(KEPT_LEVELS);
    expect(out.filter((f) => f === LINE)).toHaveLength(4);
  });

  it('follows a list that grows while it is painted', () => {
    const filter = nestingFilter(ops);
    const fnArray = Array(KEPT_LEVELS).fill(S);
    expect(filter(KEPT_LEVELS - 1, { fnArray })).toBe(true);
    fnArray.push(S, R, R);
    expect([0, 1, 2].map((i) => filter(KEPT_LEVELS + i, { fnArray }))).toEqual([false, false, true]);
  });

  it('stops at a page nested without end', () => {
    expect(() => kept(Array(MAX_LEVELS + 1).fill(S))).toThrow(PdfNestingError);
    expect(kept(Array(MAX_LEVELS).fill(S))).toHaveLength(KEPT_LEVELS);
  });
});
