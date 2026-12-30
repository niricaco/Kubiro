import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { en } from './en';
import { hu } from './hu';
import { languageOfBrowser, readLangParam, readStoredLanguage, removeLegacyLanguage, resolveInitialLanguage, storeLanguage, type LangCode } from './initialLanguage';

export type Language = LangCode;

export function getInitialLanguage(): Language {
  removeLegacyLanguage();
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const preferred = typeof navigator === 'undefined' ? undefined : navigator.languages?.length ? navigator.languages : [navigator.language ?? ''];
  return resolveInitialLanguage(readStoredLanguage(), readLangParam(search), languageOfBrowser(preferred));
}

interface LanguageContextType {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: typeof en;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(getInitialLanguage);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  const setLang = useCallback((newLang: Language) => {
    storeLanguage(newLang);
    setLangState(newLang);
  }, []);

  const toggleLang = useCallback(() => {
    const next: Language = lang === 'en' ? 'hu' : 'en';
    storeLanguage(next);
    setLangState(next);
  }, [lang]);

  const t = lang === 'hu' ? hu : en;

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useTranslation(): LanguageContextType {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
}
