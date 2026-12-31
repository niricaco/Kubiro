import { describe, expect, it } from 'vitest';
import { kindOfPdf, type PdfPageStats } from '../../src/engine/pdfParser';

const page = (p: Partial<PdfPageStats>): PdfPageStats => ({ paths: 0, texts: 0, images: 0, width: 595, height: 842, ...p });

describe('kindOfPdf', () => {
  it('a report with some lines and tables is a document', () => {
    expect(kindOfPdf([page({ texts: 120, paths: 90 })])).toBe('document');
  });
  it('a short letter is a document', () => {
    expect(kindOfPdf([page({ texts: 8, paths: 2, images: 1 })])).toBe('document');
  });
  it('a scanned A4 paper is a document', () => {
    expect(kindOfPdf([page({ images: 1 }), page({ images: 1 })])).toBe('document');
  });
  it('a plan stays a drawing, also on A4', () => {
    expect(kindOfPdf([page({ texts: 200, paths: 5000, width: 2384, height: 1684 })])).toBe('drawing');
    expect(kindOfPdf([page({ texts: 20, paths: 400 })])).toBe('drawing');
    expect(kindOfPdf([page({ texts: 6, paths: 3, width: 842, height: 595 })])).toBe('drawing');
  });
  it('a scanned plan on a big or lying sheet stays a drawing', () => {
    expect(kindOfPdf([page({ images: 1, width: 2384, height: 1684 })])).toBe('drawing');
    expect(kindOfPdf([page({ images: 1, width: 842, height: 595 })])).toBe('drawing');
  });
  it('an empty page is not a document', () => {
    expect(kindOfPdf([page({})])).toBe('drawing');
    expect(kindOfPdf([])).toBe('drawing');
  });
});
