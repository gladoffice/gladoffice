import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@/locales/en.json';

/** `zh-TW` is generated from `zh-CN` with OpenCC at build time (scripts/generate-zh-tw.mjs). */
export const SUPPORTED_LANGUAGES = ['en', 'fr', 'zh-CN', 'zh-TW'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

function detectLanguage(): Language {
  try {
    const stored = localStorage.getItem('otp.language');
    if (stored && (SUPPORTED_LANGUAGES as readonly string[]).includes(stored)) {
      return stored as Language;
    }
  } catch {
    /* no storage */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language : 'en';
  if (/^zh-(TW|HK|MO|Hant)/i.test(nav)) return 'zh-TW';
  if (nav.startsWith('zh')) return 'zh-CN';
  if (nav.startsWith('fr')) return 'fr';
  return 'en';
}

const bundles = import.meta.glob<Record<string, unknown>>('/src/locales/*.json', {
  import: 'default',
});

async function loadBundle(lng: Language): Promise<Record<string, unknown>> {
  if (lng === 'en') return en;
  const loader = bundles[`/src/locales/${lng}.json`];
  if (!loader) return en;
  try {
    return await loader();
  } catch {
    return en;
  }
}

export async function changeLanguage(lng: Language): Promise<void> {
  if (!i18next.hasResourceBundle(lng, 'translation')) {
    i18next.addResourceBundle(lng, 'translation', await loadBundle(lng), true, true);
  }
  await i18next.changeLanguage(lng);
  try {
    localStorage.setItem('otp.language', lng);
  } catch {
    /* ignore */
  }
  document.documentElement.lang = lng;
}

let initPromise: Promise<void> | null = null;

export function initI18n(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await i18next.use(initReactI18next).init({
        resources: { en: { translation: en } },
        lng: 'en',
        fallbackLng: 'en',
        interpolation: { escapeValue: false },
        returnNull: false,
      });
      const lng = detectLanguage();
      if (lng !== 'en') await changeLanguage(lng);
    })();
  }
  return initPromise;
}

export { i18next };
