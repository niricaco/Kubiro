import {
  dropboxDirectUrl,
  fileNameFromContentDisposition,
  fileNameFromUrl,
  oneDriveShareToken,
  resolveFileName,
  SUPPORTED_NAME_RE,
  type CloudSource,
} from '../utils/cloudLink';
import { markCloudOrigin } from '../utils/cloudOrigin';

/** Files above this size are not put into the cloud download cache. */
export const CLOUD_CACHE_MAX_BYTES = 512 * 1024 * 1024;

/** Above this size the user is asked before the download starts; above the hard limit it is refused. */
export const CONFIRM_BYTES = 100 * 1024 * 1024;
export const MAX_BYTES = 1536 * 1024 * 1024;

export type CloudErrorCode =
  | 'noKey'
  | 'notPublic'
  | 'blocked'
  | 'tooBig'
  | 'cancelled'
  | 'badLink'
  | 'network'
  | 'keyReferrer'
  | 'keyInvalid'
  | 'apiDisabled'
  | 'quota'
  /** Google refused the request itself (not the file): the key's restrictions do not cover this site or the Drive API. */
  | 'keyDenied'
  /** A Drive "file" link that is really a folder (open?id=… from Drive for desktop); detail holds the folder id. */
  | 'isFolder';

export class CloudError extends Error {
  code: CloudErrorCode;
  /** The provider's own words (HTTP status, reason), shown after the friendly message. */
  detail?: string;
  constructor(code: CloudErrorCode, detail?: string) {
    super(code);
    this.code = code;
    this.detail = detail;
  }
}

/** Turns a failed Google API response into an error that names the real cause. */
export async function googleApiError(res: Response): Promise<CloudError> {
  let reason = '';
  let message = '';
  try {
    const j = (await res.clone().json()) as {
      error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[]; status?: string };
    };
    reason = j.error?.details?.find((d) => d.reason)?.reason ?? j.error?.errors?.[0]?.reason ?? j.error?.status ?? '';
    message = j.error?.message ?? '';
  } catch {
    /* not JSON */
  }
  const detail = [`HTTP ${res.status}`, reason, message && message.length < 160 ? message : ''].filter(Boolean).join(' · ');
  const r = reason.toLowerCase();
  if (/referer|referrer/.test(r) || /referer|referrer/i.test(message)) return new CloudError('keyReferrer', detail);
  if (r === 'api_key_invalid' || r === 'keyinvalid' || /api key not valid/i.test(message)) return new CloudError('keyInvalid', detail);
  if (r === 'service_disabled' || r === 'accessnotconfigured' || /has not been used|is disabled/i.test(message)) return new CloudError('apiDisabled', detail);
  if (/ratelimit|dailylimit|quota|userratelimit/.test(r)) return new CloudError('quota', detail);
  if (r === 'api_key_service_blocked' || r === 'access_denied' || r === 'permission_denied' || /permission denied on the service|requests to this api .* are blocked/i.test(message)) return new CloudError('keyDenied', detail);
  if (res.status === 401 || res.status === 403 || res.status === 404) return new CloudError('notPublic', detail);
  return new CloudError('blocked', detail);
}

export interface CloudCacheEntry {
  key: string;
  fileName: string;
  version: string;
  buffer: Uint8Array;
  cachedAt: number;
  size: number;
}
export interface CloudCacheApi {
  get: (key: string) => Promise<CloudCacheEntry | null>;
  /** Resolves false when the entry could not be stored. */
  put: (entry: CloudCacheEntry) => Promise<boolean | void>;
}

export interface CloudFetchOptions {
  googleApiKey?: string | null;
  onProgress?: (name: string, loaded: number, total: number | null) => void;
  /** Asked once the size is known and larger than CONFIRM_BYTES; resolve false to cancel. */
  confirmLarge?: (name: string, bytes: number) => Promise<boolean>;
  signal?: AbortSignal;
  /** Name and size already known (from a folder listing): skips the metadata request. */
  known?: { name: string; size: number | null; version?: string };
  /** Cache of downloaded files (Drive only: it is the one provider with a cheap version marker). */
  cache?: CloudCacheApi;
  fetchImpl?: typeof fetch;
  /**
   * The address was not put to the user (it is on Kubiro's own site): the request is allowed to go nowhere else, so it
   * follows no redirect, whatever the site answers.
   */
  noRedirect?: boolean;
}

interface Resolved {
  /** Cache key and provider version of the file, when the provider has them. */
  cacheKey?: string;
  version?: string;
  url: string;
  name: string | null;
  size: number | null;
}

