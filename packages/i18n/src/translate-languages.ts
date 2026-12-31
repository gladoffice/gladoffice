// SPDX-License-Identifier: Apache-2.0
import type { Lang } from './index'

/** The languages a slide or a document is translated into, each in its own name and in English */
export const TRANSLATE_LANGUAGES: readonly { lang: Lang; name: string; english: string }[] = [
  { lang: 'en', name: 'English', english: 'English' },
  { lang: 'zh', name: '简体中文', english: 'Simplified Chinese' },
  { lang: 'zh-TW', name: '繁體中文', english: 'Traditional Chinese' },
  { lang: 'ja', name: '日本語', english: 'Japanese' },
  { lang: 'ko', name: '한국어', english: 'Korean' },
  { lang: 'fr', name: 'Français', english: 'French' },
  { lang: 'de', name: 'Deutsch', english: 'German' },
  { lang: 'es', name: 'Español', english: 'Spanish' },
  { lang: 'pt', name: 'Português', english: 'Portuguese' },
  { lang: 'it', name: 'Italiano', english: 'Italian' },
  { lang: 'nl', name: 'Nederlands', english: 'Dutch' },
  { lang: 'pl', name: 'Polski', english: 'Polish' },
  { lang: 'cs', name: 'Čeština', english: 'Czech' },
  { lang: 'ru', name: 'Русский', english: 'Russian' },
  { lang: 'ar', name: 'العربية', english: 'Arabic' },
  { lang: 'he', name: 'עברית', english: 'Hebrew' },
  { lang: 'hi', name: 'हिन्दी', english: 'Hindi' },
  { lang: 'th', name: 'ไทย', english: 'Thai' },
  { lang: 'vi', name: 'Tiếng Việt', english: 'Vietnamese' },
  { lang: 'id', name: 'Bahasa Indonesia', english: 'Indonesian' },
  { lang: 'ms', name: 'Bahasa Melayu', english: 'Malay' },
]

/** the name a request gives the language: `French (fr)` */
export const languageName = (lang: string): string => {
  const known = TRANSLATE_LANGUAGES.find((l) => l.lang === lang)
  return known ? `${known.english} (${lang})` : lang
}
