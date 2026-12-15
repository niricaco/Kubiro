import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Shortens text to maxWidth by cutting the middle, so both the start and the end stay visible
 * (file names usually differ at the end). `measure` returns the rendered width of a string.
 */
export function fitMiddle(text: string, maxWidth: number, measure: (s: string) => number, ellipsis = '…'): string {
  if (maxWidth <= 0 || measure(text) <= maxWidth) return text;
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length - 1;
  let best = ellipsis;
  // binary search on how many characters are kept (the tail gets the larger half)
  while (lo <= hi) {
    const keep = (lo + hi) >> 1;
    const head = Math.ceil(keep / 2);
    const tail = keep - head;
    const candidate = chars.slice(0, head).join('') + ellipsis + chars.slice(chars.length - tail).join('');
    if (measure(candidate) <= maxWidth) {
      best = candidate;
      lo = keep + 1;
    } else {
      hi = keep - 1;
    }
  }
  return best;
}

/** Text cut in the middle to the available width; recomputed when the panel is resized. Full text in the tooltip. */
export function MiddleEllipsis({ text, className = '', title }: { text: string; className?: string; title?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ctx = document.createElement('canvas').getContext('2d');
    const update = () => {
      if (ctx) {
        const st = getComputedStyle(el);
        ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
      }
      const measure = (s: string) => (ctx ? ctx.measureText(s).width : s.length * 7);
      setShown(fitMiddle(text, el.clientWidth, measure));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);

  return (
    <span ref={ref} title={title ?? text} className={`block min-w-0 overflow-hidden whitespace-nowrap ${className}`}>
      {shown}
    </span>
  );
}
