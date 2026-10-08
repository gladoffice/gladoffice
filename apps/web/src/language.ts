// SPDX-License-Identifier: Apache-2.0
import { htmlDir, htmlLang, isLang, normalizeLang, type Lang } from '@gladoffice/i18n'

// The reader's explicit choice lives in localStorage so it applies before the
// first paint and is visible to same-origin editor frames. Until they choose,
// GladOffice follows the browser's preferred languages.
const languageKey = 'gladoffice-lang'

/** Display names in each language's own script, for the language picker. */
export const nativeLanguageNames: Record<Lang, string> = {
  en: 'English',
  zh: '简体中文',
  'zh-TW': '繁體中文',
  ja: '日本語',
  ko: '한국어',
  fr: 'Français',
  de: 'Deutsch',
  es: 'Español',
  pt: 'Português',
  it: 'Italiano',
  nl: 'Nederlands',
  pl: 'Polski',
  cs: 'Čeština',
  ru: 'Русский',
  ar: 'العربية',
  he: 'עברית',
  hi: 'हिन्दी',
  th: 'ไทย',
  vi: 'Tiếng Việt',
  id: 'Bahasa Indonesia',
  ms: 'Bahasa Melayu',
}

export function storedLanguage(): Lang | undefined {
  try {
    const value = localStorage.getItem(languageKey)
    return isLang(value) ? value : undefined
  } catch {
    return undefined
  }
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
    localStorage.setItem(languageKey, lang)
    return true
  } catch {
    return false
  }
}

export function applyDocumentLanguage(lang: Lang): void {
  document.documentElement.lang = htmlLang(lang)
  document.documentElement.dir = htmlDir(lang)
}
