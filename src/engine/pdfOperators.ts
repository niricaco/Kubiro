import type { PDFPageProxy } from 'pdfjs-dist';
import { PdfNestingError } from './pdfDepth';

/** What a page draws, as PDF.js reads it: one function number and its arguments per step. */
export type PageOperators = Awaited<ReturnType<PDFPageProxy['getOperatorList']>>;

/** Resolves once the tab is (or already was) hidden, or shown. */
function whenTab(hidden: boolean, until: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const look = () => document.hidden === hidden && resolve();
    document.addEventListener('visibilitychange', look, { signal: until });
    look();
  });
}

/**
 * Reads the operator list of a page so that painting the page afterwards does not read it again. PDF.js keeps separate
 * lists for getOperatorList() and render(), and reading a dense plan is a large part of its opening time. So this starts
 * a render that paints nothing: its filter is handed the very list a later render() of the page uses.
 * PDF.js forgets the list on page.cleanup().
 */
async function readByRender(page: PDFPageProxy): Promise<PageOperators> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  let list: PageOperators | undefined;
  try {
    await page.render({
      canvas,
      viewport: page.getViewport({ scale: 1 }),
      operationsFilter: (_i, l) => {
        list = l;
        return false;
      },
    }).promise;
  } catch (e) {
    if (e instanceof PdfNestingError) throw e;
    return page.getOperatorList(); // says itself what is wrong with the page
  }
  return list ?? page.getOperatorList(); // an empty page never calls the filter
}

/** The operator list of a page. Rendering waits for animation frames, which a hidden tab does not get: there the page is read without it. */
export async function readOperators(page: PDFPageProxy): Promise<PageOperators> {
  if (typeof document === 'undefined') return page.getOperatorList();
  const done = new AbortController();
  try {
    return await Promise.race([
      whenTab(false, done.signal).then(() => readByRender(page)),
      whenTab(true, done.signal).then(() => page.getOperatorList()),
    ]);
  } finally {
    done.abort();
  }
}
