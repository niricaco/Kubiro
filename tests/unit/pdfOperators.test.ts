import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PDFPageProxy } from 'pdfjs-dist';
import { PdfNestingError } from '../../src/engine/pdfDepth';
import { readOperators } from '../../src/engine/pdfOperators';

class Tab extends EventTarget {
  constructor(public hidden: boolean) {
    super();
  }
  createElement = () => ({});
  turn(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}
const tab = (hidden: boolean) => {
  const t = new Tab(hidden);
  vi.stubGlobal('document', t);
  return t;
};
type Filter = (i: number, list: unknown) => boolean;
const forever = new Promise<never>(() => {});
const page = (plain: () => Promise<unknown>, render: (filter: Filter) => Promise<unknown>) => {
  const p = {
    getViewport: () => ({}),
    getOperatorList: vi.fn(plain),
    render: vi.fn((o: { operationsFilter: Filter }) => ({ promise: render(o.operationsFilter) })),
  };
  return { ...p, read: () => readOperators(p as unknown as PDFPageProxy) };
};
const painted = async (filter: Filter) => void filter(0, 'painted list');

afterEach(() => vi.unstubAllGlobals());

describe('reading the steps of a PDF page', () => {
  it('takes the list of the painting in a shown tab, and reads the page once', async () => {
    tab(false);
    const p = page(async () => 'plain list', painted);
    expect(await p.read()).toBe('painted list');
    expect(p.getOperatorList).not.toHaveBeenCalled();
  });

  it('does not wait for a painting in a hidden tab', async () => {
    tab(true);
    const p = page(async () => 'plain list', () => forever);
    expect(await p.read()).toBe('plain list');
    expect(p.render).not.toHaveBeenCalled();
  });

  it('goes on without the painting when the tab is hidden half-way', async () => {
    const t = tab(false);
    const p = page(async () => 'plain list', () => forever);
    const list = p.read();
    await Promise.resolve();
    t.turn(true);
    expect(await list).toBe('plain list');
  });

  it('refuses a page without end as soon as the tab is shown', async () => {
    const t = tab(true);
    const p = page(() => forever, () => Promise.reject(new PdfNestingError()));
    const list = p.read();
    t.turn(false);
    await expect(list).rejects.toThrow(PdfNestingError);
  });
});
