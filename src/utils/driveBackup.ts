// Optional back-up of what the user makes (exports, markup) to their own Google Drive, "Kubiro" folder, one
// sub-folder per source drawing. Browser-only (no server): Google Identity Services gives a short-lived token for the
// drive.file scope, which lets Kubiro see only the files it created itself. Files wait in a queue in the browser until
// they are uploaded, so being offline or an expired sign-in loses nothing.
import { kvStore, type KvStore } from './kvStore';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com';

export interface QueueItem {
  id: string;
  name: string;
  mime: string;
  blob: Blob;
  /** Sub-folder name (the drawing the file belongs to). */
  source: string;
  /** Items with a `replaceKey` update one Drive file in place (the markup state), instead of creating a new file each time. */
  replaceKey?: string;
  t: number;
  tries: number;
  error?: string;
}

export interface DriveStatus {
  connected: boolean;
  /** A sign-in is needed again (token expired and could not be renewed without a click). */
  needsAuth: boolean;
  queued: number;
  failed: number;
  busy: boolean;
  last?: { name: string; t: number };
}

export interface DriveDeps {
  fetch: typeof fetch;
  /** Returns a valid access token, or null when a click on "Connect" is needed. */
  getToken: () => Promise<string | null>;
  clearToken: () => void;
  queue: KvStore;
  /** Small persistent map (folder ids, file ids of replaced files). */
  meta: { get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void };
  isOnline: () => boolean;
  now: () => number;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120) || 'General';
const escapeQ = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

class AuthError extends Error {}
/** Rate limit or a Google server error: the item stays queued and goes up on a later pass. */
class TransientError extends Error {}

export class DriveBackup {
  private status: DriveStatus = { connected: false, needsAuth: false, queued: 0, failed: 0, busy: false };
  private listeners = new Set<(s: DriveStatus) => void>();
  private running: Promise<void> | null = null;
  constructor(private d: DriveDeps) {}

  getStatus = (): DriveStatus => this.status;
  subscribe = (fn: (s: DriveStatus) => void): (() => void) => {
    this.listeners.add(fn);
    fn(this.status);
    return () => this.listeners.delete(fn);
  };
  private set(p: Partial<DriveStatus>) {
    this.status = { ...this.status, ...p };
    this.listeners.forEach((l) => l(this.status));
  }

  private async items(): Promise<QueueItem[]> {
    return (await this.d.queue.all<QueueItem>()).map((e) => e.value).sort((a, b) => a.t - b.t);
  }
  async refreshCounts(): Promise<void> {
    const it = await this.items();
    this.set({ queued: it.filter((i) => !i.error).length, failed: it.filter((i) => i.error).length });
  }

