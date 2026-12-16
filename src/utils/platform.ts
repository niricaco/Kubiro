/** iPhone, iPad or iPod (iPadOS Safari reports itself as a Mac, but with a touch screen). */
export function isIosLike(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  if (!nav) return false;
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
}

/**
 * Value for a file input's `accept`. iOS greys out every file whose type it does not know (.ifc, .dwg, .bcfzip, ...),
 * so there the filter is left off and the extension is checked after the pick instead.
 */
export function fileAccept(list: string, nav?: Parameters<typeof isIosLike>[0]): string | undefined {
  return isIosLike(nav ?? (typeof navigator === 'undefined' ? undefined : navigator)) ? undefined : list;
}
