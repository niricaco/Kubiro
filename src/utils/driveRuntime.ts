// Browser side of the Google Drive back-up: sign-in with Google Identity Services, the real queue, and the triggers
// that upload (a new export, coming back online, the app returning to the front, a timer while files wait).
import { googleClientId } from '../config';
import { DRIVE_SCOPE, DriveBackup } from './driveBackup';
import { kvStore } from './kvStore';
import { onExported } from './exportFile';

const ENABLED = 'kubiro_drive_enabled';
const META = 'kubiro_drive_meta';
const GIS = 'https://accounts.google.com/gsi/client';

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
}
interface GoogleOauth {
  initTokenClient(c: {
    client_id: string;
    scope: string;
    callback: (r: TokenResponse) => void;
    error_callback?: (e: { type?: string }) => void;
  }): TokenClient;
  revoke(token: string, done?: () => void): void;
}
const oauth = (): GoogleOauth | undefined => (globalThis as unknown as { google?: { accounts?: { oauth2?: GoogleOauth } } }).google?.accounts?.oauth2;

export const driveAvailable = (): boolean => googleClientId !== null;
export const driveEnabled = (): boolean => {
  try {
    return localStorage.getItem(ENABLED) === '1';
  } catch {
    return false;
  }
};

const metaStore = {
  read(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(META) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  },
  get(k: string) {
    return this.read()[k] ?? null;
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(META, JSON.stringify({ ...this.read(), [k]: v }));
    } catch {
      // ids are looked up again
    }
  },
  remove(k: string) {
    const m = this.read();
    delete m[k];
    try {
      localStorage.setItem(META, JSON.stringify(m));
    } catch {
      // nothing
    }
  },
};

let token: { value: string; exp: number } | null = null;
let client: TokenClient | null = null;
let lastSilent = 0;
let pending: { resolve: (t: string | null) => void } | null = null;

function loadGis(): Promise<boolean> {
  if (oauth()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = GIS;
    s.async = true;
    s.onload = () => resolve(!!oauth());
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

async function ensureClient(): Promise<TokenClient | null> {
  if (client) return client;
  if (!googleClientId || !(await loadGis())) return null;
  client = oauth()!.initTokenClient({
    client_id: googleClientId,
    scope: DRIVE_SCOPE,
    callback: (r) => {
      if (r.access_token) token = { value: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 };
      pending?.resolve(r.access_token ? r.access_token : null);
      pending = null;
    },
    error_callback: () => {
      pending?.resolve(null);
      pending = null;
    },
  });
  return client;
}

/** Asks Google for a token. `interactive` (from a click) may open the sign-in/consent window; otherwise it only renews silently. */
async function requestToken(interactive: boolean): Promise<string | null> {
  const c = await ensureClient();
  if (!c) return null;
  return new Promise((resolve) => {
    const finish = (t: string | null) => {
      window.clearTimeout(timer);
      if (pending?.resolve === finish) pending = null;
      resolve(t);
    };
    const timer = window.setTimeout(() => finish(null), interactive ? 120_000 : 8_000);
    pending = { resolve: finish };
    c.requestAccessToken({ prompt: interactive ? (token ? '' : 'consent') : '' });
  });
}

const backup = new DriveBackup({
  fetch: (...a) => fetch(...a),
  getToken: async () => {
    if (token && token.exp - 60_000 > Date.now()) return token.value;
    // a renewal without a click may open (or be blocked as) a pop-up: tried at most once every 10 minutes,
    // otherwise the status asks for a tap on "Sign in again"
    if (!driveEnabled() || Date.now() - lastSilent < 600_000) return null;
    lastSilent = Date.now();
    return requestToken(false);
  },
  clearToken: () => {
    token = null;
  },
  queue: kvStore('kubiro_drive_queue', 'items'),
  meta: metaStore,
  isOnline: () => navigator.onLine !== false,
  now: () => Date.now(),
});

export const driveBackup = backup;

/** From a click on "Connect Google Drive". */
export async function connectDrive(): Promise<boolean> {
  const t = await requestToken(true);
  if (!t) return false;
  try {
    localStorage.setItem(ENABLED, '1');
  } catch {
    // stays on for this visit only
  }
  startTriggers();
  void backup.flush();
  return true;
}

export function disconnectDrive(): void {
  if (token) oauth()?.revoke(token.value);
  token = null;
  try {
    localStorage.removeItem(ENABLED);
  } catch {
    // nothing
  }
}

/** Re-sign in after the token ran out (a click is needed, then the waiting files go up). */
export const reconnectDrive = connectDrive;

let started = false;
function startTriggers(): void {
  if (started || !googleClientId) return;
  started = true;
  const go = () => {
    if (driveEnabled()) void backup.flush();
  };
  window.addEventListener('online', go);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && go());
  window.setInterval(() => document.visibilityState === 'visible' && go(), 60_000);
  onExported((f) => {
    if (!driveEnabled()) return;
    void backup.enqueue({ name: f.name, mime: f.mime, blob: f.blob, source: f.source ?? 'General' }).then(go);
  });
}

/** Call once at start: when the user connected earlier, uploading resumes by itself. */
export function initDrive(): void {
  if (!googleClientId) return;
  void backup.refreshCounts();
  if (driveEnabled()) {
    backup.subscribe(() => undefined); // keeps the status object warm
    startTriggers();
    void backup.flush();
  }
}

/** The current markup of one drawing, kept up to date in Drive as a small JSON file (replaced in place). */
// (queued at once, so nothing is lost; uploaded a few seconds after the last stroke, not after every one)
let markupTimer: number | undefined;
export function backupMarkupState(source: string, items: unknown[], key = source): void {
  if (!googleClientId || !driveEnabled()) return;
  const blob = new Blob([JSON.stringify({ kubiro: 'markup', source, savedAt: new Date().toISOString(), items })], { type: 'application/json' });
  void backup.enqueue({ name: `${source}.kubiro-markup.json`, mime: 'application/json', blob, source, replaceKey: `markup:${key}` }).then(() => {
    window.clearTimeout(markupTimer);
    markupTimer = window.setTimeout(() => void backup.flush(), document.visibilityState === 'hidden' ? 0 : 4000);
  });
}