async function resolveSource(src: CloudSource, o: CloudFetchOptions, f: typeof fetch): Promise<Resolved> {
  if (src.provider === 'drive') {
    if (!o.googleApiKey) throw new CloudError('noKey');
    const id = encodeURIComponent(src.driveId ?? '');
    const key = encodeURIComponent(o.googleApiKey);
    if (o.known) {
      return {
        url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${key}`,
        name: o.known.name,
        size: o.known.size,
        cacheKey: `drive:${src.driveId}`,
        version: o.known.version,
      };
    }
    let meta: Response;
    try {
      meta = await f(`https://www.googleapis.com/drive/v3/files/${id}?fields=name,size,mimeType,modifiedTime,md5Checksum&supportsAllDrives=true&key=${key}`, { signal: o.signal });
    } catch {
      throw new CloudError('network');
    }
    if (!meta.ok) throw await googleApiError(meta);
    const j = (await meta.json()) as { name?: string; size?: string; mimeType?: string; modifiedTime?: string; md5Checksum?: string };
    if (j.mimeType === 'application/vnd.google-apps.folder') throw new CloudError('isFolder', decodeURIComponent(id));
    return {
      url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${key}`,
      name: j.name ?? null,
      size: j.size ? Number(j.size) : null,
      cacheKey: `drive:${src.driveId}`,
      version: j.md5Checksum ?? (j.modifiedTime ? `${j.modifiedTime}|${j.size ?? ''}` : undefined),
    };
  }
  if (src.provider === 'dropbox') {
    const direct = dropboxDirectUrl(src.url);
    if (!direct) throw new CloudError('badLink');
    return { url: direct, name: fileNameFromUrl(direct), size: null };
  }
  if (src.provider === 'onedrive') {
    // public share -> pre-authenticated download URL, which the browser may fetch without a preflight
    const token = oneDriveShareToken(src.url);
    let r: Response;
    try {
      r = await f(`https://api.onedrive.com/v1.0/shares/${token}/driveItem?select=name,size,@content.downloadUrl`, { signal: o.signal });
    } catch {
      throw new CloudError('blocked');
    }
    if (!r.ok) throw new CloudError(r.status === 401 || r.status === 403 || r.status === 404 ? 'notPublic' : 'blocked', `HTTP ${r.status}`);
    const j = (await r.json()) as { name?: string; size?: number; '@content.downloadUrl'?: string };
    const dl = j['@content.downloadUrl'];
    if (!dl) throw new CloudError('blocked');
    return { url: dl, name: j.name ?? null, size: typeof j.size === 'number' ? j.size : null };
  }
  return { url: src.url, name: fileNameFromUrl(src.url), size: null };
}

/** Downloads a publicly shared file into memory (nothing is sent anywhere) and returns it as a File. */
export async function fetchCloudFile(src: CloudSource, o: CloudFetchOptions = {}): Promise<File> {
  const f = o.fetchImpl ?? fetch.bind(globalThis);
  const r = await resolveSource(src, o, f);
  if (o.cache && r.cacheKey && r.version) {
    const hit = await o.cache.get(r.cacheKey).catch(() => null);
    if (hit && hit.version === r.version) {
      markCloudOrigin(hit.fileName, hit.cachedAt, r.cacheKey);
      o.onProgress?.(hit.fileName, hit.size, hit.size);
      return new File([hit.buffer as BlobPart], hit.fileName);
    }
  }
  if (r.size !== null && r.size > MAX_BYTES) throw new CloudError('tooBig');
  const label = r.name ?? 'file';
  if (r.size !== null && r.size > CONFIRM_BYTES && o.confirmLarge && !(await o.confirmLarge(label, r.size))) throw new CloudError('cancelled');

  let res: Response;
  try {
    // a shared file is public: the request carries no cookies or sign-in of the visitor to whichever site it goes to
    res = await f(r.url, { signal: o.signal, credentials: 'omit', ...(o.noRedirect ? { redirect: 'error' as const } : {}) });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new CloudError('cancelled');
    // a browser reports CORS blocks and dead links the same way
    throw new CloudError('blocked');
  }
  if (!res.ok) {
    if (r.url.startsWith('https://www.googleapis.com/')) throw await googleApiError(res);
    throw new CloudError(res.status === 401 || res.status === 403 || res.status === 404 ? 'notPublic' : 'blocked', `HTTP ${res.status}`);
  }

  let name = r.name ?? fileNameFromContentDisposition(res.headers.get('content-disposition'));
  const len = Number(res.headers.get('content-length'));
  const total = r.size ?? (Number.isFinite(len) && len > 0 ? len : null);
  if (total !== null && total > MAX_BYTES) throw new CloudError('tooBig');
  if (r.size === null && total !== null && total > CONFIRM_BYTES && o.confirmLarge && !(await o.confirmLarge(name ?? label, total))) {
    throw new CloudError('cancelled');
  }

  const chunks: Uint8Array[] = [];
  let loaded = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      let step: ReadableStreamReadResult<Uint8Array>;
      try {
        step = await reader.read();
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') throw new CloudError('cancelled');
        throw new CloudError('network');
      }
      if (step.done) break;
      chunks.push(step.value);
      loaded += step.value.byteLength;
      if (loaded > MAX_BYTES) {
        await reader.cancel();
        throw new CloudError('tooBig');
      }
      o.onProgress?.(name ?? label, loaded, total);
    }
  } else {
    const buf = new Uint8Array(await res.arrayBuffer());
    chunks.push(buf);
    loaded = buf.byteLength;
    o.onProgress?.(name ?? label, loaded, total);
  }
  // only the first bytes are needed to check the content; the File keeps the chunks without a second full copy
  const head = new Uint8Array(Math.min(loaded, 4096));
  let off = 0;
  for (const c of chunks) {
    if (off >= head.length) break;
    const part = c.subarray(0, head.length - off);
    head.set(part, off);
    off += part.byteLength;
  }
  // an HTML page here means a login or "can't scan for viruses" page, not the file
  if (/^\s*<(!doctype html|html)/i.test(new TextDecoder().decode(head.slice(0, 64)))) throw new CloudError('notPublic');
  name = resolveFileName(name, head);
  const file = new File(chunks as BlobPart[], name);
  const now = Date.now();
  let storedKey: string | undefined;
  // very large files are not cached (the extra copy could run the tab out of memory): the tab keeps its own copy
  if (o.cache && r.cacheKey && r.version && file.size <= CLOUD_CACHE_MAX_BYTES) {
    // one entry per file: a changed file overwrites the old version. Stored before the file is handed on, so the
    // tab can refer to it instead of keeping a second copy.
    try {
      const ab = await file.arrayBuffer();
      const ok = await o.cache.put({ key: r.cacheKey, fileName: name, version: r.version, buffer: new Uint8Array(ab), cachedAt: now, size: ab.byteLength });
      if (ok !== false) storedKey = r.cacheKey;
    } catch {
      // not cached: the tab keeps its own copy
    }
  }
  markCloudOrigin(name, now, storedKey);
  return file;
}

