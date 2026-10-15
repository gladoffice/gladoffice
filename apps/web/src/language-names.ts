// SPDX-License-Identifier: Apache-2.0
// No runtime imports: the build's site pages use these names too (config/site-pages.ts).
import type { Lang } from '@gladoffice/i18n'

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
