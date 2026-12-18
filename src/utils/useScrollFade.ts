import { useEffect, useState, type CSSProperties } from 'react';

/**
 * For a sideways-scrolling strip: fades the edge(s) where more content is hidden, so a half-visible button reads as
 * "scroll here" and not as a cut-off. Attach `ref` and spread `style` on the scrolling element.
 */
export function useScrollFade<T extends HTMLElement>() {
  // a state-backed callback ref: observers are set up once per element (and again if the element is re-mounted)
  const [el, ref] = useState<T | null>(null);
  const [edge, setEdge] = useState({ l: false, r: false });
  useEffect(() => {
    if (!el) return;
    const update = () => {
      // by the first and last child's position: scrollWidth can claim more than can really be scrolled to
      const box = el.getBoundingClientRect();
      const first = el.firstElementChild?.getBoundingClientRect();
      const last = el.lastElementChild?.getBoundingClientRect();
      const l = !!first && first.left < box.left - 2;
      const r = !!last && last.right > box.right + 2;
      setEdge((e) => (e.l === l && e.r === r ? e : { l, r }));
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    for (const c of Array.from(el.children)) ro?.observe(c);
    window.addEventListener('resize', update);
    // buttons that appear later (e.g. the install button) change what is hidden
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(update) : null;
    mo?.observe(el, { childList: true, subtree: true });
    return () => {
      mo?.disconnect();
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      ro?.disconnect();
    };
  }, [el]);
  const L = edge.l ? 'transparent 0, #000 28px' : '#000 0';
  const R = edge.r ? '#000 calc(100% - 28px), transparent 100%' : '#000 100%';
  const style: CSSProperties | undefined =
    edge.l || edge.r ? { maskImage: `linear-gradient(to right, ${L}, ${R})`, WebkitMaskImage: `linear-gradient(to right, ${L}, ${R})` } : undefined;
  return { ref, style, scrollable: edge.l || edge.r };
}
