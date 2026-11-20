// SPDX-License-Identifier: Apache-2.0
/**
 * Recognise text's own strings (docs/spec/image-editor.md, Recognise text): a dictionary of its
 * own, in the dialog's chunk, so the picture editor's first open does not carry them. English
 * ships with the dialog; every other language is fetched when the dialog first opens in it.
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type OcrKey = keyof typeof en

export const { stringsFor: ocrStringsFor, text: ocrText } = lazyStrings<Record<OcrKey, string>>(
  en,
  import.meta.glob<{ default: Record<OcrKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)
export { en as ocrEn }
