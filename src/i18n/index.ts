import i18n, { type BackendModule } from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './locales/en.json';

export const SUPPORTED_LANGUAGES = [
  'en', 'pl', 'de', 'fr', 'es', 'it', 'nl', 'pt-BR',
  'ru', 'ja', 'ko', 'zh-CN', 'zh-TW', 'ar', 'hi', 'bn', 'tr',
] as const;

export type SupportedLanguage = typeof SUPPORTED_LANGUAGES[number];

export const RTL_LANGUAGES: SupportedLanguage[] = ['ar'];

const localeModules = import.meta.glob<{ default: Record<string, unknown> }>([
  './locales/*.json',
  '!./locales/en.json',
]);

const lazyLocaleBackend: BackendModule = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    if (language === 'en') {
      callback(null, en);
      return;
    }

    const loader = localeModules[`./locales/${language}.json`];
    if (!loader) {
      callback(null, {});
      return;
    }

    loader()
      .then((mod) => callback(null, mod.default))
      .catch((err) => callback(err instanceof Error ? err : new Error(String(err)), null));
  },
};

i18n
  .use(lazyLocaleBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
    },
    partialBundledLanguages: true,
    fallbackLng: 'en',
    supportedLngs: SUPPORTED_LANGUAGES as unknown as string[],
    interpolation: {
      escapeValue: false, // React already escapes
    },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: 'my-purchases-language',
      caches: ['localStorage'],
    },
  });

// Update document direction for RTL languages
export function updateDocumentDirection(language: string): void {
  const isRTL = RTL_LANGUAGES.includes(language as SupportedLanguage);
  document.documentElement.dir = isRTL ? 'rtl' : 'ltr';
  document.documentElement.lang = language;
}

// Set initial direction
updateDocumentDirection(i18n.language);

// Update direction on language change
i18n.on('languageChanged', updateDocumentDirection);

export default i18n;
