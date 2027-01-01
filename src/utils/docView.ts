/** How a PDF document is shown. */
export interface DocView {
  /** To the width of the window, or so that the whole page is in sight. */
  fit: 'width' | 'page';
  /** Two pages side by side. */
  two: boolean;
  /** One page (or pair) at a time, turned by the wheel; otherwise the pages follow each other. */
  paged: boolean;
}

/** Width and height in CSS pixels; a page at 100%. */
export interface Size {
  width: number;
  height: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const KEY = 'kubiro_doc_view_v1';
/** Longest side of an office page at 100% (A4, Letter or Legal: 1010 points, as in the importer). */
const OFFICE_SIDE = (1010 * 4) / 3;
/** Room PDF.js leaves beside the pages. */
const SIDE_ROOM = 40;

/** The view the user has chosen for every document, or null: it follows the page and the window. */
export function readDocView(storage: Store | undefined = globalThis.localStorage): DocView | null {
  try {
    const v = JSON.parse(storage?.getItem(KEY) ?? 'null') as Partial<DocView> | null;
    return v && (v.fit === 'width' || v.fit === 'page') ? { fit: v.fit, two: v.two === true, paged: v.paged === true } : null;
  } catch {
    return null;
  }
}

export function writeDocView(view: DocView | null, storage: Store | undefined = globalThis.localStorage): void {
  try {
    if (view) storage?.setItem(KEY, JSON.stringify(view));
    else storage?.removeItem(KEY);
  } catch {
    // no storage: the choice lasts until the page is closed
  }
}

/**
 * How a document opens. A large sheet (a drawing) is always shown whole, one at a time. Other documents open as the user
 * has chosen; without a choice, as whole pages where these are at least life-size, two of them if they fit side by side,
 * and to the width of a smaller window.
 */
export function startView(page: Size, area: Size, pages: number, chosen: DocView | null): DocView {
  if (Math.max(page.width, page.height) > OFFICE_SIDE) return { fit: 'page', two: false, paged: true };
  if (chosen) return chosen;
  const scale = area.height / page.height;
  if (!(scale >= 1) || page.width * scale > area.width - SIDE_ROOM) return { fit: 'width', two: false, paged: false };
  return { fit: 'page', two: pages > 1 && 2 * page.width * scale <= area.width - SIDE_ROOM, paged: true };
}

/** The page a step forward or back leads to (a pair at a time with two pages), or null at the end. */
export function pageAfter(page: number, pages: number, step: 1 | -1, two: boolean): number | null {
  const next = two ? page - ((page - 1) % 2) + 2 * step : page + step;
  return next >= 1 && next <= pages ? next : null;
}

/**
 * Turns pages with the wheel. A wheel notch always has the same size and turns one page each; a touchpad sends many
 * events of changing size, also after the fingers have left it, and one swipe must not run through the document.
 */
export function wheelTurner(): (delta: number, now: number) => 1 | -1 | 0 {
  let sum = 0;
  let size = 0;
  let way = 0;
  let seen = -Infinity;
  let turned = -Infinity;
  return (delta, now) => {
    const abs = Math.abs(delta);
    if (abs === 0) return 0;
    const fresh = now - seen > 150;
    const fading = !fresh && abs < size;
    const notch = abs >= 50 && (fresh || abs === size);
    if (fresh) sum = 0;
    if (way * delta < 0) {
      sum = 0; // the other way: nothing to wait for
      turned = -Infinity;
    }
    way = Math.sign(delta);
    seen = now;
    size = abs;
    if (fading || now - turned < (notch ? 60 : 400)) {
      sum = 0;
      return 0;
    }
    sum += delta;
    if (Math.abs(sum) < 50) return 0;
    sum = 0;
    turned = now;
    return delta > 0 ? 1 : -1;
  };
}
