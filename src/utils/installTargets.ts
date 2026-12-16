/** Platform detection and release asset matching for the Install dialog. Pure functions, unit-tested. */

export type InstallOS = 'windows' | 'mac' | 'linux' | 'ios' | 'android' | 'other';
export type InstallBrowser = 'chrome' | 'edge' | 'firefox' | 'safari' | 'samsung' | 'other';

export interface DeviceInfo {
  os: InstallOS;
  browser: InstallBrowser;
}

export function detectDevice(userAgent: string, maxTouchPoints = 0): DeviceInfo {
  const ua = userAgent.toLowerCase();
  let os: InstallOS = 'other';
  if (/iphone|ipad|ipod/.test(ua)) os = 'ios';
  // iPadOS Safari reports itself as a Mac; a Mac has no touch screen.
  else if (/macintosh|mac os x/.test(ua) && maxTouchPoints > 1) os = 'ios';
  else if (/android/.test(ua)) os = 'android';
  else if (/windows/.test(ua)) os = 'windows';
  else if (/macintosh|mac os x/.test(ua)) os = 'mac';
  else if (/linux|x11|cros/.test(ua)) os = 'linux';

  let browser: InstallBrowser = 'other';
  if (/samsungbrowser/.test(ua)) browser = 'samsung';
  else if (/edg(e|a|ios)?\//.test(ua)) browser = 'edge';
  else if (/firefox|fxios/.test(ua)) browser = 'firefox';
  else if (/chrome|crios|chromium/.test(ua)) browser = 'chrome';
  else if (/safari/.test(ua)) browser = 'safari';
  return { os, browser };
}

export type AssetKind = 'win-setup' | 'win-portable' | 'mac-arm64' | 'mac-x64' | 'linux-appimage' | 'linux-deb';

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface DesktopDownload {
  kind: AssetKind;
  name: string;
  url: string;
  size: number;
}

/** Recognises the installers that the desktop build workflow publishes; ignores update metadata and block maps. */
export function classifyAsset(name: string): AssetKind | null {
  const n = name.toLowerCase();
  if (n.endsWith('.blockmap') || n.endsWith('.yml')) return null;
  if (n.endsWith('.exe')) return n.includes('portable') ? 'win-portable' : 'win-setup';
  if (n.endsWith('.dmg')) return /arm64|aarch64/.test(n) ? 'mac-arm64' : 'mac-x64';
  if (n.endsWith('.appimage')) return 'linux-appimage';
  if (n.endsWith('.deb')) return 'linux-deb';
  return null;
}

const ORDER: AssetKind[] = ['win-setup', 'win-portable', 'mac-arm64', 'mac-x64', 'linux-appimage', 'linux-deb'];

export function desktopDownloads(assets: ReleaseAsset[]): DesktopDownload[] {
  const out = new Map<AssetKind, DesktopDownload>();
  for (const a of assets) {
    const kind = classifyAsset(a.name);
    if (kind && !out.has(kind)) out.set(kind, { kind, name: a.name, url: a.browser_download_url, size: a.size });
  }
  return ORDER.filter((k) => out.has(k)).map((k) => out.get(k)!);
}

/** Which downloads fit this computer, best first. Phones and tablets get none (they install the web app). */
export function recommendedKinds(os: InstallOS, appleSilicon: boolean | null): AssetKind[] {
  switch (os) {
    case 'windows':
      return ['win-setup', 'win-portable'];
    case 'mac':
      if (appleSilicon === true) return ['mac-arm64'];
      if (appleSilicon === false) return ['mac-x64'];
      return ['mac-arm64', 'mac-x64'];
    case 'linux':
      return ['linux-appimage', 'linux-deb'];
    default:
      return [];
  }
}

/**
 * Best guess whether a Mac has Apple Silicon, from the WebGL renderer name
 * (Chrome/Edge report e.g. "ANGLE Metal Renderer: Apple M2"). null when the browser does not say.
 */
export function guessAppleSilicon(renderer: string | null | undefined): boolean | null {
  if (!renderer) return null;
  if (/apple m\d/i.test(renderer)) return true;
  if (/intel|amd|radeon|nvidia/i.test(renderer)) return false;
  return null;
}
