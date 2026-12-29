import { describe, expect, it } from 'vitest';
import { CloudError, fetchCloudFile, googleApiError, listDriveFolder } from '../../src/engine/cloudFetch';
import { cloudCacheKeyOf } from '../../src/utils/cloudOrigin';
import { isOwnSiteLink, parseCloudLink } from '../../src/utils/cloudLink';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_-0123';
const drive = parseCloudLink(`https://drive.google.com/file/d/${ID}/view`)!;

function fakeFetch(map: Record<string, () => Response>): typeof fetch {
  return (async (url: RequestInfo | URL) => {
    const u = String(url);
    for (const k of Object.keys(map)) if (u.includes(k)) return map[k]();
    return new Response('nope', { status: 404 });
  }) as typeof fetch;
}

describe('fetchCloudFile', () => {
  it('downloads a Drive file with name and progress', async () => {
    const seen: number[] = [];
    const file = await fetchCloudFile(drive, {
      googleApiKey: 'KEY',
      onProgress: (_n, l) => seen.push(l),
      fetchImpl: fakeFetch({
        'fields=name,size': () => new Response(JSON.stringify({ name: 'plan.ifc', size: '5' })),
        'alt=media': () => new Response('hello'),
      }),
    });
    expect(file.name).toBe('plan.ifc');
    expect(await file.text()).toBe('hello');
    expect(seen.at(-1)).toBe(5);
  });
  it('needs the Drive key', async () => {
    await expect(fetchCloudFile(drive, { fetchImpl: fakeFetch({}) })).rejects.toMatchObject({ code: 'noKey' });
  });
  it('reports a file that is not shared publicly', async () => {
    await expect(
      fetchCloudFile(drive, { googleApiKey: 'K', fetchImpl: fakeFetch({ 'fields=name,size': () => new Response('{}', { status: 404 }) }) }),
    ).rejects.toMatchObject({ code: 'notPublic' });
    await expect(
      fetchCloudFile(drive, { googleApiKey: 'K', fetchImpl: fakeFetch({ 'fields=name,size': () => new Response('{}', { status: 403 }) }) }),
    ).rejects.toBeInstanceOf(CloudError);
  });
  it('names a direct download from the content and rejects HTML pages', async () => {
    const direct = parseCloudLink('https://example.com/download')!;
    const pdf = await fetchCloudFile(direct, { fetchImpl: fakeFetch({ 'example.com': () => new Response('%PDF-1.7 data') }) });
    expect(pdf.name.endsWith('.pdf')).toBe(true);
    await expect(
      fetchCloudFile(direct, { fetchImpl: fakeFetch({ 'example.com': () => new Response('<!DOCTYPE html><html>login</html>') }) }),
    ).rejects.toMatchObject({ code: 'notPublic' });
  });
  it('asks before a big file and honours a refusal', async () => {
    const big = String(200 * 1024 * 1024);
    await expect(
      fetchCloudFile(drive, {
        googleApiKey: 'K',
        confirmLarge: async () => false,
        fetchImpl: fakeFetch({ 'fields=name,size': () => new Response(JSON.stringify({ name: 'big.ifc', size: big })) }),
      }),
    ).rejects.toMatchObject({ code: 'cancelled' });
    await expect(
      fetchCloudFile(drive, {
        googleApiKey: 'K',
        fetchImpl: fakeFetch({ 'fields=name,size': () => new Response(JSON.stringify({ name: 'huge.ifc', size: String(3 * 1024 ** 3) })) }),
      }),
    ).rejects.toMatchObject({ code: 'tooBig' });
  });
  it('lists a Drive folder across pages and sorts out what cannot be opened', async () => {
    const urls: string[] = [];
    const f = (async (url: RequestInfo | URL) => {
      const u = String(url);
      urls.push(u);
      if (u.includes(encodeURIComponent("'SUB1' in parents"))) {
        return new Response(JSON.stringify({ files: [{ id: 's', name: 'struct.ifc', size: '70' }] }));
      }
      if (!u.includes('pageToken')) {
        return new Response(
          JSON.stringify({
            nextPageToken: 'P2',
            files: [
              { id: 'a', name: 'arch.ifc', mimeType: 'application/octet-stream', size: '1000' },
              { id: 'b', name: 'Notes', mimeType: 'application/vnd.google-apps.document' },
              { id: 'SUB1', name: 'Sub', mimeType: 'application/vnd.google-apps.folder' },
            ],
          }),
        );
      }
      return new Response(JSON.stringify({ files: [{ id: 'd', name: 'mep.IFC', size: '500' }, { id: 'e', name: 'photo.jpg', size: '9' }] }));
    }) as typeof fetch;
    const r = await listDriveFolder('FOLDER12345', { googleApiKey: 'K', fetchImpl: f });
    // sub-folders are followed too (the models of a project are usually sorted into folders by discipline)
    expect(r.files.map((x) => x.name)).toEqual(['arch.ifc', 'mep.IFC', 'struct.ifc']);
    expect(r.totalBytes).toBe(1570);
    expect(r.skipped.map((x) => x.reason).sort()).toEqual(['doc', 'unsupported']);
    expect(urls[0]).toContain(encodeURIComponent("'FOLDER12345' in parents and trashed=false"));
    await expect(listDriveFolder('X', { fetchImpl: f })).rejects.toMatchObject({ code: 'noKey' });
    await expect(
      listDriveFolder('X', { googleApiKey: 'K', fetchImpl: (async () => new Response('{}', { status: 404 })) as typeof fetch }),
    ).rejects.toMatchObject({ code: 'notPublic' });
  });
  it('names the real cause of a Google API failure', async () => {
    const mk = (status: number, error: object) => new Response(JSON.stringify({ error }), { status });
    // a refused key is not "the file is not public" (seen on a phone: 403 ACCESS_DENIED "Permission denied on the service")
    expect(await googleApiError(mk(403, { code: 403, message: 'Permission denied on the service.', status: 'PERMISSION_DENIED', details: [{ reason: 'ACCESS_DENIED' }] }))).toMatchObject({
      code: 'keyDenied',
    });
    expect(await googleApiError(mk(404, { message: 'File not found: abc.', errors: [{ reason: 'notFound' }] }))).toMatchObject({
      code: 'notPublic',
      detail: expect.stringContaining('HTTP 404 · notFound'),
    });
    expect(
      await googleApiError(mk(403, { message: 'Requests from referer <empty> are blocked.', details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] })),
    ).toMatchObject({ code: 'keyReferrer' });
    expect(await googleApiError(mk(400, { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] }))).toMatchObject({
      code: 'keyInvalid',
    });
    expect(await googleApiError(mk(403, { message: 'Google Drive API has not been used in project 1 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] }))).toMatchObject({
      code: 'apiDisabled',
    });
    expect(await googleApiError(mk(403, { errors: [{ reason: 'dailyLimitExceeded' }] }))).toMatchObject({ code: 'quota' });
    expect(await googleApiError(mk(403, { errors: [{ reason: 'forbidden' }] }))).toMatchObject({ code: 'notPublic' });
    expect(await googleApiError(new Response('oops', { status: 500 }))).toMatchObject({ code: 'blocked', detail: 'HTTP 500' });
  });
  it('recognises a folder behind an open?id= link', async () => {
    const src = parseCloudLink(`https://drive.google.com/open?id=${ID}&usp=drive_fs`)!;
    expect(src.provider).toBe('drive');
    await expect(
      fetchCloudFile(src, {
        googleApiKey: 'k',
        fetchImpl: fakeFetch({ [`files/${ID}?fields`]: () => new Response(JSON.stringify({ name: 'Models', mimeType: 'application/vnd.google-apps.folder' })) }),
      }),
    ).rejects.toMatchObject({ code: 'isFolder', detail: ID });
  });
  it('opens an unchanged Drive file from the cache and downloads a changed one again', async () => {
    const entries = new Map<string, import('../../src/engine/cloudFetch').CloudCacheEntry>();
    const cache = {
      get: async (k: string) => entries.get(k) ?? null,
      put: async (e: import('../../src/engine/cloudFetch').CloudCacheEntry) => void entries.set(e.key, e),
    };
    let downloads = 0;
    const mk = (md5: string, content: string) =>
      fakeFetch({
        [`files/${ID}?fields`]: () => new Response(JSON.stringify({ name: 'a.stl', size: String(content.length), md5Checksum: md5 })),
        [`files/${ID}?alt=media`]: () => {
          downloads++;
          return new Response(content);
        },
      });
    const f1 = await fetchCloudFile(drive, { googleApiKey: 'k', cache, fetchImpl: mk('m1', 'solid a\nendsolid a') });
    await new Promise((r) => setTimeout(r, 20));
    expect(downloads).toBe(1);
    expect(entries.get(`drive:${ID}`)?.version).toBe('m1');
    // the file is held by the cache, so the tab refers to it instead of storing a second copy
    expect(cloudCacheKeyOf(f1.name)).toBe(`drive:${ID}`);
    const f2 = await fetchCloudFile(drive, { googleApiKey: 'k', cache, fetchImpl: mk('m1', 'solid a\nendsolid a') });
    expect(downloads).toBe(1);
    expect(f2.name).toBe(f1.name);
    await fetchCloudFile(drive, { googleApiKey: 'k', cache, fetchImpl: mk('m2', 'solid b\nendsolid b') });
    await new Promise((r) => setTimeout(r, 20));
    expect(downloads).toBe(2);
    expect(entries.size).toBe(1);
    expect(entries.get(`drive:${ID}`)?.version).toBe('m2');
  });
  it('keeps no reference when the cache cannot store the file', async () => {
    const cache = { get: async () => null, put: async () => false };
    const f = await fetchCloudFile(drive, {
      googleApiKey: 'k',
      cache,
      fetchImpl: fakeFetch({
        [`files/${ID}?fields`]: () => new Response(JSON.stringify({ name: 'b.stl', size: '18', md5Checksum: 'x' })),
        [`files/${ID}?alt=media`]: () => new Response('solid b\nendsolid b'),
      }),
    });
    expect(cloudCacheKeyOf(f.name)).toBeUndefined();
  });
});

