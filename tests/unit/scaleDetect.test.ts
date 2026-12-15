import { describe, expect, it } from 'vitest';
import { detectScales, type ScaleText } from '../../src/utils/scaleDetect';

const t = (str: string, x: number, y: number, h = 10): ScaleText => ({ str, x, y, h });

describe('detectScales', () => {
  it('reads the title block "SCALE / LÉPTÉK : M1:100"', () => {
    const r = detectScales([t('SCALE / LÉPTÉK : M1:100', 900, 40)], 1190, 841);
    expect(r[0].ratio).toBe(100);
    expect(r[0].labelled).toBe(true);
  });
  it('joins a label and the number written as separate items on one line', () => {
    const r = detectScales([t('MÉRETARÁNY:', 800, 50), t('1 : 50', 880, 50)], 1190, 841);
    expect(r[0].ratio).toBe(50);
  });
  it('finds the number when the label stands just above it', () => {
    const r = detectScales([t('LÉPTÉK', 900, 70), t('1:200', 900, 50)], 1190, 841);
    expect(r[0]).toMatchObject({ ratio: 200, labelled: true });
  });
  it('offers several scales best first (a detail view next to the plan)', () => {
    const r = detectScales([t('SCALE: 1:100', 900, 40), t('DETAIL A  1:10', 300, 500), t('1:20', 400, 480)], 1190, 841);
    expect(r.map((c) => c.ratio)).toEqual([100, 10, 20]);
  });
  it('ignores times, versions and odd ratios in notes', () => {
    expect(detectScales([t('Updated 11:30', 10, 10), t('rev 1:37 of the note', 10, 30), t('v1:2:3', 10, 50)], 1000, 800)).toEqual([]);
  });
  it('prefers the bottom strip (also bottom left) to the same scale in the middle of the sheet', () => {
    const r = detectScales([t('1:50', 20, 600), t('1:100', 30, 20), t('x', 1000, 800)], 1000, 800);
    expect(r[0].ratio).toBe(100);
  });
  it('counts a repeated scale', () => {
    const r = detectScales([t('1:50', 10, 10), t('1:50', 10, 400), t('1:25', 10, 500)], 1000, 800);
    expect(r[0].ratio).toBe(50);
    expect(r[0].count).toBe(2);
  });
  it('finds nothing without text', () => {
    expect(detectScales([], 100, 100)).toEqual([]);
  });
});

import { linesToItems } from '../../src/engine/scaleOcr';

describe('text read off the page picture', () => {
  it('finds a labelled scale in recognised lines, even when the label is cut', () => {
    const items = linesToItems('E/LEPTEK:M1:100\n', 1);
    expect(detectScales(items, 0, 0)[0]).toMatchObject({ ratio: 100, labelled: true });
  });
  it('keeps pieces apart so a label of one piece does not label a number of another', () => {
    const items = [...linesToItems('SCALE\n', 0), ...linesToItems('1:37\n1:500\n', 2)];
    const r = detectScales(items, 0, 0);
    expect(r.map((c) => c.ratio)).toEqual([500]);
    expect(r[0].labelled).toBe(false);
  });
});
