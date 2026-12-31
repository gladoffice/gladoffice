// SPDX-License-Identifier: Apache-2.0
import { normalizeLang, type Lang } from './index'

/** The bundled tessdata_fast code of each UI language (the PDF editor serves all 21). */
const OCR_FOR_LANG: Record<Lang, string> = {
  en: 'eng',
  zh: 'chi_sim',
  'zh-TW': 'chi_tra',
  ja: 'jpn',
  ko: 'kor',
  fr: 'fra',
  de: 'deu',
  es: 'spa',
  pt: 'por',
  it: 'ita',
  nl: 'nld',
  pl: 'pol',
  cs: 'ces',
  ru: 'rus',
  ar: 'ara',
  he: 'heb',
  hi: 'hin',
  th: 'tha',
  vi: 'vie',
  id: 'ind',
  ms: 'msa',
}

/** Every bundled OCR code, English first; anything else is not served. */
export const OCR_LANGUAGE_CODES: readonly string[] = Object.freeze(Object.values(OCR_FOR_LANG))

/** Each bundled OCR language by its own name, in the order of `OCR_LANGUAGE_CODES` (the OCR dialogs' Language lists). */
export const OCR_LANGUAGES: readonly { code: string; name: string }[] = Object.freeze(
  (
    [
      'English',
      '简体中文',
      '繁體中文',
      '日本語',
      '한국어',
      'Français',
      'Deutsch',
      'Español',
      'Português',
      'Italiano',
      'Nederlands',
      'Polski',
      'Čeština',
      'Русский',
      'العربية',
      'עברית',
      'हिन्दी',
      'ไทย',
      'Tiếng Việt',
      'Bahasa Indonesia',
      'Bahasa Melayu',
    ] as const
  ).map((name, i) => ({ code: OCR_LANGUAGE_CODES[i]!, name })),
)

/**
 * The languages to recognise with for a chosen main OCR code: it first (Tesseract treats
 * the first as the main language), then English; just English for English.
 */
export function ocrLanguagesWith(code: string): string[] {
  return code === 'eng' ? ['eng'] : [code, 'eng']
}

/** OCR languages for a UI language or any locale tag: its tessdata code, then English. */
export function ocrLanguagesFor(locale: string): string[] {
  return ocrLanguagesWith(OCR_FOR_LANG[normalizeLang(locale)])
}

/** The localStorage key both OCR dialogs (PDF and image editor) keep the last chosen language in. */
export const OCR_LANGUAGE_KEY = 'gladoffice.ui.ocrLanguage'

type OcrStore = Pick<Storage, 'getItem' | 'setItem'>
const pageStore = (): OcrStore | undefined =>
  typeof localStorage === 'undefined' ? undefined : localStorage

/**
 * The OCR dialogs' language: the last one chosen in either editor, else the UI language's
 * tessdata code (English when it has none). Blocked or broken storage counts as nothing stored.
 */
export function rememberedOcrLanguage(
  locale: string,
  store: () => OcrStore | undefined = pageStore,
): string {
  try {
    const code = store()?.getItem(OCR_LANGUAGE_KEY)
    if (code && OCR_LANGUAGE_CODES.includes(code)) return code
  } catch {
    // storage blocked: the UI language's
  }
  return OCR_FOR_LANG[normalizeLang(locale)]
}

/** keeps `code` as both OCR dialogs' language; nothing happens when storage is blocked */
export function rememberOcrLanguage(
  code: string,
  store: () => OcrStore | undefined = pageStore,
): void {
  try {
    store()?.setItem(OCR_LANGUAGE_KEY, code)
  } catch {
    // storage blocked: the choice lasts as long as the dialog
  }
}

/** scripts written without spaces between words */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u

/** a line's words as text: a space between them, none between two words of an unspaced script */
export function joinOcrWords(words: readonly string[]): string {
  return words.reduce(
    (text, word) =>
      !text
        ? word
        : UNSPACED.test(text.at(-1)!) && UNSPACED.test(word[0]!)
          ? text + word
          : `${text} ${word}`,
    '',
  )
}
