import { embedded } from './embed/mode';
/**
 * Optional build-time settings. Nothing here is required; every value is off when unset.
 *
 * VITE_SUPPORT_URL  An https:// link (GitHub Sponsors, Ko-fi, ...). A "Support Kubiro" link
 *                   appears in Help > About. Unset = the default Ko-fi page below.
 */
export const DEFAULT_SUPPORT_URL = 'https://ko-fi.com/niricaco';

/** GitHub Sponsors page: always shown in Help > About, next to the support link. */
export const GITHUB_SPONSORS_URL = 'https://github.com/sponsors/niricaco';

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

/**
 * VITE_GOOGLE_API_KEY  Browser key for the Google Drive API (restricted to the Drive API and to this site's
 *                      HTTP referrer). Needed only to open publicly shared Drive files via ?open=<link>.
 */
export function parseApiKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return /^[A-Za-z0-9_-]{20,80}$/.test(v) ? v : null;
}

export const googleApiKey: string | null = parseApiKey(import.meta.env.VITE_GOOGLE_API_KEY);

export const supportUrl: string | null =
  parseSupportUrl(import.meta.env.VITE_SUPPORT_URL) ?? DEFAULT_SUPPORT_URL;

/**
 * VITE_GOOGLE_CLIENT_ID  OAuth client ID (Web application) of a Google Cloud project. Turns on the optional
 *                        "Back up to Google Drive" feature (drive.file scope: Kubiro sees only the files it creates).
 *                        Unset = the feature is hidden.
 */
export function parseClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return /^[0-9]+-[A-Za-z0-9_]+\.apps\.googleusercontent\.com$/.test(v) ? v : null;
}

// (a Kubiro shown inside another site has no sign-in and no Drive: it must not act in the visitor's name)
export const googleClientId: string | null = embedded ? null : parseClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID);
