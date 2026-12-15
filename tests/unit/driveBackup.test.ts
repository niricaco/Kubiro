import { describe, expect, it } from 'vitest';
import { DriveBackup, type DriveDeps, type QueueItem } from '../../src/utils/driveBackup';
import type { KvStore } from '../../src/utils/kvStore';

const memStore = (): KvStore => {
  const m = new Map<string, unknown>();
  return {
    get: async <T,>(k: string) => m.get(k) as T | undefined,
    put: async (k, v) => void m.set(k, v),
    del: async (k) => void m.delete(k),
    all: async <T,>() => [...m.entries()].map(([key, value]) => ({ key, value: value as T })),
  };
};
const meta = () => {
  const m: Record<string, string> = {};
  return { get: (k: string) => m[k] ?? null, set: (k: string, v: string) => void (m[k] = v), remove: (k: string) => void delete m[k] };
};

interface Call { method: string; url: string; body?: unknown }
function setup(over: Partial<DriveDeps> = {}, handler?: (c: Call) => Response | undefined) {
  const calls: Call[] = [];
  let n = 0;
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const c: Call = { method: init.method ?? 'GET', url, body: init.body };
    calls.push(c);
    const custom = handler?.(c);
    if (custom) return custom;
    if (url.includes('/drive/v3/files?q=')) return Response.json({ files: [] });
    if (c.method === 'POST' && url.includes('/drive/v3/files?fields=id')) return Response.json({ id: `folder${++n}` });
    return Response.json({ id: `file${++n}` });
  }) as unknown as typeof fetch;
  const queue = memStore();
  const m = meta();
  const drive = new DriveBackup({ fetch: fetchFn, getToken: async () => 'tok', clearToken: () => undefined, queue, meta: m, isOnline: () => true, now: () => 1000, ...over });
  return { drive, calls, queue, m };
}
const file = (name: string, extra: Partial<QueueItem> = {}) => ({ name, mime: 'application/pdf', blob: new Blob(['x']), source: 'plan.pdf', ...extra });

describe('Drive back-up', () => {
  it('creates the Kubiro folder and a sub-folder per drawing, then uploads and empties the queue', async () => {
    const { drive, calls, queue } = setup();
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(calls.filter((c) => c.method === 'POST' && c.url.includes('/drive/v3/files?fields=id')).length).toBe(2); // two folders
    expect(calls.some((c) => c.url.includes('/upload/drive/v3/files?uploadType=multipart'))).toBe(true);
    expect((await queue.all()).length).toBe(0);
    expect(drive.getStatus()).toMatchObject({ queued: 0, failed: 0, last: { name: 'a.pdf' } });
  });
  it('reuses remembered folders on the next file', async () => {
    const { drive, calls } = setup();
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    const before = calls.length;
    await drive.enqueue(file('b.pdf'));
    await drive.flush();
    expect(calls.slice(before).every((c) => c.url.includes('/upload/'))).toBe(true);
  });
  it('keeps files in the queue while offline', async () => {
    const { drive, calls } = setup({ isOnline: () => false });
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(calls.length).toBe(0);
    expect(drive.getStatus().queued).toBe(1);
  });
  it('asks for a new sign-in when there is no token and keeps the files', async () => {
    const { drive, calls } = setup({ getToken: async () => null });
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(calls.length).toBe(0);
    expect(drive.getStatus()).toMatchObject({ needsAuth: true, queued: 1 });
  });
  it('treats a 401 as an expired sign-in and keeps the file', async () => {
    let cleared = false;
    const { drive, queue } = setup({ clearToken: () => (cleared = true) }, () => new Response('', { status: 401 }));
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(cleared).toBe(true);
    expect(drive.getStatus().needsAuth).toBe(true);
    expect((await queue.all()).length).toBe(1);
  });
  it('keeps the file for a retry when the network fails', async () => {
    const { drive, queue } = setup({ fetch: (async () => { throw new TypeError('network'); }) as unknown as typeof fetch });
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect((await queue.all()).length).toBe(1);
    expect(drive.getStatus().failed).toBe(0);
  });
  it('marks a refused upload as failed and retries it on request', async () => {
    let refuse = true;
    const { drive } = setup({}, (c) => (refuse && c.url.includes('/upload/') ? new Response('', { status: 403 }) : undefined));
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(drive.getStatus().failed).toBe(1);
    refuse = false;
    await drive.retryFailed();
    await drive.flush();
    expect(drive.getStatus()).toMatchObject({ failed: 0, queued: 0 });
  });
  it('updates the markup file in place instead of creating a new one each time', async () => {
    const { drive, calls } = setup();
    await drive.enqueue(file('plan.kubiro-markup.json', { mime: 'application/json', replaceKey: 'markup' }));
    await drive.flush();
    await drive.enqueue(file('plan.kubiro-markup.json', { mime: 'application/json', replaceKey: 'markup' }));
    await drive.flush();
    const ups = calls.filter((c) => c.url.includes('/upload/'));
    expect(ups.map((c) => c.method)).toEqual(['POST', 'PATCH']);
  });
  it('keeps the waiting markup of two drawings apart (one does not replace the other)', async () => {
    const { drive, calls } = setup({ isOnline: () => false });
    await drive.enqueue(file('a.kubiro-markup.json', { source: 'a.pdf', replaceKey: 'markup:a.pdf|1' }));
    await drive.enqueue(file('b.kubiro-markup.json', { source: 'b.pdf', replaceKey: 'markup:b.pdf|2' }));
    expect(drive.getStatus().queued).toBe(2);
    expect(calls).toHaveLength(0);
  });
  it('keeps a file queued (not failed) on a rate limit or a Google server error', async () => {
    let busy = true;
    const { drive } = setup({}, (c) => (busy && c.url.includes('/upload/') ? new Response('', { status: 503 }) : undefined));
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(drive.getStatus()).toMatchObject({ failed: 0, queued: 1 });
    busy = false;
    await drive.flush();
    expect(drive.getStatus()).toMatchObject({ failed: 0, queued: 0 });
  });
  it('starts again once when a remembered folder is gone (404)', async () => {
    let first = true;
    const { drive, m } = setup({}, (c) => {
      if (c.url.includes('/upload/') && first) {
        first = false;
        return new Response('', { status: 404 });
      }
      return undefined;
    });
    m.set('folder:root:Kubiro', 'stale');
    await drive.enqueue(file('a.pdf'));
    await drive.flush();
    expect(drive.getStatus()).toMatchObject({ queued: 0, failed: 0 });
  });
  it('writes safe names and escapes quotes in the folder search', async () => {
    const { drive, calls } = setup();
    await drive.enqueue(file('a:b.pdf', { source: "O'Brien/plan.pdf" }));
    await drive.flush();
    const search = calls.find((c) => c.url.includes('/drive/v3/files?q='))!;
    expect(decodeURIComponent(search.url)).toContain("name='Kubiro'");
    expect(decodeURIComponent(calls.filter((c) => c.url.includes('q='))[1].url)).toContain("O\\'Brien_plan.pdf");
  });
});
