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

/**
 * OCR languages for a UI language or any locale tag: its tessdata code first (Tesseract
 * treats the first as the main language), then English; just English for English.
 */
export function ocrLanguagesFor(locale: string): string[] {
  const code = OCR_FOR_LANG[normalizeLang(locale)]
  return code === 'eng' ? ['eng'] : [code, 'eng']
}
