import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { isAppUrl } = require('../../electron/navigation.cjs') as {
  isAppUrl: (url: string, o: { isDev: boolean; indexPath: string }) => boolean;
};
// real paths of this machine (a Windows path and a file: address look different from a POSIX one)
const index = path.join(os.tmpdir(), 'Kubiro', 'resources', 'app', 'dist', 'index.html');
const url = (p: string) => pathToFileURL(p).href;

describe('desktop: where the window may navigate', () => {
  it('allows only its own index.html (hash and query included) in production', () => {
    const o = { isDev: false, indexPath: index };
    expect(isAppUrl(url(index), o)).toBe(true);
    expect(isAppUrl(url(index) + '#viewport', o)).toBe(true);
    expect(isAppUrl(url(path.resolve('/etc/passwd')), o)).toBe(false);
    expect(isAppUrl(url(path.join(path.dirname(index), 'other.html')), o)).toBe(false);
    expect(isAppUrl('https://example.com/', o)).toBe(false);
    expect(isAppUrl('not a url', o)).toBe(false);
  });
  it('allows the dev server only when developing', () => {
    expect(isAppUrl('http://localhost:3000/', { isDev: true, indexPath: index })).toBe(true);
    expect(isAppUrl('http://localhost:3000/', { isDev: false, indexPath: index })).toBe(false);
    expect(isAppUrl('http://localhost:3000.evil.com/', { isDev: true, indexPath: index })).toBe(false);
    expect(isAppUrl('http://localhost:3001/', { isDev: true, indexPath: index })).toBe(false);
  });
});
