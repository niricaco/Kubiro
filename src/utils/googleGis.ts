// Google Identity Services script, shared by the Drive back-up and "Sign in with Google".
const GIS = 'https://accounts.google.com/gsi/client';

export interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}
export interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
export interface GoogleOauth {
  initTokenClient(c: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}
export const oauth = (): GoogleOauth | undefined =>
  (globalThis as unknown as { google?: { accounts?: { oauth2?: GoogleOauth } } }).google?.accounts?.oauth2;

let loading: Promise<boolean> | null = null;
export function loadGis(): Promise<boolean> {
  if (oauth()) return Promise.resolve(true);
  if (loading) return loading;
  loading = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = GIS;
    s.async = true;
    s.onload = () => resolve(!!oauth());
    s.onerror = () => {
      loading = null;
      resolve(false);
    };
    document.head.appendChild(s);
  });
  return loading;
}
