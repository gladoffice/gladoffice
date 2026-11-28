// SPDX-License-Identifier: Apache-2.0
import { htmlDir, htmlLang, isLang, normalizeLang, type Lang } from '@gladoffice/i18n'
import { readLocalPref } from '@gladoffice/platform/local-pref'

// The reader's explicit choice lives in localStorage so it applies before the
// first paint and is visible to same-origin editor frames. Until they choose,
// GladOffice follows the browser's preferred languages.
export const LANGUAGE_KEY = 'gladoffice.ui.language'

export { nativeLanguageNames } from './language-names'

function storedLanguage(): Lang | undefined {
  const value = readLocalPref(LANGUAGE_KEY)
  return isLang(value) ? value : undefined
}

/** The first browser language GladOffice supports, else English. */
export function browserLanguage(preferred: readonly string[] = navigator.languages): Lang {
  for (const tag of preferred) {
    const lang = normalizeLang(tag)
    // normalizeLang also answers 'en' for tags it does not know.
    if (lang !== 'en' || /^en\b/i.test(tag)) return lang
  }
  return 'en'
}

export function resolveLanguage(): Lang {
  return storedLanguage() ?? browserLanguage()
}

/** False when the browser refuses storage, so the choice cannot be kept. */
export function storeLanguage(lang: Lang): boolean {
  try {
    localStorage.setItem(LANGUAGE_KEY, lang)
    return true
  } catch {
    return false
  }
}

export function applyDocumentLanguage(lang: Lang): void {
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
}
