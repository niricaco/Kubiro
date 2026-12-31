import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildPdf, extractionPlan, pdfNameWith, type PdfjsLike } from '../../src/engine/pdfEdit';

const lib = pdfjs as unknown as PdfjsLike;
const file = (name: string) => new Uint8Array(fs.readFileSync(`tests/fixtures/${name}`));
const spec = file('spec.pdf'); // two A4 pages: "part one", "part two"
const plan = file('plan.pdf'); // one 300 x 250 page with a layer

const read = async (data: Uint8Array) => {
  const task = pdfjs.getDocument({ data: data.slice(), verbosity: 0 });
  const doc = await task.promise;
  const out: { text: string; rotate: number; width: number }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const text = (await p.getTextContent()).items.map((t) => ('str' in t ? t.str : '')).join(' ');
    out.push({ text, rotate: p.rotate, width: p.view[2] });
  }
  await task.destroy();
  return out;
};

describe('buildPdf', () => {
  it('merges two files and keeps every page', async () => {
    const out = await read(
      await buildPdf(lib, [spec, plan], [
        { source: 0, page: 1, turn: 0 },
        { source: 0, page: 2, turn: 0 },
        { source: 1, page: 1, turn: 0 },
      ]),
    );
    expect(out.map((p) => p.width)).toEqual([595, 595, 300]);
    expect(out[0].text).toContain('part one');
    expect(out[0].text).toContain('Clause 24');
    expect(out[1].text).toContain('part two');
    expect(out[2].text).toContain('ROOM 101');
  });

  it('puts pages of different files in any order and leaves out the others', async () => {
    const out = await read(
      await buildPdf(lib, [spec, plan], [
        { source: 1, page: 1, turn: 0 },
        { source: 0, page: 2, turn: 0 },
      ]),
    );
    expect(out).toHaveLength(2);
    expect(out[0].text).toContain('ROOM 101');
    expect(out[1].text).toContain('part two');
  });

  it('turns pages, also ones that are turned already', async () => {
    const once = await buildPdf(lib, [spec, plan], [
      { source: 0, page: 2, turn: 90 },
      { source: 1, page: 1, turn: 270 },
      { source: 0, page: 1, turn: 0 },
    ]);
    expect((await read(once)).map((p) => p.rotate)).toEqual([90, 270, 0]);
    const twice = await buildPdf(lib, [once], [
      { source: 0, page: 1, turn: 90 },
      { source: 0, page: 2, turn: 90 },
      { source: 0, page: 3, turn: 0 },
    ]);
    const out = await read(twice);
    expect(out.map((p) => p.rotate)).toEqual([180, 0, 0]);
    expect(out[0].text).toContain('part two');
  });

  it('fails when one of the files is not a readable PDF, instead of leaving its pages out', async () => {
    const broken = new TextEncoder().encode('this is not a PDF');
    await expect(
      buildPdf(lib, [spec, broken], [
        { source: 0, page: 1, turn: 0 },
        { source: 1, page: 1, turn: 0 },
      ]),
    ).rejects.toThrow();
  });

  it('refuses an empty page list', async () => {
    await expect(buildPdf(lib, [spec], [])).rejects.toThrow();
  });
});

it('extractionPlan lists the pages of a source in ascending order with their new places', () => {
  expect(
    extractionPlan([
      { source: 0, page: 3, turn: 0 },
      { source: 1, page: 1, turn: 0 },
      { source: 0, page: 1, turn: 0 },
    ]),
  ).toEqual([
    { source: 0, includePages: [0, 2], pageIndices: [2, 0] },
    { source: 1, includePages: [0], pageIndices: [1] },
  ]);
});

it('pdfNameWith keeps the extension at the end', () => {
  expect(pdfNameWith('Offer.PDF', 'merged')).toBe('Offer-merged.pdf');
});
