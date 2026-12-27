import { describe, expect, it } from 'vitest';
import { effectiveModuleLinks, parseModuleLinks, parseSafeLink, readUserModuleLinks, saveUserModuleLink } from '../../src/utils/moduleLinks';

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

describe('module links', () => {
  it('keeps only https links for the known modules', () => {
    const raw = JSON.stringify({ stock: 'https://example.com/stock', cloud: 'http://x.test', sprinkler: 'javascript:alert(1)', other: 'https://a.test' });
    expect(parseModuleLinks(raw)).toEqual({ stock: 'https://example.com/stock' });
  });

  it('knows the thermal module', () => {
    expect(parseModuleLinks(JSON.stringify({ thermal: 'https://example.com/t' }))).toEqual({ thermal: 'https://example.com/t' });
  });

  it('is empty for unset, blank or broken values', () => {
    expect(parseModuleLinks(undefined)).toEqual({});
    expect(parseModuleLinks('')).toEqual({});
    expect(parseModuleLinks('{not json')).toEqual({});
    expect(parseModuleLinks('[1,2]')).toEqual({});
  });

  it('rejects non-https addresses', () => {
    expect(parseSafeLink('https://ok.test/a')).toBe('https://ok.test/a');
    expect(parseSafeLink('http://ok.test')).toBeNull();
    expect(parseSafeLink('  ')).toBeNull();
    expect(parseSafeLink('nonsense')).toBeNull();
  });

  it('lets the user link override the build link, and an empty value removes the user link', () => {
    const store = memory();
    saveUserModuleLink('stock', 'https://mine.test/stock', store);
    expect(readUserModuleLinks(store)).toEqual({ stock: 'https://mine.test/stock' });
    expect(effectiveModuleLinks({ stock: 'https://build.test', cloud: 'https://c.test' }, readUserModuleLinks(store))).toEqual({
      stock: 'https://mine.test/stock',
      cloud: 'https://c.test',
    });
    saveUserModuleLink('stock', '', store);
    expect(readUserModuleLinks(store)).toEqual({});
  });

  it('does not store an invalid user link', () => {
    const store = memory();
    saveUserModuleLink('cloud', 'http://plain.test', store);
    expect(readUserModuleLinks(store)).toEqual({});
  });
});