describe('what a download sends and follows', () => {
  const direct = parseCloudLink('https://site.example/kubiro/models/part.glb')!;
  it('sends no cookies or sign-in to the address, and follows no redirect when the address was not put to the user', async () => {
    const seen: RequestInit[] = [];
    const spy = (async (_u: RequestInfo | URL, init?: RequestInit) => (seen.push(init ?? {}), new Response('x'))) as typeof fetch;
    await fetchCloudFile(direct, { fetchImpl: spy });
    expect(seen[0].credentials).toBe('omit');
    expect(seen[0].redirect).toBeUndefined();
    await fetchCloudFile(direct, { fetchImpl: spy, noRedirect: true });
    expect(seen[1]).toMatchObject({ credentials: 'omit', redirect: 'error' });
  });
  it('treats a redirect that is refused like any blocked address', async () => {
    const refuse = (async () => { throw new TypeError('redirect mode is set to error'); }) as typeof fetch;
    await expect(fetchCloudFile(direct, { fetchImpl: refuse, noRedirect: true })).rejects.toMatchObject({ code: 'blocked' });
  });
});

describe('an address that is Kubiro\'s own', () => {
  it('is one inside the folder Kubiro is served from, on the same site, and nothing else', () => {
    const own = (l: string, base = '/kubiro/') => isOwnSiteLink(l, 'https://site.example', base);
    expect(own('https://site.example/kubiro/models/a.glb')).toBe(true);
    expect(own('https://site.example/kubiro/models/a.glb', 'kubiro')).toBe(true);
    expect(own('https://site.example/account/export?f=1')).toBe(false); // elsewhere on the site
    expect(own('https://site.example/kubiro-evil/a.glb')).toBe(false);
    expect(own('https://other.example/kubiro/a.glb')).toBe(false);
    expect(own('https://site.example/kubiro/../account/a.glb')).toBe(false);
    expect(own('https://site.example/kubiro/%2e%2e/account/a.glb')).toBe(false);
    expect(own('https://user:pw@site.example/kubiro/a.glb')).toBe(false);
    expect(own('not a link')).toBe(false);
    expect(isOwnSiteLink('https://site.example/x.glb', 'https://site.example', '/')).toBe(true);
    expect(isOwnSiteLink('https://site.example/x.glb', 'null', './')).toBe(false);
  });
});
