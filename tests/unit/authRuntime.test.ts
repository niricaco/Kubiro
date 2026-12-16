import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fetchProfile, AUTH_SCOPE, authUser, signOut, onAuthChange } from '../../src/utils/authRuntime';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('authRuntime', () => {
  it('asks only for openid, email and profile', () => {
    expect(AUTH_SCOPE.split(' ').sort()).toEqual(['email', 'openid', 'profile']);
    expect(AUTH_SCOPE).not.toMatch(/drive|calendar|gmail/);
  });
  it('reads the profile with the bearer token and keeps no token in the result', async () => {
    const f = vi.fn(async () => json({ sub: '123', email: 'a@b.hu', name: 'Aa Bb', picture: 'https://x/y.png', email_verified: true }));
    const u = await fetchProfile('tok', f as unknown as typeof fetch);
    expect(f).toHaveBeenCalledWith('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: 'Bearer tok' } });
    expect(u).toEqual({ sub: '123', email: 'a@b.hu', name: 'Aa Bb', picture: 'https://x/y.png', emailVerified: true });
    expect(JSON.stringify(u)).not.toContain('tok');
  });
  it('falls back to the e-mail as the name and rejects a profile without id or e-mail', async () => {
    expect((await fetchProfile('t', (async () => json({ sub: '1', email: 'x@y.z' })) as unknown as typeof fetch))?.name).toBe('x@y.z');
    expect(await fetchProfile('t', (async () => json({ email: 'x@y.z' })) as unknown as typeof fetch)).toBeNull();
    expect(await fetchProfile('t', (async () => json({}, 401)) as unknown as typeof fetch)).toBeNull();
  });
  it('is signed out at start, and signing out when already signed out notifies nobody', () => {
    const cb = vi.fn();
    const off = onAuthChange(cb);
    expect(authUser()).toBeNull();
    signOut();
    expect(cb).not.toHaveBeenCalled();
    off();
  });
  it('never touches browser storage (token and account stay in memory)', () => {
    const src = readFileSync('src/utils/authRuntime.ts', 'utf8').replace(/\/\/.*$/gm, '');
    expect(src).not.toMatch(/localStorage|sessionStorage|indexedDB|kvStore/);
  });
});
