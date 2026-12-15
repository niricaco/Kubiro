import { describe, expect, it } from 'vitest';
import { recallPdfScale, rememberPdfScale } from '../../src/utils/pdfScaleMemory';

const fake = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('pdf scale memory', () => {
  it('recalls a scale for the same name and size only', () => {
    const s = fake();
    rememberPdfScale('plan.pdf', 1000, 100, s);
    expect(recallPdfScale('plan.pdf', 1000, s)).toBe(100);
    expect(recallPdfScale('plan.pdf', 1001, s)).toBeNull();
    expect(recallPdfScale('other.pdf', 1000, s)).toBeNull();
  });
  it('ignores bad values and broken storage', () => {
    const s = fake();
    rememberPdfScale('a.pdf', 1, 0, s);
    rememberPdfScale('a.pdf', 1, NaN, s);
    expect(recallPdfScale('a.pdf', 1, s)).toBeNull();
    s.setItem('kubiro_pdf_scales', '{not json');
    expect(recallPdfScale('a.pdf', 1, s)).toBeNull();
  });
  it('keeps only the most recent entries', () => {
    const s = fake();
    for (let i = 0; i < 320; i++) rememberPdfScale(`f${i}.pdf`, 1, 50, s, i);
    expect(recallPdfScale('f0.pdf', 1, s)).toBeNull();
    expect(recallPdfScale('f319.pdf', 1, s)).toBe(50);
  });
});
