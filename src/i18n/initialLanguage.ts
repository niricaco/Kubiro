/**
 * Which language the app starts in. Order: a language the user picked in the app (stored in this browser),
 * then `?lang=` from the link (used for this visit only, not stored), then Hungarian in a browser or on a computer whose
 * first language is Hungarian, else English.
 */
export type LangCode = 'en' | 'hu';

/** Only explicit picks in the app are stored here. */
export const LANG_STORAGE_KEY = 'kubiro_lang_user';
/** Written on every visit by 1.39 and earlier, so it cannot tell a real pick from the default. Removed on startup. */
export const LEGACY_LANG_KEY = 'kubiro_lang';

export function parseLang(value: string | null | undefined): LangCode | null {
  return value === 'en' || value === 'hu' ? value : null;
}

export function readLangParam(search: string): LangCode | null {
  try {
    return parseLang(new URLSearchParams(search).get('lang')?.trim().toLowerCase());
  } catch {
    return null;
  }
}

/** The app's language for the first language of the browser ("hu", "hu-HU"); null when it is one the app does not have. */
export function languageOfBrowser(preferred: readonly string[] | undefined): LangCode | null {
  return parseLang(preferred?.[0]?.trim().toLowerCase().split('-')[0]);
}

export function resolveInitialLanguage(stored: string | null, urlParam: string | null, browser: string | null = null): LangCode {
  return parseLang(stored) ?? parseLang(urlParam) ?? parseLang(browser) ?? 'en';
}

export function readStoredLanguage(): LangCode | null {
  try {
    return parseLang(localStorage.getItem(LANG_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Removes the pre-1.40 language value (it was written on every visit, so it is not a real choice). */
export function removeLegacyLanguage(): void {
  try {
    localStorage.removeItem(LEGACY_LANG_KEY);
  } catch {
    // ignore
  }
}

/** Called only for an explicit choice in the app, never for the browser's language, the default or a `?lang=` link. */
export function storeLanguage(lang: LangCode): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // ignore: private mode or a blocked storage just means the choice is not remembered
  }
}
