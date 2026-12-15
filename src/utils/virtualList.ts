/** Rows of a fixed-height list that must be in the DOM for the current scroll position. */
export function visibleRange(
  scrollTop: number,
  viewHeight: number,
  listOffset: number,
  rowHeight: number,
  total: number,
  overscan = 4,
): { start: number; end: number } {
  const first = Math.floor((scrollTop - listOffset) / rowHeight) - overscan;
  const last = Math.ceil((scrollTop + viewHeight - listOffset) / rowHeight) + overscan;
  const start = Math.max(0, Math.min(total, first));
  const end = Math.max(start, Math.min(total, last));
  return { start, end };
}