  async enqueue(item: Omit<QueueItem, 'id' | 't' | 'tries'>): Promise<void> {
    // (one waiting entry per drawing and replace key: a newer state of the same drawing replaces the older one)
    const id = item.replaceKey ? `r:${item.source}\u0000${item.replaceKey}` : `${this.d.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    await this.d.queue.put(id, { ...item, id, t: this.d.now(), tries: 0 } satisfies QueueItem);
    await this.refreshCounts();
  }

  /** Failed items get another try (after the user fixed something, e.g. signed in again). */
  async retryFailed(): Promise<void> {
    for (const i of await this.items()) if (i.error) await this.d.queue.put(i.id, { ...i, error: undefined, tries: 0 });
    await this.refreshCounts();
  }

  /** Uploads everything that waits. Safe to call at any time; runs one pass at a time. */
  flush(): Promise<void> {
    if (!this.running) {
      this.running = this.pass().finally(() => {
        this.running = null;
        this.set({ busy: false });
      });
    }
    return this.running;
  }

  private async auth(): Promise<string> {
    const tok = await this.d.getToken();
    if (!tok) throw new AuthError('sign-in needed');
    return tok;
  }

  private async api(tok: string, url: string, init: RequestInit = {}): Promise<Response> {
    const r = await this.d.fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${tok}` } });
    if (r.status === 401) {
      this.d.clearToken();
      throw new AuthError('token expired');
    }
    return r;
  }

  private async folder(tok: string, name: string, parent?: string): Promise<string> {
    const cacheKey = `folder:${parent ?? 'root'}:${name}`;
    const cached = this.d.meta.get(cacheKey);
    if (cached) return cached;
    const q = `name='${escapeQ(name)}' and mimeType='${FOLDER_MIME}' and trashed=false${parent ? ` and '${parent}' in parents` : ''}`;
    const found = await this.api(tok, `${API}/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive&pageSize=1`);
    if (found.ok) {
      const id = ((await found.json()) as { files?: { id: string }[] }).files?.[0]?.id;
      if (id) {
        this.d.meta.set(cacheKey, id);
        return id;
      }
    }
    const made = await this.api(tok, `${API}/drive/v3/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
    });
    if (made.status === 429 || made.status >= 500) throw new TransientError(`folder: ${made.status}`);
    if (!made.ok) throw new Error(`folder: ${made.status}`);
    const id = ((await made.json()) as { id: string }).id;
    this.d.meta.set(cacheKey, id);
    return id;
  }

  private multipart(meta: unknown, mime: string, blob: Blob): { body: Blob; type: string } {
    const b = `kubiro${this.d.now().toString(36)}`;
    return {
      body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, blob, `\r\n--${b}--`]),
      type: `multipart/related; boundary=${b}`,
    };
  }

  private async upload(tok: string, item: QueueItem, retried = false): Promise<void> {
    const root = await this.folder(tok, 'Kubiro');
    const sub = await this.folder(tok, safeName(item.source), root);
    const fileKey = item.replaceKey ? `file:${sub}:${item.replaceKey}` : null;
    const existing = fileKey ? this.d.meta.get(fileKey) : null;
    const m = this.multipart(existing ? {} : { name: safeName(item.name), parents: [sub] }, item.mime, item.blob);
    const r = await this.api(tok, existing ? `${API}/upload/drive/v3/files/${existing}?uploadType=multipart&fields=id` : `${API}/upload/drive/v3/files?uploadType=multipart&fields=id`, {
      method: existing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': m.type },
      body: m.body,
    });
    if (r.status === 404 && !retried) {
      // a folder or file was deleted in Drive: forget the remembered ids and start over once
      for (const k of [`folder:root:Kubiro`, `folder:${root}:${safeName(item.source)}`, ...(fileKey ? [fileKey] : [])]) this.d.meta.remove(k);
      return this.upload(tok, item, true);
    }
    if (r.status === 429 || r.status >= 500) throw new TransientError(`upload: ${r.status}`);
    if (!r.ok) throw new Error(`upload: ${r.status}`);
    if (fileKey && !existing) this.d.meta.set(fileKey, ((await r.json()) as { id: string }).id);
  }

  private async pass(): Promise<void> {
    if (!this.d.isOnline()) return;
    let items = await this.items();
    items = items.filter((i) => !i.error);
    if (items.length === 0) {
      await this.refreshCounts();
      return;
    }
    this.set({ busy: true });
    let tok: string;
    try {
      tok = await this.auth();
      this.set({ connected: true, needsAuth: false });
    } catch {
      this.set({ needsAuth: true });
      await this.refreshCounts();
      return;
    }
    for (const item of items) {
      try {
        await this.upload(tok, item);
        // a newer version of a replaced item may have been queued while this one was uploading: keep that one
        const now = await this.d.queue.get<QueueItem>(item.id);
        if (!now || now.t === item.t) await this.d.queue.del(item.id);
        this.set({ last: { name: item.name, t: this.d.now() } });
      } catch (e) {
        if (e instanceof AuthError) {
          this.set({ needsAuth: true });
          break;
        }
        const offline = e instanceof TypeError; // fetch failed: no network, try again later
        if (offline) break;
        if (e instanceof TransientError && item.tries < 8) {
          await this.d.queue.put(item.id, { ...item, tries: item.tries + 1 });
          break;
        }
        await this.d.queue.put(item.id, { ...item, tries: item.tries + 1, error: (e as Error).message });
      }
    }
    await this.refreshCounts();
  }
}
