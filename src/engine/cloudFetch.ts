import {
  dropboxDirectUrl,
  fileNameFromContentDisposition,
  fileNameFromUrl,
  oneDriveShareToken,
  resolveFileName,
  type CloudSource,
} from '../utils/cloudLink';

/** Above this size the user is asked before the download starts; above the hard limit it is refused. */
export const CONFIRM_BYTES = 100 * 1024 * 1024;
export const MAX_BYTES = 1536 * 1024 * 1024;

export type CloudErrorCode = 'noKey' | 'notPublic' | 'blocked' | 'tooBig' | 'cancelled' | 'badLink' | 'network';

export class CloudError extends Error {
  code: CloudErrorCode;
  constructor(code: CloudErrorCode, message = code) {
    super(message);
    this.code = code;
  }
}

export interface CloudFetchOptions {
  googleApiKey?: string | null;
  onProgress?: (name: string, loaded: number, total: number | null) => void;
  /** Asked once the size is known and larger than CONFIRM_BYTES; resolve false to cancel. */
  confirmLarge?: (name: string, bytes: number) => Promise<boolean>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

interface Resolved {
  url: string;
  name: string | null;
  size: number | null;
}

async function resolveSource(src: CloudSource, o: CloudFetchOptions, f: typeof fetch): Promise<Resolved> {
  if (src.provider === 'drive') {
    if (!o.googleApiKey) throw new CloudError('noKey');
    const id = encodeURIComponent(src.driveId ?? '');
    const key = encodeURIComponent(o.googleApiKey);
    let meta: Response;
    try {
      meta = await f(`https://www.googleapis.com/drive/v3/files/${id}?fields=name,size&supportsAllDrives=true&key=${key}`, { signal: o.signal });
    } catch {
      throw new CloudError('network');
    }
    if (meta.status === 401 || meta.status === 403 || meta.status === 404) throw new CloudError('notPublic');
    if (!meta.ok) throw new CloudError('blocked');
    const j = (await meta.json()) as { name?: string; size?: string };
    return {
      url: `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true&key=${key}`,
      name: j.name ?? null,
      size: j.size ? Number(j.size) : null,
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
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new CloudError('notPublic');
    if (!r.ok) throw new CloudError('blocked');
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
  if (r.size !== null && r.size > MAX_BYTES) throw new CloudError('tooBig');
  const label = r.name ?? 'file';
  if (r.size !== null && r.size > CONFIRM_BYTES && o.confirmLarge && !(await o.confirmLarge(label, r.size))) throw new CloudError('cancelled');

  let res: Response;
  try {
    res = await f(r.url, { signal: o.signal });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new CloudError('cancelled');
    // a browser reports CORS blocks and dead links the same way
    throw new CloudError('blocked');
  }
  if (res.status === 401 || res.status === 403 || res.status === 404) throw new CloudError('notPublic');
  if (!res.ok) throw new CloudError('blocked');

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
  return new File(chunks as BlobPart[], name);
}
