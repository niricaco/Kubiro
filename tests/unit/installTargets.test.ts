import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import {
  classifyAsset,
  desktopDownloads,
  detectDevice,
  guessAppleSilicon,
  recommendedKinds,
} from '../../src/utils/installTargets';

const require = createRequire(import.meta.url);
const { newerThan, canSelfUpdate } = require('../../electron/updates.cjs');

describe('detectDevice', () => {
  it('recognises the common platforms and browsers', () => {
    expect(detectDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toEqual({ os: 'windows', browser: 'edge' });
    expect(detectDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0')).toEqual({ os: 'windows', browser: 'firefox' });
    expect(detectDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15')).toEqual({ os: 'mac', browser: 'safari' });
    expect(detectDevice('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toEqual({ os: 'linux', browser: 'chrome' });
    expect(detectDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1')).toEqual({ os: 'ios', browser: 'chrome' });
    expect(detectDevice('Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36')).toEqual({ os: 'android', browser: 'samsung' });
  });

  it('treats an iPad that reports a Mac user agent as iOS', () => {
    const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
    expect(detectDevice(ua, 5).os).toBe('ios');
    expect(detectDevice(ua, 0).os).toBe('mac');
  });
});

describe('release assets', () => {
  const asset = (name: string) => ({ name, browser_download_url: `https://example.test/${name}`, size: 100 * 1048576 });
  const assets = [
    'latest.yml',
    'Kubiro-1.60.0-win-x64-Setup.exe.blockmap',
    'Kubiro-1.60.0-linux-x86_64.AppImage',
    'Kubiro-1.60.0-mac-arm64.dmg',
    'Kubiro-1.60.0-win-x64-Portable.exe',
    'Kubiro-1.60.0-win-x64-Setup.exe',
    'Kubiro-1.60.0-mac-x64.dmg',
    'Kubiro-1.60.0-linux-amd64.deb',
  ].map(asset);

  it('classifies installers and skips update metadata', () => {
    expect(classifyAsset('latest-mac.yml')).toBeNull();
    expect(classifyAsset('x.exe.blockmap')).toBeNull();
    expect(classifyAsset('Kubiro-1.60.0-mac-arm64.dmg')).toBe('mac-arm64');
    expect(classifyAsset('Kubiro-1.60.0-mac-x64.dmg')).toBe('mac-x64');
  });

  it('lists every platform once, in a fixed order', () => {
    expect(desktopDownloads(assets).map((d) => d.kind)).toEqual([
      'win-setup',
      'win-portable',
      'mac-arm64',
      'mac-x64',
      'linux-appimage',
      'linux-deb',
    ]);
  });

  it('recommends downloads per platform', () => {
    expect(recommendedKinds('windows', null)).toEqual(['win-setup', 'win-portable']);
    expect(recommendedKinds('mac', true)).toEqual(['mac-arm64']);
    expect(recommendedKinds('mac', null)).toEqual(['mac-arm64', 'mac-x64']);
    expect(recommendedKinds('ios', null)).toEqual([]);
  });

  it('guesses Apple Silicon from the WebGL renderer', () => {
    expect(guessAppleSilicon('ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)')).toBe(true);
    expect(guessAppleSilicon('ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics 655, OpenGL 4.1)')).toBe(false);
    expect(guessAppleSilicon('Apple GPU')).toBeNull();
  });
});

describe('desktop updater helpers', () => {
  it('compares versions', () => {
    expect(newerThan('1.60.0', '1.59.9')).toBe(true);
    expect(newerThan('v2.0.0', '1.99.0')).toBe(true);
    expect(newerThan('1.59.1', '1.59.1')).toBe(false);
    expect(newerThan('1.59.0', '1.59.1')).toBe(false);
  });

  it('self-updates only the Windows installer and the AppImage', () => {
    expect(canSelfUpdate('win32', {})).toBe(true);
    expect(canSelfUpdate('win32', { PORTABLE_EXECUTABLE_DIR: 'D:\\' })).toBe(false);
    expect(canSelfUpdate('linux', { APPIMAGE: '/x/Kubiro.AppImage' })).toBe(true);
    expect(canSelfUpdate('linux', {})).toBe(false);
    expect(canSelfUpdate('darwin', {})).toBe(false);
  });
});
