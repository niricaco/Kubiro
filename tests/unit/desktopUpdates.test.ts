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

/** The window and the channel to it, as Electron gives them to the main process. */
const fakeWindow = () => {
  const ipc = Object.assign(new EventEmitter(), { handle: vi.fn() });
  const send = vi.fn();
  const win = { isDestroyed: () => false, webContents: { send } };
  return {
    ipcMain: ipc,
    getWindow: () => win,
    send,
    answer: (a: unknown) => ipc.emit('update-answer', {}, a),
    /** what the window gets when it asks (it may start after the update was found) */
    asked: () => ipc.handle.mock.calls.find(([c]) => c === 'update-state')![1](),
  };
};

describe('desktop update flow (electron-updater faked)', () => {
  let dir: string;
  let updater: EventEmitter & { autoDownload?: boolean; autoInstallOnAppQuit?: boolean; checkForUpdates: () => Promise<void>; quitAndInstall: ReturnType<typeof vi.fn> };
  const newUpdater = () => Object.assign(new EventEmitter(), { checkForUpdates: async () => undefined, quitAndInstall: vi.fn() });
  const start = () => {
    const w = fakeWindow();
    setupUpdates({ app: { getVersion: () => '1.83.0', getPath: () => dir }, shell: {}, net: {}, ipcMain: w.ipcMain, getWindow: w.getWindow, updater, selfUpdate: true });
    return w;
  };
  const downloaded = (version = '1.84.0') => updater.emit('update-downloaded', { version });
  beforeEach(() => {
    vi.useFakeTimers();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kubiro-upd-'));
    updater = newUpdater();
  });
  afterEach(() => {
    vi.useRealTimers();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('a downloaded update is only told to the window; unanswered, it is installed on close', () => {
    const w = start();
    expect(w.asked()).toBeNull();
    downloaded();
    const state = { kind: 'install', version: '1.84.0', current: '1.83.0' };
    expect(w.send.mock.calls).toEqual([['update-state', state]]);
    expect(w.asked()).toEqual(state);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    downloaded(); // the next check finds the same version
    expect(w.send).toHaveBeenCalledTimes(1);
  });
  it('"Restart now" installs silently and starts Kubiro again (no installer questions)', () => {
    const w = start();
    downloaded();
    w.answer('now');
    expect(updater.quitAndInstall).toHaveBeenCalledWith(true, true);
  });
  it('"Skip this version" is remembered: the next start neither tells nor installs it on close', () => {
    const w = start();
    downloaded();
    w.answer('skip');
    expect(w.asked()).toBeNull();
    expect(updater.autoInstallOnAppQuit).toBe(false);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    // a newer one in the same run is told, and installed on close again
    downloaded('1.85.0');
    expect(w.asked()).toMatchObject({ version: '1.85.0' });
    expect(updater.autoInstallOnAppQuit).toBe(true);
    // next run of the app
    updater = newUpdater();
    const again = start();
    downloaded();
    expect(again.send).not.toHaveBeenCalled();
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('"Remind me in a week" does not install on close', () => {
    const w = start();
    downloaded();
    w.answer('week');
    expect(updater.autoInstallOnAppQuit).toBe(false);
  });
  it('"Later" takes the notice away and keeps installing on close', () => {
    const w = start();
    downloaded();
    w.answer('later');
    expect(w.asked()).toBeNull();
    expect(updater.autoInstallOnAppQuit).toBe(true);
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
  });
  it('an answer without an update, or an unknown one, does nothing', () => {
    const w = start();
    w.answer('now');
    downloaded();
    w.answer('something');
    expect(updater.quitAndInstall).not.toHaveBeenCalled();
    expect(w.asked()).not.toBeNull();
  });
  it('a build that cannot update itself tells the new version and opens its page only when asked', async () => {
    const w = fakeWindow();
    const shell = { openExternal: vi.fn() };
    const url = 'https://github.com/niricaco/Kubiro/releases/tag/v1.84.0';
    const net = { fetch: async () => ({ ok: true, json: async () => ({ tag_name: 'v1.84.0', html_url: url }) }) };
    setupUpdates({ app: { getVersion: () => '1.83.0', getPath: () => dir }, shell, net, ipcMain: w.ipcMain, getWindow: w.getWindow, selfUpdate: false });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(w.asked()).toEqual({ kind: 'download', version: '1.84.0', current: '1.83.0' });
    expect(shell.openExternal).not.toHaveBeenCalled();
    w.answer('now');
    expect(shell.openExternal).toHaveBeenCalledWith(url);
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
    const w = fakeWindow();
    setupUpdates({ app, shell: {}, net, ipcMain: w.ipcMain, getWindow: w.getWindow, updater, selfUpdate, env });
    vi.advanceTimersByTime(7 * 60 * 60 * 1000);
    updater.emit('update-downloaded', { version: '9.9.9' });
    return { updater, net, send: w.send };
  };
  it('neither checks, downloads, tells nor installs', async () => {
    for (const selfUpdate of [true, false]) {
      const { updater, net, send } = run({ KUBIRO_NO_UPDATE: '1' }, selfUpdate);
      await Promise.resolve();
      expect(updater.checkForUpdates).not.toHaveBeenCalled();
      expect(net.fetch).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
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
