import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { isAppUrl } = require('../../electron/navigation.cjs') as {
  isAppUrl: (url: string, o: { isDev: boolean; indexPath: string }) => boolean;
};
const index = '/opt/Kubiro/resources/app/dist/index.html';

describe('desktop: where the window may navigate', () => {
  it('allows only its own index.html (hash and query included) in production', () => {
    const o = { isDev: false, indexPath: index };
    expect(isAppUrl('file:///opt/Kubiro/resources/app/dist/index.html', o)).toBe(true);
    expect(isAppUrl('file:///opt/Kubiro/resources/app/dist/index.html#viewport', o)).toBe(true);
    expect(isAppUrl('file:///etc/passwd', o)).toBe(false);
    expect(isAppUrl('file:///opt/Kubiro/resources/app/dist/other.html', o)).toBe(false);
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
