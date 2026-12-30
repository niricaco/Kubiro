import { describe, expect, it } from 'vitest';
import { languageOfBrowser, parseLang, readLangParam, resolveInitialLanguage } from '../../src/i18n/initialLanguage';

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

  it('starts in Hungarian when that is the first language of the browser; a pick and a link come first', () => {
    const start = (languages: string[], stored: string | null = null, link: string | null = null) => resolveInitialLanguage(stored, link, languageOfBrowser(languages));
    expect([start(['hu']), start(['hu-HU', 'en-US']), start(['HU-hu'])]).toEqual(['hu', 'hu', 'hu']);
    expect([start(['en-US', 'hu']), start(['de-DE', 'hu']), start(['hup']), start([]), start([''])]).toEqual(['en', 'en', 'en', 'en', 'en']);
    expect([start(['hu'], 'en'), start(['hu'], null, 'en'), start(['en'], null, 'hu')]).toEqual(['en', 'en', 'hu']);
    expect(languageOfBrowser(undefined)).toBeNull();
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
