import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkManifests, compareVersions, parseManifest } from '../../scripts/check-update-manifest.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function release(version: string, opts: { badSha?: boolean; skipLinux?: boolean; manifestVersion?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kubiro-release-'));
  dirs.push(dir);
  const write = (manifest: string, installer: string, body: string) => {
    writeFileSync(join(dir, installer), body);
    const sha = opts.badSha ? 'AAAA' : createHash('sha512').update(body).digest('base64');
    writeFileSync(
      join(dir, manifest),
      [
        `version: ${opts.manifestVersion ?? version}`,
        'files:',
        `  - url: ${installer}`,
        `    sha512: ${sha}`,
        `    size: ${Buffer.byteLength(body)}`,
        `path: ${installer}`,
        `sha512: ${sha}`,
        "releaseDate: '2026-12-17T16:00:00.000Z'",
        '',
      ].join('\n'),
    );
  };
  write('latest.yml', `Kubiro-Setup-${version}.exe`, 'windows installer');
  if (!opts.skipLinux) write('latest-linux.yml', `Kubiro-${version}.AppImage`, 'linux app image');
  return dir;
}

describe('desktop update manifest check', () => {
  it('reads version and files from an electron-builder manifest', () => {
    const m = parseManifest("version: 1.2.3\nfiles:\n  - url: a.exe\n    sha512: xyz\n    size: 5\npath: a.exe\nreleaseDate: '2026'\n");
    expect(m.version).toBe('1.2.3');
    expect(m.files).toEqual([{ url: 'a.exe', sha512: 'xyz', size: '5' }]);
  });

  it('accepts a complete release that is newer than the last one', () => {
    expect(checkManifests(release('1.75.0'), '1.75.0', '1.74.1')).toEqual([]);
  });

  it('rejects a release that is not newer than the last one', () => {
    expect(checkManifests(release('1.74.1'), '1.74.1', '1.74.1').join()).toMatch(/not newer/);
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
  });

  it('rejects a checksum the updater would refuse', () => {
    expect(checkManifests(release('1.75.0', { badSha: true }), '1.75.0').join()).toMatch(/SHA-512/);
  });

  it('rejects a missing platform manifest or a wrong version inside it', () => {
    expect(checkManifests(release('1.75.0', { skipLinux: true }), '1.75.0').join()).toMatch(/latest-linux\.yml is missing/);
    expect(checkManifests(release('1.75.0', { manifestVersion: '1.74.0' }), '1.75.0').join()).toMatch(/instead of 1\.75\.0/);
  });
});
