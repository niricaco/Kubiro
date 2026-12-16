// "Sign in with Google": who is using Kubiro. Scopes are only openid, email and profile (no Drive, no other data).
// The access token and the profile live in memory only: nothing is written to localStorage or IndexedDB, so a
// reload signs out (one click signs in again). Modules see the result through kubiro.auth (extension API).
import { googleClientId } from '../config';
import type { AuthUser } from '../extensions/api';
import { loadGis, oauth, type TokenClient } from './googleGis';

export const AUTH_SCOPE = 'openid email profile';
const USERINFO = 'https://www.googleapis.com/oauth2/v3/userinfo';

export const authAvailable = (): boolean => googleClientId !== null;

let user: AuthUser | null = null;
let token: string | null = null;
let client: TokenClient | null = null;
let pending: ((t: string | null) => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  for (const cb of [...listeners]) {
    try {
      cb();
    } catch (e) {
      console.warn('[auth] listener failed', e);
    }
  }
};

export const authUser = (): AuthUser | null => user;
export function onAuthChange(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

async function ensureClient(): Promise<TokenClient | null> {
  if (client) return client;
  if (!googleClientId || !(await loadGis())) return null;
  client = oauth()!.initTokenClient({
    client_id: googleClientId,
    scope: AUTH_SCOPE,
    callback: (r) => {
      pending?.(r.access_token ?? null);
      pending = null;
    },
    error_callback: () => {
      pending?.(null);
      pending = null;
    },
  });
  return client;
}

/** Reads the profile with the token. Exported for tests. */
export async function fetchProfile(accessToken: string, f: typeof fetch = fetch): Promise<AuthUser | null> {
  const r = await f(USERINFO, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!r.ok) return null;
  const j = (await r.json()) as { sub?: string; email?: string; name?: string; picture?: string; email_verified?: boolean };
  if (!j.sub || !j.email) return null;
  return { sub: j.sub, email: j.email, name: j.name || j.email, picture: j.picture, emailVerified: j.email_verified !== false };
}

/** From a click on "Sign in with Google". Resolves to the user, or null when cancelled or blocked. */
export async function signIn(): Promise<AuthUser | null> {
  const c = await ensureClient();
  if (!c) return null;
  const t = await new Promise<string | null>((resolve) => {
    const timer = window.setTimeout(() => finish(null), 120_000);
    const finish = (v: string | null) => {
      window.clearTimeout(timer);
      if (pending === finish) pending = null;
      resolve(v);
    };
    pending = finish;
    c.requestAccessToken({ prompt: '' });
  });
  if (!t) return null;
  let u: AuthUser | null = null;
  try {
    u = await fetchProfile(t);
  } catch {
    u = null;
  }
  if (!u) {
    oauth()?.revoke(t);
    return null;
  }
  token = t;
  user = u;
  emit();
  return u;
}

export function signOut(): void {
  if (token) oauth()?.revoke(token);
  token = null;
  if (user) {
    user = null;
    emit();
  }
}
