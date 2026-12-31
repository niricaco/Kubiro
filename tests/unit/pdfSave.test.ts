import { describe, expect, it } from 'vitest';
import { savePdfEdits, takeEdits } from '../../src/engine/pdfSave';

const pdfWith = (map: Map<string, never> | null, hash: string) => {
  let finish = (_: Uint8Array) => {};
  class Storage {
    size = map?.size ?? 0;
    get serializable() {
      return { map, hash };
    }
  }
  return {
    pdf: { annotationStorage: new Storage(), saveDocument: () => new Promise<Uint8Array>((r) => (finish = r)) },
    finish: () => finish(new Uint8Array([1])),
  };
};

describe('saving PDF edits', () => {
  it('sees edits made while the file is still being written', async () => {
    const { pdf, finish } = pdfWith(new Map([['pdfjs_internal_editor_0', {} as never]]), 'now');
    const run = savePdfEdits(pdf, { map: new Map(), hash: 'before' });
    expect(takeEdits(pdf, false).hash).toBe('now');
    finish();
    expect(await run).toEqual(new Uint8Array([1]));
  });
  it('does not take values stored while a form was drawn for edits', () => {
    const { pdf } = pdfWith(new Map([['12R', {} as never]]), 'x');
    expect(takeEdits(pdf, false).hash).toBe('');
    expect(takeEdits(pdf, true).hash).toBe('x');
  });
});
