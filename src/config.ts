/**
 * Optional build-time settings. Nothing here is required; every value is off when unset.
 *
 * VITE_SUPPORT_URL  An https:// link (GitHub Sponsors, Ko-fi, ...). A "Support Kubiro" link
 *                   appears in Help > About. Unset = the default Ko-fi page below.
 */
export const DEFAULT_SUPPORT_URL = 'https://ko-fi.com/niricaco';

export function parseSupportUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export const supportUrl: string | null =
  parseSupportUrl(import.meta.env.VITE_SUPPORT_URL) ?? DEFAULT_SUPPORT_URL;
