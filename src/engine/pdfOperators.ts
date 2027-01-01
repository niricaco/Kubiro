import type { PDFPageProxy } from 'pdfjs-dist';
import { PdfNestingError } from './pdfDepth';

/** What a page draws, as PDF.js reads it: one function number and its arguments per step. */
export type PageOperators = Awaited<ReturnType<PDFPageProxy['getOperatorList']>>;

/**
 * Reads the operator list of a page so that painting the page afterwards does not read it again. PDF.js keeps separate
 * lists for getOperatorList() and render(), and reading a dense plan is a large part of its opening time. So this starts
 * a render that paints nothing: its filter is handed the very list a later render() of the page uses.
 * PDF.js forgets the list on page.cleanup().
 */
export async function readOperators(page: PDFPageProxy): Promise<PageOperators> {
  // rendering waits for animation frames, which a hidden tab does not get
  if (typeof document === 'undefined' || document.hidden) return page.getOperatorList();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  let list: PageOperators | undefined;
  const task = page.render({
    canvas,
    viewport: page.getViewport({ scale: 1 }),
    operationsFilter: (_i, l) => {
      list = l;
      return false;
    },
  });
  let whole = false;
  let onHide = () => {};
  const hidden = new Promise<void>((resolve) => {
    onHide = () => document.hidden && resolve();
    document.addEventListener('visibilitychange', onHide);
  });
  try {
    await Promise.race([task.promise.then(() => (whole = true)), hidden]);
  } catch (e) {
    if (e instanceof PdfNestingError) throw e;
    return page.getOperatorList(); // says itself what is wrong with the page
  } finally {
    document.removeEventListener('visibilitychange', onHide);
  }
  // an empty page never calls the filter; a tab hidden half-way leaves the list unfinished
  return whole && list ? list : page.getOperatorList();
}
