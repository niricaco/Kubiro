import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { setupUpdates, shouldOffer, choiceAfter, REMIND_AFTER_MS } = require('../../electron/updates.cjs');

const DAY = 24 * 60 * 60 * 1000;

describe('desktop update offer: skip this version / remind me in a week', () => {
  it('a skipped version stays quiet, a newer one is offered again', () => {
    const c = choiceAfter('skip', '1.84.0', 0);
    expect(shouldOffer('1.84.0', c, 0)).toBe(false);
    expect(shouldOffer('1.83.9', c, 0)).toBe(false);
    expect(shouldOffer('1.84.1', c, 0)).toBe(true);
  });
  it('"remind me in a week" stays quiet about any update for 7 days', () => {
    const c = choiceAfter('week', '1.84.0', 1000);
    expect(REMIND_AFTER_MS).toBe(7 * DAY);
    expect(shouldOffer('1.85.0', c, 1000 + 6 * DAY)).toBe(false);
    expect(shouldOffer('1.85.0', c, 1000 + 7 * DAY)).toBe(true);
  });
  it('"Later" and "Restart now" clear an earlier choice', () => {
    expect(choiceAfter('later', '1.84.0', 0)).toEqual({});
    expect(choiceAfter('now', '1.84.0', 0)).toEqual({});
  });
});

describe('desktop update flow (electron-updater faked)', () => {
  let dir: string;
  let updater: EventEmitter & { autoDownload?: boolean; autoInstallOnAppQuit?: boolean; checkForUpdates: () => Promise<void>; quitAndInstall: ReturnType<typeof vi.fn> };
  const start = (response: number) => {
    const dialog = { showMessageBox: vi.fn(async (_opts: { buttons: string[] }) => ({ response })) };
    setupUpdates({ app: { getVersion: () => '1.83.0', getPath: () => dir }, dialog, shell: {}, net: {}, getWindow: () => null, updater, selfUpdate: true });
    return dialog;
  };
  const downloaded = async () => {
    updater.emit('update-downloaded', { version: '1.84.0' });
    await new Promise((r) => setTimeout(r, 0));
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kubiro-upd-'));
    updater = Object.assign(new EventEmitter(), { checkForUpdates: async () => undefined, quitAndInstall: vi.fn() });
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('"Restart now" installs silently and starts Kubiro again (no installer questions)', async () => {
    const dialog = start(0);
    await downloaded();
    expect(dialog.showMessageBox.mock.calls[0][0].buttons).toEqual(['Restart now', 'Later', 'Remind me in a week', 'Skip this version']);
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  });
  it('"Skip this version" is remembered: the next start neither asks nor installs it on close', async () => {
    start(3);
    await downloaded();
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    // next run of the app
    updater = Object.assign(new EventEmitter(), { checkForUpdates: async () => undefined, quitAndInstall: vi.fn() });
    const again = start(0);
    await downloaded();
    expect(again.showMessageBox).not.toHaveBeenCalled();
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('"Later" keeps installing on close', async () => {
    start(1);
    await downloaded();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });
});

describe('KUBIRO_NO_UPDATE=1 (used by test runs that start the installed app)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kubiro-upd-off-'));
  const app = { getVersion: () => '1.83.0', getPath: () => dir };
  afterEach(() => vi.useRealTimers());
  const run = (env: Record<string, string | undefined>, selfUpdate: boolean) => {
    vi.useFakeTimers();
    const updater: EventEmitter & { autoInstallOnAppQuit?: boolean; checkForUpdates: ReturnType<typeof vi.fn>; quitAndInstall: ReturnType<typeof vi.fn> } = Object.assign(new EventEmitter(), { checkForUpdates: vi.fn(async () => undefined), quitAndInstall: vi.fn() });
    const net = { fetch: vi.fn(async () => ({ ok: false })) };
    const dialog = { showMessageBox: vi.fn(async () => ({ response: 0 })) };
    setupUpdates({ app, dialog, shell: {}, net, getWindow: () => null, updater, selfUpdate, env });
    vi.advanceTimersByTime(7 * 60 * 60 * 1000);
    updater.emit('update-downloaded', { version: '9.9.9' });
    return { updater, net, dialog };
  };
  it('neither checks, downloads, asks nor installs', async () => {
    for (const selfUpdate of [true, false]) {
      const { updater, net, dialog } = run({ KUBIRO_NO_UPDATE: '1' }, selfUpdate);
      await Promise.resolve();
      expect(updater.checkForUpdates).not.toHaveBeenCalled();
      expect(net.fetch).not.toHaveBeenCalled();
      expect(dialog.showMessageBox).not.toHaveBeenCalled();
      expect(updater.quitAndInstall).not.toHaveBeenCalled();
      expect(updater.autoInstallOnAppQuit).toBeUndefined();
    }
  });
  it('leaves updates on for everyone else (unset, empty or another value)', () => {
    for (const env of [{} as Record<string, string | undefined>, { KUBIRO_NO_UPDATE: '' }, { KUBIRO_NO_UPDATE: '0' }]) {
      const { updater } = run(env, true);
      expect(updater.checkForUpdates).toHaveBeenCalled();
      expect(updater.autoInstallOnAppQuit).toBe(true);
    }
  });
});
