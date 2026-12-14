import { describe, expect, it } from 'vitest';
import { CloudError, fetchCloudFile } from '../../src/engine/cloudFetch';
import { parseCloudLink } from '../../src/utils/cloudLink';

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
});