export interface DriveFolderEntry {
  id: string;
  name: string;
  size: number | null;
  version?: string;
}
export interface DriveFolderListing {
  files: DriveFolderEntry[];
  skipped: { name: string; reason: 'folder' | 'doc' | 'unsupported' | 'limit' }[];
  totalBytes: number;
}

/** At most this many files are opened from one folder. */
export const MAX_FOLDER_FILES = 40;
/** Largest total opened from one folder. */
export const MAX_FOLDER_BYTES = 2048 * 1024 * 1024;

/** Sub-folders are followed this many levels down. */
export const MAX_FOLDER_DEPTH = 3;

/** Lists a publicly shared Drive folder (with its sub-folders) and sorts its entries into openable and skipped ones. */
export async function listDriveFolder(
  folderId: string,
  o: Pick<CloudFetchOptions, 'googleApiKey' | 'signal' | 'fetchImpl'>,
  _depth = 0,
  _out?: DriveFolderListing,
): Promise<DriveFolderListing> {
  if (!o.googleApiKey) throw new CloudError('noKey');
  const f = o.fetchImpl ?? fetch.bind(globalThis);
  const out: DriveFolderListing = _out ?? { files: [], skipped: [], totalBytes: 0 };
  const subfolders: { id: string; name: string }[] = [];
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  let pageToken = '';
  for (let page = 0; page < 20; page++) {
    let r: Response;
    try {
      r = await f(
        `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=200&orderBy=name&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,md5Checksum)` +
          `&supportsAllDrives=true&includeItemsFromAllDrives=true&key=${encodeURIComponent(o.googleApiKey)}` +
          (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''),
        { signal: o.signal },
      );
    } catch {
      throw new CloudError('network');
    }
    if (!r.ok) throw await googleApiError(r);
    const j = (await r.json()) as { nextPageToken?: string; files?: { id: string; name: string; mimeType?: string; size?: string; modifiedTime?: string; md5Checksum?: string }[] };
    for (const e of j.files ?? []) {
      const mime = e.mimeType ?? '';
      if (mime === 'application/vnd.google-apps.folder') {
        if (_depth < MAX_FOLDER_DEPTH) subfolders.push({ id: e.id, name: e.name });
        else out.skipped.push({ name: e.name, reason: 'folder' });
      }
      else if (mime.startsWith('application/vnd.google-apps.')) out.skipped.push({ name: e.name, reason: 'doc' });
      else if (!SUPPORTED_NAME_RE.test(e.name)) out.skipped.push({ name: e.name, reason: 'unsupported' });
      else if (out.files.length >= MAX_FOLDER_FILES) out.skipped.push({ name: e.name, reason: 'limit' });
      else {
        const size = e.size ? Number(e.size) : null;
        out.files.push({ id: e.id, name: e.name, size, version: e.md5Checksum ?? (e.modifiedTime ? `${e.modifiedTime}|${e.size ?? ''}` : undefined) });
        out.totalBytes += size ?? 0;
      }
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  for (const s of subfolders) await listDriveFolder(s.id, o, _depth + 1, out);
  return out;
}
