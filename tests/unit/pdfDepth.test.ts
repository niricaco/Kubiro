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

  it('leaves out nothing of 200 boxes, each with its own state, after 1,200 states never brought back', () => {
    const page = [...Array(1200).fill(S), ...Array(200).fill([S, LINE, LINE, R]).flat()];
    expect(kept(page)).toEqual(page);
  });

  it('leaves out states beyond the limit that are never brought back', () => {
    const out = kept([...Array(KEPT_LEVELS + 5).fill(S), LINE, LINE]);
    expect(out).toEqual([...Array(KEPT_LEVELS).fill(S), LINE, LINE]);
  });

  it('refuses a page that asks for a state left out, rather than draw it wrong', () => {
    expect(() => kept([...Array(KEPT_LEVELS + 1).fill(S), LINE, R, LINE])).toThrow(PdfNestingError);
    expect(() => kept([...Array(KEPT_LEVELS + 1).fill(S), LINE, R, S, LINE])).toThrow(PdfNestingError);
    const atLimit = [...Array(KEPT_LEVELS).fill(S), LINE, ...Array(KEPT_LEVELS).fill(R), LINE];
    expect(kept(atLimit)).toEqual(atLimit);
  });

  it('draws a page whose open states are all brought back at its end, and what comes after them', () => {
    const deep = KEPT_LEVELS + 5;
    const out = kept([...Array(deep).fill(S), LINE, ...Array(deep).fill(R), S, LINE, R]);
    expect(out).toEqual([...Array(KEPT_LEVELS).fill(S), LINE, ...Array(KEPT_LEVELS).fill(R), S, LINE, R]);
  });

  it('follows a list that grows while it is painted', () => {
    const filter = nestingFilter(ops);
    const fnArray = Array(KEPT_LEVELS).fill(S);
    expect(filter(KEPT_LEVELS - 1, { fnArray })).toBe(true);
    fnArray.push(S, LINE);
    expect([0, 1].map((n) => filter(KEPT_LEVELS + n, { fnArray }))).toEqual([false, true]);
  });

  it('stops at a page nested without end', () => {
    expect(() => kept(Array(MAX_LEVELS + 1).fill(S))).toThrow(PdfNestingError);
    expect(kept(Array(MAX_LEVELS).fill(S))).toHaveLength(KEPT_LEVELS);
  });
});
