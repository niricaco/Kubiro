/**
 * Opening a file straight from a public cloud link (Google Drive, Dropbox, OneDrive or any CORS-enabled URL).
 * Everything here is pure string handling; the download itself lives in engine/cloudFetch.ts.
 */

export type CloudProvider = 'drive' | 'drivefolder' | 'dropbox' | 'onedrive' | 'direct';

export interface CloudSource {
  provider: CloudProvider;
  /** The link as the user gave it (http/https only). */
  url: string;
  /** Google Drive file id. */
  driveId?: string;
  /** Google Drive folder id (a shared folder is opened file by file). */
  folderId?: string;
}

/** Formats the viewer can open, by file name. */
export const SUPPORTED_NAME_RE =
  /\.(ifc|gltf|glb|obj|stl|fbx|3mf|dae|ply|3ds|wrl|vrml|svg|las|laz|xyz|pts|pcd|e57|skp|pdf|stp|step|igs|iges|brep|brp|fcstd|dwg|dxf|rvt)$/i;

const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,}$/;

function asHttpUrl(input: string): URL | null {
  try {
    const u = new URL(input.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

/** The file id of any common Drive link form: /file/d/ID/view, open?id=ID, uc?id=ID&export=download, /u/0/... */
export function driveFileId(input: string): string | null {
  const u = asHttpUrl(input);
  if (!u) return null;
  if (u.hostname !== 'drive.google.com' && u.hostname !== 'docs.google.com' && u.hostname !== 'drive.usercontent.google.com') return null;
  const m = u.pathname.match(/\/(?:file|document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/);
  const id = m?.[1] ?? u.searchParams.get('id');
  return id && DRIVE_ID_RE.test(id) ? id : null;
}

/** The folder id of a Drive folder link: /drive/folders/ID, /drive/u/0/folders/ID, ...?usp=sharing. */
export function driveFolderId(input: string): string | null {
  const u = asHttpUrl(input);
  if (!u || u.hostname !== 'drive.google.com') return null;
  const m = u.pathname.match(/\/folders\/([A-Za-z0-9_-]+)/);
  return m && DRIVE_ID_RE.test(m[1]) ? m[1] : null;
}

/** Dropbox share link -> the direct-content host (the www.dropbox.com ?dl=1 redirect has no CORS headers). */
export function dropboxDirectUrl(input: string): string | null {
  const u = asHttpUrl(input);
  if (!u) return null;
  if (u.hostname === 'dl.dropboxusercontent.com') return u.toString();
  if (u.hostname !== 'www.dropbox.com' && u.hostname !== 'dropbox.com') return null;
  const d = new URL(u.toString());
  d.hostname = 'dl.dropboxusercontent.com';
  d.searchParams.delete('dl');
  d.searchParams.delete('st');
  return d.toString();
}

function b64url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
}

/** OneDrive "sharing URL" token for the shares API: u! + base64url(link). */
export function oneDriveShareToken(link: string): string {
  return 'u!' + b64url(link.trim());
}

export function isOneDriveHost(host: string): boolean {
  return host === '1drv.ms' || host === 'onedrive.live.com' || host.endsWith('.sharepoint.com') || host === 'sharepoint.com';
}

export function parseCloudLink(input: string): CloudSource | null {
  const u = asHttpUrl(input);
  if (!u) return null;
  const folderId = driveFolderId(input);
  if (folderId) return { provider: 'drivefolder', url: u.toString(), folderId };
  const driveId = driveFileId(input);
  if (driveId) return { provider: 'drive', url: u.toString(), driveId };
  if (dropboxDirectUrl(input)) return { provider: 'dropbox', url: u.toString() };
  if (isOneDriveHost(u.hostname)) return { provider: 'onedrive', url: u.toString() };
  return { provider: 'direct', url: u.toString() };
}

/** All `open` values of a query string (?open=a&open=b), each a valid http(s) URL. */
/**
 * Is this address a file that Kubiro's own site serves, in the folder Kubiro itself is in? Only then is it opened
 * without asking: an address elsewhere on the same site (an account page, a redirect) is not Kubiro's to open.
 */
export function isOwnSiteLink(link: string, pageOrigin: string, basePath: string): boolean {
  try {
    const u = new URL(link);
    if (u.origin !== pageOrigin || u.username || u.password) return false;
    const base = basePath.startsWith('/') ? basePath : `/${basePath}`;
    const dir = base.endsWith('/') ? base : `${base}/`;
    // no "..", and no encoded way to climb out of the folder
    return u.pathname.startsWith(dir) && !/(^|\/)\.\.?(\/|$)/.test(u.pathname) && !/%2e|%2f|%5c/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function readOpenParams(search: string): string[] {
  try {
    return new URLSearchParams(search)
      .getAll('open')
      .map((v) => v.trim())
      .filter((v) => asHttpUrl(v) !== null)
      .slice(0, 8);
  } catch {
    return [];
  }
}

/** The Kubiro link that opens the given cloud links; view state (#v=...) can be appended by the caller. */
export function buildOpenLink(base: string, cloudUrls: string[], lang?: 'en' | 'hu'): string {
  const parts = cloudUrls.map((u) => `open=${encodeURIComponent(u.trim())}`);
  if (lang) parts.push(`lang=${lang}`);
  return `${base}?${parts.join('&')}`;
}

export function fileNameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      /* fall through */
    }
  }
  const plain = header.match(/filename\s*=\s*"?([^";]+)"?/);
  return plain ? plain[1].trim() : null;
}

/** File name from the last path segment of a URL, when it looks like a supported file. */
export function fileNameFromUrl(input: string): string | null {
  const u = asHttpUrl(input);
  if (!u) return null;
  const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '');
  return SUPPORTED_NAME_RE.test(last) ? last : null;
}

/** A guess of the extension from the first bytes, for downloads whose name does not tell. */
export function extensionFromBytes(b: Uint8Array): string | null {
  const text = (n: number) => String.fromCharCode(...b.slice(0, Math.min(n, b.length)));
  const head = text(64);
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('glTF')) return 'glb';
  if (head.startsWith('AC10')) return 'dwg';
  if (head.startsWith('ply')) return 'ply';
  if (head.startsWith('LASF')) return 'las';
  if (head.startsWith('Kaydara FBX Binary')) return 'fbx';
  if (head.startsWith('ISO-10303-21')) {
    const body = new TextDecoder().decode(b.slice(0, 4096));
    return /FILE_SCHEMA\s*\(\s*\(\s*'IFC/i.test(body) ? 'ifc' : 'step';
  }
  if (/^\s*0\s+SECTION/.test(new TextDecoder().decode(b.slice(0, 64)))) return 'dxf';
  if (/^\s*<svg|^\s*<\?xml[\s\S]{0,200}<svg/i.test(new TextDecoder().decode(b.slice(0, 400)))) return 'svg';
  return null;
}

/** A usable file name: the given one when supported, else name + extension guessed from the content. */
export function resolveFileName(name: string | null, bytes: Uint8Array, fallbackBase = 'cloud-file'): string {
  if (name && SUPPORTED_NAME_RE.test(name)) return name;
  const ext = extensionFromBytes(bytes);
  const base = (name && name.trim()) || fallbackBase;
  return ext ? `${base}.${ext}` : base;
}
