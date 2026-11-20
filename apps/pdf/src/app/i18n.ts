// SPDX-License-Identifier: Apache-2.0
import i18next from 'i18next';
import { platformShortcuts, type Lang } from '@gladoffice/i18n';
import en from '@/locales/en.json';

/**
 * UI strings: one JSON file per GladOffice language code (src/locales/<lang>.json).
 * English ships with the editor; any other language is fetched before the switch,
 * so the UI never shows mixed languages. A missing string falls back to English.
 */
const bundles = import.meta.glob<Record<string, unknown>>('../locales/*.json', {
  import: 'default',
});

let languageRequest = 0;

type Bundle = { [key: string]: string | Bundle };

/** A bundle with its shortcuts in the system's form (quality.md, Shortcut display), before any interpolation. */
function withShortcuts(bundle: Bundle, lng: Lang): Bundle {
  return Object.fromEntries(
    Object.entries(bundle).map(([key, value]) => [
      key,
      typeof value == 'string' ? platformShortcuts(value, lng) : withShortcuts(value, lng),
    ]),
  );
}

/**
 * Switch the UI language live. A failed fetch throws and keeps the current language.
 * Resolves false when a later request superseded this one while its strings loaded.
 */
export async function changeLanguage(lng: Lang): Promise<boolean> {
  const request = ++languageRequest;
  if (!i18next.hasResourceBundle(lng, 'translation')) {
    const loader = bundles[`../locales/${lng}.json`];
    if (loader) {
      const bundle = await loader();
      i18next.addResourceBundle(
        lng,
        'translation',
        withShortcuts(bundle as Bundle, lng),
        true,
        true,
      );
      if (request !== languageRequest) return false;
    }
  }
  await i18next.changeLanguage(lng);
  return request === languageRequest;
}

let initPromise: Promise<void> | null = null;

export function initI18n(lng: Lang = 'en'): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await i18next.init({
        resources: { en: { translation: withShortcuts(en, 'en') } },
        lng: 'en',
        fallbackLng: 'en',
        // GladOffice codes such as zh-TW name complete dictionaries of their own.
        load: 'currentOnly',
        interpolation: { escapeValue: false },
        returnNull: false,
      });
    })();
  }
  return initPromise.then(async () => {
    if (lng !== 'en') await changeLanguage(lng);
  });
}

export { i18next };
