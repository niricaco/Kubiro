import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Opts = { isDev: boolean; indexPath: string };
type RequestHandler = (wc: unknown, permission: string, cb: (ok: boolean) => void, details: { requestingUrl?: string }) => void;
type CheckHandler = (wc: unknown, permission: string, origin: string, details: { requestingUrl?: string }) => boolean;
const { ALLOWED_PERMISSIONS, isPermissionAllowed, setupPermissions } = require('../../electron/permissions.cjs') as {
  ALLOWED_PERMISSIONS: string[];
  isPermissionAllowed: (permission: string, url: unknown, o: Opts) => boolean;
  setupPermissions: (session: unknown, o: Opts) => void;
};

const index = path.join(os.tmpdir(), 'Kubiro', 'resources', 'app', 'dist', 'index.html');
const appUrl = pathToFileURL(index).href;
const o = { isDev: false, indexPath: index };

describe('desktop: what the window may ask the system for', () => {
  it('the app page gets only the permissions the app uses', () => {
    expect(ALLOWED_PERMISSIONS.slice().sort()).toEqual(['clipboard-sanitized-write', 'fileSystem', 'fullscreen', 'pointerLock']);
    for (const p of ALLOWED_PERMISSIONS) expect(isPermissionAllowed(p, appUrl + '#x', o), p).toBe(true);
    for (const p of ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture', 'midi', 'midiSysex', 'openExternal', 'hid', 'serial', 'usb', 'idle-detection', 'window-management', 'unknown', '']) {
      expect(isPermissionAllowed(p, appUrl, o), p).toBe(false);
    }
  });
  it('a page or frame from anywhere else gets nothing', () => {
    for (const url of ['https://example.com/', pathToFileURL(path.join(path.dirname(index), 'other.html')).href, 'http://localhost:3000/', '', undefined, null]) {
      for (const p of ALLOWED_PERMISSIONS) expect(isPermissionAllowed(p, url, o), `${p} ${String(url)}`).toBe(false);
    }
  });
  it('both handlers are installed on the session and answer from the same rule', () => {
    let request: RequestHandler | undefined;
    let check: CheckHandler | undefined;
    let device: (() => boolean) | undefined;
    setupPermissions(
      {
        setPermissionRequestHandler: (h: RequestHandler) => (request = h),
        setPermissionCheckHandler: (h: CheckHandler) => (check = h),
        setDevicePermissionHandler: (h: () => boolean) => (device = h),
      },
      o,
    );
    const ask = (permission: string, details: { requestingUrl?: string }, wc: unknown = { getURL: () => appUrl }) => {
      let answer: boolean | undefined;
      request!(wc, permission, (ok) => (answer = ok), details);
      return answer;
    };
    expect(ask('fullscreen', {})).toBe(true);
    expect(ask('media', {})).toBe(false);
    expect(ask('fullscreen', { requestingUrl: 'https://example.com/frame' })).toBe(false);
    expect(ask('fullscreen', {}, null)).toBe(false);
    expect(check!({ getURL: () => appUrl }, 'pointerLock', 'file:///', {})).toBe(true);
    expect(check!(null, 'pointerLock', 'file:///', {})).toBe(false);
    expect(check!({ getURL: () => appUrl }, 'geolocation', 'file:///', {})).toBe(false);
    expect(device!()).toBe(false);
  });
});
