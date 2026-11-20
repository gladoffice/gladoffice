// SPDX-License-Identifier: Apache-2.0
/**
 * Recognize text's own strings (docs/spec/image-editor.md, Recognize text), its menu row's label
 * included: a dictionary of its own, loaded with the menu rows and the dialog, so the picture
 * editor's first open does not carry them. English ships with them; every other language is
 * fetched when first needed, and what shows it follows when it arrives.
 */
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type OcrKey = keyof typeof en
type Strings = Record<OcrKey, string>

const { stringsFor, text } = lazyStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)

/** the languages fetched so far (reactive: a label read before its language arrived follows it) */
const loaded = $state<Record<string, Strings>>({ en })

/** a string in UI language `code`: English until that language's dictionary has arrived */
export function ocrText(code: string, key: OcrKey, params?: Record<string, string | number>): string {
  const lang = uiLang(code)
  const strings = loaded[lang]
  if (!strings) void stringsFor(lang).then((s) => (loaded[lang] = s))
  return text(strings ?? en, lang, key, params)
}
