/** Real pages nest a handful of levels; PDF readers were once only asked to manage 28 (PDF 1.7, annex C). */
export const KEPT_LEVELS = 5000;
/** A page nested deeper than this is not read on: PDF.js needs longer for each further level. */
export const MAX_LEVELS = 30_000;

export class PdfNestingError extends Error {
  constructor() {
    super('This PDF page is nested too deeply to be drawn.');
    this.name = 'PdfNestingError';
  }
}

interface OperatorNumbers {
  fnArray: ArrayLike<number>;
}
type Filter = (index: number, list: OperatorNumbers) => boolean;

/**
 * Says for each step of a page whether to paint it. Keeping the drawing state beyond KEPT_LEVELS is left out, which
 * changes nothing as long as the page draws nothing after asking for that state back. If it does, that would come out in
 * the wrong place and colour, so the page is refused instead. (PDF.js itself brings back every state still open at the
 * end of a page, where nothing follows.) The list may still be growing while it is painted.
 */
export function nestingFilter(ops: { save: number; restore: number }): Filter {
  let level = 0;
  let next = 0;
  let lost = false; // a state left out was asked for, and no kept one has been brought back since
  const left = new Set<number>();
  return (index, list) => {
    for (; next <= index; next++) {
      const fn = list.fnArray[next];
      if (fn === ops.save) {
        if (++level > MAX_LEVELS) throw new PdfNestingError();
        if (level > KEPT_LEVELS) left.add(next);
      } else if (fn === ops.restore && level > 0) {
        lost = level-- > KEPT_LEVELS;
        if (lost) left.add(next);
      } else if (lost) throw new PdfNestingError();
    }
    return !left.has(index);
  };
}

interface Page {
  render(params: { operationsFilter?: Filter | null }): unknown;
}
const guarded = new WeakSet<object>();

/** Puts the filter on every painting of this page; the document viewer of PDF.js paints through the same function. */
function guard(page: Page, ops: { save: number; restore: number }) {
  if (guarded.has(page)) return;
  guarded.add(page);
  const render = page.render.bind(page);
  page.render = (params) => {
    const ours = nestingFilter(ops);
    const theirs = params.operationsFilter;
    return render({ ...params, operationsFilter: (i, list) => ours(i, list) && (!theirs || theirs(i, list)) });
  };
}

/** PDF.js with the filter on the pages of every document it opens. */
export function withNestingGuard<T extends typeof import('pdfjs-dist')>(pdfjs: T): T {
  const getDocument: T['getDocument'] = (src) => {
    const task = pdfjs.getDocument(src);
    // registered before the caller can wait for the same promise, so the pages are guarded by then
    task.promise.then(
      (doc) => {
        const getPage = doc.getPage.bind(doc);
        doc.getPage = async (n) => {
          const page = await getPage(n);
          guard(page as unknown as Page, pdfjs.OPS);
          return page;
        };
      },
      () => {}, // the caller hears of it
    );
    return task;
  };
  return { ...pdfjs, getDocument };
}
