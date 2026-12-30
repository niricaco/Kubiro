import { beforeAll, describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { extractPdfPage } from '../../src/engine/pdfExtract';

describe('extractPdfPage', () => {
  // loading the PDF library is not what is tested, and takes seconds when all test files start at once
  let pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs');
  beforeAll(async () => {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  }, 60_000);

  it('reads paths, layers (OCG) and text from a vector PDF', async () => {
    const data = new Uint8Array(fs.readFileSync('tests/fixtures/plan.pdf'));
    const doc = await pdfjs.getDocument({ data, useSystemFonts: false, verbosity: 0 }).promise;
    const page = await doc.getPage(1);
    const ocg = await doc.getOptionalContentConfig();
    const { done } = await extractPdfPage(page as never, pdfjs.OPS as never, ocg as never, (id) => ocg.isVisible?.({ type: 'OCG', id }) ?? true);
    const names = done.layers.map((l) => l.name).sort();
    expect(names).toEqual(['PDF', 'Text', 'Walls']);
    const walls = done.layers.find((l) => l.name === 'Walls')!;
    // two segments of the polyline; the fixture's wide walls are drawn as 3 parallel lines each
    expect(walls.positions.length / 6).toBe(6);
    expect(new Set(Array.from(walls.ent)).size).toBe(1); // still one drawing object
    const label = done.layers.find((l) => l.name === 'Text')!.texts[0];
    expect(label.s).toBe('ROOM 101');
    // font size 18 pt = one em = about 12.96 cap height; the string is fitted to its true length in the file (91 pt)
    expect(Math.hypot(label.x[0], label.x[2])).toBeCloseTo(18 * 0.72, 3);
    expect(label.w).toBeCloseTo(91.026, 2);
    expect(done.entities.filter((e) => e.t === 'PATH').length).toBe(2);
  });
});

describe('extractPdfPage with a synthetic operator list', () => {
  const OPS = {
    setLineWidth: 1, save: 2, restore: 3, transform: 4, constructPath: 5, stroke: 6, closeStroke: 7, fill: 8, eoFill: 9, fillStroke: 10,
    eoFillStroke: 11, closeFillStroke: 12, closeEOFillStroke: 13, setStrokeRGBColor: 14, setFillRGBColor: 15, beginMarkedContent: 16,
    beginMarkedContentProps: 17, endMarkedContent: 18, paintFormXObjectBegin: 19, paintFormXObjectEnd: 20, paintImageXObject: 21,
    paintInlineImageXObject: 22, paintImageMaskXObject: 23, setGState: 24,
  };
  const line = (x0: number, y0: number, x1: number, y1: number) => [OPS.constructPath, [OPS.stroke, [Float32Array.from([0, x0, y0, 1, x1, y1])]]] as const;
  const run = (ops: (readonly [number, unknown])[]) =>
    extractPdfPage(
      { getOperatorList: async () => ({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => (o[0] === OPS.constructPath ? (o[1] as unknown[]) : (o[1] as unknown[]))) }), getTextContent: async () => ({ items: [] }) } as never,
      OPS as never,
      null,
      () => true,
    );

  it('draws a thick stroke as parallel lines and a hairline as one line', async () => {
    const thin = await run([[OPS.setLineWidth, [0.2]], line(0, 0, 100, 0)]);
    expect(thin.done.layers[0].positions.length / 6).toBe(1);
    const thick = await run([[OPS.setLineWidth, [3]], line(0, 0, 100, 0)]);
    expect(thick.done.layers[0].positions.length / 6).toBeGreaterThanOrEqual(3);
    expect(thick.done.entityCount).toBe(1); // still one drawing object
  });

  it('restores the line width with the graphics state (Q) and reads it from an ExtGState', async () => {
    // q 2 w (line) Q (line): only the first line is wide (3 parallel lines), the second is a hairline again
    const r = await run([[OPS.save, null], [OPS.setLineWidth, [2]], line(0, 0, 100, 0), [OPS.restore, null], line(0, 10, 100, 10)]);
    expect(r.done.layers[0].positions.length / 6).toBe(4);
    const gs = await run([[OPS.setGState, [[['LW', 2]]]], line(0, 0, 100, 0)]);
    expect(gs.done.layers[0].positions.length / 6).toBe(3);
  });

  it('keeps a page of more than 600 000 paths whole (outlined text)', async () => {
    const ops: (readonly [number, unknown])[] = [];
    for (let i = 0; i < 620_000; i++) ops.push(line(i % 1000, Math.floor(i / 1000), (i % 1000) + 1, Math.floor(i / 1000)));
    const r = await run(ops);
    expect(r.done.truncated).toBe(false);
    expect(r.done.entityCount).toBe(620_000);
  }, 60_000);
});
