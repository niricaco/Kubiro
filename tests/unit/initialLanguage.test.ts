import { describe, expect, it } from 'vitest';
import { parseLang, readLangParam, resolveInitialLanguage } from '../../src/i18n/initialLanguage';

describe('resolveInitialLanguage', () => {
  it('defaults to English', () => {
    expect(resolveInitialLanguage(null, null)).toBe('en');
  });

  it('uses the link language when nothing was picked in the app', () => {
    expect(resolveInitialLanguage(null, 'hu')).toBe('hu');
  });

  it('prefers the stored pick over the link', () => {
    expect(resolveInitialLanguage('en', 'hu')).toBe('en');
    expect(resolveInitialLanguage('hu', 'en')).toBe('hu');
  });

  it('ignores invalid stored or link values', () => {
    expect(resolveInitialLanguage('de', 'fr')).toBe('en');
  });
});

describe('readLangParam', () => {
  it('reads lang from the query, case-insensitive', () => {
    expect(readLangParam('?lang=hu')).toBe('hu');
    expect(readLangParam('?open=x&lang=HU')).toBe('hu');
    expect(readLangParam('?lang=en&open=y')).toBe('en');
  });

  it('returns null for missing or unknown values', () => {
    expect(readLangParam('')).toBeNull();
    expect(readLangParam('?lang=de')).toBeNull();
    expect(parseLang(null)).toBeNull();
  });
});
