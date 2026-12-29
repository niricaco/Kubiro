import { isOwnSiteLink, parseCloudLink } from '../utils/cloudLink';

/**
 * Which addresses may a page that shows Kubiro have it open? Kubiro downloads as itself, from the visitor's network, and
 * the page can read the opened model back. So a page gets only what it could read anyway: files of its own origin, public
 * share links (Drive, Dropbox, OneDrive) and the files Kubiro's own site serves. For anything else the page fetches the
 * file itself and hands over the bytes (kubiro.openFile).
 */
export interface EmbedOpenContext {
  /** The origin of the page that shows Kubiro; null while it is not known (then its own files are refused too). */
  parentOrigin: string | null;
  /** Where Kubiro itself is served from. */
  ownOrigin: string;
  basePath: string;
}

export const isOrigin = (s: unknown): s is string => {
  if (typeof s !== 'string') return false;
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === s;
  } catch {
    return false;
  }
};

export function embedMayOpen(link: unknown, ctx: EmbedOpenContext): link is string {
  if (typeof link !== 'string') return false;
  let u: URL;
  try {
    u = new URL(link.trim());
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  if (ctx.parentOrigin !== null && u.origin === ctx.parentOrigin) return true;
  if (isOwnSiteLink(u.href, ctx.ownOrigin, ctx.basePath)) return true;
  const provider = parseCloudLink(u.href)?.provider;
  return provider !== undefined && provider !== 'direct';
}

/**
 * The page's origin at start-up, before it has sent anything: the one named with `?parent=`. Where the browser itself
 * tells who the parent is (`location.ancestorOrigins`), a name that does not match is not believed.
 */
export function parentOriginAtLoad(search: string, ancestorOrigins?: ArrayLike<string> | null): string | null {
  const named = new URLSearchParams(search).get('parent');
  if (!isOrigin(named)) return null;
  if (ancestorOrigins && ancestorOrigins.length > 0 && ancestorOrigins[0] !== named) return null;
  return named;
}
