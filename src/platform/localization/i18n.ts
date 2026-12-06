import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { useSettings, type Language } from '../settings/settings-store';
import { syncAddress } from './page-language';
import en from './locales/en.json';
import es from './locales/es.json';
import nl from './locales/nl.json';
import zhTW from './locales/zh-TW.json';

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: 'English',
  'zh-TW': '繁體中文',
  nl: 'Nederlands',
  es: 'Español',
};

/**
 * Each player picks a language independently. Only language-independent IDs travel
 * between browsers; all text is produced here, locally.
 */
export function initI18n(): typeof i18next {
  const language = useSettings.getState().language;
  void i18next.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      'zh-TW': { translation: zhTW },
      nl: { translation: nl },
      es: { translation: es },
    },
    lng: language,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  document.documentElement.lang = language;
  syncAddress(language);
  useSettings.subscribe((state, previous) => {
    if (state.language === previous.language) return;
    void i18next.changeLanguage(state.language);
    document.documentElement.lang = state.language;
    syncAddress(state.language);
  });
  return i18next;
}
