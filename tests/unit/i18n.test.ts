import { describe, expect, it } from 'vitest';
import { en } from '../../src/i18n/en';
import { hu } from '../../src/i18n/hu';

const keys = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object'
    ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, p + k + '.'))
    : [p.slice(0, -1)];

describe('i18n', () => {
  it('en and hu define exactly the same keys', () => {
    const e = new Set(keys(en));
    const h = new Set(keys(hu));
    expect([...e].filter((k) => !h.has(k))).toEqual([]);
    expect([...h].filter((k) => !e.has(k))).toEqual([]);
  });
});

const flat = (o: unknown, p = ''): [string, string][] =>
  o && typeof o === 'object'
    ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, p + k + '.'))
    : [[p.slice(0, -1), String(o)]];

// Hungarian values that are deliberately the same as the English: brand names, product names and technical
// terms. Any other key whose Hungarian text equals the English one is an untranslated string.
const SAME_IN_HU = new Set([
  'appName',
  'cloud.placeholder',
  'viewport.quantitiesHeaders.4', // GlobalId
  'viewport.camIso', // 3D
  'inspector.guid', // ID / GUID:
  'modules.cloud.name',
  'modules.sprinkler.name',
  'modules.stock.name',
  'modules.thermal.name',
  'help.sponsors', // GitHub Sponsors
  'help.kofi', // Ko-fi
  'pwa.kinds.mac-x64', // macOS, Intel
  'pwa.kinds.linux-deb', // Linux .deb (Debian, Ubuntu)
  'split.persp', // 3D
  'drive.chipDone', // Drive ✓
  'compare.textChanged', // {from} → {to}
]);

describe('i18n Hungarian text', () => {
  it('no Hungarian string is left in English unless it is a deliberate brand or technical term', () => {
    const h = new Map(flat(hu));
    const untranslated = flat(en)
      .filter(([k, v]) => h.get(k) === v && !SAME_IN_HU.has(k))
      .map(([k]) => k);
    expect(untranslated).toEqual([]);
  });
});
