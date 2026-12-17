#!/usr/bin/env node
// Checks the desktop auto-update manifests (latest*.yml from electron-builder) before a release is published:
// the version is the one being released and newer than the last release, and every installer they point to is
// present with the same size and SHA-512 that the installed apps' updater will verify.
//
//   node scripts/check-update-manifest.mjs <artifacts dir> <version> [previous version]
//
// Fails (exit 1) on any problem, so a release the installed apps could not update to is never published.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Platforms whose installed app updates itself; their manifest must exist.
export const REQUIRED_MANIFESTS = ['latest.yml', 'latest-linux.yml'];

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');

/** Reads the parts of an electron-builder update manifest that the updater uses: version and files. */
export function parseManifest(text) {
  const out = { version: '', files: [] };
  let inFiles = false;
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const top = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    if (top) {
      inFiles = top[1] === 'files';
      if (top[1] === 'version') out.version = unquote(top[2]);
      continue;
    }
    if (!inFiles) continue;
    const item = /^\s*-\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    const field = /^\s+([A-Za-z0-9_]+):\s*(.*)$/.exec(raw);
    if (item) {
      current = {};
      out.files.push(current);
      current[item[1]] = unquote(item[2]);
    } else if (field && current) {
      current[field[1]] = unquote(field[2]);
    }
  }
  return out;
}

/** -1, 0 or 1, comparing plain x.y.z versions (pre-release suffixes count as lower than the release). */
export function compareVersions(a, b) {
  const split = (v) => {
    const [core, pre] = String(v).replace(/^v/, '').split('-', 2);
    return { nums: core.split('.').map((n) => Number(n) || 0), pre };
  };
  const x = split(a);
  const y = split(b);
  for (let i = 0; i < 3; i++) {
    if ((x.nums[i] ?? 0) !== (y.nums[i] ?? 0)) return (x.nums[i] ?? 0) < (y.nums[i] ?? 0) ? -1 : 1;
  }
  if (x.pre && !y.pre) return -1;
  if (!x.pre && y.pre) return 1;
  return 0;
}

/** Returns a list of problems (empty when the release is safe to publish). */
export function checkManifests(dir, version, previous = '') {
  const problems = [];
  if (previous && compareVersions(version, previous) <= 0) {
    problems.push(`version ${version} is not newer than the last release ${previous}; installed apps would not update`);
  }
  const names = existsSync(dir) ? readdirSync(dir).filter((n) => /^latest.*\.yml$/.test(n)) : [];
  for (const required of REQUIRED_MANIFESTS) {
    if (!names.includes(required)) problems.push(`${required} is missing`);
  }
  for (const name of names) {
    const manifest = parseManifest(readFileSync(join(dir, name), 'utf8'));
    if (manifest.version !== version) {
      problems.push(`${name}: version ${manifest.version || '(none)'} instead of ${version}`);
    }
    if (manifest.files.length === 0) problems.push(`${name}: lists no files`);
    for (const file of manifest.files) {
      const path = join(dir, file.url ?? '');
      if (!file.url || !existsSync(path)) {
        problems.push(`${name}: ${file.url ?? '(no url)'} is not among the release files`);
        continue;
      }
      if (file.size && Number(file.size) !== statSync(path).size) {
        problems.push(`${name}: ${file.url} size ${statSync(path).size} differs from the manifest (${file.size})`);
      }
      const sha = createHash('sha512').update(readFileSync(path)).digest('base64');
      if (file.sha512 !== sha) problems.push(`${name}: ${file.url} SHA-512 differs from the manifest`);
    }
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, version, previous] = process.argv.slice(2);
  if (!dir || !version) {
    console.error('usage: check-update-manifest.mjs <artifacts dir> <version> [previous version]');
    process.exit(2);
  }
  const problems = checkManifests(dir, version.replace(/^v/, ''), (previous ?? '').replace(/^v/, ''));
  if (problems.length) {
    for (const p of problems) console.error(`::error::${p}`);
    process.exit(1);
  }
  console.log(`Update manifests OK for ${version}${previous ? ` (newer than ${previous})` : ''}.`);
}
